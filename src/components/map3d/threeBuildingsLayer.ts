import * as THREE from 'three';
import { CityShapesPayload } from './shapeTracker';
import { RouteItem, StopItem } from '../../types';
import { normalizeTransportMode } from '../../utils/transportMode';

export const BUILDINGS_3D_LAYER_ID = 'buildings-3d-custom-layer';
export const BUILDINGS_3D_MIN_ZOOM = 12.8;
const MAX_BUILDING_FEATURES = 3200;
const TRAM_CLEARANCE_M = 12.5;
const BUS_CLEARANCE_M = 6.2;
const TRAM_STOP_CLEARANCE_M = 9.5;
const BUS_STOP_CLEARANCE_M = 5.2;
const PLINTH_HEIGHT_M = 3.6;
const MAX_BUILDING_HEIGHT_M = 50;
const MAX_BUILDING_AREA_M2 = 18000;

interface MercatorPt {
  x: number;
  y: number;
  meterScale: number;
}

function lonLatToMercator(lon: number, lat: number): MercatorPt {
  const x = (lon + 180) / 360;
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const y = 0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI);
  const meterScale = 1 / (2 * Math.PI * 6378137 * Math.cos((lat * Math.PI) / 180));
  return { x, y, meterScale };
}

interface Segment2D {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  clearanceSq: number;
  clearance: number;
}

interface StopCircle2D {
  x: number;
  y: number;
  radiusSq: number;
  radius: number;
}

export interface BuildingLayerStats {
  builtCount: number;
  excludedCount: number;
  corridorSegments: number;
  corridorStops: number;
  cityId: string | null;
  updatedAtMs: number;
}

function pointToSegmentDistSq(px: number, py: number, s: Segment2D): number {
  const abx = s.bx - s.ax;
  const aby = s.by - s.ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-6) {
    const dx = px - s.ax;
    const dy = py - s.ay;
    return dx * dx + dy * dy;
  }
  const t = Math.max(0, Math.min(1, ((px - s.ax) * abx + (py - s.ay) * aby) / lenSq));
  const cx = s.ax + t * abx;
  const cy = s.ay + t * aby;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy;
}

function segmentToSegmentDistSq(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): number {
  // Fast orientation intersection test
  const cross = (ux: number, uy: number, vx: number, vy: number) => ux * vy - uy * vx;
  const abx = bx - ax;
  const aby = by - ay;
  const cdx = dx - cx;
  const cdy = dy - cy;
  const d1 = cross(abx, aby, cx - ax, cy - ay);
  const d2 = cross(abx, aby, dx - ax, dy - ay);
  const d3 = cross(cdx, cdy, ax - cx, ay - cy);
  const d4 = cross(cdx, cdy, bx - cx, by - cy);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return 0;
  }

  const s1: Segment2D = { ax, ay, bx, by, clearance: 0, clearanceSq: 0 };
  const s2: Segment2D = { ax: cx, ay: cy, bx: dx, by: dy, clearance: 0, clearanceSq: 0 };
  return Math.min(
    pointToSegmentDistSq(cx, cy, s1),
    pointToSegmentDistSq(dx, dy, s1),
    pointToSegmentDistSq(ax, ay, s2),
    pointToSegmentDistSq(bx, by, s2)
  );
}

function pointInPolygon(px: number, py: number, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Spatial grid of active transit corridor segments + station/stop footprints in local meters
 * relative to `originMerc`, guaranteeing zero buildings or trees clip tram tracks (e.g. Quai Gambetta)
 * or bus stops.
 */
export class TrackCorridorIndex {
  private readonly cellSize = 44;
  private readonly segCells = new Map<string, Segment2D[]>();
  private readonly stopCells = new Map<string, StopCircle2D[]>();
  public readonly segmentCount: number;
  public readonly stopCount: number;

  constructor(
    shapesPayload: CityShapesPayload | null,
    routes: RouteItem[],
    stops: StopItem[],
    cityId: string | undefined,
    originMerc: MercatorPt
  ) {
    let segTotal = 0;
    let stopTotal = 0;
    const routeById = new Map<string, RouteItem>();
    const tramShapeIds = new Set<string>();

    for (const r of routes) {
      routeById.set(r.id, r);
      routeById.set(r.id.replace(/^0+/, ''), r);
      routeById.set(r.shortName, r);
    }

    const toLocal = (lon: number, lat: number): [number, number] => {
      const m = lonLatToMercator(lon, lat);
      return [(m.x - originMerc.x) / originMerc.meterScale, -(m.y - originMerc.y) / originMerc.meterScale];
    };

    const addSegment = (lat1: number, lon1: number, lat2: number, lon2: number, clearance: number) => {
      if (!Number.isFinite(lat1) || !Number.isFinite(lon1) || !Number.isFinite(lat2) || !Number.isFinite(lon2)) return;
      // Guard swapped [lon, lat]
      if (Math.abs(lat1) < 12 && Math.abs(lon1) > 40) [lat1, lon1] = [lon1, lat1];
      if (Math.abs(lat2) < 12 && Math.abs(lon2) > 40) [lat2, lon2] = [lon2, lat2];
      const [ax, ay] = toLocal(lon1, lat1);
      const [bx, by] = toLocal(lon2, lat2);
      if (Math.abs(ax) > 4800 && Math.abs(bx) > 4800) return;
      if (Math.abs(ay) > 4800 && Math.abs(by) > 4800) return;

      const seg: Segment2D = {
        ax,
        ay,
        bx,
        by,
        clearance,
        clearanceSq: clearance * clearance,
      };
      const minX = Math.floor((Math.min(ax, bx) - clearance) / this.cellSize);
      const maxX = Math.floor((Math.max(ax, bx) + clearance) / this.cellSize);
      const minY = Math.floor((Math.min(ay, by) - clearance) / this.cellSize);
      const maxY = Math.floor((Math.max(ay, by) + clearance) / this.cellSize);
      for (let gx = minX; gx <= maxX; gx++) {
        for (let gy = minY; gy <= maxY; gy++) {
          const key = `${gx}:${gy}`;
          let arr = this.segCells.get(key);
          if (!arr) {
            arr = [];
            this.segCells.set(key, arr);
          }
          arr.push(seg);
        }
      }
      segTotal++;
    };

    const addStopCircle = (lat: number, lon: number, radius: number) => {
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
      const [x, y] = toLocal(lon, lat);
      if (Math.abs(x) > 4800 || Math.abs(y) > 4800) return;
      const circle: StopCircle2D = { x, y, radius, radiusSq: radius * radius };
      const minX = Math.floor((x - radius) / this.cellSize);
      const maxX = Math.floor((x + radius) / this.cellSize);
      const minY = Math.floor((y - radius) / this.cellSize);
      const maxY = Math.floor((y + radius) / this.cellSize);
      for (let gx = minX; gx <= maxX; gx++) {
        for (let gy = minY; gy <= maxY; gy++) {
          const key = `${gx}:${gy}`;
          let arr = this.stopCells.get(key);
          if (!arr) {
            arr = [];
            this.stopCells.set(key, arr);
          }
          arr.push(circle);
        }
      }
      stopTotal++;
    };

    if (shapesPayload) {
      for (const [routeId, dirMap] of Object.entries(shapesPayload)) {
        if (routeId === '__byShapeId') continue;
        const r = routeById.get(routeId) || routeById.get(routeId.replace(/^0+/, ''));
        const mode = r
          ? normalizeTransportMode(r, cityId as any)
          : normalizeTransportMode({ shortName: routeId }, cityId as any);
        const clearance = mode === 'tram' ? TRAM_CLEARANCE_M : BUS_CLEARANCE_M;
        for (const [dirOrShapeKey, pts] of Object.entries(dirMap || {}) as [string, [number, number][]][]) {
          if (mode === 'tram') tramShapeIds.add(dirOrShapeKey);
          if (!Array.isArray(pts) || pts.length < 2) continue;
          for (let i = 0; i < pts.length - 1; i++) {
            addSegment(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], clearance);
          }
        }
      }

      // Also index __byShapeId polylines so tracks missing from route maps (e.g. junction spurs) stay cleared
      const rawByShape = shapesPayload.__byShapeId as Record<string, [number, number][]> | undefined;
      if (rawByShape && typeof rawByShape === 'object') {
        for (const [shapeId, pts] of Object.entries(rawByShape)) {
          if (!Array.isArray(pts) || pts.length < 2) continue;
          const looksLikeTram =
            tramShapeIds.has(shapeId) ||
            /(^|[^a-z0-9])(tram|ligne_?[abc]|t[1-6])([^a-z0-9]|$)/i.test(shapeId);
          const clearance = looksLikeTram ? TRAM_CLEARANCE_M : BUS_CLEARANCE_M;
          for (let i = 0; i < pts.length - 1; i++) {
            addSegment(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], clearance);
          }
        }
      }
    }

    // Index station & stop platform footprints (e.g. Quai Gambetta, Ralliement, Saint-Laud)
    for (const st of stops) {
      const hasTram = (st.routes || []).some((sr) => {
        if (sr.type === 0) return true;
        return normalizeTransportMode(sr, cityId as any) === 'tram';
      });
      addStopCircle(st.lat, st.lon, hasTram ? TRAM_STOP_CLEARANCE_M : BUS_STOP_CLEARANCE_M);
    }

    this.segmentCount = segTotal;
    this.stopCount = stopTotal;
  }

  public isLocalPointClear(x: number, y: number, extraMarginM = 0): boolean {
    const gx = Math.floor(x / this.cellSize);
    const gy = Math.floor(y / this.cellSize);
    const segs = this.segCells.get(`${gx}:${gy}`);
    if (segs) {
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        const minR = s.clearance + extraMarginM;
        if (pointToSegmentDistSq(x, y, s) < minR * minR) {
          return false;
        }
      }
    }
    const stops = this.stopCells.get(`${gx}:${gy}`);
    if (stops) {
      for (let i = 0; i < stops.length; i++) {
        const st = stops[i];
        const minR = st.radius + extraMarginM;
        const dx = x - st.x;
        const dy = y - st.y;
        if (dx * dx + dy * dy < minR * minR) {
          return false;
        }
      }
    }
    return true;
  }

  public isRingClear(ring: [number, number][], cx: number, cy: number): boolean {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < ring.length; i++) {
      const x = ring[i][0];
      const y = ring[i][1];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }

    // Gather unique corridor segments & stops across the polygon bounding box
    const gx0 = Math.floor((minX - TRAM_CLEARANCE_M) / this.cellSize);
    const gx1 = Math.floor((maxX + TRAM_CLEARANCE_M) / this.cellSize);
    const gy0 = Math.floor((minY - TRAM_CLEARANCE_M) / this.cellSize);
    const gy1 = Math.floor((maxY + TRAM_CLEARANCE_M) / this.cellSize);

    const testedSegs = new Set<Segment2D>();
    const testedStops = new Set<StopCircle2D>();

    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gy = gy0; gy <= gy1; gy++) {
        const key = `${gx}:${gy}`;
        const stops = this.stopCells.get(key);
        if (stops) {
          for (let i = 0; i < stops.length; i++) {
            const st = stops[i];
            if (testedStops.has(st)) continue;
            testedStops.add(st);
            if (pointInPolygon(st.x, st.y, ring)) return false;
            const dcx = cx - st.x;
            const dcy = cy - st.y;
            if (dcx * dcx + dcy * dcy < st.radiusSq) return false;
            for (let e = 0; e < ring.length; e++) {
              const a = ring[e];
              const b = ring[(e + 1) % ring.length];
              const edgeSeg: Segment2D = {
                ax: a[0],
                ay: a[1],
                bx: b[0],
                by: b[1],
                clearance: st.radius,
                clearanceSq: st.radiusSq,
              };
              if (pointToSegmentDistSq(st.x, st.y, edgeSeg) < st.radiusSq) return false;
            }
          }
        }

        const segs = this.segCells.get(key);
        if (segs) {
          for (let i = 0; i < segs.length; i++) {
            const s = segs[i];
            if (testedSegs.has(s)) continue;
            testedSegs.add(s);
            // Fast bbox reject
            if (
              Math.max(s.ax, s.bx) + s.clearance < minX ||
              Math.min(s.ax, s.bx) - s.clearance > maxX ||
              Math.max(s.ay, s.by) + s.clearance < minY ||
              Math.min(s.ay, s.by) - s.clearance > maxY
            ) {
              continue;
            }
            // Reject if rail endpoint or midpoint lies inside building footprint
            if (pointInPolygon(s.ax, s.ay, ring) || pointInPolygon(s.bx, s.by, ring)) {
              return false;
            }
            if (pointInPolygon((s.ax + s.bx) * 0.5, (s.ay + s.by) * 0.5, ring)) {
              return false;
            }
            if (pointToSegmentDistSq(cx, cy, s) < s.clearanceSq) {
              return false;
            }
            // Exact edge-vs-rail-segment distance & intersection check
            for (let e = 0; e < ring.length; e++) {
              const a = ring[e];
              const b = ring[(e + 1) % ring.length];
              if (segmentToSegmentDistSq(a[0], a[1], b[0], b[1], s.ax, s.ay, s.bx, s.by) < s.clearanceSq) {
                return false;
              }
            }
          }
        }
      }
    }
    return true;
  }
}

/**
 * Generates crisp procedural French/European illuminated night facade CanvasTexture (512x512).
 * 8×8 refined bays with varied warm/amber/ice-blue lit windows (~27% lit ratio) and sharp cornices.
 */
function createFacadeTextures(maxAnisotropy: number, isDark: boolean): {
  diffuse: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
} {
  const size = 512;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const dCtx = diffCanvas.getContext('2d')!;

  const emCanvas = document.createElement('canvas');
  emCanvas.width = size;
  emCanvas.height = size;
  const eCtx = emCanvas.getContext('2d')!;

  // Base masonry wall (locked royal cobalt palette in dark mode)
  dCtx.fillStyle = isDark ? '#1A3170' : '#CBD5E1';
  dCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  const floors = 8;
  const cols = 8;
  const cellW = size / cols;
  const cellH = size / floors;

  // Deterministic pseudo-random helper
  let seed = 4949;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let f = 0; f < floors; f++) {
    const y0 = f * cellH;
    // Subtle vertical tonal variation per floor band
    dCtx.fillStyle = isDark
      ? f % 2 === 0
        ? 'rgba(30, 58, 138, 0.34)'
        : 'rgba(15, 34, 86, 0.38)'
      : f % 2 === 0
        ? 'rgba(241, 245, 249, 0.45)'
        : 'rgba(203, 213, 225, 0.35)';
    dCtx.fillRect(0, y0, size, cellH);

    // Crisp horizontal cornice / stringcourse molding every floor, stronger every 2 floors
    const strongLedge = f % 2 === 0;
    dCtx.fillStyle = isDark ? (strongLedge ? '#3662CE' : '#2649A1') : strongLedge ? '#64748B' : '#94A3B8';
    dCtx.fillRect(0, y0, size, strongLedge ? 3.5 : 2);
    dCtx.fillStyle = isDark ? '#0B1A47' : '#E2E8F0';
    dCtx.fillRect(0, y0 + (strongLedge ? 3.5 : 2), size, 1.5);

    for (let c = 0; c < cols; c++) {
      const x0 = c * cellW;
      // Fine vertical stone pilasters
      dCtx.fillStyle = isDark ? 'rgba(9, 20, 58, 0.32)' : 'rgba(148, 163, 184, 0.25)';
      dCtx.fillRect(x0, y0, 2, cellH);

      const padX = cellW * 0.24;
      const padTop = cellH * 0.23;
      const winW = cellW - padX * 2;
      const winH = cellH * 0.54;
      const wx = x0 + padX;
      const wy = y0 + padTop;

      // Window recess frame & architectural sill
      dCtx.fillStyle = isDark ? '#0A173F' : '#64748B';
      dCtx.fillRect(wx - 1.5, wy - 1.5, winW + 3, winH + 3);
      dCtx.fillStyle = isDark ? '#3B6FD9' : '#E2E8F0';
      dCtx.fillRect(wx - 2.5, wy + winH + 1.5, winW + 5, 2.5);

      // Vary window illumination naturally (~27% lit so facades never read like uniform checkerboard walls)
      const roll = rand();
      const clusterBias = Math.sin(f * 1.9 + c * 0.85) * 0.08;
      if (isDark && roll + clusterBias < 0.27) {
        const tone =
          roll < 0.1
            ? '#FFF7D6'
            : roll < 0.2
              ? '#FDE68A'
              : '#BAE6FD';
        const grad = eCtx.createLinearGradient(wx, wy, wx, wy + winH);
        grad.addColorStop(0, '#FFFFFF');
        grad.addColorStop(0.32, tone);
        grad.addColorStop(1, roll < 0.2 ? '#F59E0B' : '#38BDF8');

        dCtx.fillStyle = tone;
        dCtx.fillRect(wx, wy, winW, winH);
        eCtx.fillStyle = grad;
        eCtx.fillRect(wx, wy, winW, winH);

        // Delicate French window mullions
        dCtx.fillStyle = '#0F2258';
        eCtx.fillStyle = '#000000';
        dCtx.fillRect(wx + winW * 0.5 - 1, wy, 2, winH);
        eCtx.fillRect(wx + winW * 0.5 - 1, wy, 2, winH);
        dCtx.fillRect(wx, wy + winH * 0.56, winW, 1.5);
        eCtx.fillRect(wx, wy + winH * 0.56, winW, 1.5);
      } else {
        // Unlit deep reflective glass pane
        const glassGrad = dCtx.createLinearGradient(wx, wy, wx + winW, wy + winH);
        glassGrad.addColorStop(0, isDark ? '#0B1D4D' : '#334155');
        glassGrad.addColorStop(1, isDark ? '#061233' : '#1E293B');
        dCtx.fillStyle = glassGrad;
        dCtx.fillRect(wx, wy, winW, winH);
        dCtx.fillStyle = isDark ? 'rgba(96, 165, 250, 0.1)' : 'rgba(255, 255, 255, 0.16)';
        dCtx.beginPath();
        dCtx.moveTo(wx + 2, wy + winH);
        dCtx.lineTo(wx + winW * 0.58, wy + 2);
        dCtx.lineTo(wx + winW * 0.8, wy + 2);
        dCtx.lineTo(wx + winW * 0.24, wy + winH);
        dCtx.closePath();
        dCtx.fill();
      }
    }
  }

  const diffuse = new THREE.CanvasTexture(diffCanvas);
  diffuse.colorSpace = THREE.SRGBColorSpace;
  diffuse.wrapS = THREE.RepeatWrapping;
  diffuse.wrapT = THREE.RepeatWrapping;
  diffuse.anisotropy = Math.min(8, maxAnisotropy);
  diffuse.minFilter = THREE.LinearMipmapLinearFilter;
  diffuse.magFilter = THREE.LinearFilter;

  const emissive = new THREE.CanvasTexture(emCanvas);
  emissive.colorSpace = THREE.SRGBColorSpace;
  emissive.wrapS = THREE.RepeatWrapping;
  emissive.wrapT = THREE.RepeatWrapping;
  emissive.anisotropy = Math.min(8, maxAnisotropy);
  emissive.minFilter = THREE.LinearMipmapLinearFilter;
  emissive.magFilter = THREE.LinearFilter;

  return { diffuse, emissive };
}

interface BuildingArrays {
  plinthPos: number[];
  plinthNorm: number[];
  facadePos: number[];
  facadeNorm: number[];
  facadeUv: number[];
  roofPos: number[];
  roofNorm: number[];
  accentPos: number[];
  accentNorm: number[];
}

function pushQuad(
  pos: number[],
  norm: number[],
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
  dx: number,
  dy: number,
  dz: number,
  nx: number,
  ny: number,
  nz: number,
  uv?: number[],
  u0 = 0,
  v0 = 0,
  u1 = 1,
  v1 = 1
) {
  pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  pos.push(ax, ay, az, cx, cy, cz, dx, dy, dz);
  for (let i = 0; i < 6; i++) norm.push(nx, ny, nz);
  if (uv) {
    uv.push(u0, v0, u1, v0, u1, v1);
    uv.push(u0, v0, u1, v1, u0, v1);
  }
}

function signedArea(ring: [number, number][]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % ring.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a * 0.5;
}

function buildGeometry(pos: number[], norm: number[], uv?: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeBoundingSphere();
  return g;
}

function compressArchitecturalHeight(rawHeight: number): number {
  const clampedRaw = Math.max(6.5, Number.isFinite(rawHeight) ? rawHeight : 12);
  if (clampedRaw <= 22) return clampedRaw;
  return Math.min(MAX_BUILDING_HEIGHT_M, 22 + (clampedRaw - 22) * 0.58);
}

interface CandidatePolygon {
  outerLngLat: number[][];
  rawHeight: number;
  rawMinH: number;
  cLng: number;
  cLat: number;
  distSq: number;
  dedupKey: string;
}

export class ThreeBuildingsCustomLayer {
  public readonly id = BUILDINGS_3D_LAYER_ID;
  public readonly type = 'custom' as const;
  public readonly renderingMode = '3d' as const;

  private map: any = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.Camera();

  private plinthMat: THREE.MeshStandardMaterial | null = null;
  private facadeMat: THREE.MeshStandardMaterial | null = null;
  private roofMat: THREE.MeshStandardMaterial | null = null;
  private accentMat: THREE.MeshStandardMaterial | null = null;
  private facadeDiffTex: THREE.CanvasTexture | null = null;
  private facadeEmTex: THREE.CanvasTexture | null = null;

  private plinthMesh: THREE.Mesh | null = null;
  private facadeMesh: THREE.Mesh | null = null;
  private roofMesh: THREE.Mesh | null = null;
  private accentMesh: THREE.Mesh | null = null;

  private originMerc: MercatorPt;
  private visible = true;
  private isDark = true;
  private shapesPayload: CityShapesPayload | null = null;
  private routes: RouteItem[] = [];
  private stops: StopItem[] = [];
  private cityId: string | undefined;
  private corridorIndex: TrackCorridorIndex | null = null;
  private corridorDirty = true;
  private lastBuildKey = '';
  private lastStatsLogMs = 0;
  private stats: BuildingLayerStats = {
    builtCount: 0,
    excludedCount: 0,
    corridorSegments: 0,
    corridorStops: 0,
    cityId: null,
    updatedAtMs: 0,
  };

  private readonly tmpMvp = new THREE.Matrix4();
  private readonly tmpSceneScaleMat = new THREE.Matrix4();
  private readonly tmpMat4 = new THREE.Matrix4();

  constructor(initialCenter: [number, number], isDark: boolean) {
    this.isDark = isDark;
    this.originMerc = lonLatToMercator(initialCenter[0], initialCenter[1]);
  }

  public getStats(): BuildingLayerStats {
    return { ...this.stats };
  }

  public setOrigin(center: [number, number]) {
    this.originMerc = lonLatToMercator(center[0], center[1]);
    this.corridorDirty = true;
    this.lastBuildKey = '';
  }

  public setCityContext(
    shapesPayload: CityShapesPayload | null,
    routes: RouteItem[],
    cityId?: string,
    stops: StopItem[] = []
  ) {
    this.shapesPayload = shapesPayload;
    this.routes = routes;
    this.stops = stops;
    this.cityId = cityId;
    this.corridorDirty = true;
    this.lastBuildKey = '';
    this.ensureCorridorIndex();
    this.rebuildVisibleBuildings(true);
  }

  private ensureCorridorIndex() {
    if (!this.corridorDirty && this.corridorIndex) return;
    this.corridorIndex = new TrackCorridorIndex(
      this.shapesPayload,
      this.routes,
      this.stops,
      this.cityId,
      this.originMerc
    );
    // Only mark index locked when real shape polylines are present (prevents empty-corridor lock before shapes fetch completes)
    this.corridorDirty = !this.shapesPayload;
  }

  public isLonLatClear(lon: number, lat: number, extraMarginM = 0): boolean {
    this.ensureCorridorIndex();
    if (!this.corridorIndex) return true;
    const m = lonLatToMercator(lon, lat);
    const lx = (m.x - this.originMerc.x) / this.originMerc.meterScale;
    const ly = -(m.y - this.originMerc.y) / this.originMerc.meterScale;
    return this.corridorIndex.isLocalPointClear(lx, ly, extraMarginM);
  }

  public setVisible(visible: boolean) {
    this.visible = visible;
    this.map?.triggerRepaint?.();
  }

  public setDarkMode(isDark: boolean) {
    if (this.isDark === isDark) return;
    this.isDark = isDark;
    if (!this.renderer) return;
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const oldDiff = this.facadeDiffTex;
    const oldEm = this.facadeEmTex;
    const next = createFacadeTextures(maxAniso, isDark);
    this.facadeDiffTex = next.diffuse;
    this.facadeEmTex = next.emissive;

    if (this.facadeMat) {
      this.facadeMat.map = next.diffuse;
      this.facadeMat.emissiveMap = next.emissive;
      this.facadeMat.emissiveIntensity = isDark ? 1.25 : 0.0;
      this.facadeMat.needsUpdate = true;
    }
    if (this.plinthMat) {
      this.plinthMat.color.set(isDark ? 0x0a1638 : 0x94a3b8);
    }
    if (this.roofMat) {
      this.roofMat.color.set(isDark ? 0x26489e : 0xe2e8f0);
    }
    if (this.accentMat) {
      this.accentMat.color.set(isDark ? 0x3b6fd9 : 0xcbd5e1);
    }
    oldDiff?.dispose();
    oldEm?.dispose();
    this.map?.triggerRepaint?.();
  }

  public onAdd(map: any, gl: WebGL2RenderingContext) {
    this.map = map;
    this.scene.clear();

    const renderer = new THREE.WebGLRenderer({
      canvas: map.getCanvas(),
      context: gl,
      antialias: true,
    });
    renderer.autoClear = false;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer = renderer;

    const ambient = new THREE.AmbientLight(0xdbeafe, this.isDark ? 0.8 : 1.05);
    this.scene.add(ambient);

    const key = new THREE.DirectionalLight(0xeef6ff, this.isDark ? 1.85 : 1.6);
    key.position.set(140, -180, 260);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x60a5fa, this.isDark ? 0.85 : 0.45);
    rim.position.set(-160, 140, 110);
    this.scene.add(rim);

    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x091638, 1.0);
    this.scene.add(hemi);

    const { diffuse, emissive } = createFacadeTextures(
      renderer.capabilities.getMaxAnisotropy(),
      this.isDark
    );
    this.facadeDiffTex = diffuse;
    this.facadeEmTex = emissive;

    this.plinthMat = new THREE.MeshStandardMaterial({
      color: this.isDark ? 0x0a1638 : 0x94a3b8,
      roughness: 0.78,
      metalness: 0.12,
      transparent: false,
      depthWrite: true,
    });
    this.facadeMat = new THREE.MeshStandardMaterial({
      map: diffuse,
      emissive: 0xffffff,
      emissiveMap: emissive,
      emissiveIntensity: this.isDark ? 1.25 : 0.0,
      roughness: 0.62,
      metalness: 0.18,
      transparent: false,
      depthWrite: true,
    });
    this.roofMat = new THREE.MeshStandardMaterial({
      color: this.isDark ? 0x26489e : 0xe2e8f0,
      roughness: 0.82,
      metalness: 0.1,
      transparent: false,
      depthWrite: true,
    });
    this.accentMat = new THREE.MeshStandardMaterial({
      color: this.isDark ? 0x3b6fd9 : 0xcbd5e1,
      roughness: 0.55,
      metalness: 0.25,
      transparent: false,
      depthWrite: true,
    });

    this.rebuildVisibleBuildings(true);
  }

  public clearMeshes() {
    for (const m of [this.plinthMesh, this.facadeMesh, this.roofMesh, this.accentMesh]) {
      if (m) {
        this.scene.remove(m);
        m.geometry.dispose();
      }
    }
    this.plinthMesh = null;
    this.facadeMesh = null;
    this.roofMesh = null;
    this.accentMesh = null;
  }

  public rebuildVisibleBuildings(force = false) {
    const map = this.map;
    if (!map || !this.renderer || !this.facadeMat || !this.plinthMat || !this.roofMat || !this.accentMat) return;
    if (!this.visible) return;

    const zoom = map.getZoom?.() ?? 15;
    if (zoom < BUILDINGS_3D_MIN_ZOOM) {
      // Do NOT clear meshes on transient zoom dips; render() skips drawing cleanly while zoomed out
      return;
    }

    const center = map.getCenter?.();
    if (!center) return;
    const key = `${Math.round(center.lng * 400)}:${Math.round(center.lat * 400)}:${Math.round(zoom * 2)}:${this.cityId || ''}:${this.corridorIndex?.segmentCount || 0}`;
    if (!force && key === this.lastBuildKey) return;

    const vecSource = map.getSource?.('openmaptiles')
      ? 'openmaptiles'
      : map.getSource?.('carto')
        ? 'carto'
        : null;
    if (!vecSource) return;

    this.ensureCorridorIndex();

    let rawFeatures: any[] = [];
    try {
      rawFeatures = map.querySourceFeatures(vecSource, { sourceLayer: 'building' }) || [];
    } catch {
      return;
    }
    if (rawFeatures.length === 0) {
      // Preserve existing geometry during mid-pan tile load instead of blanking the scene
      return;
    }

    // Use a generous stable radius window around center so Foch-Haras & neighboring blocks share full lit facades
    const zoomScale = Math.max(0.65, Math.min(2.1, Math.pow(1.45, 16 - zoom)));
    const halfSpanLon = 0.0135 * zoomScale;
    const halfSpanLat = 0.0095 * zoomScale;
    const west = center.lng - halfSpanLon;
    const east = center.lng + halfSpanLon;
    const south = center.lat - halfSpanLat;
    const north = center.lat + halfSpanLat;
    const cosLat = Math.cos((center.lat * Math.PI) / 180);

    // Collect & deduplicate candidate polygons, then sort closest-to-camera-center first
    const seen = new Set<string>();
    const candidates: CandidatePolygon[] = [];

    const collectPoly = (outerLngLat: number[][], rawHeight: number, rawMinH: number, featId: string) => {
      if (!Array.isArray(outerLngLat) || outerLngLat.length < 4) return;
      let cLng = 0;
      let cLat = 0;
      const n = outerLngLat.length - 1;
      for (let i = 0; i < n; i++) {
        cLng += outerLngLat[i][0];
        cLat += outerLngLat[i][1];
      }
      cLng /= n;
      cLat /= n;
      if (cLng < west || cLng > east || cLat < south || cLat > north) return;

      const dedupKey = featId
        ? `id:${featId}:${Math.round(cLng * 100000)}:${Math.round(cLat * 100000)}`
        : `c:${Math.round(cLng * 100000)}:${Math.round(cLat * 100000)}`;
      if (seen.has(dedupKey)) return;
      seen.add(dedupKey);

      const dx = (cLng - center.lng) * cosLat;
      const dy = cLat - center.lat;
      candidates.push({
        outerLngLat,
        rawHeight,
        rawMinH,
        cLng,
        cLat,
        distSq: dx * dx + dy * dy,
        dedupKey,
      });
    };

    for (let i = 0; i < rawFeatures.length; i++) {
      const f = rawFeatures[i];
      if (!f?.geometry) continue;
      const props = f.properties || {};
      if (props.hide_3d) continue;
      const h = Number(props.render_height ?? props.height ?? 12) || 12;
      const minH = Number(props.render_min_height ?? props.min_height ?? 0) || 0;
      const featId = f.id != null ? String(f.id) : '';
      const geom = f.geometry;
      if (geom.type === 'Polygon' && Array.isArray(geom.coordinates?.[0])) {
        collectPoly(geom.coordinates[0], h, minH, featId);
      } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
        for (let p = 0; p < geom.coordinates.length; p++) {
          const poly = geom.coordinates[p];
          if (Array.isArray(poly?.[0])) collectPoly(poly[0], h, minH, featId ? `${featId}_${p}` : '');
        }
      }
    }

    // Deterministic closest-first ordering guarantees foreground buildings never vanish when panning/tilting
    candidates.sort((a, b) => a.distSq - b.distSq || a.dedupKey.localeCompare(b.dedupKey));

    const arr: BuildingArrays = {
      plinthPos: [],
      plinthNorm: [],
      facadePos: [],
      facadeNorm: [],
      facadeUv: [],
      roofPos: [],
      roofNorm: [],
      accentPos: [],
      accentNorm: [],
    };

    let builtCount = 0;
    let excludedCount = 0;

    for (let c = 0; c < candidates.length && builtCount < MAX_BUILDING_FEATURES; c++) {
      const cand = candidates[c];
      const outerLngLat = cand.outerLngLat;
      const n = outerLngLat.length - 1;
      const ring: [number, number][] = [];
      let cx = 0;
      let cy = 0;
      for (let i = 0; i < n; i++) {
        const merc = lonLatToMercator(outerLngLat[i][0], outerLngLat[i][1]);
        const lx = (merc.x - this.originMerc.x) / this.originMerc.meterScale;
        const ly = -(merc.y - this.originMerc.y) / this.originMerc.meterScale;
        ring.push([lx, ly]);
        cx += lx;
        cy += ly;
      }
      cx /= ring.length;
      cy /= ring.length;

      if (signedArea(ring) < 0) ring.reverse();

      const area = Math.abs(signedArea(ring));
      if (area < 14 || area > MAX_BUILDING_AREA_M2) continue;

      // Exact track, bus-lane, and station footprint clearance (Quai Gambetta, Tram A/B/C)
      if (this.corridorIndex && !this.corridorIndex.isRingClear(ring, cx, cy)) {
        excludedCount++;
        continue;
      }

      const h = compressArchitecturalHeight(cand.rawHeight);
      const baseH = Math.max(0, Math.min(h - 3, cand.rawMinH));
      const plinthTop = Math.min(h, Math.max(baseH, PLINTH_HEIGHT_M));
      const hasFacade = h - plinthTop > 2.0;

      for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % ring.length];
        const ex = b[0] - a[0];
        const ey = b[1] - a[1];
        const wallLen = Math.hypot(ex, ey);
        if (wallLen < 0.4) continue;
        const nx = ey / wallLen;
        const ny = -ex / wallLen;

        if (plinthTop > baseH + 0.2) {
          pushQuad(
            arr.plinthPos,
            arr.plinthNorm,
            a[0], a[1], baseH,
            b[0], b[1], baseH,
            b[0], b[1], plinthTop,
            a[0], a[1], plinthTop,
            nx, ny, 0
          );
        }

        if (hasFacade) {
          const u1 = wallLen / 16;
          const v1 = (h - plinthTop) / 14;
          pushQuad(
            arr.facadePos,
            arr.facadeNorm,
            a[0], a[1], plinthTop,
            b[0], b[1], plinthTop,
            b[0], b[1], h,
            a[0], a[1], h,
            nx, ny, 0,
            arr.facadeUv,
            0, 0, u1, v1
          );
        }
      }

      const isClassicPitched = h <= 16.0 && area <= 640;
      if (isClassicPitched) {
        const peakZ = h + 2.35;
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i];
          const b = ring[(i + 1) % ring.length];
          const ux = b[0] - a[0];
          const uy = b[1] - a[1];
          const vx = cx - a[0];
          const vy = cy - a[1];
          const vz = peakZ - h;
          const nx = uy * vz;
          const ny = -ux * vz;
          const nz = ux * vy - uy * vx;
          const nLen = Math.hypot(nx, ny, nz) || 1;
          arr.roofPos.push(a[0], a[1], h, b[0], b[1], h, cx, cy, peakZ);
          for (let k = 0; k < 3; k++) {
            arr.roofNorm.push(nx / nLen, ny / nLen, nz / nLen);
          }
        }
      } else {
        const roofTris = THREE.ShapeUtils.triangulateShape(
          ring.map(([x, y]) => new THREE.Vector2(x, y)),
          []
        );
        for (const [i0, i1, i2] of roofTris) {
          const p0 = ring[i0];
          const p1 = ring[i1];
          const p2 = ring[i2];
          arr.roofPos.push(p0[0], p0[1], h, p1[0], p1[1], h, p2[0], p2[1], h);
          for (let k = 0; k < 3; k++) arr.roofNorm.push(0, 0, 1);
        }

        // Raised perimeter cornice/parapet rim for crisp skyline reading
        const rimH = h + 0.72;
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i];
          const b = ring[(i + 1) % ring.length];
          const ex = b[0] - a[0];
          const ey = b[1] - a[1];
          const len = Math.hypot(ex, ey);
          if (len < 0.8) continue;
          const nx = ey / len;
          const ny = -ex / len;
          pushQuad(
            arr.accentPos,
            arr.accentNorm,
            a[0], a[1], h,
            b[0], b[1], h,
            b[0], b[1], rimH,
            a[0], a[1], rimH,
            nx, ny, 0
          );
        }

        if (h >= 19 && area >= 210) {
          const pw = Math.min(3.8, Math.sqrt(area) * 0.18);
          const ph = 1.95;
          const x0 = cx - pw;
          const x1 = cx + pw;
          const y0 = cy - pw * 0.72;
          const y1 = cy + pw * 0.72;
          const z0 = h;
          const z1 = h + ph;
          pushQuad(arr.accentPos, arr.accentNorm, x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, 0, -1, 0);
          pushQuad(arr.accentPos, arr.accentNorm, x1, y0, z0, x1, y1, z0, x1, y1, z1, x1, y0, z1, 1, 0, 0);
          pushQuad(arr.accentPos, arr.accentNorm, x1, y1, z0, x0, y1, z0, x0, y1, z1, x1, y1, z1, 0, 1, 0);
          pushQuad(arr.accentPos, arr.accentNorm, x0, y1, z0, x0, y0, z0, x0, y0, z1, x0, y1, z1, -1, 0, 0);
          pushQuad(arr.roofPos, arr.roofNorm, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, 0, 0, 1);
        }
      }

      builtCount++;
    }

    // Never blank out the scene if a transient tile query produced zero valid meshes
    if (arr.facadePos.length === 0 && arr.plinthPos.length === 0) {
      return;
    }

    this.lastBuildKey = key;
    this.clearMeshes();

    if (arr.plinthPos.length > 0) {
      this.plinthMesh = new THREE.Mesh(buildGeometry(arr.plinthPos, arr.plinthNorm), this.plinthMat);
      this.plinthMesh.frustumCulled = false;
      this.scene.add(this.plinthMesh);
    }
    if (arr.facadePos.length > 0) {
      this.facadeMesh = new THREE.Mesh(
        buildGeometry(arr.facadePos, arr.facadeNorm, arr.facadeUv),
        this.facadeMat
      );
      this.facadeMesh.frustumCulled = false;
      this.scene.add(this.facadeMesh);
    }
    if (arr.roofPos.length > 0) {
      this.roofMesh = new THREE.Mesh(buildGeometry(arr.roofPos, arr.roofNorm), this.roofMat);
      this.roofMesh.frustumCulled = false;
      this.scene.add(this.roofMesh);
    }
    if (arr.accentPos.length > 0) {
      this.accentMesh = new THREE.Mesh(buildGeometry(arr.accentPos, arr.accentNorm), this.accentMat);
      this.accentMesh.frustumCulled = false;
      this.scene.add(this.accentMesh);
    }

    const nowMs = performance.now();
    this.stats = {
      builtCount,
      excludedCount,
      corridorSegments: this.corridorIndex?.segmentCount || 0,
      corridorStops: this.corridorIndex?.stopCount || 0,
      cityId: this.cityId || null,
      updatedAtMs: Math.round(nowMs),
    };
    if (typeof window !== 'undefined') {
      (window as any).__mouv49BuildingStats = this.stats;
    }
    if (nowMs - this.lastStatsLogMs >= 4000) {
      this.lastStatsLogMs = nowMs;
      console.info(
        `[Mouv49 3D Buildings] ${builtCount} construits, ${excludedCount} exclus (clearance tram ${TRAM_CLEARANCE_M}m / bus ${BUS_CLEARANCE_M}m / arrêts ${TRAM_STOP_CLEARANCE_M}m, ${this.stats.corridorSegments} segs, ${this.stats.corridorStops} arrêts)`
      );
    }

    this.map?.triggerRepaint?.();
  }

  public render(_gl: WebGL2RenderingContext, args: any) {
    if (!this.visible || !this.renderer || (!this.facadeMesh && !this.plinthMesh)) return;
    const zoom = this.map?.getZoom?.() ?? 15;
    if (zoom < BUILDINGS_3D_MIN_ZOOM) return;

    const rawMatrix = Array.isArray(args)
      ? args
      : args?.defaultProjectionData?.mainMatrix || args?.modelViewProjectionMatrix;
    if (!rawMatrix) return;

    try {
      this.tmpMvp.fromArray(rawMatrix);
      const s = this.originMerc.meterScale;
      this.tmpSceneScaleMat.makeScale(s, -s, s);
      this.tmpMat4
        .makeTranslation(this.originMerc.x, this.originMerc.y, 0)
        .multiply(this.tmpSceneScaleMat);
      this.camera.projectionMatrix.copy(this.tmpMvp).multiply(this.tmpMat4);

      this.renderer.resetState();
      this.renderer.render(this.scene, this.camera);
    } catch {
      // Guard against mid-style switch teardown
    }
  }

  public onRemove() {
    this.clearMeshes();
    this.scene.clear();
    this.facadeDiffTex?.dispose();
    this.facadeEmTex?.dispose();
    this.plinthMat?.dispose();
    this.facadeMat?.dispose();
    this.roofMat?.dispose();
    this.accentMat?.dispose();
    this.renderer?.dispose();
    this.renderer = null;
    this.map = null;
  }
}
