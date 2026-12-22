import { CityId, RouteCategory } from '../types';

export type MapModeFilter = 'all' | 'tram' | 'bus';
export type NormalizedTransportMode = 'tram' | 'bus' | 'metro' | 'rail' | 'car';

export interface ModeLike {
  type?: number | null;
  routeType?: number | null;
  shortName?: string | null;
  routeShortName?: string | null;
  category?: RouteCategory | string | null;
  mode?: string | null;
}

/**
 * Canonical transport mode normalizer shared across ALL Mouv49 networks
 * (modeled after Angers / Irigo GTFS conventions).
 * Strictly distinguishes tramway from bus/car/metro/rail so filtering never leaks.
 */
export function normalizeTransportMode(
  raw: ModeLike | null | undefined,
  cityId?: CityId | string | null
): NormalizedTransportMode {
  if (!raw) return 'bus';

  const explicitType =
    typeof raw.type === 'number' && Number.isFinite(raw.type)
      ? raw.type
      : typeof raw.routeType === 'number' && Number.isFinite(raw.routeType)
        ? raw.routeType
        : null;

  const shortName = String(raw.shortName || raw.routeShortName || '').trim().toUpperCase();
  const cat = String(raw.category || '').trim().toLowerCase();
  const modeStr = String(raw.mode || '').trim().toLowerCase();

  // 1. Standard & extended GTFS route_type takes absolute precedence
  if (explicitType !== null) {
    if (explicitType === 0 || (explicitType >= 900 && explicitType < 1000)) return 'tram';
    if (explicitType === 1 || (explicitType >= 400 && explicitType < 500)) return 'metro';
    if (explicitType === 2 || (explicitType >= 100 && explicitType < 200)) return 'rail';
    if (explicitType === 3 || (explicitType >= 700 && explicitType < 800)) {
      if (cityId === 'aleop') return 'car';
      return 'bus';
    }
    if (explicitType >= 200 && explicitType < 300) return 'car';
  }

  // 2. Explicit normalized category/mode strings
  if (cat === 'tram' || modeStr === 'tram' || modeStr === 'tramway') return 'tram';
  if (cat === 'metro' || modeStr === 'metro') return 'metro';
  if (cat === 'rail' || modeStr === 'rail' || modeStr === 'rer') return 'rail';
  if (modeStr === 'car' || cityId === 'aleop') return 'car';

  // 3. Canonical Angers / Irigo shortName fallback ONLY when route_type is absent
  if (explicitType === null && cityId === 'angers' && (shortName === 'A' || shortName === 'B' || shortName === 'C')) {
    return 'tram';
  }

  return 'bus';
}

/**
 * Strict mode filter predicate:
 *  - 'all'  : show every mode of the active network
 *  - 'tram' : ONLY tramway (zero bus, zero car, zero shuttle, zero metro)
 *  - 'bus'  : ONLY bus / car (zero tram, zero metro, zero rail)
 */
export function matchesModeFilter(
  mode: NormalizedTransportMode,
  filter: MapModeFilter
): boolean {
  if (filter === 'all') return true;
  if (filter === 'tram') return mode === 'tram';
  if (filter === 'bus') return mode === 'bus' || mode === 'car';
  return true;
}

export function itemMatchesModeFilter(
  raw: ModeLike | null | undefined,
  filter: MapModeFilter,
  cityId?: CityId | string | null
): boolean {
  if (filter === 'all') return true;
  return matchesModeFilter(normalizeTransportMode(raw, cityId), filter);
}

export function isTramMode(
  raw: ModeLike | null | undefined,
  cityId?: CityId | string | null
): boolean {
  return normalizeTransportMode(raw, cityId) === 'tram';
}
