import { CityId, RouteItem, StopItem } from '../types';

interface CachedCityMeta {
  savedAt: number;
  routes: RouteItem[];
  stopsSample?: StopItem[];
}

const CACHE_PREFIX = 'mouv49_meta_v1_';
const CACHE_TTL_MS = 1000 * 60 * 60 * 12; // 12h

export function readCachedCityRoutes(cityId: CityId): RouteItem[] | null {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${cityId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedCityMeta;
    if (!parsed || !Array.isArray(parsed.routes)) return null;
    if (Date.now() - parsed.savedAt > CACHE_TTL_MS) return null;
    return parsed.routes;
  } catch {
    return null;
  }
}

export function writeCachedCityRoutes(cityId: CityId, routes: RouteItem[]): void {
  try {
    if (!Array.isArray(routes) || routes.length === 0) return;
    // Strip verbose directions arrays beyond first summary to stay well inside localStorage quota
    const compact = routes.slice(0, 260).map((r) => ({
      id: r.id,
      shortName: r.shortName,
      longName: r.longName,
      type: r.type,
      color: r.color,
      textColor: r.textColor,
      category: r.category,
    }));
    const payload: CachedCityMeta = { savedAt: Date.now(), routes: compact };
    localStorage.setItem(`${CACHE_PREFIX}${cityId}`, JSON.stringify(payload));
  } catch {
    // Quota exceeded gracefully ignored
  }
}
