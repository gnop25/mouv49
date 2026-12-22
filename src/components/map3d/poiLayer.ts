import { CityId } from '../../types';
import { UnifiedMap } from './mapEngine';

export type PoiCategory = 'supermarket' | 'mall' | 'station' | 'hospital' | 'campus' | 'landmark' | 'shop';

export interface PoiEntry {
  id: string;
  cityId: CityId;
  name: string;
  category: PoiCategory;
  lon: number;
  lat: number;
  /** Minimum map zoom at which this landmark becomes visible (LOD) */
  minZoom: number;
  /** Lower number = higher collision priority */
  priority: number;
  source: 'verified_override' | 'osm_tile';
}

export const POIS_SRC = 'mouv49-pois-src';
export const POIS_LAYER_ID = 'mouv49-pois-layer';
const PILL_IMG_DARK = 'mouv49-poi-pill-dark';
const PILL_IMG_LIGHT = 'mouv49-poi-pill-light';

/**
 * Verified major landmarks anchored precisely to real building centroids.
 * ZERO invented merchant names — only verified public landmarks and major anchors.
 */
export const VERIFIED_POIS: PoiEntry[] = [
  {
    id: 'angers-eleclerc-camus',
    cityId: 'angers',
    name: 'E.Leclerc',
    category: 'supermarket',
    lon: -0.57351,
    lat: 47.48168,
    minZoom: 13.8,
    priority: 1,
    source: 'verified_override',
  },
  {
    id: 'angers-gare-saint-laud',
    cityId: 'angers',
    name: 'Gare Saint-Laud',
    category: 'station',
    lon: -0.55680,
    lat: 47.46460,
    minZoom: 13.2,
    priority: 1,
    source: 'verified_override',
  },
  {
    id: 'angers-chu',
    cityId: 'angers',
    name: "CHU d'Angers",
    category: 'hospital',
    lon: -0.55710,
    lat: 47.48355,
    minZoom: 13.6,
    priority: 1,
    source: 'verified_override',
  },
  {
    id: 'angers-espace-anjou',
    cityId: 'angers',
    name: 'Espace Anjou',
    category: 'mall',
    lon: -0.52300,
    lat: 47.46740,
    minZoom: 14.0,
    priority: 2,
    source: 'verified_override',
  },
  {
    id: 'angers-atoll',
    cityId: 'angers',
    name: "L'Atoll",
    category: 'mall',
    lon: -0.62700,
    lat: 47.48520,
    minZoom: 13.8,
    priority: 2,
    source: 'verified_override',
  },
];

const CATEGORY_BADGE_PREFIX: Record<PoiCategory, string> = {
  supermarket: '▪ ',
  mall: '▪ ',
  station: '◆ ',
  hospital: '+ ',
  campus: '▪ ',
  landmark: '• ',
  shop: '',
};

const OSM_CLASS_TO_CATEGORY: Record<string, { category: PoiCategory; minZoom: number; priority: number }> = {
  railway: { category: 'station', minZoom: 13.8, priority: 2 },
  transit: { category: 'station', minZoom: 14.2, priority: 3 },
  hospital: { category: 'hospital', minZoom: 14.2, priority: 2 },
  college: { category: 'campus', minZoom: 14.5, priority: 3 },
  university: { category: 'campus', minZoom: 14.2, priority: 2 },
  mall: { category: 'mall', minZoom: 14.6, priority: 3 },
  supermarket: { category: 'supermarket', minZoom: 15.0, priority: 3 },
  grocery: { category: 'supermarket', minZoom: 15.5, priority: 4 },
  stadium: { category: 'landmark', minZoom: 14.2, priority: 2 },
  theatre: { category: 'landmark', minZoom: 15.0, priority: 3 },
  library: { category: 'landmark', minZoom: 15.2, priority: 4 },
  museum: { category: 'landmark', minZoom: 14.8, priority: 3 },
  town_hall: { category: 'landmark', minZoom: 14.6, priority: 3 },
  shop: { category: 'shop', minZoom: 16.4, priority: 5 },
};

function createRoundedPillImageData(isDark: boolean): {
  width: number;
  height: number;
  data: Uint8Array;
} | null {
  if (typeof document === 'undefined') return null;
  const width = 96;
  const height = 40;
  const radius = 12;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, width, height);
  ctx.beginPath();
  ctx.moveTo(radius, 1);
  ctx.lineTo(width - radius, 1);
  ctx.quadraticCurveTo(width - 1, 1, width - 1, radius);
  ctx.lineTo(width - 1, height - radius);
  ctx.quadraticCurveTo(width - 1, height - 1, width - radius, height - 1);
  ctx.lineTo(radius, height - 1);
  ctx.quadraticCurveTo(1, height - 1, 1, height - radius);
  ctx.lineTo(1, radius);
  ctx.quadraticCurveTo(1, 1, radius, 1);
  ctx.closePath();

  ctx.fillStyle = isDark ? 'rgba(11, 26, 66, 0.88)' : 'rgba(255, 255, 255, 0.92)';
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = isDark ? 'rgba(147, 197, 253, 0.42)' : 'rgba(15, 23, 42, 0.16)';
  ctx.stroke();

  const img = ctx.getImageData(0, 0, width, height);
  return { width, height, data: new Uint8Array(img.data.buffer) };
}

function ensurePillSprites(map: UnifiedMap) {
  const raw = map.raw;
  if (!raw?.hasImage || !raw?.addImage) return;
  for (const [id, isDark] of [
    [PILL_IMG_DARK, true],
    [PILL_IMG_LIGHT, false],
  ] as const) {
    if (raw.hasImage(id)) continue;
    const imgData = createRoundedPillImageData(isDark);
    if (!imgData) continue;
    try {
      raw.addImage(id, imgData, {
        pixelRatio: 2,
        stretchX: [[16, 80]],
        stretchY: [[12, 28]],
        content: [12, 7, 84, 33],
      });
    } catch {
      // ignore duplicate race
    }
  }
}

export function ensurePoiLayer(map: UnifiedMap, isDark: boolean) {
  if (!map.isStyleLoaded()) return;
  ensurePillSprites(map);

  if (!map.getSource(POIS_SRC)) {
    map.addSource(POIS_SRC, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }

  const iconName = isDark ? PILL_IMG_DARK : PILL_IMG_LIGHT;
  if (!map.getLayer(POIS_LAYER_ID)) {
    // Place just beneath transit stops so stop names & halos always stay crisp and legible
    const beforeId = map.getLayer('stops-label') ? 'stops-label' : undefined;
    map.addLayer(
      {
        id: POIS_LAYER_ID,
        type: 'symbol',
        source: POIS_SRC,
        minzoom: 13.0,
        filter: ['<=', ['get', 'minZoom'], ['zoom']],
        layout: {
          'icon-image': iconName,
          'icon-text-fit': 'both',
          'icon-text-fit-padding': [3, 8, 3, 8],
          'icon-allow-overlap': false,
          'icon-optional': false,
          'text-field': ['get', 'label'],
          'text-font': ['Noto Sans Bold'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 13.2, 9.5, 15.5, 10.5, 17.5, 11.5],
          'text-letter-spacing': 0.02,
          'text-max-width': 12,
          'text-padding': 12,
          'text-allow-overlap': false,
          'text-optional': false,
          'symbol-sort-key': ['get', 'priority'],
          'symbol-avoid-edges': true,
          'symbol-placement': 'point',
        },
        paint: {
          'text-color': isDark ? '#e0f2fe' : '#0f172a',
          'text-opacity': ['interpolate', ['linear'], ['zoom'], 13.2, 0.88, 15.0, 0.96],
          'icon-opacity': ['interpolate', ['linear'], ['zoom'], 13.2, 0.86, 15.0, 0.96],
        },
      },
      beforeId
    );
  } else {
    try {
      map.raw.setLayoutProperty(POIS_LAYER_ID, 'icon-image', iconName);
      map.raw.setPaintProperty(POIS_LAYER_ID, 'text-color', isDark ? '#e0f2fe' : '#0f172a');
    } catch {}
  }
}

let lastPoiCount = 0;

export function refreshPoiLayerData(map: UnifiedMap, cityId: CityId, visible: boolean) {
  if (!map.isStyleLoaded()) return;
  const src = map.getSource(POIS_SRC);
  if (!src) return;

  if (!visible) {
    if (map.getLayer(POIS_LAYER_ID)) {
      map.setLayoutProperty(POIS_LAYER_ID, 'visibility', 'none');
    }
    return;
  }

  if (map.getLayer(POIS_LAYER_ID)) {
    map.setLayoutProperty(POIS_LAYER_ID, 'visibility', 'visible');
  }

  const dedup = new Set<string>();
  const features: any[] = [];

  const pushPoi = (poi: PoiEntry) => {
    const cleanName = poi.name.trim();
    if (!cleanName || cleanName.length > 34) return;
    const key = `${cleanName.toLowerCase()}:${Math.round(poi.lon * 600)}:${Math.round(poi.lat * 600)}`;
    if (dedup.has(key)) return;
    dedup.add(key);
    const prefix = CATEGORY_BADGE_PREFIX[poi.category] || '';
    features.push({
      type: 'Feature',
      properties: {
        id: poi.id,
        name: cleanName,
        label: `${prefix}${cleanName}`,
        category: poi.category,
        minZoom: poi.minZoom,
        priority: poi.priority,
        source: poi.source,
      },
      geometry: {
        type: 'Point',
        coordinates: [poi.lon, poi.lat],
      },
    });
  };

  // 1. Always emit verified city landmarks first (highest priority, building-centroid anchored)
  for (const poi of VERIFIED_POIS) {
    if (poi.cityId === cityId) pushPoi(poi);
  }

  // 2. Harvest real OSM POIs directly from loaded vector tiles (zero invented merchant names)
  const raw = map.raw;
  const zoom = map.getZoom?.() ?? 15;
  if (raw?.getStyle && raw?.querySourceFeatures && zoom >= 14.2) {
    const style = raw.getStyle();
    const vectorSourceIds = Object.entries(style?.sources || {})
      .filter(([, s]: [string, any]) => s?.type === 'vector')
      .map(([id]) => id);

    const bounds = map.getBounds();
    const west = bounds.getWest();
    const east = bounds.getEast();
    const south = bounds.getSouth();
    const north = bounds.getNorth();

    for (const srcId of vectorSourceIds) {
      let rawFeats: any[] = [];
      try {
        rawFeats = raw.querySourceFeatures(srcId, { sourceLayer: 'poi' }) || [];
      } catch {
        continue;
      }
      for (const f of rawFeats) {
        if (features.length >= 60) break;
        const coords = f?.geometry?.type === 'Point' ? f.geometry.coordinates : null;
        if (!Array.isArray(coords) || coords.length < 2) continue;
        const lon = Number(coords[0]);
        const lat = Number(coords[1]);
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
        if (lon < west || lon > east || lat < south || lat > north) continue;

        const props = f.properties || {};
        const name = String(props['name:fr'] || props.name || '').trim();
        if (!name || name.length < 3 || name.length > 30) continue;

        const cls = String(props.subclass || props.class || '').toLowerCase();
        const mapping =
          OSM_CLASS_TO_CATEGORY[cls] ||
          (props.class && OSM_CLASS_TO_CATEGORY[String(props.class).toLowerCase()]) ||
          null;
        if (!mapping) continue;
        if (mapping.category === 'shop' && zoom < 16.0) continue;

        pushPoi({
          id: `osm-${props.osm_id || `${Math.round(lon * 1e5)}-${Math.round(lat * 1e5)}`}`,
          cityId,
          name,
          category: mapping.category,
          lon,
          lat,
          minZoom: mapping.minZoom,
          priority: mapping.priority,
          source: 'osm_tile',
        });
      }
    }
  }

  lastPoiCount = features.length;
  src.setData({ type: 'FeatureCollection', features });
}

export function getPoiDebugStats(): { count: number; verifiedCount: number } {
  return { count: lastPoiCount, verifiedCount: VERIFIED_POIS.length };
}
