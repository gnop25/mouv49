import fs from 'fs';
import path from 'path';
import {
  buildTheoreticalVehicles,
  CityConfig,
  CityProvider,
  RealtimeSnapshot,
  ScheduledTrip,
  StaticNetworkData,
} from './types';

export const PARIS_CONFIG: CityConfig = {
  id: 'paris',
  name: 'Paris',
  networkName: 'IDFM / RATP',
  region: 'Île-de-France',
  center: [2.3488, 48.8534],
  bounds: { minLat: 48.80, maxLat: 48.92, minLon: 2.22, maxLon: 2.45 },
  hasLiveVehiclePositions: false,
};

const CACHE_FILE = '/tmp/mouv49-gtfs-cache/paris.v3.json';
let staticMemCache: StaticNetworkData | null = null;
let staticPromise: Promise<StaticNetworkData> | null = null;

function mapIdfmType(rawType?: string): number {
  const t = (rawType || '').toLowerCase();
  if (t.includes('tram')) return 0;
  if (t.includes('subway') || t.includes('metro')) return 1;
  if (t.includes('rail')) return 2;
  return 3;
}

function defaultColorForType(type: number): string {
  if (type === 0) return '#0064B0';
  if (type === 1) return '#FFBE00';
  return '#008E8C';
}

function buildParisScheduledTrips(
  routes: any[],
  stopsMap: Map<string, any>
): ScheduledTrip[] {
  const trips: ScheduledTrip[] = [];
  const startDay = 5 * 3600;
  const endDay = 24 * 3600;

  for (const r of routes) {
    if (r.type !== 0 && r.type !== 3) continue;
    const stopIds: string[] = r.directions?.['0']?.stopIds || [];
    if (stopIds.length < 2) continue;

    const picked: string[] = [];
    const step = Math.max(1, Math.floor(stopIds.length / 10));
    for (let i = 0; i < stopIds.length; i += step) {
      if (stopsMap.has(stopIds[i])) picked.push(stopIds[i]);
    }
    const lastId = stopIds[stopIds.length - 1];
    if (picked[picked.length - 1] !== lastId && stopsMap.has(lastId)) {
      picked.push(lastId);
    }
    if (picked.length < 2) continue;

    const headwaySec = r.type === 0 ? 480 : 720;
    const legSec = 95;
    let tripIdx = 0;
    for (let dep = startDay; dep < endDay; dep += headwaySec) {
      if (trips.length >= 3600) break;
      const forward = tripIdx % 2 === 0;
      const seqIds = forward ? picked : [...picked].reverse();
      const dirId = forward ? 0 : 1;
      trips.push({
        routeId: r.id,
        directionId: dirId,
        headsign: r.directions?.['0']?.headsign || r.longName,
        shapeId: `paris:${r.id}:${dirId}`,
        stopIds: seqIds,
        timesSec: seqIds.map((_sid, idx) => dep + idx * legSec),
      });
      tripIdx++;
    }
  }
  return trips;
}

async function buildParisStatic(): Promise<StaticNetworkData> {
  if (fs.existsSync(CACHE_FILE)) {
    const stat = fs.statSync(CACHE_FILE);
    if (Date.now() - stat.mtimeMs < 24 * 3600 * 1000 && stat.size > 1000) {
      return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
    }
  }

  const tracesUrl =
    'https://data.iledefrance-mobilites.fr/api/explore/v2.1/catalog/datasets/traces-des-lignes-de-transport-en-commun-idfm/exports/json?where=in_bbox(shape%2C%2048.815%2C%202.25%2C%2048.905%2C%202.42)&limit=220';
  const stopsUrl =
    'https://data.iledefrance-mobilites.fr/api/explore/v2.1/catalog/datasets/arrets-lignes/exports/json?where=in_bbox(pointgeo%2C%2048.815%2C%202.25%2C%2048.905%2C%202.42)&limit=4500';

  const [trRes, stRes] = await Promise.all([
    fetch(tracesUrl, { signal: AbortSignal.timeout(20000) }),
    fetch(stopsUrl, { signal: AbortSignal.timeout(20000) }),
  ]);
  if (!trRes.ok || !stRes.ok) {
    throw new Error(`Flux OpenData IDFM Paris indisponible (HTTP ${trRes.status}/${stRes.status})`);
  }

  const [traces, rawStops] = await Promise.all([trRes.json(), stRes.json()]);
  const routesMap = new Map<string, any>();
  const shapes: Record<string, Record<string, [number, number][]>> = {};

  for (const row of Array.isArray(traces) ? traces : []) {
    const id = String(row.route_id || '').trim();
    if (!id) continue;
    const type = mapIdfmType(row.route_type);
    const shortName = String(row.route_short_name || id).trim();
    const longName = String(row.route_long_name || shortName).trim();
    const rawCol = String(row.route_color || '').replace('#', '').trim();
    const color = /^[0-9A-Fa-f]{6}$/.test(rawCol) ? `#${rawCol}` : defaultColorForType(type);

    if (!routesMap.has(id)) {
      routesMap.set(id, {
        id,
        shortName,
        longName,
        type,
        color,
        textColor: '#FFFFFF',
        category: type === 0 ? 'tram' : 'majeure',
        directions: {},
      });
    }

    const geom = row.shape?.geometry;
    const segments: number[][][] = [];
    if (geom?.type === 'LineString' && Array.isArray(geom.coordinates)) {
      segments.push(geom.coordinates);
    } else if (geom?.type === 'MultiLineString' && Array.isArray(geom.coordinates)) {
      for (const seg of geom.coordinates) {
        if (Array.isArray(seg) && seg.length >= 2) segments.push(seg);
      }
    }
    if (segments.length > 0) {
      if (!shapes[id]) shapes[id] = {};
      segments.forEach((seg, segIdx) => {
        const step = seg.length > 350 ? 2 : 1;
        const simplified: [number, number][] = [];
        for (let i = 0; i < seg.length; i += step) {
          const [lon, lat] = seg[i];
          simplified.push([Number(lat.toFixed(5)), Number(lon.toFixed(5))]);
        }
        const last = seg[seg.length - 1];
        simplified.push([Number(last[1].toFixed(5)), Number(last[0].toFixed(5))]);
        const key = segIdx === 0 ? '0' : `0_b${segIdx}`;
        if (!shapes[id][key] || simplified.length > shapes[id][key].length) {
          shapes[id][key] = simplified;
        }
      });
    }
  }

  const stopsMap = new Map<string, any>();
  const routeStops = new Map<string, Set<string>>();

  for (const row of Array.isArray(rawStops) ? rawStops : []) {
    const sid = String(row.stop_id || '').trim();
    const rid = String(row.id || '').trim();
    const lat = parseFloat(row.stop_lat);
    const lon = parseFloat(row.stop_lon);
    if (!sid || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    let stopObj = stopsMap.get(sid);
    if (!stopObj) {
      stopObj = {
        id: sid,
        code: sid.split(':').pop() || '',
        name: String(row.stop_name || sid).trim(),
        lat,
        lon,
        wheelchair: 0,
        routes: [],
      };
      stopsMap.set(sid, stopObj);
    }

    const r = routesMap.get(rid);
    if (r) {
      if (!stopObj.routes.some((x: any) => x.id === r.id)) {
        stopObj.routes.push({
          id: r.id,
          shortName: r.shortName,
          color: r.color,
          textColor: r.textColor,
          type: r.type,
          category: r.category,
        });
      }
      let set = routeStops.get(r.id);
      if (!set) {
        set = new Set();
        routeStops.set(r.id, set);
      }
      set.add(sid);
    }
  }

  for (const [rid, set] of routeStops.entries()) {
    const r = routesMap.get(rid);
    if (!r) continue;
    const list = Array.from(set);
    const shapePts = shapes[rid]?.['0'];
    if (shapePts && shapePts.length >= 2) {
      list.sort((aId, bId) => {
        const sA = stopsMap.get(aId);
        const sB = stopsMap.get(bId);
        if (!sA || !sB) return 0;
        let idxA = 0;
        let minA = Infinity;
        let idxB = 0;
        let minB = Infinity;
        for (let i = 0; i < shapePts.length; i++) {
          const dA = (shapePts[i][0] - sA.lat) ** 2 + (shapePts[i][1] - sA.lon) ** 2;
          if (dA < minA) { minA = dA; idxA = i; }
          const dB = (shapePts[i][0] - sB.lat) ** 2 + (shapePts[i][1] - sB.lon) ** 2;
          if (dB < minB) { minB = dB; idxB = i; }
        }
        return idxA - idxB;
      });
    }
    r.directions['0'] = {
      directionId: 0,
      headsign: r.longName || `Ligne ${r.shortName}`,
      stopIds: list,
    };
    r.directions['1'] = {
      directionId: 1,
      headsign: r.longName || `Ligne ${r.shortName}`,
      stopIds: [...list].reverse(),
    };
  }

  const routes = Array.from(routesMap.values())
    .filter((r) => shapes[r.id]?.['0']?.length >= 2)
    .sort((a, b) =>
      a.type !== b.type ? a.type - b.type : a.shortName.localeCompare(b.shortName, undefined, { numeric: true })
    );

  const stops = Array.from(stopsMap.values());
  const scheduledTrips = buildParisScheduledTrips(routes, stopsMap);
  const shapesById: Record<string, [number, number][]> = {};
  for (const r of routes) {
    const basePts = shapes[r.id]?.['0'];
    if (basePts && basePts.length >= 2) {
      shapesById[`paris:${r.id}:0`] = basePts;
      shapesById[`paris:${r.id}:1`] = [...basePts].reverse();
    }
  }

  const result: StaticNetworkData = {
    agency: {
      id: 'PARIS',
      name: 'IDFM / RATP Paris',
      url: 'https://www.iledefrance-mobilites.fr/',
      timezone: 'Europe/Paris',
      city: 'Paris',
    },
    categories: [
      { id: 'all', label: 'Toutes les lignes', count: routes.length },
      { id: 'tram', label: 'Tramway / Métro', count: routes.filter((r) => r.type === 0 || r.type === 1).length },
      { id: 'majeure', label: 'Lignes Bus', count: routes.filter((r) => r.type === 3).length },
    ],
    routes,
    stops,
    shapes,
    shapesById,
    scheduledTrips,
  };

  try {
    fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
    fs.writeFileSync(CACHE_FILE, JSON.stringify(result));
  } catch {}
  return result;
}

export const parisProvider: CityProvider = {
  config: PARIS_CONFIG,

  async getStaticData(): Promise<StaticNetworkData> {
    if (staticMemCache) return staticMemCache;
    if (!staticPromise) {
      staticPromise = buildParisStatic()
        .then((d) => {
          staticMemCache = d;
          return d;
        })
        .finally(() => {
          staticPromise = null;
        });
    }
    return staticPromise;
  },

  async getRealtimeData(): Promise<RealtimeSnapshot> {
    const staticData = await this.getStaticData();
    const vehicles = buildTheoreticalVehicles(staticData);
    const tramCount = vehicles.filter((v) => v.routeType === 0).length;
    return {
      vehicles,
      tripUpdates: new Map(),
      timestamp: Math.floor(Date.now() / 1000),
      tramCount,
      busCount: vehicles.length - tramCount,
      lastFetched: Date.now(),
      isTheoretical: true,
    };
  },

  async getAlerts(): Promise<any[]> {
    return [];
  },
};
