import fs from 'fs';
import path from 'path';
import readline from 'readline';
import { spawn } from 'child_process';
import {
  CityConfig,
  CityProvider,
  ensureCacheDir,
  getTodayGtfsDateStrings,
  parseCsvLine,
  parseTimeSec,
  RealtimeSnapshot,
  ScheduledTrip,
  StaticNetworkData,
} from './types';
import { fetchGtfsRtAlerts, fetchGtfsRtSnapshot } from './gtfsRt';

export const ANGERS_CONFIG: CityConfig = {
  id: 'angers',
  name: 'Angers',
  networkName: 'Irigo',
  region: 'Maine-et-Loire',
  center: [-0.5526, 47.4716],
  bounds: { minLat: 47.15, maxLat: 47.75, minLon: -1.05, maxLon: -0.05 },
  hasLiveVehiclePositions: true,
};

const ENDPOINTS = {
  vehiclePositionsUrl: 'https://ara-api.enroute.mobi/irigo/gtfs/vehicle-positions',
  tripUpdatesUrl: 'https://ara-api.enroute.mobi/irigo/gtfs/trip-updates',
  alertsUrl: 'https://notify.ratpdev.com/api/networks/RD%20ANGERS/alerts/gtfsrt',
};

const IRIGO_GTFS_URL = 'https://chouette.enroute.mobi/api/v1/datas/Irigo/gtfs.zip';
const SHAPES_CACHE_FILE = '/tmp/mouv49-gtfs-cache/angers-trips-shapes.v1.json';

let staticCache: StaticNetworkData | null = null;
let rtCache: RealtimeSnapshot | null = null;
let alertsCache: { alerts: any[]; lastFetched: number } | null = null;

async function streamZipEntry(zipPath: string, entryName: string, onLine: (line: string, idx: number) => void): Promise<boolean> {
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

async function resolveAngersZipPath(): Promise<{ zipPath: string; tempZip: boolean } | null> {
  let zipPath = path.join(process.cwd(), 'public/assets/aistudio/gtfs_f8f7be4e.zip');
  if (fs.existsSync(zipPath)) return { zipPath, tempZip: false };
  ensureCacheDir();
  zipPath = '/tmp/mouv49-gtfs-cache/angers-live.zip';
  const res = await fetch(IRIGO_GTFS_URL, { signal: AbortSignal.timeout(45000) });
  if (!res.ok) return null;
  fs.writeFileSync(zipPath, Buffer.from(await res.arrayBuffer()));
  return { zipPath, tempZip: true };
}

async function loadAngersTripsAndShapes(): Promise<{
  tripShapes: Record<string, string>;
  shapesById: Record<string, [number, number][]>;
}> {
  ensureCacheDir();
  if (fs.existsSync(SHAPES_CACHE_FILE)) {
    try {
      const stat = fs.statSync(SHAPES_CACHE_FILE);
      if (Date.now() - stat.mtimeMs < 12 * 3600 * 1000 && stat.size > 1000) {
        return JSON.parse(fs.readFileSync(SHAPES_CACHE_FILE, 'utf8'));
      }
    } catch {}
  }

  const resolved = await resolveAngersZipPath();
  if (!resolved) return { tripShapes: {}, shapesById: {} };
  const { zipPath, tempZip } = resolved;

  try {
    const tripShapes: Record<string, string> = {};
    let tCols: Record<string, number> = {};
    await streamZipEntry(zipPath, 'trips.txt', (line, idx) => {
      const parts = parseCsvLine(line);
      if (idx === 0) {
        parts.forEach((c, i) => { tCols[c.replace(/^\uFEFF/, '')] = i; });
        return;
      }
      const tid = parts[tCols.trip_id] || '';
      const sid = tCols.shape_id != null ? parts[tCols.shape_id] || '' : '';
      if (tid && sid) {
        tripShapes[tid] = sid;
      }
    });

    const rawShapes = new Map<string, { seq: number; lat: number; lon: number }[]>();
    let sCols: Record<string, number> = {};
    await streamZipEntry(zipPath, 'shapes.txt', (line, idx) => {
      const parts = parseCsvLine(line);
      if (idx === 0) {
        parts.forEach((c, i) => { sCols[c.replace(/^\uFEFF/, '')] = i; });
        return;
      }
      const sid = parts[sCols.shape_id] || '';
      const lat = parseFloat(parts[sCols.shape_pt_lat] || '');
      const lon = parseFloat(parts[sCols.shape_pt_lon] || '');
      if (!sid || !Number.isFinite(lat) || !Number.isFinite(lon)) return;
      let arr = rawShapes.get(sid);
      if (!arr) { arr = []; rawShapes.set(sid, arr); }
      arr.push({ seq: parseInt(parts[sCols.shape_pt_sequence] || '0', 10) || 0, lat, lon });
    });

    const shapesById: Record<string, [number, number][]> = {};
    for (const [sid, pts] of rawShapes.entries()) {
      if (pts.length < 2) continue;
      pts.sort((a, b) => a.seq - b.seq);
      const step = pts.length > 500 ? 2 : 1;
      const simplified: [number, number][] = [];
      for (let i = 0; i < pts.length; i += step) {
        simplified.push([Number(pts[i].lat.toFixed(5)), Number(pts[i].lon.toFixed(5))]);
      }
      const last = pts[pts.length - 1];
      simplified.push([Number(last.lat.toFixed(5)), Number(last.lon.toFixed(5))]);
      shapesById[sid] = simplified;
    }

    const out = { tripShapes, shapesById };
    try {
      fs.writeFileSync(SHAPES_CACHE_FILE, JSON.stringify(out));
    } catch {}
    return out;
  } finally {
    if (tempZip) {
      try { fs.unlinkSync(zipPath); } catch {}
    }
  }
}

async function loadAngersTodaySchedule(routes: any[]): Promise<{
  serviceDateYmd: string;
  serviceDayLabel: string;
  activeRouteIdsToday: string[];
  scheduledTrips: ScheduledTrip[];
}> {
  ensureCacheDir();
  const { yyyymmdd, dayCol, dayLabelFr } = getTodayGtfsDateStrings();
  const schedCacheFile = `/tmp/mouv49-gtfs-cache/angers-schedule-${yyyymmdd}.v1.json`;
  if (fs.existsSync(schedCacheFile)) {
    try {
      const stat = fs.statSync(schedCacheFile);
      if (stat.size > 200) {
        return JSON.parse(fs.readFileSync(schedCacheFile, 'utf8'));
      }
    } catch {}
  }

  const resolved = await resolveAngersZipPath();
  if (!resolved) {
    return { serviceDateYmd: yyyymmdd, serviceDayLabel: dayLabelFr, activeRouteIdsToday: [], scheduledTrips: [] };
  }
  const { zipPath, tempZip } = resolved;

  try {
    const routeById = new Map<string, any>();
    for (const r of routes) {
      routeById.set(r.id, r);
      routeById.set(String(r.id).replace(/^0+/, ''), r);
      routeById.set(r.shortName, r);
    }

    // 1. Active GTFS services for Europe/Paris today
    const activeServices = new Set<string>();
    let cCols: Record<string, number> = {};
    await streamZipEntry(zipPath, 'calendar.txt', (line, idx) => {
      const parts = parseCsvLine(line);
      if (idx === 0) {
        parts.forEach((c, i) => { cCols[c.replace(/^\uFEFF/, '')] = i; });
        return;
      }
      const sid = parts[cCols.service_id] || '';
      const start = parts[cCols.start_date] || '00000000';
      const end = parts[cCols.end_date] || '99999999';
      if (sid && parts[cCols[dayCol]] === '1' && yyyymmdd >= start && yyyymmdd <= end) {
        activeServices.add(sid);
      }
    });

    let cdCols: Record<string, number> = {};
    await streamZipEntry(zipPath, 'calendar_dates.txt', (line, idx) => {
      const parts = parseCsvLine(line);
      if (idx === 0) {
        parts.forEach((c, i) => { cdCols[c.replace(/^\uFEFF/, '')] = i; });
        return;
      }
      if (parts[cdCols.date] === yyyymmdd) {
        const sid = parts[cdCols.service_id] || '';
        if (parts[cdCols.exception_type] === '1') activeServices.add(sid);
        else if (parts[cdCols.exception_type] === '2') activeServices.delete(sid);
      }
    });

    // 2. Active trips & active route IDs today
    const activeTripMeta = new Map<string, { routeId: string; dirId: number; headsign: string; shapeId: string }>();
    const activeRouteSet = new Set<string>();
    let tCols: Record<string, number> = {};
    await streamZipEntry(zipPath, 'trips.txt', (line, idx) => {
      const parts = parseCsvLine(line);
      if (idx === 0) {
        parts.forEach((c, i) => { tCols[c.replace(/^\uFEFF/, '')] = i; });
        return;
      }
      const serviceId = parts[tCols.service_id] || '';
      if (!activeServices.has(serviceId)) return;
      const tid = parts[tCols.trip_id] || '';
      const rawRid = parts[tCols.route_id] || '';
      if (!tid || !rawRid) return;
      const matched =
        routeById.get(rawRid) ||
        routeById.get(rawRid.replace(/^0+/, '')) ||
        null;
      const routeId = matched ? matched.id : rawRid;
      activeRouteSet.add(routeId);
      // Cap stored stop_times trips to keep RAM/cache fast on heavy weekday schedules (still covers all frequent routes)
      if (activeTripMeta.size < 4500) {
        activeTripMeta.set(tid, {
          routeId,
          dirId: parseInt(parts[tCols.direction_id] || '0', 10) || 0,
          headsign: tCols.trip_headsign != null ? parts[tCols.trip_headsign] || '' : '',
          shapeId: tCols.shape_id != null ? parts[tCols.shape_id] || '' : '',
        });
      }
    });

    // 3. Real stop_times for active trips today
    const tripStopTimes = new Map<string, { seq: number; stopId: string; sec: number }[]>();
    let stCols: Record<string, number> = {};
    await streamZipEntry(zipPath, 'stop_times.txt', (line, idx) => {
      const parts = parseCsvLine(line);
      if (idx === 0) {
        parts.forEach((c, i) => { stCols[c.replace(/^\uFEFF/, '')] = i; });
        return;
      }
      const tid = parts[stCols.trip_id] || '';
      if (!activeTripMeta.has(tid)) return;
      const stopId = parts[stCols.stop_id] || '';
      const sec = parseTimeSec(parts[stCols.departure_time] || parts[stCols.arrival_time] || '');
      if (!stopId || sec < 0) return;
      let arr = tripStopTimes.get(tid);
      if (!arr) { arr = []; tripStopTimes.set(tid, arr); }
      arr.push({
        seq: parseInt(parts[stCols.stop_sequence] || '0', 10) || 0,
        stopId,
        sec,
      });
    });

    const scheduledTrips: ScheduledTrip[] = [];
    for (const [tid, list] of tripStopTimes.entries()) {
      if (list.length < 2) continue;
      list.sort((a, b) => a.seq - b.seq);
      const meta = activeTripMeta.get(tid)!;
      scheduledTrips.push({
        routeId: meta.routeId,
        directionId: meta.dirId,
        headsign: meta.headsign,
        shapeId: meta.shapeId,
        stopIds: list.map((x) => x.stopId),
        timesSec: list.map((x) => x.sec),
      });
    }

    const out = {
      serviceDateYmd: yyyymmdd,
      serviceDayLabel: dayLabelFr,
      activeRouteIdsToday: Array.from(activeRouteSet),
      scheduledTrips,
    };
    try {
      fs.writeFileSync(schedCacheFile, JSON.stringify(out));
    } catch {}
    return out;
  } finally {
    if (tempZip) {
      try { fs.unlinkSync(zipPath); } catch {}
    }
  }
}

export const angersProvider: CityProvider = {
  config: ANGERS_CONFIG,

  async getStaticData(): Promise<StaticNetworkData> {
    const { yyyymmdd } = getTodayGtfsDateStrings();
    if (staticCache && staticCache.serviceDateYmd === yyyymmdd) return staticCache;
    const dataPath = path.join(process.cwd(), 'src/data/gtfs-data.json');
    if (!fs.existsSync(dataPath)) {
      throw new Error('Fichier GTFS Irigo Angers introuvable.');
    }
    const parsed: StaticNetworkData = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
    try {
      const [{ tripShapes, shapesById }, sched] = await Promise.all([
        loadAngersTripsAndShapes(),
        loadAngersTodaySchedule(parsed.routes || []),
      ]);
      parsed.tripShapes = tripShapes;
      parsed.shapesById = shapesById;
      parsed.activeRouteIdsToday = sched.activeRouteIdsToday;
      parsed.scheduledTrips = sched.scheduledTrips;
      parsed.serviceDateYmd = sched.serviceDateYmd;
      parsed.serviceDayLabel = sched.serviceDayLabel;
    } catch (err) {
      console.warn('[Angers] Impossible de charger les horaires/shapes GTFS complets:', err);
    }
    staticCache = parsed;
    return staticCache!;
  },

  async getRealtimeData(): Promise<RealtimeSnapshot> {
    const now = Date.now();
    if (rtCache && now - rtCache.lastFetched < 4000) return rtCache;
    const staticData = await this.getStaticData();
    rtCache = await fetchGtfsRtSnapshot(staticData, ENDPOINTS);
    return rtCache;
  },

  async getAlerts(): Promise<any[]> {
    const now = Date.now();
    if (alertsCache && now - alertsCache.lastFetched < 25000) return alertsCache.alerts;
    const staticData = await this.getStaticData();
    const alerts = await fetchGtfsRtAlerts(staticData, ENDPOINTS.alertsUrl);
    alertsCache = { alerts, lastFetched: now };
    return alerts;
  },
};
