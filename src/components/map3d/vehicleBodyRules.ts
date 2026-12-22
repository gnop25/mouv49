export type VehicleBodyType = 'tram' | 'bus_articulated' | 'bus_standard';
export type ServiceDayMode = 'auto' | 'weekday' | 'sunday';

export interface VehicleDimensions {
  lengthM: number;
  widthM: number;
  heightM: number;
  halfLengthM: number;
  halfWidthM: number;
}

/**
 * Physical dimensions (meters) aligned with attached references:
 * - bus_articulated: ~18.2m double-body + central bellows + 3 axles (image_e15587)
 * - bus_standard: ~12.0m single rigid body + 2 axles (image_e1ac7e)
 * - tram: ~36.0m multi-section rail vehicle
 */
export const VEHICLE_DIMENSIONS_M: Record<VehicleBodyType, VehicleDimensions> = {
  bus_standard: {
    lengthM: 12.0,
    widthM: 2.55,
    heightM: 3.15,
    halfLengthM: 6.0,
    halfWidthM: 1.275,
  },
  bus_articulated: {
    lengthM: 18.2,
    widthM: 2.55,
    heightM: 3.22,
    halfLengthM: 9.1,
    halfWidthM: 1.275,
  },
  tram: {
    lengthM: 36.0,
    widthM: 2.85,
    heightM: 3.7,
    halfLengthM: 18.0,
    halfWidthM: 1.425,
  },
};

export interface ResolveVehicleBodyTypeInput {
  networkId: string;
  lineId: string;
  dayOfWeek: number; // 0 = Sunday, 1..6 = Monday..Saturday
  tripId?: string;
  blockId?: string;
  routeType?: number;
  vehicleType?: string;
  isSundayArticulatedOverride?: boolean;
}

const ARTICULATED_BUS_LINES = new Set(['1', '2', '3', '4']);
const MIXED_BUS_LINES = new Set(['7']);
const TRAM_LINE_LETTERS = new Set(['A', 'B', 'C']);

function hashDeterministic(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Normalizes line identifiers such as "01", "1.", "L2", "Ligne 4", " 7 " -> "1", "2", "4", "7".
 */
export function normalizeLineKey(rawLineId: string): string {
  const cleaned = (rawLineId || '')
    .trim()
    .toUpperCase()
    .replace(/^(?:LIGNE|LINE|BUS|TRAM)\s+/i, '')
    .replace(/\.+$/g, '')
    .trim();

  if (/^0+\d+$/.test(cleaned)) {
    return String(parseInt(cleaned, 10));
  }
  const lPrefixMatch = cleaned.match(/^L0*(\d{1,3})$/);
  if (lPrefixMatch) {
    return String(parseInt(lPrefixMatch[1], 10));
  }
  return cleaned;
}

/**
 * Returns the active Europe/Paris weekday index (0 = Sunday .. 6 = Saturday)
 * or overrides it for debug/simulation mode.
 */
export function resolveEffectiveDayOfWeek(mode: ServiceDayMode): number {
  if (mode === 'sunday') return 0;
  if (mode === 'weekday') return 1;
  try {
    const shortDay = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Europe/Paris',
      weekday: 'short',
    }).format(new Date());
    const map: Record<string, number> = {
      Sun: 0,
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6,
    };
    return map[shortDay] ?? new Date().getDay();
  } catch {
    return new Date().getDay();
  }
}

/**
 * Strict deterministic vehicle body-type resolver (ZERO color side-effects):
 * - Tram (A, B, C... or routeType 0/1): always 'tram' (unaffected by Sunday rule).
 * - Sunday (dayOfWeek === 0, no debug override): ZERO articulated buses -> 'bus_standard'.
 * - Monday–Saturday:
 *   - Lines 1, 2, 3, 4: 'bus_articulated'
 *   - Line 7: mixed (explicit vehicleType if present, else deterministic hash of blockId/tripId)
 *   - Lines 5, 6, 8, 9, 10, 11, 12, E20–E25, 30+, 101+ and all others: 'bus_standard'
 */
export function resolveVehicleBodyType(input: ResolveVehicleBodyTypeInput): VehicleBodyType {
  const {
    lineId,
    dayOfWeek,
    tripId,
    blockId,
    routeType,
    vehicleType,
    isSundayArticulatedOverride = false,
  } = input;

  const lineKey = normalizeLineKey(lineId);
  const rawType = (vehicleType || '').trim().toLowerCase();

  // 1. Trams always keep their dedicated rail body geometry
  if (
    routeType === 0 ||
    routeType === 1 ||
    rawType.includes('tram') ||
    rawType.includes('metro') ||
    (routeType == null && TRAM_LINE_LETTERS.has(lineKey))
  ) {
    return 'tram';
  }

  // 2. Sunday rule: NO articulated buses network-wide unless explicit debug override is enabled
  const isSunday = dayOfWeek === 0;
  if (isSunday && !isSundayArticulatedOverride) {
    return 'bus_standard';
  }

  // 3. Monday–Saturday strict assignment
  if (ARTICULATED_BUS_LINES.has(lineKey)) {
    return 'bus_articulated';
  }

  if (MIXED_BUS_LINES.has(lineKey)) {
    // Respect explicit fleet metadata when supplied
    if (
      rawType.includes('articul') ||
      rawType === '18m' ||
      rawType === 'g' ||
      rawType === 'ag'
    ) {
      return 'bus_articulated';
    }
    if (
      rawType.includes('standard') ||
      rawType === '12m' ||
      rawType === 'std'
    ) {
      return 'bus_standard';
    }
    // Deterministic stable assignment per service/block/trip
    const seed = `${input.networkId}:7:${(blockId || '').trim() || (tripId || '').trim() || lineId}`;
    return hashDeterministic(seed) % 2 === 0 ? 'bus_articulated' : 'bus_standard';
  }

  // Lines 5, 6, 8, 9, 10, 11, 12, E20–E25, 30+, 101+ and all others: standard rigid 12m
  return 'bus_standard';
}
