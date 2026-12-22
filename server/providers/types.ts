import fs from 'fs';
import path from 'path';
import readline from 'readline';
import { spawn } from 'child_process';

export type CityId =
  | 'angers'
  | 'saumur'
  | 'cholet'
  | 'nantes'
  | 'lemans'
  | 'rennes'
  | 'laroche'
  | 'paris'
  | 'montpellier'
  | 'aleop';

export interface CityConfig {
  id: CityId;
  name: string;
  networkName: string;
  region: string;
  center: [number, number];
  bounds: { minLat: number; maxLat: number; minLon: number; maxLon: number };
  hasLiveVehiclePositions: boolean;
}

export interface ScheduledTrip {
  routeId: string;
  directionId: number;
  headsign: string;
  shapeId: string;
  stopIds: string[];
  timesSec: number[]; // seconds since midnight for each stop in stopIds
}

export interface StaticNetworkData {
  agency: { id: string; name: string; url: string; timezone: string; city: string };
  categories: { id: string; label: string; count: number }[];
  routes: any[];
  stops: any[];
  shapes: Record<string, Record<string, [number, number][]>>;
  shapesById?: Record<string, [number, number][]>;
  tripShapes?: Record<string, string>;
  scheduledTrips?: ScheduledTrip[];
  activeRouteIdsToday?: string[];
  serviceDateYmd?: string;
  serviceDayLabel?: string;
}

export interface RealtimeSnapshot {
  vehicles: any[];
  tripUpdates: Map<string, any>;
  timestamp: number;
  tramCount: number;
  busCount: number;
  lastFetched: number;
  isTheoretical: boolean;
}

export interface CityProvider {
  config: CityConfig;
  getStaticData: () => Promise<StaticNetworkData>;
  getRealtimeData: () => Promise<RealtimeSnapshot>;
  getAlerts: () => Promise<any[]>;
}

const CACHE_DIR = '/tmp/mouv49-gtfs-cache';

export function ensureCacheDir() {
  if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });
}

export function getCachePath(cityId: CityId): string {
  ensureCacheDir();
  return path.join(CACHE_DIR, `${cityId}.v3.json`);
}

export function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function parseTimeSec(hhmmss: string): number {
  const parts = hhmmss.trim().split(':');
  if (parts.length !== 3) return -1;
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  const s = parseInt(parts[2], 10);
  if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(s)) return -1;
  return h * 3600 + m * 60 + s;
}

export function normalizeHexColor(raw?: string, routeType = 3): string {
  const cleaned = (raw || '').replace('#', '').trim();
  if (/^[0-9a-fA-F]{6}$/.test(cleaned) && cleaned.toUpperCase() !== 'FFFFFF') {
    return `#${cleaned.toUpperCase()}`;
  }
  return routeType === 0 || routeType === 1 ? '#E30613' : '#008E8C';
}

export function normalizeCityRouteType(rawType: string): number {
  const t = parseInt(rawType || '3', 10);
  if (t === 0 || t === 1 || t === 900) return 0; // Tram/Metro treated as tram-size mode
  return 3;
}

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function computeBearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

async function streamUnzipFile(zipPath: string, entryName: string, onLine: (line: string, idx: number) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn('unzip', ['-p', zipPath, entryName], { stdio: ['ignore', 'pipe', 'ignore'] });
    const rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
    let idx = 0;
    rl.on('line', (line) => {
      if (line.trim().length > 0) onLine(line, idx++);
    });
    child.on('close', (code) => resolve(code === 0 || idx > 0));
    child.on('error', () => resolve(false));
  });
}

const PARIS_WEEKDAY_MAP: Record<string, { col: string; labelFr: string }> = {
  Sun: { col: 'sunday', labelFr: 'dimanche' },
  Mon: { col: 'monday', labelFr: 'lundi' },
  Tue: { col: 'tuesday', labelFr: 'mardi' },
  Wed: { col: 'wednesday', labelFr: 'mercredi' },
  Thu: { col: 'thursday', labelFr: 'jeudi' },
  Fri: { col: 'friday', labelFr: 'vendredi' },
  Sat: { col: 'saturday', labelFr: 'samedi' },
};

export function getTodayGtfsDateStrings(now = new Date()): {
  yyyymmdd: string;
  dayCol: string;
  dayLabelFr: string;
} {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Paris',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
    }).formatToParts(now);
    const y = parts.find((p) => p.type === 'year')?.value || String(now.getFullYear());
    const m = parts.find((p) => p.type === 'month')?.value || String(now.getMonth() + 1).padStart(2, '0');
    const d = parts.find((p) => p.type === 'day')?.value || String(now.getDate()).padStart(2, '0');
    const wk = parts.find((p) => p.type === 'weekday')?.value || 'Mon';
    const mapped = PARIS_WEEKDAY_MAP[wk] || { col: 'monday', labelFr: 'lundi' };
    return { yyyymmdd: `${y}${m}${d}`, dayCol: mapped.col, dayLabelFr: mapped.labelFr };
  } catch {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const labels = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
    return { yyyymmdd: `${y}${m}${d}`, dayCol: days[now.getDay()], dayLabelFr: labels[now.getDay()] };
  }
}

export function getParisDateTimeLabel(now = new Date()): string {
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      timeZone: 'Europe/Paris',
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(now);
  } catch {
    return now.toLocaleString('fr-FR');
  }
}

export interface BuildGtfsOptions {
  cityId: CityId;
  zipUrl: string;
  agencyName: string;
  cityLabel: string;
  agencyUrl: string;
  customShapeFetcher?: () => Promise<Record<string, Record<string, [number, number][]>>>;
}

export async function loadOrBuildCityGtfs(opts: BuildGtfsOptions): Promise<StaticNetworkData> {
  const { yyyymmdd } = getTodayGtfsDateStrings();
  const cachePath = getCachePath(opts.cityId);
  if (fs.existsSync(cachePath)) {
    const stat = fs.statSync(cachePath);
    if (Date.now() - stat.mtimeMs < 12 * 3600 * 1000 && stat.size > 1000) {
      const cached: StaticNetworkData = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      if (!cached.serviceDateYmd || cached.serviceDateYmd === yyyymmdd) {
        return cached;
      }
    }
  }

  ensureCacheDir();
  const zipPath = path.join(CACHE_DIR, `${opts.cityId}.zip`);
  const res = await fetch(opts.zipUrl, { signal: AbortSignal.timeout(45000) });
  if (!res.ok) throw new Error(`Échec téléchargement GTFS ${opts.agencyName} (HTTP ${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(zipPath, buf);

  try {
    return await parseGtfsZipFile(zipPath, opts, cachePath);
  } finally {
    try { fs.unlinkSync(zipPath); } catch {}
  }
}

async function parseGtfsZipFile(zipPath: string, opts: BuildGtfsOptions, cachePath: string): Promise<StaticNetworkData> {
  const routesMap = new Map<string, any>();
  let rCols: Record<string, number> = {};
  await streamUnzipFile(zipPath, 'routes.txt', (line, idx) => {
    const parts = parseCsvLine(line);
    if (idx === 0) {
      parts.forEach((c, i) => { rCols[c.replace(/^\uFEFF/, '')] = i; });
      return;
    }
    const id = parts[rCols.route_id] || '';
    if (!id) return;
    const type = normalizeCityRouteType(parts[rCols.route_type] || '3');
    const shortName = parts[rCols.route_short_name] || id;
    const longName = parts[rCols.route_long_name] || shortName;
    const color = normalizeHexColor(parts[rCols.route_color], type);
    const textColor = /^#[0-9A-Fa-f]{6}$/.test(`#${parts[rCols.route_text_color] || ''}`)
      ? `#${parts[rCols.route_text_color]}`
      : '#FFFFFF';
    routesMap.set(id, {
      id,
      shortName,
      longName,
      type,
      color,
      textColor,
      category: type === 0 ? 'tram' : 'majeure',
      directions: {},
    });
  });

  const stopsMap = new Map<string, any>();
  let sCols: Record<string, number> = {};
  await streamUnzipFile(zipPath, 'stops.txt', (line, idx) => {
    const parts = parseCsvLine(line);
    if (idx === 0) {
      parts.forEach((c, i) => { sCols[c.replace(/^\uFEFF/, '')] = i; });
      return;
    }
    const locType = parts[sCols.location_type];
    if (locType === '1' && stopsMap.size > 0) return;
    const id = parts[sCols.stop_id] || '';
    const lat = parseFloat(parts[sCols.stop_lat] || '');
    const lon = parseFloat(parts[sCols.stop_lon] || '');
    if (!id || !Number.isFinite(lat) || !Number.isFinite(lon)) return;
    stopsMap.set(id, {
      id,
      code: parts[sCols.stop_code] || '',
      name: parts[sCols.stop_name] || id,
      lat,
      lon,
      wheelchair: parseInt(parts[sCols.wheelchair_boarding] || '0', 10) || 0,
      routes: [],
    });
  });

  // Active services today (Europe/Paris)
  const { yyyymmdd, dayCol, dayLabelFr } = getTodayGtfsDateStrings();
  const activeServices = new Set<string>();
  let cCols: Record<string, number> = {};
  await streamUnzipFile(zipPath, 'calendar.txt', (line, idx) => {
    const parts = parseCsvLine(line);
    if (idx === 0) { parts.forEach((c, i) => { cCols[c.replace(/^\uFEFF/, '')] = i; }); return; }
    const sid = parts[cCols.service_id];
    const start = parts[cCols.start_date] || '00000000';
    const end = parts[cCols.end_date] || '99999999';
    if (sid && parts[cCols[dayCol]] === '1' && yyyymmdd >= start && yyyymmdd <= end) {
      activeServices.add(sid);
    }
  });
  let cdCols: Record<string, number> = {};
  await streamUnzipFile(zipPath, 'calendar_dates.txt', (line, idx) => {
    const parts = parseCsvLine(line);
    if (idx === 0) { parts.forEach((c, i) => { cdCols[c.replace(/^\uFEFF/, '')] = i; }); return; }
    if (parts[cdCols.date] === yyyymmdd) {
      const sid = parts[cdCols.service_id];
      if (parts[cdCols.exception_type] === '1') activeServices.add(sid);
      else if (parts[cdCols.exception_type] === '2') activeServices.delete(sid);
    }
  });

  const tripMeta = new Map<string, { routeId: string; dirId: number; shapeId: string; headsign: string; active: boolean }>();
  const candTripsByDir = new Map<string, string[]>();
  const seenTripsByDir = new Map<string, number>();
  let tCols: Record<string, number> = {};
  await streamUnzipFile(zipPath, 'trips.txt', (line, idx) => {
    const parts = parseCsvLine(line);
    if (idx === 0) { parts.forEach((c, i) => { tCols[c.replace(/^\uFEFF/, '')] = i; }); return; }
    const tripId = parts[tCols.trip_id] || '';
    const routeId = parts[tCols.route_id] || '';
    if (!tripId || !routesMap.has(routeId)) return;
    const dirId = parseInt(parts[tCols.direction_id] || '0', 10) || 0;
    const shapeId = tCols.shape_id != null ? parts[tCols.shape_id] || '' : '';
    const headsign = tCols.trip_headsign != null ? parts[tCols.trip_headsign] || '' : '';
    const serviceId = parts[tCols.service_id] || '';
    const active = activeServices.size === 0 || activeServices.has(serviceId);
    tripMeta.set(tripId, { routeId, dirId, shapeId, headsign, active });
    const key = `${routeId}_${dirId}`;
    const seenCount = (seenTripsByDir.get(key) || 0) + 1;
    seenTripsByDir.set(key, seenCount);

    let list = candTripsByDir.get(key);
    if (!list) {
      list = [];
      candTripsByDir.set(key, list);
    }
    // Sample active trips across the day + distinct shapeIds so partial first trips don't truncate lines
    if (list.length < 18 && (active || list.length < 6) && (seenCount <= 6 || seenCount % 8 === 0)) {
      list.push(tripId);
    } else if (shapeId && active && list.length < 24 && !list.some((id) => tripMeta.get(id)?.shapeId === shapeId)) {
      list.push(tripId);
    }
  });

  const repTripIds = new Set<string>();
  for (const list of candTripsByDir.values()) {
    for (const tid of list) repTripIds.add(tid);
  }
  const candStopLists = new Map<string, { seq: number; stopId: string }[]>();
  const stopRoutes = new Map<string, Set<string>>();
  // Cap scheduled trips captured for theoretical timetable rendering (up to 4500 active trips)
  const tripStopTimes = new Map<string, { seq: number; stopId: string; sec: number }[]>();
  const trackedTripIds = new Set<string>();

  for (const [tid, m] of tripMeta.entries()) {
    if (m.active && trackedTripIds.size < 4500) trackedTripIds.add(tid);
  }

  let stCols: Record<string, number> = {};
  await streamUnzipFile(zipPath, 'stop_times.txt', (line, idx) => {
    const parts = parseCsvLine(line);
    if (idx === 0) { parts.forEach((c, i) => { stCols[c.replace(/^\uFEFF/, '')] = i; }); return; }
    const tid = parts[stCols.trip_id] || '';
    const m = tripMeta.get(tid);
    if (!m) return;
    const stopId = parts[stCols.stop_id] || '';
    if (!stopsMap.has(stopId)) return;

    let sr = stopRoutes.get(stopId);
    if (!sr) { sr = new Set(); stopRoutes.set(stopId, sr); }
    sr.add(m.routeId);

    const seq = parseInt(parts[stCols.stop_sequence] || '0', 10) || 0;
    if (repTripIds.has(tid)) {
      let arr = candStopLists.get(tid);
      if (!arr) { arr = []; candStopLists.set(tid, arr); }
      arr.push({ seq, stopId });
    }
    if (trackedTripIds.has(tid)) {
      const sec = parseTimeSec(parts[stCols.departure_time] || parts[stCols.arrival_time] || '');
      if (sec >= 0) {
        let arr = tripStopTimes.get(tid);
        if (!arr) { arr = []; tripStopTimes.set(tid, arr); }
        arr.push({ seq, stopId, sec });
      }
    }
  });

  // Also check tracked active trips if longer than sampled repTrips
  for (const [tid, stList] of tripStopTimes.entries()) {
    const m = tripMeta.get(tid);
    if (!m) continue;
    const key = `${m.routeId}_${m.dirId}`;
    const cands = candTripsByDir.get(key) || [];
    const currentBestLen = cands.reduce((mx, cId) => Math.max(mx, candStopLists.get(cId)?.length || 0), 0);
    if (stList.length > currentBestLen) {
      candStopLists.set(tid, stList.map((x) => ({ seq: x.seq, stopId: x.stopId })));
      if (!cands.includes(tid)) {
        cands.push(tid);
        candTripsByDir.set(key, cands);
      }
    }
  }

  for (const [stopId, rSet] of stopRoutes.entries()) {
    const stop = stopsMap.get(stopId);
    if (!stop) continue;
    stop.routes = Array.from(rSet)
      .map((rid) => routesMap.get(rid))
      .filter(Boolean)
      .map((r) => ({ id: r.id, shortName: r.shortName, color: r.color, textColor: r.textColor, type: r.type, category: r.category }))
      .sort((a, b) => (a.type !== b.type ? a.type - b.type : a.shortName.localeCompare(b.shortName, undefined, { numeric: true })));
  }

  const repShape = new Map<string, string>();
  const extraShapes = new Map<string, string[]>();

  for (const [key, cands] of candTripsByDir.entries()) {
    const sep = key.lastIndexOf('_');
    const routeId = sep >= 0 ? key.slice(0, sep) : key;
    const dirStr = sep >= 0 ? key.slice(sep + 1) : '0';
    const r = routesMap.get(routeId);
    if (!r) continue;

    let bestTid = cands[0];
    let bestScore = -1;
    const uniqueShapes: string[] = [];

    for (const tid of cands) {
      const list = candStopLists.get(tid);
      if (!list || list.length === 0) continue;
      const meta = tripMeta.get(tid);
      const score = list.length + (meta?.active ? 0.5 : 0) + (meta?.shapeId ? 0.25 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestTid = tid;
      }
      if (meta?.shapeId && list.length >= 4 && !uniqueShapes.includes(meta.shapeId)) {
        uniqueShapes.push(meta.shapeId);
      }
    }

    const bestList = candStopLists.get(bestTid);
    if (!bestList || bestList.length === 0) continue;
    bestList.sort((a, b) => a.seq - b.seq);
    const bestMeta = tripMeta.get(bestTid);
    if (bestMeta?.shapeId) repShape.set(key, bestMeta.shapeId);
    if (uniqueShapes.length > 1) extraShapes.set(key, uniqueShapes.slice(0, 3));

    r.directions[dirStr] = {
      directionId: parseInt(dirStr, 10) || 0,
      headsign: bestMeta?.headsign || r.longName,
      stopIds: bestList.map((x) => x.stopId),
    };
  }

  const tripShapes: Record<string, string> = {};
  const allReferencedShapeIds = new Set<string>();
  for (const [tid, m] of tripMeta.entries()) {
    if (m.shapeId) {
      tripShapes[tid] = m.shapeId;
      allReferencedShapeIds.add(m.shapeId);
    }
  }

  const shapes: Record<string, Record<string, [number, number][]>> = {};
  const neededShapes = new Set<string>(allReferencedShapeIds);
  for (const sid of repShape.values()) neededShapes.add(sid);
  for (const sList of extraShapes.values()) {
    for (const sid of sList) neededShapes.add(sid);
  }
  const rawShapes = new Map<string, { seq: number; lat: number; lon: number }[]>();
  let shCols: Record<string, number> = {};
  const hasShapesTxt = await streamUnzipFile(zipPath, 'shapes.txt', (line, idx) => {
    const parts = parseCsvLine(line);
    if (idx === 0) { parts.forEach((c, i) => { shCols[c.replace(/^\uFEFF/, '')] = i; }); return; }
    const sid = parts[shCols.shape_id] || '';
    if (!neededShapes.has(sid)) return;
    const lat = parseFloat(parts[shCols.shape_pt_lat] || '');
    const lon = parseFloat(parts[shCols.shape_pt_lon] || '');
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    let arr = rawShapes.get(sid);
    if (!arr) { arr = []; rawShapes.set(sid, arr); }
    arr.push({ seq: parseInt(parts[shCols.shape_pt_sequence] || '0', 10) || 0, lat, lon });
  });

  const simplifyRawShape = (pts: { seq: number; lat: number; lon: number }[]) => {
    pts.sort((a, b) => a.seq - b.seq);
    const step = pts.length > 500 ? 2 : 1;
    const simplified: [number, number][] = [];
    for (let i = 0; i < pts.length; i += step) {
      simplified.push([Number(pts[i].lat.toFixed(5)), Number(pts[i].lon.toFixed(5))]);
    }
    const last = pts[pts.length - 1];
    simplified.push([Number(last.lat.toFixed(5)), Number(last.lon.toFixed(5))]);
    return simplified;
  };

  const shapesById: Record<string, [number, number][]> = {};
  if (hasShapesTxt && rawShapes.size > 0) {
    for (const [sid, pts] of rawShapes.entries()) {
      if (pts.length >= 2) {
        shapesById[sid] = simplifyRawShape(pts);
      }
    }
    for (const [key, sid] of repShape.entries()) {
      const simplified = shapesById[sid];
      if (!simplified || simplified.length < 2) continue;
      const sep = key.lastIndexOf('_');
      const routeId = sep >= 0 ? key.slice(0, sep) : key;
      const dirStr = sep >= 0 ? key.slice(sep + 1) : '0';
      if (!shapes[routeId]) shapes[routeId] = {};
      shapes[routeId][dirStr] = simplified;

      const extras = extraShapes.get(key) || [];
      let bIdx = 1;
      for (const extraSid of extras) {
        if (extraSid === sid) continue;
        const eSimplified = shapesById[extraSid];
        if (!eSimplified || eSimplified.length < 2) continue;
        shapes[routeId][`${dirStr}_b${bIdx++}`] = eSimplified;
      }
    }
  }

  if (opts.customShapeFetcher) {
    try {
      const custom = await opts.customShapeFetcher();
      for (const [key, dirs] of Object.entries(custom)) {
        for (const r of routesMap.values()) {
          if (r.id === key || r.shortName.toUpperCase() === key.toUpperCase()) {
            shapes[r.id] = dirs;
          }
        }
      }
    } catch (e) {
      console.warn(`[GTFS:${opts.cityId}] Custom shape enrichment failed:`, e);
    }
  }

  // Fill any route missing shapes with ordered stop coordinates so every route draws cleanly
  for (const r of routesMap.values()) {
    if (shapes[r.id] && Object.keys(shapes[r.id]).length > 0) {
      // Ensure trips without shape_id on routes built via customShapeFetcher or stops still get an explicit course shape
      continue;
    }
    for (const [dirStr, dirObj] of Object.entries<any>(r.directions || {})) {
      const coords: [number, number][] = (dirObj.stopIds || [])
        .map((id: string) => stopsMap.get(id))
        .filter(Boolean)
        .map((s: any) => [s.lat, s.lon]);
      if (coords.length >= 2) {
        if (!shapes[r.id]) shapes[r.id] = {};
        shapes[r.id][dirStr] = coords;
        const fallbackSid = `stopshape:${r.id}:${dirStr}`;
        if (!shapesById[fallbackSid]) shapesById[fallbackSid] = coords;
      }
    }
  }

  // For networks that do not ship shapes.txt at all, bind trips deterministically to their direction stop-sequence shape
  if (!hasShapesTxt || rawShapes.size === 0) {
    for (const [tid, m] of tripMeta.entries()) {
      if (!tripShapes[tid]) {
        const sid = `stopshape:${m.routeId}:${m.dirId}`;
        if (shapesById[sid]) {
          tripShapes[tid] = sid;
        } else if (shapes[m.routeId]?.[String(m.dirId)]) {
          shapesById[sid] = shapes[m.routeId][String(m.dirId)];
          tripShapes[tid] = sid;
        }
      }
    }
  }

  const scheduledTrips: ScheduledTrip[] = [];
  for (const [tid, list] of tripStopTimes.entries()) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.seq - b.seq);
    const meta = tripMeta.get(tid)!;
    scheduledTrips.push({
      routeId: meta.routeId,
      directionId: meta.dirId,
      headsign: meta.headsign,
      shapeId: meta.shapeId || tripShapes[tid] || '',
      stopIds: list.map((x) => x.stopId),
      timesSec: list.map((x) => x.sec),
    });
  }

  const activeRouteSet = new Set<string>();
  for (const m of tripMeta.values()) {
    if (m.active) activeRouteSet.add(m.routeId);
  }

  const routes = Array.from(routesMap.values());
  const stops = Array.from(stopsMap.values()).filter((s) => s.routes.length > 0);
  const result: StaticNetworkData = {
    agency: { id: opts.cityId.toUpperCase(), name: opts.agencyName, url: opts.agencyUrl, timezone: 'Europe/Paris', city: opts.cityLabel },
    categories: [
      { id: 'all', label: 'Toutes les lignes', count: routes.length },
      { id: 'tram', label: 'Tramway / Métro', count: routes.filter((r) => r.type === 0).length },
      { id: 'majeure', label: 'Lignes Bus', count: routes.filter((r) => r.type !== 0).length },
    ],
    routes,
    stops,
    shapes,
    shapesById,
    tripShapes,
    scheduledTrips,
    activeRouteIdsToday: Array.from(activeRouteSet),
    serviceDateYmd: yyyymmdd,
    serviceDayLabel: dayLabelFr,
  };

  try {
    fs.writeFileSync(cachePath, JSON.stringify(result));
  } catch (e) {
    console.warn(`[GTFS:${opts.cityId}] Cache write skipped:`, e);
  }

  return result;
}

export function getParisSecOfDay(now = new Date()): number {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Paris',
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(now);
    const h = Number(parts.find((p) => p.type === 'hour')?.value || 0) % 24;
    const m = Number(parts.find((p) => p.type === 'minute')?.value || 0);
    const s = Number(parts.find((p) => p.type === 'second')?.value || 0);
    return h * 3600 + m * 60 + s;
  } catch {
    return now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  }
}

export function buildTheoreticalVehicles(staticData: StaticNetworkData, maxCount = 260): any[] {
  const trips = staticData.scheduledTrips || [];
  if (trips.length === 0) return [];
  const now = new Date();
  const secOfDay = getParisSecOfDay(now);
  const routesById = new Map<string, any>(staticData.routes.map((r) => [r.id, r]));
  const stopsById = new Map<string, any>(staticData.stops.map((s) => [s.id, s]));

  const vehicles: any[] = [];
  const activeRouteCount = new Map<string, number>();

  for (let tIdx = 0; tIdx < trips.length && vehicles.length < maxCount; tIdx++) {
    const t = trips[tIdx];
    const first = t.timesSec[0];
    const last = t.timesSec[t.timesSec.length - 1];
    if (secOfDay < first || secOfDay > last) continue;

    const r = routesById.get(t.routeId);
    if (!r) continue;
    const perRoute = activeRouteCount.get(r.id) || 0;
    if (perRoute >= 6) continue;

    let seg = 0;
    while (seg < t.timesSec.length - 2 && t.timesSec[seg + 1] < secOfDay) seg++;
    const sA = stopsById.get(t.stopIds[seg]);
    const sB = stopsById.get(t.stopIds[seg + 1]);
    if (!sA || !sB) continue;

    const dt = Math.max(1, t.timesSec[seg + 1] - t.timesSec[seg]);
    const alpha = Math.max(0, Math.min(1, (secOfDay - t.timesSec[seg]) / dt));
    const lat = sA.lat + (sB.lat - sA.lat) * alpha;
    const lon = sA.lon + (sB.lon - sA.lon) * alpha;
    const bearing = computeBearingDeg(sA.lat, sA.lon, sB.lat, sB.lon);

    activeRouteCount.set(r.id, perRoute + 1);
    vehicles.push({
      id: `theo-${r.id}-${tIdx}`,
      vehicleId: `TH-${r.shortName}-${perRoute + 1}`,
      routeId: r.id,
      routeShortName: r.shortName,
      routeLongName: r.longName,
      routeColor: r.color,
      routeTextColor: r.textColor,
      routeType: r.type,
      category: r.category,
      tripId: `theo-${tIdx}`,
      shapeId: t.shapeId || `stopshape:${r.id}:${t.directionId}`,
      directionId: t.directionId,
      headsign: t.headsign || r.longName,
      latitude: lat,
      longitude: lon,
      bearing,
      speed: r.type === 0 ? 28 : 22,
      currentStopId: sA.id,
      currentStopName: sA.name,
      currentStatus: 'IN_TRANSIT_TO',
      timestamp: Math.floor(now.getTime() / 1000),
      delaySeconds: 0,
      delayMinutes: 0,
      delayStatus: 'on_time',
      nextStopId: sB.id,
      nextStopName: sB.name,
      nextStopTime: Math.floor(now.getTime() / 1000) + Math.max(0, t.timesSec[seg + 1] - secOfDay),
      isLiveGps: false,
      isTheoretical: true,
      dataSource: 'theoretical',
      confidenceLevel: 'estimated',
    });
  }
  return vehicles;
}

export function buildTheoreticalStopDepartures(staticData: StaticNetworkData, stopId: string): any[] {
  const trips = staticData.scheduledTrips || [];
  if (trips.length === 0) return [];
  const activeRouteSet =
    Array.isArray(staticData.activeRouteIdsToday) && staticData.activeRouteIdsToday.length > 0
      ? new Set(staticData.activeRouteIdsToday)
      : null;
  const now = new Date();
  const secOfDay = getParisSecOfDay(now);
  const nowUnix = Math.floor(now.getTime() / 1000);
  const routesById = new Map<string, any>(staticData.routes.map((r) => [r.id, r]));
  const out: any[] = [];

  for (let i = 0; i < trips.length; i++) {
    const t = trips[i];
    if (activeRouteSet && !activeRouteSet.has(t.routeId)) continue;
    const idx = t.stopIds.indexOf(stopId);
    if (idx === -1) continue;
    const depSec = t.timesSec[idx];
    if (depSec < secOfDay - 60 || depSec > secOfDay + 7200) continue;
    const r = routesById.get(t.routeId);
    if (!r) continue;
    const expectedUnix = nowUnix + (depSec - secOfDay);
    out.push({
      tripId: `theo-${i}`,
      routeId: r.id,
      routeShortName: r.shortName,
      routeLongName: r.longName,
      routeColor: r.color,
      routeTextColor: r.textColor,
      routeType: r.type,
      category: r.category,
      directionId: t.directionId,
      headsign: t.headsign || r.longName,
      scheduledTime: expectedUnix,
      expectedTime: expectedUnix,
      delaySeconds: 0,
      delayMinutes: 0,
      waitMinutes: Math.max(0, Math.round((depSec - secOfDay) / 60)),
      isRealtime: false,
    });
  }
  return out.sort((a, b) => a.expectedTime - b.expectedTime).slice(0, 15);
}
