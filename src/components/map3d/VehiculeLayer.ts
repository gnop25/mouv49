import { RealtimeVehicle, StopItem } from '../../types';
import { UnifiedMap } from './mapEngine';
import { setVehicleExtrusionFallbackData } from './mapLayers';
import {
  PreparedShape,
  projectPointOntoPreparedShape,
  sampleShapeAtDistance,
  sampleVehicleArticulation,
  ShapeIndex,
} from './shapeTracker';
import { ThreeVehiclesCustomLayer, VehicleInstanceInput } from './threeVehiclesLayer';
import { buildVehicleSvgHtml, getCleanLineLabel, sanitizeHexColor } from './vehicleIcons';
import { isTramMode } from '../../utils/transportMode';
import {
  resolveEffectiveDayOfWeek,
  resolveVehicleBodyType,
  ServiceDayMode,
  VEHICLE_DIMENSIONS_M,
  VehicleBodyType,
} from './vehicleBodyRules';
import {
  BRAKE_MARGIN_M,
  CollisionClampEvent,
  CollisionVehicleNode,
  enforceCarFollowingAndStopQueues,
  enforceIntersectionZoneLocks,
  testVehicleObbProximity,
} from './vehicleCollision';

export interface FleetBodyStats {
  articulated: number;
  standard: number;
  tram: number;
  totalClamps: number;
  dayMode: ServiceDayMode;
  effectiveDayOfWeek: number;
}

const MAX_VISIBLE_VEHICLES = 300;
const TELEPORT_THRESHOLD_M = 480;
const MIN_MOVE_THRESHOLD_M = 1.5;
const CLUSTER_RADIUS_PX = 22;
const MAX_LOOKAHEAD_BUS_M = 210;
const MAX_LOOKAHEAD_TRAM_M = 260;
const DEFAULT_CRUISE_BUS_MPS = 5.2;  // ~18.7 km/h urban average incl. lights
const DEFAULT_CRUISE_TRAM_MPS = 6.8; // ~24.5 km/h

interface VehicleMotionState {
  vehicle: RealtimeVehicle;
  tripKey: string;
  shape: PreparedShape | null;
  targetDistM: number;
  visualDistM: number;
  lastPingDistM: number;
  lastPingTsMs: number;
  lastRawLat: number;
  lastRawLon: number;
  lastChangedAtMs: number;
  hasObservedMove: boolean;
  observedSpeedMps: number;
  cruiseSpeedMps: number;
  glideSpeedMps: number;
  unshapedDurationMs: number;
  glideStartMs: number;
  curLon: number;
  curLat: number;
  curBearing: number;
  targetBearing: number;
  fromLon: number;
  fromLat: number;
  toLon: number;
  toLat: number;
  fromBearing: number;
  toBearing: number;
  el: HTMLDivElement | null;
  rotatorEl: HTMLDivElement | null;
  labelEl: HTMLElement | null;
  appearanceKey: string;
  stopState: 'moving' | 'decelerating' | 'dwelling' | 'accelerating';
  dwellUntilMs: number;
  lastDwelledStopId: string | null;
  speedFactor: number;
  bodyType: VehicleBodyType;
  halfLengthM: number;
  halfWidthM: number;
  prevDistM: number;
  prevLon: number;
  prevLat: number;
  lockAcquiredAtMs: number;
  clampedByCollision: boolean;
  lastSeenAtMs: number;
  isStale: boolean;
  laneOffsetM: number;
}

interface ShapeStopMarker {
  id: string;
  distM: number;
}

function hashDeterministic(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function normalizeCoords(v: RealtimeVehicle): { lat: number; lon: number } | null {
  let lat = v.latitude;
  let lon = v.longitude;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) < 12 && Math.abs(lon) > 40) {
    [lat, lon] = [lon, lat];
  }
  if (lat < 41.0 || lat > 51.5 || lon < -5.8 || lon > 10.0) return null;
  return { lat, lon };
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function lerpAngle(from: number, to: number, t: number): number {
  const delta = ((to - from + 540) % 360) - 180;
  return (from + delta * t + 360) % 360;
}

export class VehiculeLayer {
  private map: UnifiedMap;
  private overlayEl: HTMLDivElement;
  private threeLayer: ThreeVehiclesCustomLayer;
  private shapeIndex: ShapeIndex | null = null;
  private cityStops: StopItem[] = [];
  private shapeStopsCache = new Map<string, ShapeStopMarker[]>();
  private states = new Map<string, VehicleMotionState>();
  private clusterPool: HTMLDivElement[] = [];
  private filterFn: (v: RealtimeVehicle) => boolean;
  private onSelectVehicle: (v: RealtimeVehicle) => void;
  private onFollowUpdate?: (lon: number, lat: number, bearing: number) => void;
  private followVehicleId: string | null = null;
  private visible = false;
  private is2D = false;
  private selectedVehicleId: string | null = null;
  private isMapMoving = false;
  private rafId: number | null = null;
  private lastTickMs = 0;
  private networkId = 'angers';
  private serviceDayMode: ServiceDayMode = 'auto';
  private isSundayArticulatedOverride = false;
  private clampLogCount = 0;
  private lastClampLogMs = 0;
  private recentClampEvents: CollisionClampEvent[] = [];
  private onStatsChange?: (stats: FleetBodyStats) => void;
  private lastStatsEmitMs = 0;

  constructor(
    map: UnifiedMap,
    overlayEl: HTMLDivElement,
    threeLayer: ThreeVehiclesCustomLayer,
    filterFn: (v: RealtimeVehicle) => boolean,
    onSelectVehicle: (v: RealtimeVehicle) => void,
    onFollowUpdate?: (lon: number, lat: number, bearing: number) => void
  ) {
    this.map = map;
    this.overlayEl = overlayEl;
    this.overlayEl.innerHTML = '';
    this.overlayEl.style.display = 'none';
    this.threeLayer = threeLayer;
    this.filterFn = filterFn;
    this.onSelectVehicle = onSelectVehicle;
    this.onFollowUpdate = onFollowUpdate;

    this.handleMapMoveStart = this.handleMapMoveStart.bind(this);
    this.handleMapMove = this.handleMapMove.bind(this);
    this.handleMapMoveEnd = this.handleMapMoveEnd.bind(this);
    this.tick = this.tick.bind(this);

    this.map.on('movestart', this.handleMapMoveStart);
    this.map.on('move', this.handleMapMove);
    this.map.on('moveend', this.handleMapMoveEnd);
  }

  private handleMapMoveStart() {
    this.isMapMoving = true;
    this.scheduleFrame();
  }

  private handleMapMove() {
    if (this.is2D && this.visible) {
      this.renderFrame(performance.now());
    }
  }

  private handleMapMoveEnd() {
    this.isMapMoving = false;
    this.scheduleFrame();
  }

  public setShapeIndex(index: ShapeIndex | null, latestVehicles: RealtimeVehicle[]) {
    this.shapeIndex = index;
    this.shapeStopsCache.clear();
    this.updateVehicles(latestVehicles, true);
  }

  public setStops(stops: StopItem[]) {
    this.cityStops = stops;
    this.shapeStopsCache.clear();
  }

  private getStopsAlongShape(shape: PreparedShape): ShapeStopMarker[] {
    const cached = this.shapeStopsCache.get(shape.key);
    if (cached) return cached;
    if (this.cityStops.length === 0) {
      this.shapeStopsCache.set(shape.key, []);
      return [];
    }
    const pad = 0.0012;
    const raw: ShapeStopMarker[] = [];
    for (let i = 0; i < this.cityStops.length; i++) {
      const s = this.cityStops[i];
      if (
        s.lon < shape.minLon - pad ||
        s.lon > shape.maxLon + pad ||
        s.lat < shape.minLat - pad ||
        s.lat > shape.maxLat + pad
      ) {
        continue;
      }
      const proj = projectPointOntoPreparedShape(s.lon, s.lat, shape);
      if (proj.perpErrorM <= 36) {
        raw.push({ id: s.id, distM: proj.distM });
      }
    }
    raw.sort((a, b) => a.distM - b.distM);
    // Deduplicate opposite-side stop poles closer than 65m
    const dedup: ShapeStopMarker[] = [];
    for (const marker of raw) {
      if (dedup.length === 0 || marker.distM - dedup[dedup.length - 1].distM >= 65) {
        dedup.push(marker);
      }
    }
    this.shapeStopsCache.set(shape.key, dedup);
    return dedup;
  }

  public set2DMode(is2D: boolean) {
    this.is2D = is2D;
    this.syncModeVisibility();
    this.scheduleFrame();
  }

  public setVisible(visible: boolean) {
    this.visible = visible;
    this.syncModeVisibility();
    if (visible) this.scheduleFrame();
  }

  public setFollowVehicleId(id: string | null) {
    this.followVehicleId = id;
  }

  public setNetworkId(id: string) {
    if (this.networkId === id) return;
    this.networkId = id;
    this.recomputeAllBodyTypes();
    this.scheduleFrame();
  }

  public setServiceDayMode(mode: ServiceDayMode) {
    this.serviceDayMode = mode;
    this.recomputeAllBodyTypes();
    this.emitFleetStats(true);
    this.scheduleFrame();
  }

  public setSundayArticulatedOverride(enabled: boolean) {
    this.isSundayArticulatedOverride = enabled;
    this.recomputeAllBodyTypes();
    this.emitFleetStats(true);
    this.scheduleFrame();
  }

  public setOnStatsChange(cb?: (stats: FleetBodyStats) => void) {
    this.onStatsChange = cb;
    this.emitFleetStats(true);
  }

  public getFleetBodyStats(): FleetBodyStats {
    let articulated = 0;
    let standard = 0;
    let tram = 0;
    for (const st of this.states.values()) {
      if (st.bodyType === 'tram') tram++;
      else if (st.bodyType === 'bus_articulated') articulated++;
      else standard++;
    }
    return {
      articulated,
      standard,
      tram,
      totalClamps: this.clampLogCount,
      dayMode: this.serviceDayMode,
      effectiveDayOfWeek: resolveEffectiveDayOfWeek(this.serviceDayMode),
    };
  }

  private resolveBodyTypeForVehicle(v: RealtimeVehicle): VehicleBodyType {
    const ext = v as RealtimeVehicle & { blockId?: string; block_id?: string; vehicleType?: string; vehicule_type?: string };
    return resolveVehicleBodyType({
      networkId: this.networkId,
      lineId: v.routeShortName || v.routeId || '',
      dayOfWeek: resolveEffectiveDayOfWeek(this.serviceDayMode),
      tripId: v.tripId,
      blockId: ext.blockId || ext.block_id,
      routeType: isTramMode(v) ? 0 : v.routeType,
      vehicleType: ext.vehicleType || ext.vehicule_type,
      isSundayArticulatedOverride: this.isSundayArticulatedOverride,
    });
  }

  private recomputeAllBodyTypes() {
    for (const st of this.states.values()) {
      const nextBody = this.resolveBodyTypeForVehicle(st.vehicle);
      st.bodyType = nextBody;
      st.halfLengthM = VEHICLE_DIMENSIONS_M[nextBody].halfLengthM;
      st.halfWidthM = VEHICLE_DIMENSIONS_M[nextBody].halfWidthM;
    }
  }

  private emitFleetStats(force = false) {
    if (!this.onStatsChange) return;
    const now = performance.now();
    if (!force && now - this.lastStatsEmitMs < 800) return;
    this.lastStatsEmitMs = now;
    this.onStatsChange(this.getFleetBodyStats());
  }

  private recordClampEvents(events: CollisionClampEvent[], nowMs: number) {
    if (events.length === 0) return;
    this.clampLogCount += events.length;
    for (const ev of events) {
      this.recentClampEvents.push(ev);
    }
    if (this.recentClampEvents.length > 80) {
      this.recentClampEvents.splice(0, this.recentClampEvents.length - 80);
    }
    if (typeof window !== 'undefined') {
      (window as any).__mouv49CollisionClamps = this.recentClampEvents;
    }
    if (nowMs - this.lastClampLogMs >= 5000) {
      this.lastClampLogMs = nowMs;
      const sample = events[0];
      console.warn(
        `[Mouv49 Anti-Collision] ${this.clampLogCount} clamps cumulés (dernier: ${sample.reason} ${sample.followerLine}#${sample.followerId} -> ${sample.leaderLine}#${sample.leaderId}, écart ${sample.gapM}m / min ${sample.minSafeGapM}m)`
      );
    }
  }

  private syncModeVisibility() {
    if (!this.visible) {
      this.overlayEl.style.display = 'none';
      this.threeLayer.setVisible(false);
      setVehicleExtrusionFallbackData(this.map, [], false);
      return;
    }
    if (this.is2D) {
      this.threeLayer.setVisible(false);
      setVehicleExtrusionFallbackData(this.map, [], false);
      this.overlayEl.style.display = 'block';
    } else {
      this.overlayEl.style.display = 'none';
      this.threeLayer.setVisible(true);
    }
  }

  public setFilter(filterFn: (v: RealtimeVehicle) => boolean, latestVehicles: RealtimeVehicle[]) {
    this.filterFn = filterFn;
    this.updateVehicles(latestVehicles, true);
  }

  public setSelectedVehicleId(id: string | null) {
    this.selectedVehicleId = id;
    this.scheduleFrame();
  }

  public pick3DVehicleAt(clientX: number, clientY: number): RealtimeVehicle | null {
    if (!this.visible || this.is2D) return null;
    const rect = this.map.getCanvas().getBoundingClientRect();
    const hitId = this.threeLayer.pickVehicleAtPoint(clientX, clientY, rect);
    if (!hitId) return null;
    return this.states.get(hitId)?.vehicle || null;
  }

  public clearAll() {
    for (const st of this.states.values()) st.el?.remove();
    this.states.clear();
    for (const c of this.clusterPool) c.style.display = 'none';
    this.threeLayer.updateInstances([]);
    setVehicleExtrusionFallbackData(this.map, [], false);
  }

  public updateVehicles(rawVehicles: RealtimeVehicle[], snapAll = false) {
    const now = performance.now();
    const filtered = rawVehicles.filter(this.filterFn);
    const activeIds = new Set<string>();

    if (!this.shapeIndex) {
      // Wait for course shapes to load before rendering vehicles so none ever drift off-route
      this.clearAll();
      return;
    }

    for (const v of filtered) {
      const coords = normalizeCoords(v);
      if (!coords) continue;

      const existing = this.states.get(v.id);
      const tripKey = `${v.routeId}:${v.tripId || ''}:${v.shapeId || ''}:${v.directionId ?? 0}`;
      const isSameTrip = Boolean(existing && existing.tripKey === tripKey);

      const proj = this.shapeIndex.projectToTripShape(
        v.id,
        v.routeShortName,
        v.shapeId,
        coords.lon,
        coords.lat,
        v.bearing,
        isSameTrip && existing?.shape ? existing.visualDistM : undefined
      );

      // Unknown or missing course shape: hide vehicle cleanly (logged once by ShapeIndex)
      if (!proj) {
        continue;
      }

      // Aberrant GPS ping (> 150 m away from its own trip polyline): preserve last valid polyline position
      if (proj.isAberrant) {
        if (existing && existing.shape) {
          existing.vehicle = v;
          activeIds.add(v.id);
        }
        continue;
      }

      activeIds.add(v.id);

      const mode: 'bus' | 'tram' = isTramMode(v) ? 'tram' : 'bus';
      const bodyType = this.resolveBodyTypeForVehicle(v);
      const dims = VEHICLE_DIMENSIONS_M[bodyType];
      const color = sanitizeHexColor(v.routeColor, mode === 'tram' ? '#E30613' : '#008E8C');
      const lineLabel = getCleanLineLabel(v.routeShortName);
      const appearanceKey = `${mode}:${color}:${lineLabel}`;

      const targetLon = proj.lon;
      const targetLat = proj.lat;
      const targetBearing = proj.bearingDeg;
      const apiSpeedMps =
        v.speed != null && v.speed > 2 && v.currentStatus !== 'STOPPED_AT'
          ? Math.max(2.2, Math.min(18, v.speed / 3.6))
          : 0;
      const defaultCruise = mode === 'tram' ? DEFAULT_CRUISE_TRAM_MPS : DEFAULT_CRUISE_BUS_MPS;
      const maxLookahead = mode === 'tram' ? MAX_LOOKAHEAD_TRAM_M : MAX_LOOKAHEAD_BUS_M;
      const isStoppedAt = v.currentStatus === 'STOPPED_AT';
      const computeLookaheadTarget = (anchorM: number, shapeTotalM: number) =>
        isStoppedAt ? anchorM : Math.min(shapeTotalM, anchorM + maxLookahead);

      if (existing) {
        existing.vehicle = v;
        existing.lastSeenAtMs = now;
        existing.isStale = false;
        existing.bodyType = bodyType;
        existing.halfLengthM = dims.halfLengthM;
        existing.halfWidthM = dims.halfWidthM;
        const gpsMovedM = haversineMeters(existing.lastRawLat, existing.lastRawLon, coords.lat, coords.lon);
        const gpsChanged = gpsMovedM >= MIN_MOVE_THRESHOLD_M;
        const elapsedSinceChangeSec = Math.max(
          4,
          Math.min(75, (now - existing.lastChangedAtMs) / 1000)
        );

        if (existing.shape && proj.shape.key === existing.shape.key && isSameTrip) {
          const isTerminusWrap =
            existing.visualDistM > proj.shape.totalDistM * 0.88 &&
            proj.distM < proj.shape.totalDistM * 0.15;

          const prevPingDistM = existing.lastPingDistM;

          if (gpsChanged) {
            const shapeAdvanceM = proj.distM - prevPingDistM;
            if (shapeAdvanceM > 6 && shapeAdvanceM < TELEPORT_THRESHOLD_M && existing.hasObservedMove) {
              const rawObs = shapeAdvanceM / elapsedSinceChangeSec;
              const clampedObs = Math.max(2.4, Math.min(15.5, rawObs));
              existing.observedSpeedMps =
                existing.observedSpeedMps > 0
                  ? existing.observedSpeedMps * 0.45 + clampedObs * 0.55
                  : clampedObs;
            }
            existing.lastRawLat = coords.lat;
            existing.lastRawLon = coords.lon;
            existing.lastChangedAtMs = now;
            existing.hasObservedMove = true;
          }

          const baseCruise =
            apiSpeedMps > 0
              ? apiSpeedMps
              : existing.observedSpeedMps > 0
                ? existing.observedSpeedMps
                : defaultCruise;
          existing.cruiseSpeedMps = baseCruise;

          if (!gpsChanged && !snapAll) {
            // Between real GPS pings (which often update every 30-60s): keep gliding forward smoothly up to bounded lookahead!
            existing.targetBearing = proj.bearingDeg;
            if (isStoppedAt) {
              existing.glideSpeedMps = 0;
              existing.targetDistM = Math.max(existing.visualDistM, existing.lastPingDistM);
            } else {
              const maxAllowed = computeLookaheadTarget(existing.lastPingDistM, proj.shape.totalDistM);
              existing.targetDistM = Math.max(existing.targetDistM, maxAllowed);
              const remainM = existing.targetDistM - existing.visualDistM;
              if (remainM > 1) {
                // Smoothly taper speed slightly as we approach lookahead ceiling so motion feels natural
                const nearCapFactor = remainM < 35 ? 0.42 : remainM < 70 ? 0.72 : 1;
                existing.glideSpeedMps = Math.max(0.8, baseCruise * nearCapFactor);
              } else {
                existing.glideSpeedMps = 0;
              }
            }
          } else {
            const deltaFromVisual = proj.distM - existing.visualDistM;
            const shouldSnap =
              snapAll ||
              isTerminusWrap ||
              deltaFromVisual > TELEPORT_THRESHOLD_M;

            existing.shape = proj.shape;
            existing.lastPingDistM = proj.distM;
            existing.lastPingTsMs = now;
            existing.targetBearing = proj.bearingDeg;

            if (shouldSnap) {
              existing.visualDistM = proj.distM;
              existing.targetDistM = computeLookaheadTarget(proj.distM, proj.shape.totalDistM);
              existing.glideSpeedMps = isStoppedAt ? 0 : baseCruise;
              existing.curLon = targetLon;
              existing.curLat = targetLat;
              existing.curBearing = targetBearing;
            } else if (deltaFromVisual < 0) {
              // Strictly monotone progression: vehicle is slightly ahead of real ping (e.g. stopped at traffic light)
              // Hold gently instead of jumping backward!
              if (isStoppedAt) {
                existing.targetDistM = existing.visualDistM;
                existing.glideSpeedMps = 0;
              } else {
                const overshootM = -deltaFromVisual;
                existing.targetDistM = Math.max(
                  existing.visualDistM,
                  computeLookaheadTarget(proj.distM, proj.shape.totalDistM)
                );
                existing.glideSpeedMps = overshootM > 90 ? 0 : Math.max(0.6, baseCruise * 0.25);
              }
            } else {
              // Real GPS ping is ahead: catch up smoothly and keep gliding toward bounded lookahead
              existing.targetDistM = Math.max(
                existing.visualDistM,
                computeLookaheadTarget(proj.distM, proj.shape.totalDistM)
              );
              const catchupSpeed = deltaFromVisual / Math.max(4, Math.min(18, elapsedSinceChangeSec * 0.45));
              existing.glideSpeedMps = isStoppedAt
                ? Math.max(1.8, Math.min(14, catchupSpeed))
                : Math.max(baseCruise, Math.min(20, catchupSpeed));
            }
          }
        } else {
          // New trip on exact course shape: snap cleanly onto the start of the new trip projection
          existing.tripKey = tripKey;
          existing.shape = proj.shape;
          existing.lastPingDistM = proj.distM;
          existing.lastPingTsMs = now;
          existing.visualDistM = proj.distM;
          existing.targetDistM = computeLookaheadTarget(proj.distM, proj.shape.totalDistM);
          existing.targetBearing = targetBearing;
          existing.observedSpeedMps = 0;
          existing.cruiseSpeedMps = apiSpeedMps > 0 ? apiSpeedMps : defaultCruise;
          existing.glideSpeedMps = isStoppedAt ? 0 : existing.cruiseSpeedMps;
          existing.fromLon = targetLon;
          existing.fromLat = targetLat;
          existing.toLon = targetLon;
          existing.toLat = targetLat;
          existing.fromBearing = targetBearing;
          existing.toBearing = targetBearing;
          existing.curLon = targetLon;
          existing.curLat = targetLat;
          existing.curBearing = targetBearing;
          existing.glideStartMs = now;
          existing.unshapedDurationMs = 1000;
        }

        if (existing.el && existing.appearanceKey !== appearanceKey) {
          existing.el.innerHTML = buildVehicleSvgHtml(mode, color, lineLabel);
          existing.rotatorEl = existing.el.querySelector('.vehicle-3d-rotator') as HTMLDivElement | null;
          existing.labelEl = existing.el.querySelector('.vehicle-3d-label') as HTMLElement | null;
        }
        existing.appearanceKey = appearanceKey;
      } else {
        const initCruise = apiSpeedMps > 0 ? apiSpeedMps : defaultCruise;
        this.states.set(v.id, {
          vehicle: v,
          tripKey,
          shape: proj.shape,
          targetDistM: computeLookaheadTarget(proj.distM, proj.shape.totalDistM),
          visualDistM: proj.distM,
          lastPingDistM: proj.distM,
          lastPingTsMs: now,
          lastRawLat: coords.lat,
          lastRawLon: coords.lon,
          lastChangedAtMs: now,
          hasObservedMove: false,
          observedSpeedMps: 0,
          cruiseSpeedMps: initCruise,
          glideSpeedMps: isStoppedAt ? 0 : initCruise,
          unshapedDurationMs: 1000,
          glideStartMs: now,
          curLon: targetLon,
          curLat: targetLat,
          curBearing: targetBearing,
          targetBearing,
          fromLon: targetLon,
          fromLat: targetLat,
          toLon: targetLon,
          toLat: targetLat,
          fromBearing: targetBearing,
          toBearing: targetBearing,
          el: null,
          rotatorEl: null,
          labelEl: null,
          appearanceKey,
          stopState: isStoppedAt ? 'dwelling' : 'moving',
          dwellUntilMs: isStoppedAt ? now + 3500 : 0,
          lastDwelledStopId: null,
          speedFactor: isStoppedAt ? 0 : 1,
          bodyType,
          halfLengthM: dims.halfLengthM,
          halfWidthM: dims.halfWidthM,
          prevDistM: proj.distM,
          prevLon: targetLon,
          prevLat: targetLat,
          lockAcquiredAtMs: 0,
          clampedByCollision: false,
          lastSeenAtMs: now,
          isStale: false,
          laneOffsetM: ((hashDeterministic(v.routeId || v.routeShortName || v.id) % 5) - 2) * 1.15,
        });
      }
    }

    const STALE_TTL_MS = 90_000;
    const DROP_TTL_MS = 180_000;
    for (const [id, st] of this.states.entries()) {
      if (!activeIds.has(id)) {
        const ageMs = now - (st.lastSeenAtMs || now);
        // Drop immediately only if vehicle no longer matches the active mode/line/commune filter
        const passesFilter = this.filterFn(st.vehicle);
        if (!passesFilter || ageMs > DROP_TTL_MS) {
          st.el?.remove();
          this.states.delete(id);
        } else {
          st.isStale = ageMs > STALE_TTL_MS;
          if (st.isStale) {
            st.glideSpeedMps = Math.min(st.glideSpeedMps, 1.0);
          }
        }
      }
    }

    // Immediate anti-collision pass so even frame-0 snaps never render overlapping vehicles
    this.runAntiCollisionPass(now, 0);
    this.emitFleetStats(snapAll);
    this.scheduleFrame();
  }

  private ensure2DDomElement(st: VehicleMotionState) {
    if (st.el) return;
    const mode: 'bus' | 'tram' = st.vehicle.routeType === 0 ? 'tram' : 'bus';
    const color = sanitizeHexColor(st.vehicle.routeColor, mode === 'tram' ? '#E30613' : '#008E8C');
    const lineLabel = getCleanLineLabel(st.vehicle.routeShortName);

    const el = document.createElement('div');
    el.className = 'vehicle-3d-marker';
    el.innerHTML = buildVehicleSvgHtml(mode, color, lineLabel);
    st.rotatorEl = el.querySelector('.vehicle-3d-rotator') as HTMLDivElement | null;
    st.labelEl = el.querySelector('.vehicle-3d-label') as HTMLElement | null;

    let downX = 0;
    let downY = 0;
    el.addEventListener('pointerdown', (e) => {
      downX = e.clientX;
      downY = e.clientY;
    });
    el.addEventListener('pointerup', (e) => {
      e.stopPropagation();
      if (this.isMapMoving) return;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) <= 6) {
        const latest = this.states.get(st.vehicle.id)?.vehicle || st.vehicle;
        this.onSelectVehicle(latest);
      }
    });

    this.overlayEl.appendChild(el);
    st.el = el;
  }

  private scheduleFrame() {
    if (this.rafId == null) {
      this.rafId = requestAnimationFrame(this.tick);
    }
  }

  private tick(now: number) {
    this.rafId = null;
    const dtSec = this.lastTickMs > 0 ? Math.min(0.1, (now - this.lastTickMs) / 1000) : 0;
    this.lastTickMs = now;

    if (this.visible) {
      this.advanceMotion(now, dtSec);
      this.renderFrame(now);

      if (this.followVehicleId && this.onFollowUpdate) {
        const followed = this.states.get(this.followVehicleId);
        if (followed) {
          this.onFollowUpdate(followed.curLon, followed.curLat, followed.curBearing);
        }
      }

      if (this.states.size > 0 || this.isMapMoving) {
        this.rafId = requestAnimationFrame(this.tick);
      }
    }
  }

  private runAntiCollisionPass(now: number, _dtSec: number) {
    const nodes: CollisionVehicleNode[] = [];
    const byId = new Map<string, VehicleMotionState>();

    for (const st of this.states.values()) {
      st.clampedByCollision = false;
      let upcomingStopId: string | null = null;
      let upcomingStopDistM: number | null = null;
      if (st.shape) {
        const shapeStops = this.getStopsAlongShape(st.shape);
        for (let i = 0; i < shapeStops.length; i++) {
          const s = shapeStops[i];
          if (s.distM >= st.visualDistM - 2) {
            upcomingStopId = s.id;
            upcomingStopDistM = s.distM;
            break;
          }
        }
      }
      nodes.push({
        id: st.vehicle.id,
        lineLabel: getCleanLineLabel(st.vehicle.routeShortName) || st.vehicle.routeId,
        shapeKey: st.shape ? st.shape.key : null,
        visualDistM: st.visualDistM,
        prevDistM: st.prevDistM,
        proposedSpeedMps: st.glideSpeedMps * st.speedFactor,
        lon: st.curLon,
        lat: st.curLat,
        prevLon: st.prevLon,
        prevLat: st.prevLat,
        bearingDeg: st.curBearing,
        halfLengthM: st.halfLengthM,
        halfWidthM: st.halfWidthM,
        isDwelling: st.stopState === 'dwelling' || st.vehicle.currentStatus === 'STOPPED_AT',
        isStoppedAtStopId: st.lastDwelledStopId || st.vehicle.currentStopId || upcomingStopId,
        upcomingStopId,
        upcomingStopDistM,
        lockAcquiredAtMs: st.lockAcquiredAtMs,
        clampedByCollision: false,
      });
      byId.set(st.vehicle.id, st);
    }

    const carFollowEvents = enforceCarFollowingAndStopQueues(nodes, now, BRAKE_MARGIN_M);

    // Sync clamped curvilinear distances back to lon/lat BEFORE 2D OBB intersection locks
    for (const n of nodes) {
      const st = byId.get(n.id);
      if (!st) continue;
      if (st.shape && Math.abs(n.visualDistM - st.visualDistM) > 0.01) {
        st.visualDistM = n.visualDistM;
        const sampled = sampleShapeAtDistance(st.shape, st.visualDistM);
        n.lon = sampled.lon;
        n.lat = sampled.lat;
        n.bearingDeg = sampled.bearingDeg;
      }
    }

    const intersectionEvents = enforceIntersectionZoneLocks(nodes, now);

    // Apply final non-overlapping states back to motion map
    for (const n of nodes) {
      const st = byId.get(n.id);
      if (!st) continue;
      st.visualDistM = n.visualDistM;
      st.curLon = n.lon;
      st.curLat = n.lat;
      st.clampedByCollision = n.clampedByCollision;
      st.lockAcquiredAtMs = n.lockAcquiredAtMs;
      if (n.clampedByCollision) {
        st.speedFactor = 0;
        if (st.shape) {
          const sampled = sampleShapeAtDistance(st.shape, st.visualDistM);
          st.curLon = sampled.lon;
          st.curLat = sampled.lat;
          st.targetBearing = sampled.bearingDeg;
        }
      } else if (st.glideSpeedMps > 0) {
        st.speedFactor = Math.min(st.speedFactor, Math.max(0, n.proposedSpeedMps / st.glideSpeedMps));
      }
      st.prevDistM = st.visualDistM;
      st.prevLon = st.curLon;
      st.prevLat = st.curLat;
    }

    if (carFollowEvents.length > 0 || intersectionEvents.length > 0) {
      this.recordClampEvents([...carFollowEvents, ...intersectionEvents], now);
    }
  }

  private advanceMotion(now: number, dtSec: number) {
    const rotSmooth = dtSec > 0 ? Math.min(1, dtSec * 8) : 0.25;

    for (const st of this.states.values()) {
      st.prevDistM = st.visualDistM;
      st.prevLon = st.curLon;
      st.prevLat = st.curLat;

      if (st.shape) {
        const isTram = isTramMode(st.vehicle);
        const dwellDurationMs = isTram ? 6000 : 4500;
        const decelZoneM = isTram ? 38 : 28;
        let advanceSpeed = st.glideSpeedMps;

        if (st.stopState === 'dwelling') {
          if (now >= st.dwellUntilMs && st.vehicle.currentStatus !== 'STOPPED_AT') {
            st.stopState = 'accelerating';
            st.speedFactor = 0.24;
          } else {
            advanceSpeed = 0;
            st.speedFactor = 0;
          }
        } else if (st.glideSpeedMps > 0 && st.visualDistM < st.targetDistM) {
          const shapeStops = this.getStopsAlongShape(st.shape);
          let upcomingStop: ShapeStopMarker | null = null;
          for (let i = 0; i < shapeStops.length; i++) {
            const candidate = shapeStops[i];
            if (candidate.distM < st.visualDistM - 0.5) continue;
            if (candidate.distM > st.targetDistM) break;
            if (candidate.id === st.lastDwelledStopId) continue;
            const mustServe = isTram || i % 2 === 0 || (hashDeterministic(`${st.tripKey}:${candidate.id}`) % 3 === 0);
            if (mustServe) {
              upcomingStop = candidate;
              break;
            }
          }

          if (upcomingStop) {
            const distToStop = upcomingStop.distM - st.visualDistM;
            if (distToStop <= 1.6) {
              st.visualDistM = upcomingStop.distM;
              st.stopState = 'dwelling';
              st.dwellUntilMs = now + dwellDurationMs;
              st.lastDwelledStopId = upcomingStop.id;
              st.speedFactor = 0;
              advanceSpeed = 0;
            } else if (distToStop <= decelZoneM) {
              st.stopState = 'decelerating';
              st.speedFactor = Math.max(0.18, distToStop / decelZoneM);
              advanceSpeed = st.glideSpeedMps * st.speedFactor;
            } else if (st.stopState === 'accelerating') {
              st.speedFactor = Math.min(1, st.speedFactor + dtSec * 0.42);
              if (st.speedFactor >= 0.99) st.stopState = 'moving';
              advanceSpeed = st.glideSpeedMps * st.speedFactor;
            } else {
              st.stopState = 'moving';
              st.speedFactor = 1;
            }
          } else if (st.stopState === 'accelerating') {
            st.speedFactor = Math.min(1, st.speedFactor + dtSec * 0.42);
            if (st.speedFactor >= 0.99) st.stopState = 'moving';
            advanceSpeed = st.glideSpeedMps * st.speedFactor;
          } else {
            st.stopState = 'moving';
            st.speedFactor = 1;
          }
        }

        if (advanceSpeed > 0 && st.visualDistM < st.targetDistM && dtSec > 0) {
          st.visualDistM = Math.min(st.targetDistM, st.visualDistM + advanceSpeed * dtSec);
        } else if (st.visualDistM > st.targetDistM) {
          st.visualDistM = st.targetDistM;
        }

        const sampled = sampleShapeAtDistance(st.shape, st.visualDistM);
        st.curLon = sampled.lon;
        st.curLat = sampled.lat;
        st.targetBearing = sampled.bearingDeg;
        st.curBearing = lerpAngle(st.curBearing, sampled.bearingDeg, rotSmooth);
      } else {
        const u = Math.min(1, (now - st.glideStartMs) / Math.max(500, st.unshapedDurationMs));
        st.curLon = st.fromLon + (st.toLon - st.fromLon) * u;
        st.curLat = st.fromLat + (st.toLat - st.fromLat) * u;
        st.curBearing = lerpAngle(st.fromBearing, st.toBearing, u);
      }
    }

    // Strict anti-collision clamping: car-following + stop FIFO + intersection zone locks
    this.runAntiCollisionPass(now, dtSec);
    this.emitFleetStats(false);
  }

  private renderFrame(_now: number) {
    const bounds = this.map.getBounds();
    const pad = 0.015;
    const west = bounds.getWest() - pad;
    const east = bounds.getEast() + pad;
    const south = bounds.getSouth() - pad;
    const north = bounds.getNorth() + pad;

    if (!this.is2D) {
      const items3D: VehicleInstanceInput[] = [];
      const boxCheckNodes: Array<{ id: string; lon: number; lat: number; bearingDeg: number; halfLengthM: number; halfWidthM: number }> = [];
      for (const st of this.states.values()) {
        if (st.el) st.el.style.display = 'none';
        const inBounds = st.curLon >= west && st.curLon <= east && st.curLat >= south && st.curLat <= north;
        if (!inBounds && st.vehicle.id !== this.selectedVehicleId) continue;
        if (items3D.length >= MAX_VISIBLE_VEHICLES) break;

        const isTram = st.bodyType === 'tram';
        const rad = (st.curBearing * Math.PI) / 180;
        const mLat = 111320;
        const mLon = mLat * Math.cos((st.curLat * Math.PI) / 180);
        // Apply deterministic perpendicular laneOffset BEFORE OBB check so parallel/opposing buses don't falsely collide
        let effOffset = isTram ? 0 : st.laneOffsetM;
        let offLon = st.curLon + (effOffset * Math.cos(rad)) / mLon;
        let offLat = st.curLat + (effOffset * -Math.sin(rad)) / mLat;

        // Runtime OBB overlap resolution: shift laterally instead of deleting live vehicles
        let collidingWith: { id: string; centerDistM: number } | null = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          const candidateBox = {
            id: st.vehicle.id,
            lon: offLon,
            lat: offLat,
            bearingDeg: st.curBearing,
            halfLengthM: st.halfLengthM,
            halfWidthM: st.halfWidthM,
          };
          collidingWith = null;
          for (let b = 0; b < boxCheckNodes.length; b++) {
            const res = testVehicleObbProximity(boxCheckNodes[b], candidateBox, 0, 0);
            if (res.colliding) {
              collidingWith = { id: boxCheckNodes[b].id, centerDistM: res.centerDistM };
              break;
            }
          }
          if (!collidingWith) break;
          const stepSign = attempt % 2 === 0 ? 1 : -1;
          const stepMult = Math.ceil((attempt + 1) / 2);
          effOffset = (isTram ? 0 : st.laneOffsetM) + stepSign * stepMult * 3.4;
          offLon = st.curLon + (effOffset * Math.cos(rad)) / mLon;
          offLat = st.curLat + (effOffset * -Math.sin(rad)) / mLat;
        }
        if (collidingWith) {
          this.recordClampEvents(
            [
              {
                timestampMs: _now,
                reason: 'intersection_lock' as const,
                followerId: st.vehicle.id,
                followerLine: getCleanLineLabel(st.vehicle.routeShortName),
                leaderId: collidingWith.id,
                leaderLine: collidingWith.id,
                gapM: Math.round(collidingWith.centerDistM * 10) / 10,
                minSafeGapM: st.halfLengthM * 2,
              },
            ],
            _now
          );
        }
        boxCheckNodes.push({
          id: st.vehicle.id,
          lon: offLon,
          lat: offLat,
          bearingDeg: st.curBearing,
          halfLengthM: st.halfLengthM,
          halfWidthM: st.halfWidthM,
        });

        const articulation = sampleVehicleArticulation(
          st.shape,
          st.visualDistM,
          st.bodyType,
          offLon,
          offLat,
          st.curBearing
        );

        items3D.push({
          id: st.vehicle.id,
          lon: offLon,
          lat: offLat,
          bearingDeg: st.curBearing,
          isTram,
          bodyType: st.bodyType,
          color: sanitizeHexColor(st.vehicle.routeColor, isTram ? '#E30613' : '#008E8C'),
          lineLabel: getCleanLineLabel(st.vehicle.routeShortName),
          selected: st.vehicle.id === this.selectedVehicleId,
          isDwelling:
            st.stopState === 'dwelling' ||
            st.clampedByCollision ||
            st.vehicle.currentStatus === 'STOPPED_AT',
          isStale: st.isStale,
          articulation,
        });
      }

      if (this.threeLayer.isInitialized()) {
        this.threeLayer.updateInstances(items3D);
        setVehicleExtrusionFallbackData(this.map, [], false);
      } else {
        setVehicleExtrusionFallbackData(this.map, items3D, true);
      }
      return;
    }

    // 2D Mode: crisp single pastilles / SVG markers only
    const zoom = this.map.getZoom();
    const mapBearing = this.map.getBearing();
    const scale = zoom <= 13.5 ? 0.88 : zoom >= 17 ? 1.05 : 0.88 + ((zoom - 13.5) / 3.5) * 0.17;
    const visibleItems: { st: VehicleMotionState; x: number; y: number }[] = [];

    for (const st of this.states.values()) {
      const inBounds = st.curLon >= west && st.curLon <= east && st.curLat >= south && st.curLat <= north;
      if (!inBounds || visibleItems.length >= MAX_VISIBLE_VEHICLES) {
        if (st.el) st.el.style.display = 'none';
        continue;
      }
      this.ensure2DDomElement(st);
      const pt = this.map.project([st.curLon, st.curLat]);
      visibleItems.push({ st, x: pt.x, y: pt.y });
    }

    const shouldCluster = zoom < 13.2;
    const used = new Array<boolean>(visibleItems.length).fill(false);
    const clusters: { items: typeof visibleItems }[] = [];

    if (shouldCluster) {
      for (let i = 0; i < visibleItems.length; i++) {
        if (used[i]) continue;
        used[i] = true;
        const anchor = visibleItems[i];
        const group = [anchor];
        for (let j = i + 1; j < visibleItems.length; j++) {
          if (used[j]) continue;
          if (Math.hypot(anchor.x - visibleItems[j].x, anchor.y - visibleItems[j].y) < CLUSTER_RADIUS_PX) {
            used[j] = true;
            group.push(visibleItems[j]);
          }
        }
        clusters.push({ items: group });
      }
    } else {
      for (const item of visibleItems) clusters.push({ items: [item] });
    }

    let clusterIdx = 0;
    for (const grp of clusters) {
      if (grp.items.length === 1) {
        const { st, x, y } = grp.items[0];
        if (!st.el || !st.rotatorEl) continue;
        const isSelected = st.vehicle.id === this.selectedVehicleId;
        st.el.style.display = 'block';
        st.el.style.zIndex = isSelected ? '25' : '10';
        st.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;

        const screenBearing = ((st.curBearing - mapBearing) % 360 + 360) % 360;
        const activeScale = isSelected ? scale * 1.12 : scale;
        st.rotatorEl.style.transform = `rotate(${screenBearing.toFixed(1)}deg) scale(${activeScale.toFixed(3)})`;
        if (st.labelEl) {
          st.labelEl.style.transform = `rotate(${(-screenBearing).toFixed(1)}deg)`;
        }
      } else {
        for (const item of grp.items) {
          if (item.st.el) item.st.el.style.display = 'none';
        }
        const cEl = this.getClusterElement(clusterIdx++);
        const avgX = grp.items.reduce((s, it) => s + it.x, 0) / grp.items.length;
        const avgY = grp.items.reduce((s, it) => s + it.y, 0) / grp.items.length;
        const first = grp.items[0].st;
        cEl.style.display = 'flex';
        cEl.style.transform = `translate3d(${avgX.toFixed(1)}px, ${avgY.toFixed(1)}px, 0) translate(-50%, -50%)`;
        cEl.style.backgroundColor = sanitizeHexColor(first.vehicle.routeColor, '#008E8C');
        cEl.textContent = `+${grp.items.length}`;
        cEl.dataset.lng = String(first.curLon);
        cEl.dataset.lat = String(first.curLat);
      }
    }

    for (let i = clusterIdx; i < this.clusterPool.length; i++) {
      this.clusterPool[i].style.display = 'none';
    }
  }

  private getClusterElement(index: number): HTMLDivElement {
    if (this.clusterPool[index]) return this.clusterPool[index];
    const el = document.createElement('div');
    el.className =
      'vehicle-3d-marker flex items-center justify-center w-7 h-7 rounded-full text-white text-[11px] font-black border-2 border-white shadow-md select-none';
    el.style.zIndex = '20';

    let downX = 0;
    let downY = 0;
    el.addEventListener('pointerdown', (e) => {
      downX = e.clientX;
      downY = e.clientY;
    });
    el.addEventListener('pointerup', (e) => {
      e.stopPropagation();
      if (this.isMapMoving) return;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) <= 6) {
        const lng = parseFloat(el.dataset.lng || '0');
        const lat = parseFloat(el.dataset.lat || '0');
        if (lng && lat) {
          this.map.easeTo({ center: [lng, lat], zoom: Math.min(18.5, Math.max(14.5, this.map.getZoom() + 1.8)), duration: 450 });
        }
      }
    });

    this.overlayEl.appendChild(el);
    this.clusterPool[index] = el;
    return el;
  }

  public destroy() {
    if (this.rafId != null) cancelAnimationFrame(this.rafId);
    this.map.off('movestart', this.handleMapMoveStart);
    this.map.off('move', this.handleMapMove);
    this.map.off('moveend', this.handleMapMoveEnd);
    this.clearAll();
    for (const c of this.clusterPool) c.remove();
    this.clusterPool = [];
    this.overlayEl.innerHTML = '';
  }
}
