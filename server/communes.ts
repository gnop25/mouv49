import fs from 'fs';
import path from 'path';
import { CityId, ensureCacheDir } from './providers/types';

const CACHE_DIR = '/tmp/mouv49-gtfs-cache';

const CITY_DEPTS: Record<CityId, string[]> = {
  angers: ['49'],
  saumur: ['49'],
  cholet: ['49'],
  nantes: ['44'],
  lemans: ['72'],
  rennes: ['35'],
  laroche: ['85'],
  montpellier: ['34'],
  paris: ['75', '92', '93', '94', '91', '95', '77', '78'],
  aleop: ['44', '49', '53', '72', '85'],
};

interface CommunePoly {
  nom: string;
  minLon: number;
  maxLon: number;
  minLat: number;
  maxLat: number;
  rings: number[][][][]; // MultiPolygon-normalized: array of polygons, each array of rings [lon, lat][]
}

const deptPolyCache = new Map<string, CommunePoly[]>();
const cityStopCommunesCache = new Map<CityId, Record<string, string>>();

function pointInRing(lon: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInCommune(lon: number, lat: number, c: CommunePoly): boolean {
  if (lon < c.minLon || lon > c.maxLon || lat < c.minLat || lat > c.maxLat) return false;
  for (const poly of c.rings) {
    if (!poly.length) continue;
    if (pointInRing(lon, lat, poly[0])) {
      let inHole = false;
      for (let h = 1; h < poly.length; h++) {
        if (pointInRing(lon, lat, poly[h])) {
          inHole = true;
          break;
        }
      }
      if (!inHole) return true;
    }
  }
  return false;
}

async function loadDeptCommunes(dept: string): Promise<CommunePoly[]> {
  const mem = deptPolyCache.get(dept);
  if (mem) return mem;

  ensureCacheDir();
  const cachePath = path.join(CACHE_DIR, `communes-dept-${dept}.v1.json`);
  let rawArr: any[] | null = null;

  if (fs.existsSync(cachePath)) {
    try {
      const stat = fs.statSync(cachePath);
      if (Date.now() - stat.mtimeMs < 14 * 24 * 3600 * 1000 && stat.size > 500) {
        rawArr = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      }
    } catch {}
  }

  if (!rawArr) {
    const res = await fetch(
      `https://geo.api.gouv.fr/departements/${encodeURIComponent(dept)}/communes?fields=nom,contour`,
      { signal: AbortSignal.timeout(10000) }
    );
    if (!res.ok) return [];
    rawArr = await res.json();
    try {
      fs.writeFileSync(cachePath, JSON.stringify(rawArr));
    } catch {}
  }

  const parsed: CommunePoly[] = [];
  for (const item of rawArr || []) {
    const nom = String(item?.nom || '').trim();
    const geom = item?.contour;
    if (!nom || !geom) continue;
    const rings: number[][][][] =
      geom.type === 'Polygon'
        ? [geom.coordinates]
        : geom.type === 'MultiPolygon'
          ? geom.coordinates
          : [];
    if (rings.length === 0) continue;

    let minLon = Infinity;
    let maxLon = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (const poly of rings) {
      for (const ring of poly) {
        for (const pt of ring) {
          if (pt[0] < minLon) minLon = pt[0];
          if (pt[0] > maxLon) maxLon = pt[0];
          if (pt[1] < minLat) minLat = pt[1];
          if (pt[1] > maxLat) maxLat = pt[1];
        }
      }
    }
    parsed.push({ nom, minLon, maxLon, minLat, maxLat, rings });
  }

  deptPolyCache.set(dept, parsed);
  return parsed;
}

export async function getStopCommunesMap(
  cityId: CityId,
  stops: Array<{ id: string; lat: number; lon: number; commune?: string }>
): Promise<Record<string, string>> {
  const mem = cityStopCommunesCache.get(cityId);
  if (mem) return mem;

  ensureCacheDir();
  const cachePath = path.join(CACHE_DIR, `stop-communes-${cityId}.v1.json`);
  if (fs.existsSync(cachePath)) {
    try {
      const stat = fs.statSync(cachePath);
      if (Date.now() - stat.mtimeMs < 14 * 24 * 3600 * 1000 && stat.size > 10) {
        const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
        cityStopCommunesCache.set(cityId, parsed);
        return parsed;
      }
    } catch {}
  }

  const depts = CITY_DEPTS[cityId] || [];
  if (depts.length === 0 || stops.length === 0) return {};

  try {
    const allPolys: CommunePoly[] = [];
    // Load primary depts first
    const primaryDepts = cityId === 'paris' ? ['75', '92', '93', '94'] : depts;
    const loadedPrimary = await Promise.allSettled(primaryDepts.map((d) => loadDeptCommunes(d)));
    for (const r of loadedPrimary) {
      if (r.status === 'fulfilled') allPolys.push(...r.value);
    }

    const result: Record<string, string> = {};
    const unmatched: typeof stops = [];

    for (const s of stops) {
      if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon)) continue;
      let found: string | undefined;
      for (const poly of allPolys) {
        if (pointInCommune(s.lon, s.lat, poly)) {
          found = poly.nom;
          break;
        }
      }
      if (found) result[s.id] = found;
      else unmatched.push(s);
    }

    // For Paris outer-ring stops if any remain unmatched
    if (cityId === 'paris' && unmatched.length > 0) {
      const outer = ['91', '95', '77', '78'];
      const loadedOuter = await Promise.allSettled(outer.map((d) => loadDeptCommunes(d)));
      const outerPolys: CommunePoly[] = [];
      for (const r of loadedOuter) {
        if (r.status === 'fulfilled') outerPolys.push(...r.value);
      }
      for (const s of unmatched) {
        for (const poly of outerPolys) {
          if (pointInCommune(s.lon, s.lat, poly)) {
            result[s.id] = poly.nom;
            break;
          }
        }
      }
    }

    if (Object.keys(result).length > 0) {
      cityStopCommunesCache.set(cityId, result);
      try {
        fs.writeFileSync(cachePath, JSON.stringify(result));
      } catch {}
    }
    return result;
  } catch (err) {
    console.warn(`[Communes:${cityId}] Enrichment skipped:`, err);
    return {};
  }
}

export async function enrichStopsWithCommunes<T extends { id: string; lat: number; lon: number; commune?: string }>(
  cityId: CityId,
  stops: T[]
): Promise<T[]> {
  if (!stops || stops.length === 0) return stops;
  const map = await getStopCommunesMap(cityId, stops);
  if (Object.keys(map).length === 0) return stops;
  return stops.map((s) => (map[s.id] ? { ...s, commune: map[s.id] } : s));
}

const cityCommunesGeoCache = new Map<CityId, { polygons: any; labels: any }>();

function simplifyRing(ring: number[][], maxPts = 90): number[][] {
  if (ring.length <= maxPts) {
    return ring.map(([lon, lat]) => [Number(lon.toFixed(5)), Number(lat.toFixed(5))]);
  }
  const step = Math.max(1, Math.floor((ring.length - 1) / (maxPts - 1)));
  const out: number[][] = [];
  for (let i = 0; i < ring.length - 1; i += step) {
    out.push([Number(ring[i][0].toFixed(5)), Number(ring[i][1].toFixed(5))]);
  }
  const first = out[0];
  out.push([first[0], first[1]]);
  return out.length >= 4 ? out : ring.map(([lon, lat]) => [Number(lon.toFixed(5)), Number(lat.toFixed(5))]);
}

function computeCommuneCentroid(c: CommunePoly): [number, number] {
  const outer = c.rings[0]?.[0];
  if (outer && outer.length > 0) {
    let sumLon = 0;
    let sumLat = 0;
    for (const pt of outer) {
      sumLon += pt[0];
      sumLat += pt[1];
    }
    return [Number((sumLon / outer.length).toFixed(5)), Number((sumLat / outer.length).toFixed(5))];
  }
  return [(c.minLon + c.maxLon) / 2, (c.minLat + c.maxLat) / 2];
}

export async function getServedCommunesGeoJson(
  cityId: CityId,
  stops: Array<{ id: string; lat: number; lon: number; commune?: string }>
): Promise<{ polygons: { type: 'FeatureCollection'; features: any[] }; labels: { type: 'FeatureCollection'; features: any[] } }> {
  const cached = cityCommunesGeoCache.get(cityId);
  if (cached) return cached;

  const stopCommuneMap = await getStopCommunesMap(cityId, stops);
  const servedNames = new Set<string>();
  for (const s of stops) {
    const cName = stopCommuneMap[s.id] || s.commune;
    if (cName) servedNames.add(cName);
  }

  const empty = {
    polygons: { type: 'FeatureCollection' as const, features: [] as any[] },
    labels: { type: 'FeatureCollection' as const, features: [] as any[] },
  };
  if (servedNames.size === 0) return empty;

  const depts = CITY_DEPTS[cityId] || [];
  const loaded = await Promise.allSettled(depts.map((d) => loadDeptCommunes(d)));
  const polyFeatures: any[] = [];
  const labelFeatures: any[] = [];
  const added = new Set<string>();

  for (const res of loaded) {
    if (res.status !== 'fulfilled') continue;
    for (const c of res.value) {
      if (!servedNames.has(c.nom) || added.has(c.nom)) continue;
      added.add(c.nom);

      const maxRingPts = cityId === 'aleop' ? 32 : 90;
      const coordinates = c.rings.map((poly) => poly.map((ring) => simplifyRing(ring, maxRingPts)));
      polyFeatures.push({
        type: 'Feature',
        properties: { nom: c.nom },
        geometry: coordinates.length === 1
          ? { type: 'Polygon', coordinates: coordinates[0] }
          : { type: 'MultiPolygon', coordinates },
      });

      labelFeatures.push({
        type: 'Feature',
        properties: { nom: c.nom },
        geometry: { type: 'Point', coordinates: computeCommuneCentroid(c) },
      });
    }
  }

  const out = {
    polygons: { type: 'FeatureCollection' as const, features: polyFeatures },
    labels: { type: 'FeatureCollection' as const, features: labelFeatures },
  };
  if (polyFeatures.length > 0) {
    cityCommunesGeoCache.set(cityId, out);
  }
  return out;
}
