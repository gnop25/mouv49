import { CityId, RouteCategory, RouteItem } from '../types';

export interface CityScreenCategory {
  id: string;
  label: string;
  match: (route: RouteItem) => boolean;
}

export type LineSortGroup = 'tram' | 'urbain' | 'express' | 'suburbain' | 'scolaire';

export const LINE_SORT_GROUP_LABELS: Record<LineSortGroup, string> = {
  tram: 'Tram',
  urbain: 'Urbain',
  express: 'Express',
  suburbain: 'Suburbain',
  scolaire: 'Scolaire',
};

const LINE_GROUP_ORDER: Record<LineSortGroup, number> = {
  tram: 0,
  urbain: 1,
  express: 2,
  suburbain: 3,
  scolaire: 4,
};

/**
 * Classifies a route into its canonical strict display group:
 *  0. tram       : A, B, C (and tram/metro rail lines)
 *  1. urbain     : 1 → 12 (and compact urban numeric < 20)
 *  2. express    : E20 → E25 (and other E* numeric express routes, immediately before 30)
 *  3. suburbain  : 30 → 99 (suburban lines 30, 31, 32… 42, etc.)
 *  4. scolaire   : 101+ / SCO / school circuits / remaining special lines
 */
export function getLineSortGroup(route: Pick<RouteItem, 'shortName' | 'type' | 'category'>): LineSortGroup {
  const sn = (route.shortName || '').trim().toUpperCase();

  // Group 0: Tram / lettered core rail (A, B, C…)
  if (route.type === 0 || route.type === 1 || /^[A-D]$/.test(sn)) {
    return 'tram';
  }

  // Group 2: Express (E20 → E25, E*, Chrono C*)
  if (/^E\d+[A-Z]?$/.test(sn) || route.category === 'express') {
    return 'express';
  }

  // Numeric parsing for strict 1–12 vs 30+ vs 101+ order
  const numMatch = sn.match(/^(\d+)/);
  if (numMatch) {
    const n = parseInt(numMatch[1], 10);
    if (n >= 100) return 'scolaire';
    if (n >= 30) return 'suburbain';
    if (n >= 1 && n < 30) return 'urbain';
  }

  if (route.category === 'suburbaine') return 'suburbain';
  if (route.category === 'scolaire' || route.category === 'sco' || sn === 'SCO') return 'scolaire';
  if (route.category === 'majeure' || route.category === 'circulaire' || route.category === 'proximite') {
    return 'urbain';
  }
  if (/^[A-Z]/.test(sn) && !sn.startsWith('NAVM') && !sn.includes('FLEX')) {
    return 'tram';
  }
  return 'scolaire';
}

/**
 * Strict canonical line comparator:
 *  1. A, B, C (and tram/lettered lines) alphabetically
 *  2. Numeric 1 → 12 ascending (before 30)
 *  3. Express E20 → E25 immediately after 12, BEFORE 30
 *  4. Suburban / numeric 30+ ascending
 *  5. School / 101+ / special circuits at the end
 */
export function compareLines(
  a: Pick<RouteItem, 'shortName' | 'type' | 'category'>,
  b: Pick<RouteItem, 'shortName' | 'type' | 'category'>
): number {
  const ga = getLineSortGroup(a);
  const gb = getLineSortGroup(b);
  if (ga !== gb) {
    return LINE_GROUP_ORDER[ga] - LINE_GROUP_ORDER[gb];
  }

  const sa = (a.shortName || '').trim().toUpperCase();
  const sb = (b.shortName || '').trim().toUpperCase();

  // Within express (E20..E25), compare numeric suffix explicitly
  if (ga === 'express') {
    const na = parseInt(sa.replace(/^\D+/, ''), 10);
    const nb = parseInt(sb.replace(/^\D+/, ''), 10);
    if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return na - nb;
  }

  // Within numeric groups (urbain, suburbain, scolaire), compare leading integer explicitly
  const ma = sa.match(/^(\d+)/);
  const mb = sb.match(/^(\d+)/);
  if (ma && mb) {
    const na = parseInt(ma[1], 10);
    const nb = parseInt(mb[1], 10);
    if (na !== nb) return na - nb;
  } else if (ma && !mb) {
    return -1;
  } else if (!ma && mb) {
    return 1;
  }

  return sa.localeCompare(sb, 'fr', { numeric: true, sensitivity: 'base' });
}

export function sortRoutesNaturally(routes: RouteItem[]): RouteItem[] {
  return [...routes].sort(compareLines);
}

/**
 * Canonical Angers category resolver shared across LinesExplorer and OnboardScreen
 * so every route maps to strictly one non-overlapping category and sums to routes.length.
 */
export function resolveAngersCategory(route: RouteItem): Exclude<RouteCategory, 'all'> {
  const sn = (route.shortName || '').trim().toUpperCase();
  if (route.type === 0 || ['A', 'B', 'C'].includes(sn)) return 'tram';
  if (['1', '2', '3', '4'].includes(sn)) return 'majeure';
  if (sn === '5') return 'circulaire';
  if (['6', '7', '8', '9', '10', '11', '12'].includes(sn)) return 'proximite';
  if (sn.startsWith('E')) return 'express';
  const num = parseInt(sn, 10);
  if (!isNaN(num) && /^\d+$/.test(sn) && num >= 30 && num <= 49) return 'suburbaine';
  if (sn === 'SCO') return 'sco';
  if (sn === 'NAVM' || sn.startsWith('N') || sn.includes('FLEX')) return 'flex_navette';
  if (!isNaN(num) && num >= 100) return 'scolaire';
  if (route.category && route.category !== 'all') return route.category;
  return 'scolaire';
}

export function getCityScreenCategories(cityId: CityId, networkName: string): CityScreenCategory[] {
  switch (cityId) {
    case 'angers':
      return [
        { id: 'all', label: 'Toutes les lignes', match: () => true },
        { id: 'tram', label: 'Tram (A-C)', match: (r) => resolveAngersCategory(r) === 'tram' },
        { id: 'majeure', label: 'Majeures (1-4)', match: (r) => resolveAngersCategory(r) === 'majeure' },
        { id: 'circulaire', label: 'Circulaire (5)', match: (r) => resolveAngersCategory(r) === 'circulaire' },
        { id: 'proximite', label: 'Proximité (6-12)', match: (r) => resolveAngersCategory(r) === 'proximite' },
        { id: 'express', label: 'Express (E20-E25)', match: (r) => resolveAngersCategory(r) === 'express' },
        { id: 'suburbaine', label: 'Suburbaines (30-42)', match: (r) => resolveAngersCategory(r) === 'suburbaine' },
        { id: 'flex_navette', label: 'Navettes & Flex', match: (r) => resolveAngersCategory(r) === 'flex_navette' },
        {
          id: 'scolaire',
          label: 'Scolaires & SCO',
          match: (r) => {
            const cat = resolveAngersCategory(r);
            return cat === 'scolaire' || cat === 'sco';
          },
        },
      ];

    case 'montpellier':
      return [
        { id: 'all', label: 'Toutes les lignes', match: () => true },
        { id: 'tram', label: 'Tramway (1-5)', match: (r) => r.type === 0 },
        { id: 'bus', label: `Bus ${networkName || 'TaM'}`, match: (r) => r.type !== 0 },
      ];

    case 'nantes':
      return [
        { id: 'all', label: 'Toutes les lignes', match: () => true },
        { id: 'tram', label: 'Tramway (1-3)', match: (r) => r.type === 0 },
        {
          id: 'chronobus',
          label: 'Busway & Chronobus',
          match: (r) => r.type !== 0 && /^(4|5|C\d+)$/i.test(r.shortName.trim()),
        },
        {
          id: 'bus',
          label: 'Bus Naolib',
          match: (r) => r.type !== 0 && !/^(4|5|C\d+)$/i.test(r.shortName.trim()),
        },
      ];

    case 'paris':
      return [
        { id: 'all', label: 'Toutes les lignes', match: () => true },
        { id: 'metro', label: 'Métro (1-14)', match: (r) => r.type === 1 },
        { id: 'tram', label: 'Tramway', match: (r) => r.type === 0 },
        { id: 'rail', label: 'RER & Transilien', match: (r) => r.type === 2 },
        { id: 'bus', label: 'Bus RATP / IDFM', match: (r) => r.type === 3 },
      ];

    case 'saumur':
      return [
        { id: 'all', label: 'Toutes les lignes', match: () => true },
        { id: 'urbaine', label: 'Urbaines (A-D)', match: (r) => /^[A-D]$/i.test(r.shortName.trim()) },
        { id: 'periurbaine', label: 'Périurbaines (L1-L16)', match: (r) => !/^[A-D]$/i.test(r.shortName.trim()) },
      ];

    case 'cholet':
      return [
        { id: 'all', label: 'Toutes les lignes', match: () => true },
        {
          id: 'urbaine',
          label: 'Urbaines (1-6, A)',
          match: (r) => /^([1-6]a?|A)$/i.test(r.shortName.trim()),
        },
        {
          id: 'periurbaine',
          label: 'Périurbaines (10+)',
          match: (r) => !/^([1-6]a?|A)$/i.test(r.shortName.trim()),
        },
      ];

    case 'lemans':
      return [
        { id: 'all', label: 'Toutes les lignes', match: () => true },
        { id: 'tram', label: 'Tramway (T1-T2)', match: (r) => r.type === 0 },
        { id: 'tempo', label: 'Tempo (T3)', match: (r) => /^T\d+$/i.test(r.shortName.trim()) && r.type !== 0 },
        { id: 'bus', label: 'Bus SETRAM', match: (r) => r.type !== 0 && !/^T\d+$/i.test(r.shortName.trim()) },
      ];

    case 'rennes':
      return [
        { id: 'all', label: 'Toutes les lignes', match: () => true },
        { id: 'metro', label: 'Métro (a, b)', match: (r) => r.type === 1 },
        { id: 'chronostar', label: 'Chronostar (C1-C7)', match: (r) => /^C\d+$/i.test(r.shortName.trim()) },
        { id: 'bus', label: 'Bus STAR', match: (r) => r.type !== 1 && !/^C\d+$/i.test(r.shortName.trim()) },
      ];

    case 'laroche':
      return [
        { id: 'all', label: 'Toutes les lignes', match: () => true },
        { id: 'urbaine', label: 'Lignes principales (1-9)', match: (r) => /^[1-9][A-Z]?$/i.test(r.shortName.trim()) },
        { id: 'autre', label: 'Périurbaines & Spéciales', match: (r) => !/^[1-9][A-Z]?$/i.test(r.shortName.trim()) },
      ];

    case 'aleop':
      return [
        { id: 'all', label: 'Toutes les lignes', match: () => true },
        { id: 'loire', label: '44 · Loire-Atlantique', match: (r) => /^3\d\d$/.test(r.shortName.trim()) },
        { id: 'maine', label: '49 · Maine-et-Loire', match: (r) => /^4\d\d$/.test(r.shortName.trim()) },
        { id: 'vendee', label: '85 · Vendée', match: (r) => /^5\d\d$/.test(r.shortName.trim()) },
        { id: 'sarthe', label: '72 · Sarthe', match: (r) => /^2\d\d$/.test(r.shortName.trim()) },
        { id: 'mayenne', label: '53 · Mayenne', match: (r) => /^1\d\d$/.test(r.shortName.trim()) },
        { id: 'autres', label: 'Autres lignes Aléop', match: (r) => !/^[1-5]\d\d$/.test(r.shortName.trim()) },
      ];
  }
}
