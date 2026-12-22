import { RouteItem } from '../../types';

export interface ShapeVertex {
  lon: number;
  lat: number;
  cumDistM: number;
}

export interface PreparedShape {
  key: string;
  routeId: string;
  directionId: string;
  pts: ShapeVertex[];
  totalDistM: number;
  minLon: number;
  maxLon: number;
  minLat: number;
  maxLat: number;
}

export interface ProjectionResult {
  shape: PreparedShape;
  distM: number;
  lon: number;
  lat: number;
  bearingDeg: number;
  perpErrorM: number;
  isOffRoute: boolean;
  isAberrant: boolean;
}

export type CityShapesPayload = Record<string, any>;

const EARTH_M_PER_DEG_LAT = 111320;
export const OFF_ROUTE_THRESHOLD_M = 40;
export const ABERRANT_GPS_THRESHOLD_M = 150;

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function segmentBearingDeg(lonA: number, latA: number, lonB: number, latB: number): number {
  const cosLat = Math.cos(((latA + latB) * 0.5 * Math.PI) / 180);
  const dx = (lonB - lonA) * cosLat;
  const dy = latB - latA;
  if (Math.abs(dx) < 1e-11 && Math.abs(dy) < 1e-11) return 0;
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
}

function angleDiffDeg(a: number, b: number): number {
  return Math.abs(((a - b + 540) % 360) - 180);
}

function prepareRawCoords(
  key: string,
  routeId: string,
  directionId: string,
  coords: [number, number][]
): PreparedShape | null {
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const pts: ShapeVertex[] = [];
  let cum = 0;
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;

  for (let i = 0; i < coords.length; i++) {
    let lat = coords[i][0];
    let lon = coords[i][1];
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    // Auto-guard swapped [lon, lat] inside France bounds
    if (Math.abs(lat) < 12 && Math.abs(lon) > 40) {
      [lat, lon] = [lon, lat];
    }
    if (pts.length > 0) {
      const prev = pts[pts.length - 1];
      const d = haversineMeters(prev.lat, prev.lon, lat, lon);
      if (d < 0.05) continue;
      cum += d;
    }
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    pts.push({ lon, lat, cumDistM: cum });
  }

  if (pts.length >= 2 && cum > 1) {
    return { key, routeId, directionId, pts, totalDistM: cum, minLon, maxLon, minLat, maxLat };
  }
  return null;
}

export class ShapeIndex {
  private byExactShapeId = new Map<string, PreparedShape>();
  private warnedMissingShape = new Set<string>();

  constructor(shapesPayload: CityShapesPayload, _routes: RouteItem[]) {
    const rawByShapeId = shapesPayload?.__byShapeId as Record<string, [number, number][]> | undefined;
    if (rawByShapeId && typeof rawByShapeId === 'object') {
      for (const [shapeId, coords] of Object.entries(rawByShapeId)) {
        const prepared = prepareRawCoords(`shape:${shapeId}`, '', shapeId, coords);
        if (prepared) {
          this.byExactShapeId.set(shapeId, prepared);
        }
      }
    }
  }

  public projectToTripShape(
    vehicleId: string,
    routeShortName: string,
    shapeId: string | undefined,
    lon: number,
    lat: number,
    gpsBearing?: number,
    hintDistM?: number
  ): ProjectionResult | null {
    if (!shapeId) {
      this.logMissingShapeOnce(vehicleId, routeShortName, 'aucun shape_id');
      return null;
    }
    const exactShape = this.byExactShapeId.get(shapeId);
    if (!exactShape) {
      this.logMissingShapeOnce(vehicleId, routeShortName, shapeId);
      return null;
    }
    return projectPointOntoPreparedShape(lon, lat, exactShape, hintDistM, gpsBearing);
  }

  private logMissingShapeOnce(vehicleId: string, routeShortName: string, shapeId: string) {
    const key = `${vehicleId}:${shapeId}`;
    if (!this.warnedMissingShape.has(key)) {
      this.warnedMissingShape.add(key);
      if (this.warnedMissingShape.size <= 25) {
        console.warn(
          `[ShapeTracker] Shape introuvable (${shapeId}) pour véhicule ${vehicleId} (ligne ${routeShortName}), masqué.`
        );
      }
    }
  }
}

export function projectPointOntoPreparedShape(
  lon: number,
  lat: number,
  shape: PreparedShape,
  hintDistM?: number,
  gpsBearing?: number
): ProjectionResult {
  const cosLat = Math.cos((lat * Math.PI) / 180);
  const mPerLon = EARTH_M_PER_DEG_LAT * cosLat;
  const px = lon * mPerLon;
  const py = lat * EARTH_M_PER_DEG_LAT;

  let minErrSq = Infinity;
  let bestDistM = 0;
  let bestLon = shape.pts[0].lon;
  let bestLat = shape.pts[0].lat;

  // Prefer local progression window along same trip/shape when available to avoid jumps on loops
  let localMinErrSq = Infinity;
  let localBestDistM = 0;
  let localBestLon = shape.pts[0].lon;
  let localBestLat = shape.pts[0].lat;
  const hasHint = hintDistM != null && Number.isFinite(hintDistM);
  const winMin = hasHint ? Math.max(0, hintDistM! - 60) : 0;
  const winMax = hasHint ? hintDistM! + 700 : 0;

  const pts = shape.pts;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const ax = a.lon * mPerLon;
    const ay = a.lat * EARTH_M_PER_DEG_LAT;
    const bx = b.lon * mPerLon;
    const by = b.lat * EARTH_M_PER_DEG_LAT;

    const abx = bx - ax;
    const aby = by - ay;
    const abLenSq = abx * abx + aby * aby;
    const t = abLenSq > 1e-6 ? Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / abLenSq)) : 0;

    const cx = ax + t * abx;
    const cy = ay + t * aby;
    const dx = px - cx;
    const dy = py - cy;
    const errSq = dx * dx + dy * dy;

    const segLen = b.cumDistM - a.cumDistM;
    const candDistM = a.cumDistM + t * segLen;
    const candLon = a.lon + t * (b.lon - a.lon);
    const candLat = a.lat + t * (b.lat - a.lat);

    if (errSq < minErrSq) {
      minErrSq = errSq;
      bestDistM = candDistM;
      bestLon = candLon;
      bestLat = candLat;
    }

    if (hasHint && candDistM >= winMin && candDistM <= winMax && errSq < localMinErrSq) {
      const segBear = segmentBearingDeg(a.lon, a.lat, b.lon, b.lat);
      const bearOk = !gpsBearing || gpsBearing <= 0 || angleDiffDeg(segBear, gpsBearing) <= 110;
      if (bearOk) {
        localMinErrSq = errSq;
        localBestDistM = candDistM;
        localBestLon = candLon;
        localBestLat = candLat;
      }
    }
  }

  if (hasHint && Math.sqrt(localMinErrSq) <= OFF_ROUTE_THRESHOLD_M) {
    minErrSq = localMinErrSq;
    bestDistM = localBestDistM;
    bestLon = localBestLon;
    bestLat = localBestLat;
  }

  const perpErrorM = Math.sqrt(minErrSq);
  const sampled = sampleShapeAtDistance(shape, bestDistM);

  return {
    shape,
    distM: bestDistM,
    lon: bestLon,
    lat: bestLat,
    bearingDeg: sampled.bearingDeg,
    perpErrorM,
    isOffRoute: perpErrorM > OFF_ROUTE_THRESHOLD_M,
    isAberrant: perpErrorM > ABERRANT_GPS_THRESHOLD_M,
  };
}

function samplePointAtDistance(shape: PreparedShape, distM: number): { lon: number; lat: number; segBearing: number } {
  const pts = shape.pts;
  if (pts.length === 0) return { lon: 0, lat: 0, segBearing: 0 };
  if (pts.length === 1) return { lon: pts[0].lon, lat: pts[0].lat, segBearing: 0 };

  const clamped = Math.max(0, Math.min(shape.totalDistM, distM));
  let lo = 0;
  let hi = pts.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (pts[mid].cumDistM <= clamped) lo = mid;
    else hi = mid - 1;
  }

  const a = pts[lo];
  const b = pts[lo + 1];
  const segLen = b.cumDistM - a.cumDistM;
  const t = segLen > 0.01 ? Math.max(0, Math.min(1, (clamped - a.cumDistM) / segLen)) : 0;

  return {
    lon: a.lon + t * (b.lon - a.lon),
    lat: a.lat + t * (b.lat - a.lat),
    segBearing: segmentBearingDeg(a.lon, a.lat, b.lon, b.lat),
  };
}

/**
 * Samples exact (lon, lat) at distance `distM` and computes smoothed tangent bearing
 * across a short 22m chord window so sharp polyline vertices turn naturally.
 */
export function sampleShapeAtDistance(
  shape: PreparedShape,
  distM: number
): { lon: number; lat: number; bearingDeg: number } {
  const pts = shape.pts;
  if (pts.length === 0) return { lon: 0, lat: 0, bearingDeg: 0 };
  if (pts.length === 1) return { lon: pts[0].lon, lat: pts[0].lat, bearingDeg: 0 };

  const center = samplePointAtDistance(shape, distM);
  const backDist = Math.max(0, distM - 6);
  const aheadDist = Math.min(shape.totalDistM, distM + 16);

  if (aheadDist - backDist < 2) {
    return { lon: center.lon, lat: center.lat, bearingDeg: center.segBearing };
  }

  const pBack = samplePointAtDistance(shape, backDist);
  const pAhead = samplePointAtDistance(shape, aheadDist);
  const bearingDeg = segmentBearingDeg(pBack.lon, pBack.lat, pAhead.lon, pAhead.lat);

  return {
    lon: center.lon,
    lat: center.lat,
    bearingDeg,
  };
}

export interface ArticulatedPose {
  lon: number;
  lat: number;
  bearingDeg: number;
}

export interface VehicleArticulation {
  front: ArticulatedPose;
  bellowsFront?: ArticulatedPose;
  center?: ArticulatedPose;
  bellowsRear?: ArticulatedPose;
  rear?: ArticulatedPose;
  maxFoldAngleDeg: number;
  clampedFold: boolean;
}

function signedAngleDeltaDeg(fromDeg: number, toDeg: number): number {
  return ((toDeg - fromDeg + 540) % 360) - 180;
}

function lerpBearingDeg(fromDeg: number, toDeg: number, t: number): number {
  return (fromDeg + signedAngleDeltaDeg(fromDeg, toDeg) * t + 360) % 360;
}

function offsetLonLat(lon: number, lat: number, bearingDeg: number, distM: number): { lon: number; lat: number } {
  const rad = (bearingDeg * Math.PI) / 180;
  const cosLat = Math.cos((lat * Math.PI) / 180);
  const dNorth = Math.cos(rad) * distM;
  const dEast = Math.sin(rad) * distM;
  return {
    lon: lon + dEast / (EARTH_M_PER_DEG_LAT * cosLat),
    lat: lat + dNorth / EARTH_M_PER_DEG_LAT,
  };
}

export const HARD_MAX_FOLD_DEG = 45;
export const ARTICULATED_BUS_MAX_FOLD_DEG = 38;
export const TRAM_MAX_FOLD_DEG = 35;

/**
 * Exact anchor dimensions matched to `threeVehicleGeometry.ts` (meters).
 * Guarantees zero visual gap and zero carriage overlap across curves & roundabouts.
 */
const ARTICULATED_BUS_GEOM = {
  frontLenM: 9.4,
  rearLenM: 6.8,
  bellowsGapM: 0.9,
} as const;

const TRAM_GEOM = {
  frontLenM: 11.2,
  centerLenM: 10.8,
  rearLenM: 11.2,
  bellowsGapM: 1.0,
} as const;

function midpointLonLat(
  a: { lon: number; lat: number },
  b: { lon: number; lat: number }
): { lon: number; lat: number } {
  return { lon: (a.lon + b.lon) * 0.5, lat: (a.lat + b.lat) * 0.5 };
}

/**
 * Unified curvilinear articulation solver for a trailing carriage linked to a leading carriage
 * through a shared `pivotCentral`. Used identically across ALL articulated buses (lines 1, 2, 3, 4,
 * articulated trips of line 7 Mon-Sat) and ALL multi-car trams (A, B, C...) — zero line-specific hacks.
 */
function solveTrailingCarriage(
  leadPose: ArticulatedPose,
  leadHalfLenM: number,
  pivotCentral: { lon: number; lat: number },
  trailTail: { lon: number; lat: number },
  trailLenM: number,
  bellowsGapM: number,
  maxFoldDeg: number
): {
  trailPose: ArticulatedPose;
  bellowsPose: ArticulatedPose;
  foldDeg: number;
  clamped: boolean;
} {
  const safeMaxFold = Math.min(HARD_MAX_FOLD_DEG, maxFoldDeg);
  const rawTrailBearing = segmentBearingDeg(trailTail.lon, trailTail.lat, pivotCentral.lon, pivotCentral.lat);
  const rawDelta = signedAngleDeltaDeg(leadPose.bearingDeg, rawTrailBearing);
  const clamped = Math.abs(rawDelta) > safeMaxFold;
  const clampedBearing = clamped
    ? (leadPose.bearingDeg + Math.sign(rawDelta) * safeMaxFold + 360) % 360
    : rawTrailBearing;
  const foldDeg = clamped ? safeMaxFold : Math.abs(rawDelta);

  // Rear face of leading carriage (coupled side)
  const leadRearAnchor = offsetLonLat(leadPose.lon, leadPose.lat, leadPose.bearingDeg, -leadHalfLenM);
  // Front face of trailing carriage sits cleanly behind pivot along clamped bearing
  const trailFrontAnchor = clamped
    ? offsetLonLat(leadRearAnchor.lon, leadRearAnchor.lat, clampedBearing, -bellowsGapM)
    : offsetLonLat(pivotCentral.lon, pivotCentral.lat, clampedBearing, -bellowsGapM * 0.5);
  const trailCenter = offsetLonLat(trailFrontAnchor.lon, trailFrontAnchor.lat, clampedBearing, -trailLenM * 0.5);

  // Bellows/accordion is ALWAYS centered strictly between rearAnchor(lead) and frontAnchor(trail)
  const bellowsCenter = midpointLonLat(leadRearAnchor, trailFrontAnchor);
  const bellowsBearing = lerpBearingDeg(leadPose.bearingDeg, clampedBearing, 0.5);

  return {
    trailPose: { lon: trailCenter.lon, lat: trailCenter.lat, bearingDeg: clampedBearing },
    bellowsPose: { lon: bellowsCenter.lon, lat: bellowsCenter.lat, bearingDeg: bellowsBearing },
    foldDeg,
    clamped,
  };
}

/**
 * Samples unified pivot-chained curvilinear (lon, lat, bearingDeg) poses along `shape`
 * for every carriage and flexible bellows segment of an articulated bus or multi-car tram.
 * Prevents T/X crossing on roundabouts, S-curves, and 180° hairpins with hard fold clamping.
 */
export function sampleVehicleArticulation(
  shape: PreparedShape | null,
  centerDistM: number,
  bodyType: 'tram' | 'bus_articulated' | 'bus_standard',
  fallbackLon: number,
  fallbackLat: number,
  fallbackBearingDeg: number
): VehicleArticulation {
  if (bodyType === 'bus_standard') {
    const pose = shape
      ? sampleShapeAtDistance(shape, centerDistM)
      : { lon: fallbackLon, lat: fallbackLat, bearingDeg: fallbackBearingDeg };
    return { front: pose, maxFoldAngleDeg: 0, clampedFold: false };
  }

  if (bodyType === 'bus_articulated') {
    const { frontLenM, rearLenM, bellowsGapM } = ARTICULATED_BUS_GEOM;
    const totalHalfM = (frontLenM + bellowsGapM + rearLenM) * 0.5;
    if (!shape) {
      const fPos = offsetLonLat(fallbackLon, fallbackLat, fallbackBearingDeg, totalHalfM - frontLenM * 0.5);
      const bPos = offsetLonLat(fallbackLon, fallbackLat, fallbackBearingDeg, totalHalfM - frontLenM - bellowsGapM * 0.5);
      const rPos = offsetLonLat(fallbackLon, fallbackLat, fallbackBearingDeg, -totalHalfM + rearLenM * 0.5);
      return {
        front: { lon: fPos.lon, lat: fPos.lat, bearingDeg: fallbackBearingDeg },
        bellowsRear: { lon: bPos.lon, lat: bPos.lat, bearingDeg: fallbackBearingDeg },
        rear: { lon: rPos.lon, lat: rPos.lat, bearingDeg: fallbackBearingDeg },
        maxFoldAngleDeg: 0,
        clampedFold: false,
      };
    }

    // s = front nose bumper on shape; pivotCentral = s - L_avant; rearTail = pivotCentral - L_arriere
    const sNose = centerDistM + totalHalfM;
    const sPivot = sNose - frontLenM - bellowsGapM * 0.5;
    const sTail = sPivot - bellowsGapM * 0.5 - rearLenM;

    const frontTip = samplePointAtDistance(shape, sNose);
    const pivotCentral = samplePointAtDistance(shape, sPivot);
    const rearTail = samplePointAtDistance(shape, sTail);

    const frontBearing =
      haversineMeters(pivotCentral.lat, pivotCentral.lon, frontTip.lat, frontTip.lon) > 0.25
        ? segmentBearingDeg(pivotCentral.lon, pivotCentral.lat, frontTip.lon, frontTip.lat)
        : sampleShapeAtDistance(shape, sNose - frontLenM * 0.5).bearingDeg;
    const frontCenter = offsetLonLat(frontTip.lon, frontTip.lat, frontBearing, -frontLenM * 0.5);
    const front: ArticulatedPose = { lon: frontCenter.lon, lat: frontCenter.lat, bearingDeg: frontBearing };

    const solved = solveTrailingCarriage(
      front,
      frontLenM * 0.5,
      pivotCentral,
      rearTail,
      rearLenM,
      bellowsGapM,
      ARTICULATED_BUS_MAX_FOLD_DEG
    );

    return {
      front,
      bellowsRear: solved.bellowsPose,
      rear: solved.trailPose,
      maxFoldAngleDeg: Math.round(solved.foldDeg * 10) / 10,
      clampedFold: solved.clamped,
    };
  }

  // Tram (3 cars + 2 bellows): chained strictly with the exact same unified anchor solver
  const { frontLenM, centerLenM, rearLenM, bellowsGapM } = TRAM_GEOM;
  const totalHalfM = (frontLenM + bellowsGapM + centerLenM + bellowsGapM + rearLenM) * 0.5;
  if (!shape) {
    const f = offsetLonLat(fallbackLon, fallbackLat, fallbackBearingDeg, centerLenM * 0.5 + bellowsGapM + frontLenM * 0.5);
    const bf = offsetLonLat(fallbackLon, fallbackLat, fallbackBearingDeg, centerLenM * 0.5 + bellowsGapM * 0.5);
    const br = offsetLonLat(fallbackLon, fallbackLat, fallbackBearingDeg, -centerLenM * 0.5 - bellowsGapM * 0.5);
    const r = offsetLonLat(fallbackLon, fallbackLat, fallbackBearingDeg, -centerLenM * 0.5 - bellowsGapM - rearLenM * 0.5);
    return {
      front: { lon: f.lon, lat: f.lat, bearingDeg: fallbackBearingDeg },
      bellowsFront: { lon: bf.lon, lat: bf.lat, bearingDeg: fallbackBearingDeg },
      center: { lon: fallbackLon, lat: fallbackLat, bearingDeg: fallbackBearingDeg },
      bellowsRear: { lon: br.lon, lat: br.lat, bearingDeg: fallbackBearingDeg },
      rear: { lon: r.lon, lat: r.lat, bearingDeg: fallbackBearingDeg },
      maxFoldAngleDeg: 0,
      clampedFold: false,
    };
  }

  const sNose = centerDistM + totalHalfM;
  const sPivotFront = sNose - frontLenM - bellowsGapM * 0.5;
  const sPivotRear = sPivotFront - bellowsGapM - centerLenM;
  const sTail = sPivotRear - bellowsGapM * 0.5 - rearLenM;

  const frontTip = samplePointAtDistance(shape, sNose);
  const pivotFront = samplePointAtDistance(shape, sPivotFront);
  const pivotRear = samplePointAtDistance(shape, sPivotRear);
  const rearTail = samplePointAtDistance(shape, sTail);

  const frontBearing =
    haversineMeters(pivotFront.lat, pivotFront.lon, frontTip.lat, frontTip.lon) > 0.25
      ? segmentBearingDeg(pivotFront.lon, pivotFront.lat, frontTip.lon, frontTip.lat)
      : sampleShapeAtDistance(shape, sNose - frontLenM * 0.5).bearingDeg;
  const frontCenter = offsetLonLat(frontTip.lon, frontTip.lat, frontBearing, -frontLenM * 0.5);
  const front: ArticulatedPose = { lon: frontCenter.lon, lat: frontCenter.lat, bearingDeg: frontBearing };

  // Chain front -> bellowsFront -> center
  const centerSolved = solveTrailingCarriage(
    front,
    frontLenM * 0.5,
    pivotFront,
    pivotRear,
    centerLenM,
    bellowsGapM,
    TRAM_MAX_FOLD_DEG
  );

  // Chain center -> bellowsRear -> rear
  const rearSolved = solveTrailingCarriage(
    centerSolved.trailPose,
    centerLenM * 0.5,
    pivotRear,
    rearTail,
    rearLenM,
    bellowsGapM,
    TRAM_MAX_FOLD_DEG
  );

  return {
    front,
    bellowsFront: centerSolved.bellowsPose,
    center: centerSolved.trailPose,
    bellowsRear: rearSolved.bellowsPose,
    rear: rearSolved.trailPose,
    maxFoldAngleDeg: Math.round(Math.max(centerSolved.foldDeg, rearSolved.foldDeg) * 10) / 10,
    clampedFold: centerSolved.clamped || rearSolved.clamped,
  };
}
