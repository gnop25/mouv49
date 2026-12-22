import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Bell, Clock, MapPin, Navigation, Radar, X } from 'lucide-react';
import { User } from 'firebase/auth';
import { CityId, ItineraryResult, NetworkAlert, RealtimeVehicle, RouteItem, StopItem, ThemeMode } from '../../types';
import { createMapEngine, locateUserOnce, UnifiedMap, updateStreetLabelDensity } from './mapEngine';
import {
  applyModeFilterExpressions,
  ensureMapLayers,
  fitCommuneBounds,
  fitRouteTraceBounds,
  isPointInCommune,
  setCommunesGeoJsonData,
  setFullNetworkShapesData,
  setItineraryData,
  setRouteTraceData,
  setSelectedCommuneMask,
  setVisibleStopsData,
  updateLayerVisibility,
} from './mapLayers';
import { CityShapesPayload, ShapeIndex } from './shapeTracker';
import { ThreeBuildingsCustomLayer, BUILDINGS_3D_LAYER_ID } from './threeBuildingsLayer';
import { ThreeVehiclesCustomLayer, TreeAnchorInput } from './threeVehiclesLayer';
import { ensurePoiLayer, refreshPoiLayerData } from './poiLayer';
import { FleetBodyStats, VehiculeLayer } from './VehiculeLayer';
import { ServiceDayMode } from './vehicleBodyRules';
import { FicheArret } from './FicheArret';
import { Controles } from './Controles';
import { CityNetwork, SelecteurVille } from './SelecteurVille';
import { CarteSearchBar, MapModeFilter } from './CarteSearchBar';
import { useTransitNotifications } from '../../hooks/useTransitNotifications';
import { itemMatchesModeFilter, matchesModeFilter, normalizeTransportMode } from '../../utils/transportMode';

interface ExpressFavorite {
  id: string;
  type: 'line' | 'stop' | 'trip';
  title: string;
  routeId?: string;
  stopId?: string;
  color?: string;
}

interface RadarStopResult {
  stop: StopItem;
  distanceM: number;
  walkMin: number;
  nextDeparture: {
    routeShortName: string;
    color: string;
    textColor: string;
    headsign: string;
    inMinutes: number;
    isRealtime?: boolean;
  } | null;
}

interface Carte3DProps {
  cityId: CityId;
  selectedCity: CityNetwork;
  onSelectCity: (city: CityNetwork) => void;
  routes: RouteItem[];
  stops: StopItem[];
  vehicles: RealtimeVehicle[];
  alerts: NetworkAlert[];
  vehiclesRef: React.MutableRefObject<RealtimeVehicle[]>;
  subscribeVehicles: (cb: (vehicles: RealtimeVehicle[]) => void) => () => void;
  realtimeUnavailable: boolean;
  isTheoretical: boolean;
  cityLoadError: string | null;
  onRetryCityLoad: () => void;
  selectedLineIds: string[];
  onToggleLineId: (routeId: string) => void;
  onClearLineIds: () => void;
  cameraCommand?: { pitch?: number; bearing?: number; nonce: number } | null;
  selectedVehicle: RealtimeVehicle | null;
  onSelectVehicle: (vehicle: RealtimeVehicle | null) => void;
  selectedStop: StopItem | null;
  onSelectStop: (stop: StopItem | null) => void;
  activeItinerary: ItineraryResult | null;
  onClearItinerary: () => void;
  traceOnlyMode?: boolean;
  onExitTraceOnly?: () => void;
  darkMode: boolean;
  themeMode: ThemeMode;
  onSelectThemeMode: (mode: ThemeMode) => void;
  onToggleDarkMode?: () => void;
  onOpenAlerts?: () => void;
  user?: User | null;
  onOpenAuth?: () => void;
  onOpenSettings?: () => void;
  expressFavorites?: ExpressFavorite[];
  favoriteStopIds?: string[];
  onToggleStopFavorite?: (stop: StopItem) => void;
  isActiveTab?: boolean;
  onOpenAssistant?: () => void;
  initialIs2D?: boolean;
  initialPitch?: number;
  onChangeMapPrefs?: (prefs: { is2D?: boolean; pitch?: number }) => void;
  modeFilter?: MapModeFilter;
  onChangeModeFilter?: (mode: MapModeFilter) => void;
  onChangePreferredCommune?: (commune: string | null) => void;
}

function haversineMeters(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function findNearestStop(stops: StopItem[], lon: number, lat: number): StopItem | null {
  if (stops.length === 0) return null;
  let best: StopItem | null = null;
  let minD = Infinity;
  const cosLat = Math.cos((lat * Math.PI) / 180);
  for (const s of stops) {
    const dx = (s.lon - lon) * cosLat;
    const dy = s.lat - lat;
    const d = dx * dx + dy * dy;
    if (d < minD) {
      minD = d;
      best = s;
    }
  }
  return best;
}

function findNearestStops(stops: StopItem[], lon: number, lat: number, count = 4): Array<{ stop: StopItem; distanceM: number }> {
  if (stops.length === 0) return [];
  const ranked = stops
    .map((s) => ({ stop: s, distanceM: haversineMeters(lon, lat, s.lon, s.lat) }))
    .sort((a, b) => a.distanceM - b.distanceM);
  const dedup: Array<{ stop: StopItem; distanceM: number }> = [];
  const seenNames = new Set<string>();
  for (const item of ranked) {
    const key = item.stop.name.trim().toLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    dedup.push(item);
    if (dedup.length >= count) break;
  }
  return dedup;
}

const TREE_EMERALD_TINTS = ['#1C5440', '#24664B', '#184737', '#2D7354'];

/**
 * Generates deterministic low-poly avenue tree anchors offset laterally off transit corridors
 * (strictly no Math.random() so trees stay rock-steady across frames & reloads).
 */
function buildDeterministicCorridorTrees(
  shapesPayload: CityShapesPayload | null,
  clearanceCheck?: (lon: number, lat: number) => boolean,
  maxTrees = 420
): TreeAnchorInput[] {
  if (!shapesPayload) return [];
  const rawByShape = shapesPayload.__byShapeId as Record<string, [number, number][]> | undefined;
  const sourceEntries = rawByShape ? Object.entries(rawByShape) : [];
  if (sourceEntries.length === 0) return [];

  const trees: TreeAnchorInput[] = [];
  const occupiedCells = new Set<string>();
  const mPerDegLat = 111320;

  let seed = 1337;
  const nextDet = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let sIdx = 0; sIdx < sourceEntries.length && trees.length < maxTrees; sIdx++) {
    const [, pts] = sourceEntries[sIdx];
    if (!Array.isArray(pts) || pts.length < 4) continue;
    const step = Math.max(4, Math.floor(pts.length / 26));
    for (let i = 1; i < pts.length - 1 && trees.length < maxTrees; i += step) {
      const prev = pts[i - 1];
      const curr = pts[i];
      const next = pts[i + 1];
      const lat = curr[0];
      const lon = curr[1];
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const cosLat = Math.cos((lat * Math.PI) / 180);
      const dx = (next[1] - prev[1]) * cosLat;
      const dy = next[0] - prev[0];
      const len = Math.hypot(dx, dy);
      if (len < 1e-6) continue;
      // Normal perpendicular to avenue direction
      const nx = -dy / len;
      const ny = dx / len;
      const side = (i + sIdx) % 2 === 0 ? 1 : -1;
      const offsetM = 13.5 + nextDet() * 4.5;
      const tLon = lon + (side * nx * offsetM) / (mPerDegLat * cosLat);
      const tLat = lat + (side * ny * offsetM) / mPerDegLat;
      if (clearanceCheck && !clearanceCheck(tLon, tLat)) continue;
      const cellKey = `${Math.round(tLon * 4200)}:${Math.round(tLat * 4200)}`;
      if (occupiedCells.has(cellKey)) continue;
      occupiedCells.add(cellKey);
      trees.push({
        lon: tLon,
        lat: tLat,
        scale: 0.92 + nextDet() * 0.48,
        rotRad: nextDet() * Math.PI * 2,
        tintHex: TREE_EMERALD_TINTS[trees.length % TREE_EMERALD_TINTS.length],
      });
    }
  }
  return trees;
}

const Carte3DInner: React.FC<Carte3DProps> = (props) => {
  const {
    cityId,
    selectedCity,
    onSelectCity,
    routes,
    stops,
    vehicles,
    alerts,
    vehiclesRef,
    subscribeVehicles,
    realtimeUnavailable,
    isTheoretical,
    cityLoadError,
    onRetryCityLoad,
    selectedLineIds,
    onToggleLineId,
    onClearLineIds,
    cameraCommand,
    selectedVehicle,
    onSelectVehicle,
    selectedStop,
    onSelectStop,
    activeItinerary,
    onClearItinerary,
    traceOnlyMode = false,
    onExitTraceOnly,
    darkMode,
    themeMode,
    onSelectThemeMode,
    onToggleDarkMode,
    onOpenAlerts,
    user,
    onOpenAuth,
    onOpenSettings,
    expressFavorites,
    favoriteStopIds,
    onToggleStopFavorite,
    isActiveTab = true,
    onOpenAssistant,
    initialIs2D = false,
    initialPitch = 55,
    onChangeMapPrefs,
    modeFilter: propModeFilter,
    onChangeModeFilter,
    onChangePreferredCommune,
  } = props;

  const containerRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<UnifiedMap | null>(null);
  const threeLayerRef = useRef<ThreeVehiclesCustomLayer | null>(null);
  const threeBuildingsRef = useRef<ThreeBuildingsCustomLayer | null>(null);
  const vehicleLayerRef = useRef<VehiculeLayer | null>(null);
  const allShapesCacheRef = useRef<Map<CityId, CityShapesPayload>>(new Map());
  const communesCacheRef = useRef<Map<CityId, { polygons: any; labels: any }>>(new Map());
  const activeCityShapesRef = useRef<CityShapesPayload | null>(null);
  const activeCommunesRef = useRef<{ polygons: any; labels: any } | null>(null);
  const activeShapeRef = useRef<Record<string, [number, number][]> | null>(null);
  const activeShapesMapRef = useRef<Map<string, Record<string, [number, number][]>>>(new Map());
  const shapeIndexRef = useRef<ShapeIndex | null>(null);
  const prevCityRef = useRef<CityId>(cityId);
  const geoToastShownRef = useRef(false);
  const userLocationRef = useRef<[number, number] | null>(null);
  const zoomSyncCbRef = useRef<((zoom: number) => void) | null>(null);
  const pitchSyncCbRef = useRef<((pitch: number) => void) | null>(null);
  const bearingSyncCbRef = useRef<((bearing: number) => void) | null>(null);
  const lastBearingRef = useRef(0);
  const lastPitchRef = useRef(initialIs2D ? 0 : initialPitch);
  const followLockedRef = useRef(false);
  const lastFollowedVehIdRef = useRef<string | null>(null);

  const registerZoomSync = useCallback((cb: ((zoom: number) => void) | null) => {
    zoomSyncCbRef.current = cb;
    if (cb && mapRef.current) {
      try {
        cb(mapRef.current.getZoom());
      } catch {}
    }
  }, []);

  const handleZoomSliderChange = useCallback((zoom: number) => {
    const m = mapRef.current;
    if (!m) return;
    try { m.raw?.stop?.(); } catch {}
    m.setZoomImmediate(zoom);
  }, []);

  const registerPitchSync = useCallback((cb: ((pitch: number) => void) | null) => {
    pitchSyncCbRef.current = cb;
    if (cb && mapRef.current) {
      try {
        cb(mapRef.current.getPitch());
      } catch {}
    }
  }, []);

  const handlePitchSliderChange = useCallback((pitch: number) => {
    const m = mapRef.current;
    if (!m) return;
    try { m.raw?.stop?.(); } catch {}
    m.setPitch(pitch);
    lastPitchRef.current = pitch;
    const shouldBe2D = pitch < 4;
    if (shouldBe2D !== stateRef.current.is2D) {
      setIs2D(shouldBe2D);
      vehicleLayerRef.current?.set2DMode(shouldBe2D);
      threeBuildingsRef.current?.setVisible(!shouldBe2D);
    }
  }, []);

  const handleSelectPitchPreset = useCallback((pitch: number) => {
    const m = mapRef.current;
    if (!m) return;
    try { m.raw?.stop?.(); } catch {}
    lastPitchRef.current = pitch;
    pitchSyncCbRef.current?.(pitch);
    const shouldBe2D = pitch < 4;
    if (shouldBe2D !== stateRef.current.is2D) {
      setIs2D(shouldBe2D);
      vehicleLayerRef.current?.set2DMode(shouldBe2D);
      threeBuildingsRef.current?.setVisible(!shouldBe2D);
      if (!shouldBe2D) threeBuildingsRef.current?.rebuildVisibleBuildings(true);
    }
    m.easeTo({ pitch, duration: 400 });
    onChangeMapPrefs?.({ is2D: shouldBe2D, pitch });
  }, [onChangeMapPrefs]);

  const registerBearingSync = useCallback((cb: ((bearing: number) => void) | null) => {
    bearingSyncCbRef.current = cb;
    if (cb && mapRef.current) {
      try {
        cb(mapRef.current.getBearing());
      } catch {}
    }
  }, []);

  const handleBearingChange = useCallback((bearing: number) => {
    const m = mapRef.current;
    if (!m) return;
    try { m.raw?.stop?.(); } catch {}
    m.setBearing(bearing);
    lastBearingRef.current = Math.round(bearing);
  }, []);

  const handleResetNorth = useCallback(() => {
    const m = mapRef.current;
    if (!m) return;
    try { m.raw?.stop?.(); } catch {}
    lastBearingRef.current = 0;
    bearingSyncCbRef.current?.(0);
    setMapBearing(0);
    m.easeTo({ bearing: 0, duration: 320 });
  }, []);

  const [is2D, setIs2D] = useState(initialIs2D);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [mapBearing, setMapBearing] = useState(0);
  const [followingVehicle, setFollowingVehicle] = useState(false);
  const [showVehicles, setShowVehicles] = useState(true);
  const [showStops, setShowStops] = useState(true);
  const [showRouteTrace, setShowRouteTrace] = useState(true);
  const [showCommunes, setShowCommunes] = useState(true);
  const [showPois, setShowPois] = useState(true);
  const [serviceDayMode, setServiceDayMode] = useState<ServiceDayMode>('auto');
  const [fleetBodyStats, setFleetBodyStats] = useState<FleetBodyStats | null>(null);
  const [selectedCommune, setSelectedCommune] = useState<string | null>(null);
  const [availableCommunes, setAvailableCommunes] = useState<{ name: string; stopCount: number }[]>([]);
  const [locating, setLocating] = useState(false);
  const [geoNotice, setGeoNotice] = useState<string | null>(null);
  const [cityOpen, setCityOpen] = useState(false);
  const [localModeFilter, setLocalModeFilter] = useState<MapModeFilter>('all');
  const modeFilter = propModeFilter ?? localModeFilter;

  const [radarOpen, setRadarOpen] = useState(false);
  const [radarLoading, setRadarLoading] = useState(false);
  const [radarUsedFallback, setRadarUsedFallback] = useState(false);
  const [radarResults, setRadarResults] = useState<RadarStopResult[]>([]);

  const handleSetModeFilter = useCallback(
    (next: MapModeFilter) => {
      if (next !== 'all') {
        // Purge any selected routes/vehicle/stop that do NOT belong to the requested mode
        const curIds = stateRef.current.selectedLineIds;
        if (curIds.length > 0) {
          const invalidExists = curIds.some((curRid) => {
            const matchedRoute = stateRef.current.routes.find((r) => r.id === curRid || r.shortName === curRid);
            const ok = matchedRoute
              ? itemMatchesModeFilter(matchedRoute, next, stateRef.current.cityId)
              : itemMatchesModeFilter({ shortName: curRid }, next, stateRef.current.cityId);
            return !ok;
          });
          if (invalidExists) {
            activeShapeRef.current = null;
            activeShapesMapRef.current.clear();
            callbacksRef.current.onExitTraceOnly?.();
            callbacksRef.current.onClearLineIds();
          }
        }
        const curStop = stateRef.current.selectedStop;
        if (curStop) {
          const stopMatches = (curStop.routes || []).some((r) =>
            matchesModeFilter(normalizeTransportMode(r, stateRef.current.cityId), next)
          );
          if (!stopMatches) {
            callbacksRef.current.onSelectStop(null);
          }
        }
        const curVeh = stateRef.current.selectedVehicle;
        if (curVeh && !itemMatchesModeFilter(curVeh, next, stateRef.current.cityId)) {
          followLockedRef.current = false;
          lastFollowedVehIdRef.current = null;
          setFollowingVehicle(false);
          vehicleLayerRef.current?.setFollowVehicleId(null);
          callbacksRef.current.onSelectVehicle(null);
        }
        const followedId = lastFollowedVehIdRef.current;
        if (followedId) {
          const followedVeh = callbacksRef.current.vehiclesRef.current.find((v) => v.id === followedId);
          if (!followedVeh || !itemMatchesModeFilter(followedVeh, next, stateRef.current.cityId)) {
            followLockedRef.current = false;
            lastFollowedVehIdRef.current = null;
            setFollowingVehicle(false);
            vehicleLayerRef.current?.setFollowVehicleId(null);
          }
        }
      }
      if (onChangeModeFilter) onChangeModeFilter(next);
      else setLocalModeFilter(next);
    },
    [onChangeModeFilter]
  );

  // Filtered vehicle count for transparent pill badge (e.g. 8 in Tram mode, 24 in Bus mode, 32 in Tous)
  const filteredVehicleCount = useMemo(() => {
    if (modeFilter === 'all') return vehicles.length;
    return vehicles.filter((v) => itemMatchesModeFilter(v, modeFilter, cityId)).length;
  }, [vehicles, modeFilter, cityId]);

  const {
    arrivalWatch,
    dropoffWatch,
    toasts,
    dismissToast,
    toggleArrivalWatch,
    toggleDropoffWatch,
  } = useTransitNotifications(cityId, vehicles, alerts);

  const stateRef = useRef({
    cityId, selectedCity, routes, stops, selectedLineIds, selectedVehicle, selectedStop, activeItinerary,
    traceOnlyMode, showVehicles, showStops, showRouteTrace, showCommunes, showPois, selectedCommune, is2D, darkMode, mapReady, followingVehicle, isActiveTab, modeFilter,
  });
  stateRef.current = {
    cityId, selectedCity, routes, stops, selectedLineIds, selectedVehicle, selectedStop, activeItinerary,
    traceOnlyMode, showVehicles, showStops, showRouteTrace, showCommunes, showPois, selectedCommune, is2D, darkMode, mapReady, followingVehicle, isActiveTab, modeFilter,
  };

  const callbacksRef = useRef({
    onExitTraceOnly,
    onToggleLineId,
    onClearLineIds,
    onSelectStop,
    onSelectVehicle,
    subscribeVehicles,
    vehiclesRef,
  });
  callbacksRef.current = {
    onExitTraceOnly,
    onToggleLineId,
    onClearLineIds,
    onSelectStop,
    onSelectVehicle,
    subscribeVehicles,
    vehiclesRef,
  };

  const vehicleFilter = useCallback((v: RealtimeVehicle) => {
    const {
      activeItinerary: itin,
      selectedLineIds: rids,
      traceOnlyMode: isolate,
      selectedCommune: selComm,
      modeFilter: mf,
      cityId: cid,
    } = stateRef.current;
    if (itin || isolate) {
      return false;
    }
    if (mf !== 'all' && !itemMatchesModeFilter(v, mf, cid)) {
      return false;
    }
    if (rids.length > 0 && !rids.includes(v.routeId) && !rids.includes(v.routeShortName)) {
      return false;
    }
    if (selComm && activeCommunesRef.current) {
      if (!isPointInCommune(v.longitude, v.latitude, activeCommunesRef.current, selComm)) {
        return false;
      }
    }
    return true;
  }, []);

  const syncAllLayers = useCallback(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    const p = stateRef.current;
    ensureMapLayers(map, p.darkMode);

    if (threeLayerRef.current && !map.getLayer('vehicles-3d-layer')) {
      try {
        const vehBefore = map.getLayer('stops-halo')
          ? 'stops-halo'
          : map.getLayer('stops-label')
            ? 'stops-label'
            : undefined;
        map.addLayer(threeLayerRef.current, vehBefore);
      } catch (err) {
        console.warn('[Carte3D] Repli extrusion pour couche véhicules 3D:', err);
      }
    }

    if (threeBuildingsRef.current && !map.getLayer(BUILDINGS_3D_LAYER_ID)) {
      try {
        const bBefore = map.getLayer('network-lines-halo')
          ? 'network-lines-halo'
          : map.getLayer('route-trace-glow')
            ? 'route-trace-glow'
            : map.getLayer('lines-casing')
              ? 'lines-casing'
              : map.getLayer('stops-halo')
                ? 'stops-halo'
                : map.getLayer('vehicles-3d-layer')
                  ? 'vehicles-3d-layer'
                  : undefined;
        map.addLayer(threeBuildingsRef.current, bBefore);
      } catch (err) {
        console.warn('[Carte3D] Couche bâtiments 3D texturés indisponible:', err);
      }
    }
    if (threeBuildingsRef.current) {
      const pitchNow = map.getPitch?.() ?? 0;
      const zoomNow = map.getZoom?.() ?? 0;
      const showBuildings = !p.is2D || pitchNow > 0 || zoomNow >= 12.8;
      threeBuildingsRef.current.setVisible(showBuildings);
      threeBuildingsRef.current.rebuildVisibleBuildings(false);
    }

    const matchedSelectedIds = p.selectedLineIds.filter((rid) => {
      const r = p.routes.find((rt) => rt.id === rid || rt.shortName === rid);
      return !r || p.modeFilter === 'all' || itemMatchesModeFilter(r, p.modeFilter, p.cityId);
    });

    const parallelTraces = matchedSelectedIds
      .map((rid) => {
        const r = p.routes.find((rt) => rt.id === rid || rt.shortName === rid);
        const shapeObj = activeShapesMapRef.current.get(rid) || (matchedSelectedIds.length === 1 ? activeShapeRef.current : null);
        if (!shapeObj) return null;
        return {
          routeId: r?.id || rid,
          shortName: r?.shortName || rid,
          color: r?.color || '#008E8C',
          mode: r ? normalizeTransportMode(r, p.cityId) : 'bus',
          shapeObj,
        };
      })
      .filter((t): t is NonNullable<typeof t> => Boolean(t));

    setCommunesGeoJsonData(map, activeCommunesRef.current);
    setSelectedCommuneMask(map, activeCommunesRef.current, p.selectedCommune);
    setFullNetworkShapesData(map, activeCityShapesRef.current, p.routes, p.modeFilter, p.cityId);

    setRouteTraceData(
      map,
      p.activeItinerary || parallelTraces.length === 0 ? null : parallelTraces,
      '#008E8C'
    );
    setItineraryData(map, p.activeItinerary);
    setVisibleStopsData(
      map,
      p.stops,
      p.routes,
      matchedSelectedIds,
      p.selectedStop?.id || null,
      p.activeItinerary,
      p.selectedCommune,
      activeCommunesRef.current,
      p.modeFilter,
      p.cityId
    );
    applyModeFilterExpressions(map, p.activeItinerary ? 'all' : p.modeFilter);
    updateLayerVisibility(
      map,
      p.showStops || p.traceOnlyMode || Boolean(p.activeItinerary) || Boolean(p.selectedCommune),
      p.showRouteTrace || p.traceOnlyMode || Boolean(p.activeItinerary),
      {
        hasSelectedRoute: matchedSelectedIds.length > 0,
        hasActiveItinerary: Boolean(p.activeItinerary),
        showCommunes: p.showCommunes,
        hasSelectedCommune: Boolean(p.selectedCommune),
      }
    );
    ensurePoiLayer(map, p.darkMode);
    refreshPoiLayerData(map, p.cityId, p.showPois && !p.activeItinerary);
  }, []);

  const handleVehicleClick = useCallback((v: RealtimeVehicle) => {
    callbacksRef.current.onExitTraceOnly?.();
    callbacksRef.current.onSelectStop(null);
    callbacksRef.current.onSelectVehicle(v);
    if (!stateRef.current.selectedLineIds.includes(v.routeId)) {
      callbacksRef.current.onToggleLineId(v.routeId);
    }
    // Lock camera follow until manual interaction or explicit release
    followLockedRef.current = true;
    lastFollowedVehIdRef.current = v.id;
    setFollowingVehicle(true);
    vehicleLayerRef.current?.setFollowVehicleId(v.id);
    mapRef.current?.flyTo({
      center: [v.longitude, v.latitude],
      zoom: Math.max(16.6, mapRef.current?.getZoom?.() ?? 16.6),
      bearing: stateRef.current.is2D ? 0 : Math.round((v.bearing || 0) / 5) * 5,
      pitch: stateRef.current.is2D ? 0 : 55,
      duration: 650,
      essential: true,
    });
  }, []);

  // Initialize single 3D Map instance
  useEffect(() => {
    if (!containerRef.current || !overlayRef.current) return;
    let disposed = false;
    let unsubscribe = () => {};
    setMapReady(false);
    setMapError(null);

    const threeLayer = new ThreeVehiclesCustomLayer(stateRef.current.selectedCity.center, stateRef.current.darkMode);
    threeLayerRef.current = threeLayer;
    const threeBuildings = new ThreeBuildingsCustomLayer(stateRef.current.selectedCity.center, stateRef.current.darkMode);
    threeBuildingsRef.current = threeBuildings;

    createMapEngine({
      container: containerRef.current,
      center: stateRef.current.selectedCity.center,
      zoom: 16.2,
      pitch: stateRef.current.is2D ? 0 : initialPitch,
      bearing: 0,
      isDark: stateRef.current.darkMode,
      onStyleReady: () => {
        if (disposed) return;
        syncAllLayers();
        if (mapRef.current) {
          updateStreetLabelDensity(mapRef.current.raw, mapRef.current.getPitch(), mapRef.current.getZoom());
        }
        setMapReady(true);
        vehicleLayerRef.current?.setVisible(stateRef.current.showVehicles);
      },
      onFirstIdle: () => {
        if (disposed) return;
        syncAllLayers();
        setMapReady(true);
        vehicleLayerRef.current?.setVisible(stateRef.current.showVehicles);
      },
      onMapError: (msg) => {
        if (!disposed) setMapError(msg);
      },
    })
      .then((map) => {
        if (disposed) {
          map.remove();
          return;
        }
        mapRef.current = map;

        const vLayer = new VehiculeLayer(
          map,
          overlayRef.current!,
          threeLayer,
          vehicleFilter,
          handleVehicleClick,
          (lon, lat, bearing) => {
            // Driven strictly by ref (zero React re-render per frame at 60 FPS)
            if (!followLockedRef.current) return;
            map.jumpTo({
              center: [lon, lat],
              bearing: stateRef.current.is2D ? 0 : bearing,
            });
          }
        );
        vehicleLayerRef.current = vLayer;
        vLayer.setNetworkId(stateRef.current.cityId);
        vLayer.setServiceDayMode(serviceDayMode);
        vLayer.setOnStatsChange(setFleetBodyStats);
        vLayer.set2DMode(stateRef.current.is2D);
        vLayer.setStops(stateRef.current.stops);
        vLayer.setShapeIndex(shapeIndexRef.current, callbacksRef.current.vehiclesRef.current);
        vLayer.updateVehicles(callbacksRef.current.vehiclesRef.current, true);
        // Zero React setState zoom, pitch & bearing synchronization for glass controls
        const syncCameraDials = () => {
          if (disposed) return;
          try {
            const curZoom = map.getZoom();
            const curPitch = map.getPitch();
            const curBearing = map.getBearing();
            lastPitchRef.current = curPitch;
            lastBearingRef.current = Math.round(curBearing);
            zoomSyncCbRef.current?.(curZoom);
            pitchSyncCbRef.current?.(curPitch);
            bearingSyncCbRef.current?.(curBearing);
          } catch {}
        };
        map.on('move', syncCameraDials);
        map.on('rotate', syncCameraDials);
        map.on('pitch', syncCameraDials);
        map.on('zoom', syncCameraDials);
        const alreadyLoaded = map.isStyleLoaded();
        if (alreadyLoaded) {
          syncAllLayers();
          setMapReady(true);
          vLayer.setVisible(stateRef.current.showVehicles && stateRef.current.isActiveTab);
        } else {
          vLayer.setVisible(false);
        }
        unsubscribe = callbacksRef.current.subscribeVehicles((list) => vLayer.updateVehicles(list));

        // Release follow mode immediately on manual user interaction (drag / zoom / rotate / pitch)
        const releaseFollowExplicit = () => {
          followLockedRef.current = false;
          lastFollowedVehIdRef.current = null;
          setFollowingVehicle(false);
          vehicleLayerRef.current?.setFollowVehicleId(null);
        };

        const handleManualInteract = (evt: any) => {
          if (evt?.originalEvent && followLockedRef.current) {
            releaseFollowExplicit();
          }
        };
        map.on('dragstart', handleManualInteract);
        map.on('zoomstart', handleManualInteract);
        map.on('rotatestart', handleManualInteract);
        map.on('pitchstart', handleManualInteract);

        map.on('moveend', () => {
          if (disposed) return;
          const p = stateRef.current;
          const roundedPitch = Math.round(map.getPitch());
          const roundedBearing = Math.round(map.getBearing());
          const currentZoom = map.getZoom();
          // Discrete threshold gating: zero high-frequency React setState calls on camera jitter
          if (Math.abs(roundedBearing - lastBearingRef.current) >= 2) {
            lastBearingRef.current = roundedBearing;
            setMapBearing(roundedBearing);
          }
          if (Math.abs(roundedPitch - lastPitchRef.current) >= 1) {
            lastPitchRef.current = roundedPitch;
          }
          zoomSyncCbRef.current?.(currentZoom);
          pitchSyncCbRef.current?.(roundedPitch);
          bearingSyncCbRef.current?.(roundedBearing);
          threeBuildingsRef.current?.rebuildVisibleBuildings(false);
          updateStreetLabelDensity(map.raw, roundedPitch, currentZoom);
          setVisibleStopsData(
            map,
            p.stops,
            p.routes,
            p.selectedLineIds,
            p.selectedStop?.id || null,
            p.activeItinerary,
            p.selectedCommune,
            activeCommunesRef.current,
            p.modeFilter,
            p.cityId
          );
          updateLayerVisibility(
            map,
            p.showStops || p.traceOnlyMode || Boolean(p.activeItinerary) || Boolean(p.selectedCommune),
            p.showRouteTrace || p.traceOnlyMode || Boolean(p.activeItinerary),
            {
              hasSelectedRoute: p.selectedLineIds.length > 0,
              hasActiveItinerary: Boolean(p.activeItinerary),
              showCommunes: p.showCommunes,
              hasSelectedCommune: Boolean(p.selectedCommune),
            }
          );
          ensurePoiLayer(map, p.darkMode);
          refreshPoiLayerData(map, p.cityId, p.showPois && !p.activeItinerary);
        });

        map.on('zoomend', () => {
          if (disposed) return;
          threeBuildingsRef.current?.rebuildVisibleBuildings(false);
          refreshPoiLayerData(map, stateRef.current.cityId, stateRef.current.showPois && !stateRef.current.activeItinerary);
        });

        map.on('rotateend', () => {
          if (disposed) return;
          threeBuildingsRef.current?.rebuildVisibleBuildings(false);
        });

        let lastHoverCheckTs = 0;
        let isHoveringStop = false;
        map.on('mousemove', (e: any) => {
          if (disposed || !e?.point) return;
          const now = performance.now();
          if (now - lastHoverCheckTs < 70) return;
          lastHoverCheckTs = now;
          try {
            if (map.raw.isMoving?.() || !map.getLayer('stops-circle')) return;
            const hits = map.raw.queryRenderedFeatures?.(e.point, { layers: ['stops-circle'] }) || [];
            const hovering = hits.length > 0;
            if (hovering !== isHoveringStop) {
              isHoveringStop = hovering;
              map.getCanvas().style.cursor = hovering ? 'pointer' : '';
            }
          } catch {
            // MapLibre tile index can momentarily mismatch during async GeoJSON setData reloads
          }
        });

        map.on('click', (e: any) => {
          if (disposed) return;
          const oe = e?.originalEvent;
          // Prioritize direct 3D vehicle click so opening a vehicle card always locks follow immediately
          if (oe && Number.isFinite(oe.clientX)) {
            const hitVeh = vehicleLayerRef.current?.pick3DVehicleAt(oe.clientX, oe.clientY);
            if (hitVeh) {
              handleVehicleClick(hitVeh);
              return;
            }
          }
          let stopHits: any[] = [];
          try {
            if (map.getLayer('stops-circle') && e?.point) {
              stopHits = map.raw.queryRenderedFeatures?.(e.point, { layers: ['stops-circle'] }) || [];
            }
          } catch {
            stopHits = [];
          }
          if (stopHits.length > 0) {
            const stopId = stopHits[0]?.properties?.id;
            const found = stateRef.current.stops.find((s) => s.id === stopId);
            if (found) {
              releaseFollowExplicit();
              callbacksRef.current.onSelectVehicle(null);
              callbacksRef.current.onSelectStop(found);
              map.easeTo({ center: [found.lon, found.lat], duration: 500 });
              return;
            }
          }
        });
      })
      .catch((err) => {
        console.error('[Carte3D] Échec création carte:', err);
        if (!disposed) setMapError(err?.message || 'Impossible d’initialiser la carte 3D.');
      });

    return () => {
      disposed = true;
      unsubscribe();
      vehicleLayerRef.current?.destroy();
      vehicleLayerRef.current = null;
      threeLayerRef.current = null;
      threeBuildingsRef.current = null;
      mapRef.current?.remove();
      mapRef.current = null;
      if (containerRef.current) containerRef.current.innerHTML = '';
    };
  }, []);

  // Free 360° orbit rotation: Ctrl/Alt + left-drag AND smooth Q/E / ArrowLeft/ArrowRight keys (zero React setState per frame)
  useEffect(() => {
    const host = containerRef.current;
    if (!host) return;

    let orbiting = false;
    let lastX = 0;
    let lastY = 0;
    const heldKeys = new Set<string>();
    let keyRafId: number | null = null;
    let lastKeyTs = 0;

    const isEditableTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 || !(e.ctrlKey || e.altKey)) return;
      const m = mapRef.current;
      if (!m) return;
      orbiting = true;
      lastX = e.clientX;
      lastY = e.clientY;
      try { m.raw?.stop?.(); } catch {}
      try { host.setPointerCapture(e.pointerId); } catch {}
      e.preventDefault();
      e.stopPropagation();
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!orbiting) return;
      const m = mapRef.current;
      if (!m) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      const nextBearing = ((m.getBearing() + dx * 0.45) % 360 + 360) % 360;
      const nextPitch = Math.max(0, Math.min(90, m.getPitch() - dy * 0.35));
      m.jumpTo({ bearing: nextBearing, pitch: nextPitch });
      lastBearingRef.current = Math.round(nextBearing);
      lastPitchRef.current = Math.round(nextPitch);
      pitchSyncCbRef.current?.(nextPitch);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!orbiting) return;
      orbiting = false;
      try { host.releasePointerCapture(e.pointerId); } catch {}
      threeBuildingsRef.current?.rebuildVisibleBuildings(false);
    };

    const stepKeys = (ts: number) => {
      keyRafId = null;
      const m = mapRef.current;
      if (!m || !stateRef.current.isActiveTab || heldKeys.size === 0) {
        lastKeyTs = 0;
        return;
      }
      const dtSec = lastKeyTs > 0 ? Math.min(0.05, (ts - lastKeyTs) / 1000) : 0.016;
      lastKeyTs = ts;
      let dir = 0;
      if (heldKeys.has('q') || heldKeys.has('arrowleft')) dir -= 1;
      if (heldKeys.has('e') || heldKeys.has('arrowright')) dir += 1;
      if (dir !== 0) {
        const nextBearing = ((m.getBearing() + dir * 72 * dtSec) % 360 + 360) % 360;
        m.jumpTo({ bearing: nextBearing });
        lastBearingRef.current = Math.round(nextBearing);
      }
      keyRafId = requestAnimationFrame(stepKeys);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!stateRef.current.isActiveTab || isEditableTarget(e.target)) return;
      if (e.metaKey) return;
      const k = e.key.toLowerCase();
      if (k !== 'q' && k !== 'e' && k !== 'arrowleft' && k !== 'arrowright') return;
      heldKeys.add(k);
      if (keyRafId == null) {
        lastKeyTs = 0;
        keyRafId = requestAnimationFrame(stepKeys);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      heldKeys.delete(k);
      if (heldKeys.size === 0 && keyRafId != null) {
        cancelAnimationFrame(keyRafId);
        keyRafId = null;
        lastKeyTs = 0;
        threeBuildingsRef.current?.rebuildVisibleBuildings(false);
      }
    };

    const onWindowBlur = () => {
      orbiting = false;
      heldKeys.clear();
      if (keyRafId != null) {
        cancelAnimationFrame(keyRafId);
        keyRafId = null;
        lastKeyTs = 0;
      }
    };

    host.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);

    return () => {
      onWindowBlur();
      host.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, []);

  // Resize & restore rendering smoothly when switching back to Map tab without destroying WebGL
  useEffect(() => {
    if (isActiveTab && mapRef.current) {
      requestAnimationFrame(() => {
        mapRef.current?.resize();
        syncAllLayers();
      });
    }
    vehicleLayerRef.current?.setVisible(
      showVehicles && mapReady && isActiveTab && !traceOnlyMode && !activeItinerary
    );
  }, [isActiveTab, showVehicles, mapReady, traceOnlyMode, activeItinerary, syncAllLayers]);

  // Day / Night style switch
  useEffect(() => {
    mapRef.current?.setStyleMode(darkMode);
    threeLayerRef.current?.setDarkMode(darkMode);
    threeBuildingsRef.current?.setDarkMode(darkMode);
  }, [darkMode]);

  // Auto-lock follow when a vehicle is selected (including from another tab/list), unlock on deselect
  useEffect(() => {
    if (!selectedVehicle) {
      followLockedRef.current = false;
      lastFollowedVehIdRef.current = null;
      setFollowingVehicle(false);
      vehicleLayerRef.current?.setFollowVehicleId(null);
      return;
    }
    if (lastFollowedVehIdRef.current !== selectedVehicle.id) {
      lastFollowedVehIdRef.current = selectedVehicle.id;
      followLockedRef.current = true;
      setFollowingVehicle(true);
      vehicleLayerRef.current?.setFollowVehicleId(selectedVehicle.id);
      mapRef.current?.flyTo({
        center: [selectedVehicle.longitude, selectedVehicle.latitude],
        zoom: Math.max(16.6, mapRef.current?.getZoom?.() ?? 16.6),
        bearing: stateRef.current.is2D ? 0 : Math.round((selectedVehicle.bearing || 0) / 5) * 5,
        pitch: stateRef.current.is2D ? 0 : 55,
        duration: 650,
        essential: true,
      });
    }
  }, [selectedVehicle]);

  // If modeFilter changes to exclude the currently selected vehicle, clear it cleanly
  useEffect(() => {
    if (modeFilter !== 'all' && selectedVehicle && !itemMatchesModeFilter(selectedVehicle, modeFilter, cityId)) {
      followLockedRef.current = false;
      lastFollowedVehIdRef.current = null;
      setFollowingVehicle(false);
      vehicleLayerRef.current?.setFollowVehicleId(null);
      onSelectVehicle(null);
    }
  }, [modeFilter, selectedVehicle, cityId, onSelectVehicle]);

  // Recenter instantly & reset shape state when switching city (prevents blank blue Cholet tile stall)
  useEffect(() => {
    if (prevCityRef.current === cityId) return;
    prevCityRef.current = cityId;
    activeShapeRef.current = null;
    activeShapesMapRef.current.clear();
    activeCityShapesRef.current = null;
    activeCommunesRef.current = null;
    shapeIndexRef.current = null;
    followLockedRef.current = false;
    lastFollowedVehIdRef.current = null;
    setFollowingVehicle(false);
    setSelectedCommune(null);
    setAvailableCommunes([]);
    vehicleLayerRef.current?.setFollowVehicleId(null);
    vehicleLayerRef.current?.clearAll();
    vehicleLayerRef.current?.setShapeIndex(null, []);
    threeLayerRef.current?.setCityTrees([]);
    threeLayerRef.current?.setOrigin(selectedCity.center);
    threeBuildingsRef.current?.setOrigin(selectedCity.center);
    threeBuildingsRef.current?.setCityContext(null, [], cityId, []);
    if (mapRef.current) {
      if (mapRef.current.isStyleLoaded()) {
        setCommunesGeoJsonData(mapRef.current, null);
        setSelectedCommuneMask(mapRef.current, null, null);
        setFullNetworkShapesData(mapRef.current, null, [], stateRef.current.modeFilter, cityId);
        setRouteTraceData(mapRef.current, null, '#008E8C');
        setItineraryData(mapRef.current, null);
      }
      const targetZoom = selectedCity.defaultZoom ?? (stateRef.current.is2D ? 15.2 : 15.6);
      mapRef.current.jumpTo({
        center: selectedCity.center,
        zoom: targetZoom,
        pitch: stateRef.current.is2D || selectedCity.defaultZoom ? 0 : 55,
        bearing: 0,
      });
      requestAnimationFrame(() => {
        mapRef.current?.resize();
        syncAllLayers();
      });
    }
  }, [cityId, selectedCity, syncAllLayers]);

  // Build searchable commune list from loaded GeoJSON + stop counts
  const computeAvailableCommunes = useCallback(
    (geo: { polygons: any; labels: any } | null, cityStops: StopItem[]) => {
      if (!geo?.polygons?.features) return [];
      const counts = new Map<string, number>();
      for (const s of cityStops) {
        if (!s.commune) continue;
        const key = s.commune.toLowerCase();
        counts.set(key, (counts.get(key) || 0) + 1);
      }
      const seen = new Set<string>();
      const list: { name: string; stopCount: number }[] = [];
      for (const f of geo.polygons.features) {
        const nom = String(f?.properties?.nom || f?.properties?.name || '').trim();
        if (!nom) continue;
        const key = nom.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        const stopCount =
          counts.get(key) ||
          Number(f?.properties?.stopCount || f?.properties?.stops || 0);
        list.push({ name: nom, stopCount });
      }
      list.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
      return list;
    },
    []
  );

  // Load served communes GeoJSON boundaries once per city
  useEffect(() => {
    const cached = communesCacheRef.current.get(cityId);
    if (cached) {
      activeCommunesRef.current = cached;
      setAvailableCommunes(computeAvailableCommunes(cached, stops));
      syncAllLayers();
      return;
    }
    const controller = new AbortController();
    fetch(`/api/gtfs/communes?city=${encodeURIComponent(cityId)}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((geo) => {
        if (!geo) return;
        communesCacheRef.current.set(cityId, geo);
        activeCommunesRef.current = geo;
        setAvailableCommunes(computeAvailableCommunes(geo, stateRef.current.stops));
        syncAllLayers();
      })
      .catch(() => {});
    return () => controller.abort();
  }, [cityId, stops, computeAvailableCommunes, syncAllLayers]);

  const handleSelectCommune = useCallback(
    (nextCommune: string | null) => {
      setSelectedCommune(nextCommune);
      onChangePreferredCommune?.(nextCommune);
      setFollowingVehicle(false);
      vehicleLayerRef.current?.setFollowVehicleId(null);
      if (nextCommune) {
        onExitTraceOnly?.();
        setShowCommunes(true);
        if (mapRef.current && activeCommunesRef.current) {
          setSelectedCommuneMask(mapRef.current, activeCommunesRef.current, nextCommune);
          fitCommuneBounds(mapRef.current, activeCommunesRef.current, nextCommune);
        }
      } else if (mapRef.current) {
        setSelectedCommuneMask(mapRef.current, activeCommunesRef.current, null);
        mapRef.current.flyTo({
          center: stateRef.current.selectedCity.center,
          zoom: stateRef.current.selectedCity.defaultZoom ?? (stateRef.current.is2D ? 13.8 : 14.5),
          pitch: stateRef.current.is2D || stateRef.current.selectedCity.defaultZoom ? 0 : 52,
          bearing: 0,
          duration: 720,
        });
      }
      requestAnimationFrame(() => {
        syncAllLayers();
        vehicleLayerRef.current?.setFilter(vehicleFilter, vehiclesRef.current);
      });
    },
    [onExitTraceOnly, onChangePreferredCommune, syncAllLayers, vehicleFilter, vehiclesRef]
  );

  const communeRoutes = useMemo(() => {
    if (!selectedCommune) return [] as RouteItem[];
    const target = selectedCommune.trim().toLowerCase();
    const seenIds = new Set<string>();
    const routeById = new Map<string, RouteItem>();
    const routeByShort = new Map<string, RouteItem>();
    for (const r of routes) {
      routeById.set(r.id, r);
      routeById.set(r.id.replace(/^0+/, ''), r);
      if (r.shortName) routeByShort.set(r.shortName.toLowerCase(), r);
    }

    const found: RouteItem[] = [];
    for (const s of stops) {
      const matchesCommune = s.commune
        ? s.commune.trim().toLowerCase() === target
        : isPointInCommune(s.lon, s.lat, activeCommunesRef.current, selectedCommune);
      if (!matchesCommune) continue;

      for (const sr of s.routes || []) {
        const matched =
          routeById.get(sr.id) ||
          routeById.get(sr.id.replace(/^0+/, '')) ||
          (sr.shortName ? routeByShort.get(sr.shortName.toLowerCase()) : undefined);
        const item: RouteItem = matched || {
          id: sr.id,
          shortName: sr.shortName,
          longName: sr.shortName,
          type: sr.type,
          color: sr.color || '#0D9488',
          textColor: '#FFFFFF',
          category: sr.type === 0 ? 'tram' : 'proximite',
        };
        const dedupKey = (item.shortName || item.id).trim().toLowerCase();
        if (!dedupKey || seenIds.has(dedupKey)) continue;
        seenIds.add(dedupKey);
        found.push(item);
      }
    }

    return found.sort((a, b) => {
      const aRail = a.type === 0 || a.type === 1 ? 0 : 1;
      const bRail = b.type === 0 || b.type === 1 ? 0 : 1;
      if (aRail !== bRail) return aRail - bRail;
      return (a.shortName || '').localeCompare(b.shortName || '', 'fr', { numeric: true, sensitivity: 'base' });
    });
  }, [selectedCommune, stops, routes]);

  // Load full network GeoJSON & ShapeIndex once per city when routes are ready
  useEffect(() => {
    if (routes.length === 0) return;
    const cached = allShapesCacheRef.current.get(cityId);
    if (cached) {
      activeCityShapesRef.current = cached;
      const idx = new ShapeIndex(cached, routes);
      shapeIndexRef.current = idx;
      vehicleLayerRef.current?.setNetworkId(cityId);
      vehicleLayerRef.current?.setStops(stops);
      vehicleLayerRef.current?.setShapeIndex(idx, vehiclesRef.current);
      threeBuildingsRef.current?.setCityContext(cached, routes, cityId, stops);
      threeLayerRef.current?.setCityTrees(
        buildDeterministicCorridorTrees(
          cached,
          (lon, lat) => threeBuildingsRef.current?.isLonLatClear(lon, lat, -0.8) ?? true
        )
      );
      syncAllLayers();
      return;
    }

    const controller = new AbortController();
    fetch(`/api/gtfs/shapes/all?city=${encodeURIComponent(cityId)}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: CityShapesPayload | null) => {
        if (!payload) return;
        allShapesCacheRef.current.set(cityId, payload);
        activeCityShapesRef.current = payload;
        const idx = new ShapeIndex(payload, routes);
        shapeIndexRef.current = idx;
        vehicleLayerRef.current?.setNetworkId(cityId);
        vehicleLayerRef.current?.setStops(stateRef.current.stops);
        vehicleLayerRef.current?.setShapeIndex(idx, vehiclesRef.current);
        threeBuildingsRef.current?.setCityContext(payload, stateRef.current.routes, cityId, stateRef.current.stops);
        threeLayerRef.current?.setCityTrees(
          buildDeterministicCorridorTrees(
            payload,
            (lon, lat) => threeBuildingsRef.current?.isLonLatClear(lon, lat, -0.8) ?? true
          )
        );
        syncAllLayers();
      })
      .catch(() => {});

    return () => controller.abort();
  }, [cityId, routes, stops, syncAllLayers, vehiclesRef]);

  // Selected lines highlight & camera fit when viewing parallel traces
  useEffect(() => {
    if (selectedLineIds.length === 0) {
      activeShapeRef.current = null;
      activeShapesMapRef.current.clear();
      syncAllLayers();
      vehicleLayerRef.current?.setFilter(vehicleFilter, vehiclesRef.current);
      return;
    }

    vehicleLayerRef.current?.setFilter(vehicleFilter, vehiclesRef.current);
    const cityShapes = allShapesCacheRef.current.get(cityId);
    const nextMap = new Map<string, Record<string, [number, number][]>>();
    const missingIds: string[] = [];

    for (const rid of selectedLineIds) {
      const matchedRoute = routes.find((r) => r.id === rid || r.shortName === rid);
      const shapeCandidateKeys = [
        rid,
        matchedRoute?.id,
        matchedRoute?.shortName,
        rid.replace(/^0+/, ''),
        matchedRoute?.id?.replace(/^0+/, ''),
      ].filter((k): k is string => Boolean(k));
      const cachedShape =
        activeShapesMapRef.current.get(rid) ||
        (cityShapes
          ? shapeCandidateKeys.map((k) => cityShapes[k]).find((s) => Boolean(s && Object.keys(s).length > 0))
          : undefined);
      if (cachedShape) {
        nextMap.set(rid, cachedShape);
      } else {
        missingIds.push(rid);
      }
    }

    activeShapesMapRef.current = nextMap;
    const firstShape = nextMap.get(selectedLineIds[0]) || null;
    activeShapeRef.current = firstShape;
    syncAllLayers();

    if (missingIds.length === 0) {
      if (
        selectedLineIds.length === 1 &&
        firstShape &&
        mapRef.current &&
        !stateRef.current.followingVehicle &&
        !selectedVehicle
      ) {
        const matchedRoute = routes.find((r) => r.id === selectedLineIds[0] || r.shortName === selectedLineIds[0]);
        const routeStops = matchedRoute
          ? stops.filter((s) => s.routes.some((r) => r.id === matchedRoute.id || r.shortName === matchedRoute.shortName))
          : [];
        fitRouteTraceBounds(mapRef.current, firstShape, routeStops);
      }
      return;
    }

    const controller = new AbortController();
    Promise.all(
      missingIds.map(async (rid) => {
        const matchedRoute = routes.find((r) => r.id === rid || r.shortName === rid);
        try {
          const res = await fetch(
            `/api/gtfs/shapes/${encodeURIComponent(matchedRoute?.id || rid)}?city=${encodeURIComponent(cityId)}`,
            { signal: controller.signal }
          );
          if (!res.ok) return null;
          const data = await res.json();
          return data ? { rid, data, matchedRoute } : null;
        } catch {
          return null;
        }
      })
    ).then((loaded) => {
      let changed = false;
      for (const item of loaded) {
        if (!item) continue;
        activeShapesMapRef.current.set(item.rid, item.data);
        changed = true;
      }
      if (!changed) return;
      activeShapeRef.current = activeShapesMapRef.current.get(selectedLineIds[0]) || null;
      syncAllLayers();
      if (
        selectedLineIds.length === 1 &&
        activeShapeRef.current &&
        mapRef.current &&
        !stateRef.current.followingVehicle &&
        !selectedVehicle
      ) {
        const firstLoaded = loaded.find((x) => x && x.rid === selectedLineIds[0]);
        const routeStops = firstLoaded?.matchedRoute
          ? stops.filter((s) =>
              s.routes.some(
                (r) => r.id === firstLoaded.matchedRoute!.id || r.shortName === firstLoaded.matchedRoute!.shortName
              )
            )
          : [];
        fitRouteTraceBounds(mapRef.current, activeShapeRef.current, routeStops);
      }
    });

    return () => controller.abort();
  }, [cityId, routes, stops, selectedLineIds, selectedVehicle, syncAllLayers, vehicleFilter, vehiclesRef]);

  // Execute imperative camera commands triggered by the Mouv assistant
  useEffect(() => {
    if (!cameraCommand || !mapRef.current) return;
    const m = mapRef.current;
    try { m.raw?.stop?.(); } catch {}
    const opts: { pitch?: number; bearing?: number; duration: number } = { duration: 480 };
    if (typeof cameraCommand.pitch === 'number' && Number.isFinite(cameraCommand.pitch)) {
      const clampedPitch = Math.max(0, Math.min(85, Math.round(cameraCommand.pitch)));
      opts.pitch = clampedPitch;
      lastPitchRef.current = clampedPitch;
      pitchSyncCbRef.current?.(clampedPitch);
      const shouldBe2D = clampedPitch < 4;
      setIs2D(shouldBe2D);
      vehicleLayerRef.current?.set2DMode(shouldBe2D);
      threeBuildingsRef.current?.setVisible(!shouldBe2D);
      if (!shouldBe2D) threeBuildingsRef.current?.rebuildVisibleBuildings(true);
      onChangeMapPrefs?.({ is2D: shouldBe2D, pitch: clampedPitch });
    }
    if (typeof cameraCommand.bearing === 'number' && Number.isFinite(cameraCommand.bearing)) {
      const normBearing = ((Math.round(cameraCommand.bearing) % 360) + 360) % 360;
      opts.bearing = normBearing;
      lastBearingRef.current = normBearing;
      bearingSyncCbRef.current?.(normBearing);
      setMapBearing(normBearing);
    }
    m.easeTo(opts);
  }, [cameraCommand, onChangeMapPrefs]);

  useEffect(() => {
    vehicleLayerRef.current?.setStops(stops);
    syncAllLayers();
    vehicleLayerRef.current?.setSelectedVehicleId(selectedVehicle?.id || null);
    vehicleLayerRef.current?.setFilter(vehicleFilter, vehiclesRef.current);
    vehicleLayerRef.current?.setVisible(showVehicles && mapReady && isActiveTab && !traceOnlyMode && !activeItinerary);
  }, [stops, routes, selectedStop, activeItinerary, traceOnlyMode, showVehicles, showStops, showRouteTrace, showCommunes, showPois, selectedCommune, modeFilter, mapReady, isActiveTab, is2D, selectedVehicle, syncAllLayers, vehicleFilter, vehiclesRef]);

  useEffect(() => {
    if (selectedStop && mapRef.current) {
      mapRef.current.easeTo({
        center: [selectedStop.lon, selectedStop.lat],
        zoom: Math.max(16.2, mapRef.current.getZoom()),
        duration: 600,
      });
    }
  }, [selectedStop]);

  const handleToggle2D = () => {
    const next = !is2D;
    const nextPitch = next ? 0 : 56;
    setIs2D(next);
    lastPitchRef.current = nextPitch;
    pitchSyncCbRef.current?.(nextPitch);
    mapRef.current?.set2DMode(next, 600);
    vehicleLayerRef.current?.set2DMode(next);
    threeBuildingsRef.current?.setVisible(!next);
    if (!next) threeBuildingsRef.current?.rebuildVisibleBuildings(true);
    onChangeMapPrefs?.({ is2D: next, pitch: nextPitch });
  };

  const handleReleaseFollow = useCallback(() => {
    followLockedRef.current = false;
    lastFollowedVehIdRef.current = null;
    setFollowingVehicle(false);
    vehicleLayerRef.current?.setFollowVehicleId(null);
  }, []);

  const handleToggleFollowVehicle = () => {
    if (!selectedVehicle) return;
    const next = !followLockedRef.current;
    followLockedRef.current = next;
    lastFollowedVehIdRef.current = next ? selectedVehicle.id : null;
    setFollowingVehicle(next);
    vehicleLayerRef.current?.setFollowVehicleId(next ? selectedVehicle.id : null);
  };

  const loadRadarResults = useCallback(
    async (lon: number, lat: number, usedFallback: boolean) => {
      setRadarUsedFallback(usedFallback);
      const nearest = findNearestStops(stops, lon, lat, 4);
      const enriched: RadarStopResult[] = await Promise.all(
        nearest.map(async ({ stop, distanceM }) => {
          const walkMin = Math.max(1, Math.round(distanceM / 75));
          try {
            const res = await fetch(
              `/api/gtfs/stop-departures/${encodeURIComponent(stop.id)}?city=${encodeURIComponent(cityId)}`
            );
            if (!res.ok) throw new Error('no departures');
            const data = await res.json();
            const deps = Array.isArray(data?.departures) ? data.departures : Array.isArray(data) ? data : [];
            const first = deps[0];
            if (first) {
              const rMeta = routes.find(
                (r) => r.id === first.routeId || r.shortName === first.routeShortName
              );
              return {
                stop,
                distanceM,
                walkMin,
                nextDeparture: {
                  routeShortName: String(first.routeShortName || rMeta?.shortName || '?'),
                  color: String(first.color || rMeta?.color || '#0EA5E9'),
                  textColor: String(first.textColor || rMeta?.textColor || '#FFFFFF'),
                  headsign: String(first.headsign || first.destination || stop.name),
                  inMinutes: Math.max(0, Math.round(Number(first.inMinutes ?? first.minutes ?? 0))),
                  isRealtime: Boolean(first.isRealtime),
                },
              };
            }
          } catch {}
          return { stop, distanceM, walkMin, nextDeparture: null };
        })
      );
      setRadarResults(enriched);
      setRadarLoading(false);
    },
    [stops, routes, cityId]
  );

  const handleOpenRadar = useCallback(() => {
    setRadarOpen(true);
    setRadarLoading(true);
    if (userLocationRef.current) {
      void loadRadarResults(userLocationRef.current[0], userLocationRef.current[1], false);
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const coords: [number, number] = [pos.coords.longitude, pos.coords.latitude];
          userLocationRef.current = coords;
          void loadRadarResults(coords[0], coords[1], false);
        },
        () => {
          void loadRadarResults(selectedCity.center[0], selectedCity.center[1], true);
        },
        { enableHighAccuracy: false, timeout: 4500, maximumAge: 60000 }
      );
    } else {
      void loadRadarResults(selectedCity.center[0], selectedCity.center[1], true);
    }
  }, [loadRadarResults, selectedCity.center]);

  const handleLocateMe = () => {
    locateUserOnce(
      mapRef.current,
      selectedCity.center,
      selectedCity.name,
      is2D,
      () => setLocating(true),
      (coords) => {
        setLocating(false);
        userLocationRef.current = coords;
        const nearest = findNearestStop(stops, coords[0], coords[1]);
        if (nearest) {
          onSelectVehicle(null);
          onSelectStop(nearest);
        }
      },
      (msg) => {
        setLocating(false);
        if (!geoToastShownRef.current) {
          geoToastShownRef.current = true;
          setGeoNotice(msg);
          window.setTimeout(() => setGeoNotice(null), 4000);
        }
      }
    );
  };

  const handleSelectAddressCoordinates = (lon: number, lat: number) => {
    setFollowingVehicle(false);
    vehicleLayerRef.current?.setFollowVehicleId(null);
    mapRef.current?.flyTo({
      center: [lon, lat],
      zoom: 16.4,
      pitch: is2D ? 0 : lastPitchRef.current || 56,
      duration: 750,
    });
    const nearest = findNearestStop(stops, lon, lat);
    if (nearest) {
      onSelectVehicle(null);
      onSelectStop(nearest);
    }
  };

  return (
    <div className="absolute inset-0 w-full h-full overflow-hidden bg-slate-100 dark:bg-[#090E1A]">
      <CarteSearchBar
        selectedCity={selectedCity}
        onOpenCitySelector={() => setCityOpen(true)}
        vehicleCount={filteredVehicleCount}
        alertsCount={alerts.length}
        onOpenAlerts={onOpenAlerts}
        darkMode={darkMode}
        onToggleDarkMode={onToggleDarkMode}
        user={user}
        onOpenAuth={onOpenAuth}
        onOpenSettings={onOpenSettings}
        modeFilter={modeFilter}
        onChangeModeFilter={handleSetModeFilter}
        expressFavorites={expressFavorites}
        routes={routes}
        stops={stops}
        selectedLineIds={selectedLineIds}
        onToggleLineId={(rid) => {
          onToggleLineId(rid);
        }}
        onClearLineIds={() => {
          onExitTraceOnly?.();
          onClearLineIds();
        }}
        onSelectStop={(s) => {
          onExitTraceOnly?.();
          handleReleaseFollow();
          onSelectVehicle(null);
          onSelectStop(s);
        }}
        onSelectCoordinates={handleSelectAddressCoordinates}
        activeItinerary={activeItinerary}
        onClearItinerary={onClearItinerary}
        traceOnlyMode={traceOnlyMode}
        availableCommunes={availableCommunes}
        selectedCommune={selectedCommune}
        onSelectCommune={handleSelectCommune}
        communeRoutes={communeRoutes}
        followingVehicle={followingVehicle}
        onReleaseFollow={handleReleaseFollow}
      />

      {mapError && (
        <div role="alert" className="absolute top-20 left-3 right-3 z-40 px-4 py-2.5 rounded-2xl bg-red-600/95 text-white text-xs font-bold shadow-lg backdrop-blur-md">
          Erreur carte : {mapError}
        </div>
      )}

      {cityLoadError && !mapError && (
        <div role="alert" className="absolute top-20 left-3 right-14 z-30 px-4 py-2.5 rounded-2xl bg-rose-600/95 text-white text-xs font-semibold shadow-lg flex items-center justify-between gap-3 backdrop-blur-md">
          <span>{cityLoadError}</span>
          <button
            type="button"
            onClick={onRetryCityLoad}
            className="px-2.5 py-1 rounded-lg bg-white/20 hover:bg-white/30 text-white font-bold shrink-0 cursor-pointer"
          >
            Réessayer
          </button>
        </div>
      )}

      {isTheoretical && !cityLoadError && !mapError && (
        <div role="status" className="absolute top-20 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full bg-amber-500/90 text-white text-[11px] font-semibold shadow-sm pointer-events-none whitespace-nowrap">
          Horaires théoriques · {selectedCity.networkName}
        </div>
      )}

      {realtimeUnavailable && !isTheoretical && !cityLoadError && !mapError && (
        <div role="status" className="absolute top-20 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full bg-amber-500/90 text-white text-[11px] font-semibold shadow-sm pointer-events-none whitespace-nowrap">
          Données temps réel indisponibles
        </div>
      )}

      {geoNotice && (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full bg-slate-900/90 text-white text-[11px] font-medium shadow-md pointer-events-none">
          {geoNotice}
        </div>
      )}

      {/* Notification toasts (5 min arrival / drop-off / critical alert) */}
      {toasts.length > 0 && (
        <div className="absolute top-28 left-1/2 -translate-x-1/2 z-30 flex flex-col gap-2 w-[90%] max-w-sm pointer-events-none">
          {toasts.map((t) => (
            <div
              key={t.id}
              className="pointer-events-auto flex items-start gap-2.5 px-3.5 py-2.5 rounded-2xl bg-slate-900/95 text-white border border-cyan-400/35 shadow-2xl text-xs backdrop-blur-xl"
            >
              <Bell className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="font-bold">{t.title}</p>
                <p className="text-slate-300 text-[11px]">{t.body}</p>
              </div>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                className="text-slate-400 hover:text-white cursor-pointer"
                aria-label="Fermer la notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div ref={containerRef} className="mouv49-map-canvas" />
      {darkMode && !is2D && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-28 z-[4] bg-gradient-to-b from-[#06102E]/70 via-[#0E245E]/22 to-transparent"
        />
      )}
      <div ref={overlayRef} className="pointer-events-none absolute inset-0 overflow-hidden z-[5]" />

      <Controles
        is2D={is2D}
        onToggle2D={handleToggle2D}
        mapBearing={mapBearing}
        onZoomSliderChange={handleZoomSliderChange}
        registerZoomSync={registerZoomSync}
        initialZoom={16.2}
        onPitchSliderChange={handlePitchSliderChange}
        onSelectPitchPreset={handleSelectPitchPreset}
        registerPitchSync={registerPitchSync}
        initialPitch={is2D ? 0 : initialPitch}
        onBearingChange={handleBearingChange}
        onResetNorth={handleResetNorth}
        registerBearingSync={registerBearingSync}
        onRecenterCompass={() => {
          handleReleaseFollow();
          const targetPitch = is2D ? 0 : 56;
          pitchSyncCbRef.current?.(targetPitch);
          bearingSyncCbRef.current?.(0);
          mapRef.current?.flyTo({
            center: selectedCity.center,
            zoom: 16.2,
            pitch: targetPitch,
            bearing: 0,
            duration: 650,
          });
        }}
        onLocateMe={handleLocateMe}
        onOpenRadar={handleOpenRadar}
        locating={locating}
        hasSelectedVehicle={Boolean(selectedVehicle)}
        followingVehicle={followingVehicle}
        onToggleFollowVehicle={handleToggleFollowVehicle}
        showVehicles={showVehicles}
        onToggleVehicles={() => {
          const next = !showVehicles;
          setShowVehicles(next);
          vehicleLayerRef.current?.setVisible(next && mapReady);
        }}
        showStops={showStops}
        onToggleStops={() => setShowStops((v) => !v)}
        showRouteTrace={showRouteTrace}
        onToggleRouteTrace={() => setShowRouteTrace((v) => !v)}
        showCommunes={showCommunes}
        onToggleCommunes={() => setShowCommunes((v) => !v)}
        showPois={showPois}
        onTogglePois={() => setShowPois((v) => !v)}
        onOpenAssistant={onOpenAssistant}
        darkMode={darkMode}
        themeMode={themeMode}
        onSelectThemeMode={onSelectThemeMode}
        serviceDayMode={serviceDayMode}
        onSelectServiceDayMode={(mode) => {
          setServiceDayMode(mode);
          vehicleLayerRef.current?.setServiceDayMode(mode);
        }}
        fleetBodyStats={fleetBodyStats}
      />

      {/* Radar « Prochain passage » glassmorphic sheet */}
      {radarOpen && (
        <div
          className="fixed inset-0 z-[1050] flex items-end justify-center bg-slate-950/45 backdrop-blur-[2px] p-3 pb-24 sm:pb-6"
          onClick={() => setRadarOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-slate-950/88 backdrop-blur-2xl border border-white/14 shadow-[0_20px_50px_rgba(2,6,23,0.75)] text-slate-100 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#0EA5E9] to-[#22D3EE] text-slate-950 flex items-center justify-center">
                  <Radar className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white leading-tight">Radar · Prochain passage</h3>
                  <p className="text-[11px] text-slate-400">
                    {radarUsedFallback
                      ? `Autour du centre · ${selectedCity.name}`
                      : 'Arrêts les plus proches de votre position'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRadarOpen(false)}
                aria-label="Fermer le Radar"
                className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 space-y-2 max-h-[55vh] overflow-y-auto">
              {radarLoading ? (
                <div className="py-8 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
                  <Navigation className="w-5 h-5 text-cyan-400 animate-pulse" />
                  <span>Recherche des arrêts les plus proches...</span>
                </div>
              ) : radarResults.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  Aucun arrêt disponible à proximité pour le moment.
                </div>
              ) : (
                radarResults.map((item) => (
                  <button
                    key={item.stop.id}
                    type="button"
                    onClick={() => {
                      setRadarOpen(false);
                      onExitTraceOnly?.();
                      handleReleaseFollow();
                      onSelectVehicle(null);
                      onSelectStop(item.stop);
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-2xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 flex items-center gap-3 transition-colors cursor-pointer"
                  >
                    <div className="w-8 h-8 rounded-xl bg-cyan-500/15 text-cyan-300 flex items-center justify-center shrink-0">
                      <MapPin className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-extrabold text-white truncate">{item.stop.name}</p>
                      <div className="flex items-center gap-2 text-[10px] text-slate-400 mt-0.5 tabular-nums">
                        <span>{item.distanceM} m</span>
                        <span>·</span>
                        <span>~{item.walkMin} min à pied</span>
                      </div>
                      {item.nextDeparture && (
                        <p className="text-[10px] text-slate-300 truncate mt-1">
                          Dir. {item.nextDeparture.headsign}
                        </p>
                      )}
                    </div>
                    {item.nextDeparture ? (
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span
                          className="px-1.5 py-0.5 rounded-md text-[10px] font-black leading-none"
                          style={{
                            backgroundColor: item.nextDeparture.color,
                            color: item.nextDeparture.textColor,
                          }}
                        >
                          {item.nextDeparture.routeShortName}
                        </span>
                        <span className="flex items-center gap-1 text-[11px] font-black text-cyan-300 tabular-nums">
                          <Clock className="w-3 h-3" />
                          {item.nextDeparture.inMinutes <= 0
                            ? 'Imminent'
                            : `${item.nextDeparture.inMinutes} min`}
                        </span>
                      </div>
                    ) : (
                      <span className="text-[10px] text-slate-500 shrink-0">Voir horaires</span>
                    )}
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <FicheArret
        cityId={cityId}
        stop={selectedStop}
        vehicle={selectedVehicle}
        routes={routes}
        stops={stops}
        followingVehicle={followingVehicle}
        onToggleFollowVehicle={handleToggleFollowVehicle}
        hasArrivalWatch={Boolean(selectedStop && arrivalWatch?.stopId === selectedStop.id)}
        onWatchArrival={toggleArrivalWatch}
        hasDropoffWatch={Boolean(dropoffWatch)}
        onWatchDropoff={toggleDropoffWatch}
        isStopFavorite={Boolean(selectedStop && favoriteStopIds?.includes(selectedStop.id))}
        onToggleStopFavorite={onToggleStopFavorite}
        onClose={() => {
          onSelectStop(null);
          onSelectVehicle(null);
        }}
        onSelectRoute={(routeId) => {
          if (!stateRef.current.selectedLineIds.includes(routeId)) {
            onToggleLineId(routeId);
          }
        }}
      />

      <SelecteurVille
        open={cityOpen}
        selectedCityId={cityId}
        onSelectCity={(c) => {
          onSelectCity(c);
        }}
        onClose={() => setCityOpen(false)}
      />
    </div>
  );
};

export const Carte3D = React.memo(Carte3DInner);
