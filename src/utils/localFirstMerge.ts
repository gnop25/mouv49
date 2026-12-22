import { CityId, ThemeMode } from '../types';
import { CloudFavoriteItem, UserUiPrefs } from '../hooks/useAuth';
import { getSplashSoundEnabled } from './splashAudio';

export const LIVE_CITY_IDS: CityId[] = [
  'angers',
  'montpellier',
  'nantes',
  'lemans',
  'rennes',
  'cholet',
  'saumur',
  'laroche',
  'paris',
  'aleop',
];

export const PREFERRED_COMMUNE_KEY = 'mouv49_preferred_commune_v1';
export const MAP_IS2D_KEY = 'mouv49_map_is2d_v1';
export const MAP_PITCH_KEY = 'mouv49_map_pitch_v1';
export const IS_PRO_LOCAL_KEY = 'mouv49_is_pro_v1';
const CITY_STORAGE_KEY = 'mouv49_selected_city';
const TFT_THEME_KEY = 'mouv49_tft_theme';
const MODE_FILTER_KEY = 'mouv49_mode_filter';
const THEME_MODE_KEY = 'mouv49_theme_mode';

export interface LocalSnapshotForMerge {
  preferredCity?: CityId;
  preferredCommune?: string;
  isPro?: boolean;
  uiPrefs: UserUiPrefs;
  favorites: CloudFavoriteItem[];
}

function readJsonArray(key: string): any[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function collectLocalStateForCloudMerge(activeCityId: CityId): LocalSnapshotForMerge {
  let preferredCity: CityId | undefined = activeCityId;
  try {
    const savedCity = localStorage.getItem(CITY_STORAGE_KEY) as CityId | null;
    if (savedCity && LIVE_CITY_IDS.includes(savedCity)) {
      preferredCity = savedCity;
    }
  } catch {}

  let preferredCommune: string | undefined;
  try {
    const savedCommune = localStorage.getItem(PREFERRED_COMMUNE_KEY);
    if (savedCommune && savedCommune.trim()) {
      preferredCommune = savedCommune.trim().slice(0, 80);
    }
  } catch {}

  let isPro: boolean | undefined;
  try {
    if (localStorage.getItem(IS_PRO_LOCAL_KEY) === 'true') {
      isPro = true;
    }
  } catch {}

  const uiPrefs: UserUiPrefs = {
    splashSoundEnabled: getSplashSoundEnabled(),
  };

  try {
    const is2D = localStorage.getItem(MAP_IS2D_KEY);
    if (is2D === 'true' || is2D === 'false') {
      uiPrefs.is2D = is2D === 'true';
    }
    const pitchRaw = localStorage.getItem(MAP_PITCH_KEY);
    if (pitchRaw !== null) {
      const pitchNum = Number(pitchRaw);
      if (Number.isFinite(pitchNum)) {
        uiPrefs.pitch = Math.max(0, Math.min(75, Math.round(pitchNum)));
      }
    }
    const tft = localStorage.getItem(TFT_THEME_KEY);
    if (tft === 'night' || tft === 'contrast' || tft === 'led') {
      uiPrefs.tftTheme = tft;
    }
    const modeFilter = localStorage.getItem(MODE_FILTER_KEY);
    if (modeFilter === 'all' || modeFilter === 'tram' || modeFilter === 'bus') {
      uiPrefs.modeFilter = modeFilter;
    }
    const theme = localStorage.getItem(THEME_MODE_KEY) || localStorage.getItem('irigo_theme_mode');
    if (theme === 'auto' || theme === 'light' || theme === 'dark') {
      uiPrefs.themeMode = theme as ThemeMode;
    }
  } catch {}

  // Gather & deduplicate express favorites (Hub), Mes Trajets, and Planner favorites across all live cities
  const favMap = new Map<string, CloudFavoriteItem>();
  for (const cid of LIVE_CITY_IDS) {
    const sources = [
      ...readJsonArray(`mouv49_hub_favorites_${cid}`),
      ...readJsonArray(`mouv49_my_trips_favorites_${cid}`),
      ...readJsonArray(`mouv49_user_favorites_${cid}`),
    ];

    for (const raw of sources) {
      if (!raw || typeof raw !== 'object') continue;
      const type: 'line' | 'stop' | 'trip' =
        raw.type === 'line' || raw.type === 'stop' || raw.type === 'trip' ? raw.type : 'trip';
      const title = String(raw.title || raw.label || raw.name || '').trim().slice(0, 120);
      if (!title) continue;
      const routeId = raw.routeId || raw.data?.routeId ? String(raw.routeId || raw.data?.routeId).slice(0, 128) : undefined;
      const stopId = raw.stopId || raw.data?.stopId ? String(raw.stopId || raw.data?.stopId).slice(0, 128) : undefined;
      const dedupeKey = `${cid}::${type}::${routeId || stopId || title.toLowerCase()}`;
      if (favMap.has(dedupeKey)) continue;

      favMap.set(dedupeKey, {
        id: String(raw.id || `${type}_${cid}_${routeId || stopId || title}`).slice(0, 128),
        cityId: cid,
        type,
        title,
        subtitle: String(raw.subtitle || raw.description || '').slice(0, 200),
        routeId,
        stopId,
        color: raw.color ? String(raw.color).slice(0, 16) : undefined,
        textColor: raw.textColor ? String(raw.textColor).slice(0, 16) : undefined,
      });
    }
  }

  return {
    preferredCity,
    preferredCommune,
    isPro,
    uiPrefs,
    favorites: Array.from(favMap.values()).slice(0, 40),
  };
}
