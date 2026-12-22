import { CityId, ItineraryResult, RouteItem, StopItem } from '../../types';
import {
  MapModeFilter,
  matchesModeFilter,
  normalizeTransportMode,
} from '../../utils/transportMode';
import { UnifiedMap } from './mapEngine';
import { CityShapesPayload } from './shapeTracker';
import { sanitizeHexColor } from './vehicleIcons';

const COMMUNES_POLY_SRC = 'mouv49-communes-poly-src';
const COMMUNES_LABEL_SRC = 'mouv49-communes-label-src';
const COMMUNE_MASK_SRC = 'mouv49-commune-mask-src';
const COMMUNE_SELECTED_SRC = 'mouv49-commune-selected-src';
const NETWORK_SRC = 'mouv49-network-src';
const ROUTE_SRC = 'mouv49-route-src';
const STOPS_SRC = 'mouv49-stops-src';
const ITIN_SRC = 'mouv49-itin-src';
const VEH_FALLBACK_SRC = 'mouv49-veh-fallback-src';

function makeZoomOffsetExpr(stops: Array<[number, number]>): any[] {
  const expr: any[] = ['interpolate', ['linear'], ['zoom']];
  for (const [z, stepPx] of stops) {
    expr.push(z, ['*', ['coalesce', ['get', 'offsetSlot'], 0], stepPx]);
  }
  return expr;
}

const NETWORK_OFFSET_EXPR = makeZoomOffsetExpr([
  [10, 2.8],
  [12, 4.0],
  [14, 5.6],
  [16, 7.6],
  [18, 9.6],
]);

const SELECTED_OFFSET_EXPR = makeZoomOffsetExpr([
  [10, 5.2],
  [12, 6.8],
  [14, 8.6],
  [16, 10.6],
  [18, 12.6],
]);

function getNetworkBeforeId(map: UnifiedMap): string | undefined {
  for (const id of ['route-trace-glow', 'lines-casing', 'lines-layer', 'itin-walk', 'stops-halo', 'stops-circle', 'vehicles-3d-layer']) {
    if (map.getLayer(id)) return id;
  }
  return undefined;
}

function getTraceBeforeId(map: UnifiedMap): string | undefined {
  for (const id of ['itin-walk', 'stops-halo', 'stops-circle', 'stops-label', 'vehicles-3d-layer']) {
    if (map.getLayer(id)) return id;
  }
  return undefined;
}

/**
 * Enforces deterministic render stack order so 3D buildings NEVER cover transit lines,
 * stops, or vehicles:
 *   building-3d -> buildings-3d-custom-layer -> network-lines-* -> route-trace-glow -> lines-casing -> lines-layer -> itin-* -> stops-* -> vehicles-3d-layer
 */
export function enforceMouvLayerOrder(map: UnifiedMap) {
  if (!map.isStyleLoaded() || typeof map.raw?.moveLayer !== 'function') return;
  const orderedIds = [
    'building-3d-roof-outline',
    'building-3d',
    'buildings-3d-custom-layer',
    'network-lines-halo',
    'network-lines-all',
    'route-trace-glow',
    'lines-casing',
    'lines-layer',
    'itin-walk',
    'itin-transit-casing',
    'itin-transit',
    'stops-halo',
    'stops-circle',
    'vehicles-3d-layer',
    'mouv49-pois-layer',
    'stops-label',
  ];
  for (const id of orderedIds) {
    try {
      if (map.getLayer(id)) {
        map.raw.moveLayer(id);
      }
    } catch {}
  }
}

export function ensureMapLayers(map: UnifiedMap, isDark: boolean) {
  if (!map.isStyleLoaded()) return;
  const networkBefore = getNetworkBeforeId(map);

  if (!map.getSource(COMMUNES_POLY_SRC)) {
    map.addSource(COMMUNES_POLY_SRC, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }
  if (!map.getSource(COMMUNES_LABEL_SRC)) {
    map.addSource(COMMUNES_LABEL_SRC, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }
  if (!map.getSource(COMMUNE_MASK_SRC)) {
    map.addSource(COMMUNE_MASK_SRC, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }
  if (!map.getSource(COMMUNE_SELECTED_SRC)) {
    map.addSource(COMMUNE_SELECTED_SRC, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }
  if (!map.getLayer('communes-fill')) {
    map.addLayer(
      {
        id: 'communes-fill',
        type: 'fill',
        source: COMMUNES_POLY_SRC,
        paint: {
          'fill-color': isDark ? '#2dd4bf' : '#0d9488',
          'fill-opacity': isDark ? 0.065 : 0.045,
          'fill-opacity-transition': { duration: 350 },
        },
      },
      networkBefore
    );
  } else {
    try {
      map.raw.setPaintProperty('communes-fill', 'fill-color', isDark ? '#2dd4bf' : '#0d9488');
      map.raw.setPaintProperty('communes-fill', 'fill-opacity', isDark ? 0.065 : 0.045);
    } catch {}
  }
  if (!map.getLayer('communes-outline-casing')) {
    map.addLayer(
      {
        id: 'communes-outline-casing',
        type: 'line',
        source: COMMUNES_POLY_SRC,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': isDark ? '#061029' : '#ffffff',
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 3.2, 12, 4.8, 15, 6.2, 18, 7.6],
          'line-opacity': isDark ? 0.78 : 0.85,
          'line-opacity-transition': { duration: 300 },
        },
      },
      networkBefore
    );
  } else {
    try {
      map.raw.setPaintProperty('communes-outline-casing', 'line-color', isDark ? '#061029' : '#ffffff');
    } catch {}
  }
  if (!map.getLayer('communes-outline')) {
    map.addLayer(
      {
        id: 'communes-outline',
        type: 'line',
        source: COMMUNES_POLY_SRC,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': isDark ? '#2dd4bf' : '#0f766e',
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.8, 12, 2.7, 15, 3.5, 18, 4.2],
          'line-opacity': isDark ? 0.94 : 0.92,
          'line-opacity-transition': { duration: 300 },
        },
      },
      networkBefore
    );
  } else {
    try {
      map.raw.setPaintProperty('communes-outline', 'line-color', isDark ? '#2dd4bf' : '#0f766e');
      map.raw.setPaintProperty('communes-outline', 'line-opacity', isDark ? 0.94 : 0.92);
    } catch {}
  }
  if (!map.getLayer('communes-mask')) {
    map.addLayer(
      {
        id: 'communes-mask',
        type: 'fill',
        source: COMMUNE_MASK_SRC,
        layout: { visibility: 'none' },
        paint: {
          'fill-color': isDark ? '#04091a' : '#0f172a',
          'fill-opacity': isDark ? 0.74 : 0.56,
          'fill-opacity-transition': { duration: 420 },
        },
      },
      networkBefore
    );
  } else {
    try {
      map.raw.setPaintProperty('communes-mask', 'fill-color', isDark ? '#04091a' : '#0f172a');
      map.raw.setPaintProperty('communes-mask', 'fill-opacity', isDark ? 0.74 : 0.56);
    } catch {}
  }
  if (!map.getLayer('communes-selected-outline-glow')) {
    map.addLayer(
      {
        id: 'communes-selected-outline-glow',
        type: 'line',
        source: COMMUNE_SELECTED_SRC,
        layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': isDark ? '#5eead4' : '#14b8a6',
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 6, 13, 9, 16, 12],
          'line-opacity': 0.45,
          'line-blur': 4,
          'line-opacity-transition': { duration: 350 },
        },
      },
      networkBefore
    );
  }
  if (!map.getLayer('communes-selected-outline')) {
    map.addLayer(
      {
        id: 'communes-selected-outline',
        type: 'line',
        source: COMMUNE_SELECTED_SRC,
        layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': isDark ? '#99f6e4' : '#0f766e',
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 2.8, 13, 3.8, 16, 4.8],
          'line-opacity': 1,
          'line-opacity-transition': { duration: 350 },
        },
      },
      networkBefore
    );
  }

  if (!map.getSource(NETWORK_SRC)) {
    map.addSource(NETWORK_SRC, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }
  if (!map.getLayer('network-lines-halo')) {
    map.addLayer(
      {
        id: 'network-lines-halo',
        type: 'line',
        source: NETWORK_SRC,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': isDark ? '#030816' : '#ffffff',
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3.0, 12, 3.8, 14, 5.0, 16, 6.6, 18, 8.4],
          'line-offset': NETWORK_OFFSET_EXPR,
          'line-opacity': isDark ? 0.9 : 0.88,
        },
      },
      networkBefore
    );
  } else {
    try {
      map.raw.setPaintProperty('network-lines-halo', 'line-color', isDark ? '#030816' : '#ffffff');
    } catch {}
  }
  if (!map.getLayer('network-lines-all')) {
    map.addLayer(
      {
        id: 'network-lines-all',
        type: 'line',
        source: NETWORK_SRC,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.8, 12, 2.4, 14, 3.2, 16, 4.4, 18, 5.6],
          'line-offset': NETWORK_OFFSET_EXPR,
          'line-opacity': isDark ? 0.94 : 0.86,
        },
      },
      networkBefore
    );
  } else {
    try {
      map.raw.setPaintProperty('network-lines-all', 'line-opacity', isDark ? 0.94 : 0.86);
    } catch {}
  }

  const traceBefore = getTraceBeforeId(map);

  if (!map.getSource(ROUTE_SRC)) {
    map.addSource(ROUTE_SRC, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }
  if (!map.getLayer('route-trace-glow')) {
    map.addLayer(
      {
        id: 'route-trace-glow',
        type: 'line',
        source: ROUTE_SRC,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 11, 12, 13, 14, 16, 16, 19, 18, 22],
          'line-offset': SELECTED_OFFSET_EXPR,
          'line-opacity': isDark ? 0.34 : 0.18,
          'line-blur': 5,
        },
      },
      traceBefore
    );
  } else {
    try {
      map.raw.setPaintProperty('route-trace-glow', 'line-opacity', isDark ? 0.34 : 0.18);
    } catch {}
  }
  if (!map.getLayer('lines-casing')) {
    map.addLayer(
      {
        id: 'lines-casing',
        type: 'line',
        source: ROUTE_SRC,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': isDark ? '#020617' : '#ffffff',
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 6.6, 12, 7.8, 14, 9.4, 16, 11.0, 18, 12.8],
          'line-offset': SELECTED_OFFSET_EXPR,
          'line-opacity': 1,
        },
      },
      traceBefore
    );
  } else {
    try {
      map.raw.setPaintProperty('lines-casing', 'line-color', isDark ? '#020617' : '#ffffff');
    } catch {}
  }
  if (!map.getLayer('lines-layer')) {
    map.addLayer(
      {
        id: 'lines-layer',
        type: 'line',
        source: ROUTE_SRC,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 4.2, 12, 5.0, 14, 6.0, 16, 7.2, 18, 8.6],
          'line-offset': SELECTED_OFFSET_EXPR,
          'line-opacity': 1,
        },
      },
      traceBefore
    );
  }

  if (!map.getSource(ITIN_SRC)) {
    map.addSource(ITIN_SRC, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }
  if (!map.getLayer('itin-walk')) {
    map.addLayer(
      {
        id: 'itin-walk',
        type: 'line',
        source: ITIN_SRC,
        filter: ['==', ['get', 'kind'], 'walk'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': isDark ? '#e2e8f0' : '#0f172a',
          'line-width': 4,
          'line-dasharray': [2, 2],
        },
      },
      traceBefore
    );
  }
  if (!map.getLayer('itin-transit-casing')) {
    map.addLayer(
      {
        id: 'itin-transit-casing',
        type: 'line',
        source: ITIN_SRC,
        filter: ['==', ['get', 'kind'], 'transit'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': 10,
          'line-opacity': 0.95,
        },
      },
      traceBefore
    );
  }
  if (!map.getLayer('itin-transit')) {
    map.addLayer(
      {
        id: 'itin-transit',
        type: 'line',
        source: ITIN_SRC,
        filter: ['==', ['get', 'kind'], 'transit'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': 6,
          'line-opacity': 1,
        },
      },
      traceBefore
    );
  }

  if (!map.getSource(STOPS_SRC)) {
    (map as any).__lastStopsSig = undefined;
    map.addSource(STOPS_SRC, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }
  if (!map.getLayer('stops-halo')) {
    map.addLayer({
      id: 'stops-halo',
      type: 'circle',
      source: STOPS_SRC,
      minzoom: 9,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 9, 14, 13, 17, 15],
        'circle-color': ['get', 'color'],
        'circle-opacity': ['case', ['==', ['get', 'active'], 1], 0.36, 0.14],
        'circle-blur': 0.45,
      },
    });
  }
  if (!map.getLayer('stops-circle')) {
    map.addLayer({
      id: 'stops-circle',
      type: 'circle',
      source: STOPS_SRC,
      minzoom: 9,
      paint: {
        'circle-color': '#ffffff',
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['zoom'],
          10,
          ['case', ['==', ['get', 'active'], 1], 6, 3.4],
          13,
          ['case', ['==', ['get', 'active'], 1], 7, 4.6],
          16,
          ['case', ['==', ['get', 'active'], 1], 8.5, 5.6],
        ],
        'circle-stroke-width': [
          'interpolate',
          ['linear'],
          ['zoom'],
          10,
          ['case', ['==', ['get', 'active'], 1], 2.5, 1.6],
          14,
          ['case', ['==', ['get', 'active'], 1], 3.5, 2.4],
        ],
        'circle-stroke-color': ['get', 'color'],
      },
    });
  }
  if (!map.getLayer('stops-label')) {
    map.addLayer({
      id: 'stops-label',
      type: 'symbol',
      source: STOPS_SRC,
      minzoom: 12.5,
      layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 12.5, 10, 15, 11.5],
        'text-offset': [0, 1.25],
        'text-anchor': 'top',
        'text-padding': 22,
        'text-max-angle': 25,
        'symbol-avoid-edges': true,
        'text-allow-overlap': false,
        'text-optional': true,
      },
      paint: {
        'text-color': isDark ? '#f8fafc' : '#0f172a',
        'text-halo-color': isDark ? '#091436' : '#ffffff',
        'text-halo-width': 2.2,
      },
    });
  } else {
    try {
      map.raw.setPaintProperty('stops-label', 'text-color', isDark ? '#f8fafc' : '#0f172a');
      map.raw.setPaintProperty('stops-label', 'text-halo-color', isDark ? '#091436' : '#ffffff');
      map.raw.setPaintProperty('itin-walk', 'line-color', isDark ? '#e2e8f0' : '#0f172a');
    } catch {}
  }

  if (!map.getLayer('communes-label')) {
    map.addLayer({
      id: 'communes-label',
      type: 'symbol',
      source: COMMUNES_LABEL_SRC,
      minzoom: 8.5,
      maxzoom: 16,
      layout: {
        'text-field': ['get', 'nom'],
        'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 9, 10, 12, 12, 15, 13.5],
        'text-letter-spacing': 0.07,
        'text-allow-overlap': false,
        'text-optional': true,
      },
      paint: {
        'text-color': isDark ? '#5eead4' : '#0f766e',
        'text-halo-color': isDark ? '#061029' : '#ffffff',
        'text-halo-width': 2.6,
      },
    });
  } else {
    try {
      map.raw.setPaintProperty('communes-label', 'text-color', isDark ? '#5eead4' : '#0f766e');
      map.raw.setPaintProperty('communes-label', 'text-halo-color', isDark ? '#091436' : '#ffffff');
    } catch {}
  }

  // Fill-extrusion safety fallback source (active only when Three.js custom layer cannot initialize)
  if (!map.getSource(VEH_FALLBACK_SRC)) {
    map.addSource(VEH_FALLBACK_SRC, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }
  if (!map.getLayer('vehicles-extrusion-fallback')) {
    map.addLayer({
      id: 'vehicles-extrusion-fallback',
      type: 'fill-extrusion',
      source: VEH_FALLBACK_SRC,
      layout: { visibility: 'none' },
      paint: {
        'fill-extrusion-color': ['get', 'color'],
        'fill-extrusion-height': 3.2,
        'fill-extrusion-base': 0.2,
        'fill-extrusion-opacity': 0.96,
      },
    });
  }
}

export function setCommunesGeoJsonData(
  map: UnifiedMap,
  communesData: { polygons: any; labels: any } | null
) {
  if (!map.isStyleLoaded()) return;
  const polySrc = map.getSource(COMMUNES_POLY_SRC);
  const labelSrc = map.getSource(COMMUNES_LABEL_SRC);
  const empty = { type: 'FeatureCollection', features: [] };
  if (polySrc) polySrc.setData(communesData?.polygons || empty);
  if (labelSrc) labelSrc.setData(communesData?.labels || empty);
}

function normCommuneName(raw?: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pointInRing(lon: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const intersect = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function findCommuneFeature(
  communesData: { polygons: any; labels: any } | null,
  communeName: string | null
): any | null {
  if (!communesData?.polygons?.features || !communeName) return null;
  const target = normCommuneName(communeName);
  return (
    communesData.polygons.features.find(
      (f: any) => normCommuneName(f?.properties?.nom || f?.properties?.name) === target
    ) || null
  );
}

export function isPointInCommune(
  lon: number,
  lat: number,
  communesData: { polygons: any; labels: any } | null,
  communeName: string | null
): boolean {
  if (!communeName) return true;
  const feature = findCommuneFeature(communesData, communeName);
  if (!feature?.geometry) return false;
  const geom = feature.geometry;
  if (geom.type === 'Polygon') {
    const rings: number[][][] = geom.coordinates || [];
    if (!rings.length || !pointInRing(lon, lat, rings[0])) return false;
    for (let h = 1; h < rings.length; h++) {
      if (pointInRing(lon, lat, rings[h])) return false;
    }
    return true;
  }
  if (geom.type === 'MultiPolygon') {
    for (const poly of geom.coordinates || []) {
      if (!poly?.length) continue;
      if (pointInRing(lon, lat, poly[0])) {
        let inHole = false;
        for (let h = 1; h < poly.length; h++) {
          if (pointInRing(lon, lat, poly[h])) { inHole = true; break; }
        }
        if (!inHole) return true;
      }
    }
  }
  return false;
}

function extractOuterRings(feature: any): number[][][] {
  const geom = feature?.geometry;
  if (!geom) return [];
  if (geom.type === 'Polygon' && Array.isArray(geom.coordinates?.[0])) {
    return [geom.coordinates[0]];
  }
  if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
    const rings: number[][][] = [];
    for (const poly of geom.coordinates) {
      if (Array.isArray(poly?.[0])) rings.push(poly[0]);
    }
    return rings;
  }
  return [];
}

export function setSelectedCommuneMask(
  map: UnifiedMap,
  communesData: { polygons: any; labels: any } | null,
  selectedCommune: string | null
) {
  if (!map.isStyleLoaded()) return;
  const maskSrc = map.getSource(COMMUNE_MASK_SRC);
  const selSrc = map.getSource(COMMUNE_SELECTED_SRC);
  const empty = { type: 'FeatureCollection', features: [] };

  if (!selectedCommune || !communesData) {
    if (maskSrc) maskSrc.setData(empty);
    if (selSrc) selSrc.setData(empty);
    try {
      if (map.getLayer('communes-label')) map.raw.setFilter('communes-label', null);
    } catch {}
    return;
  }

  const feature = findCommuneFeature(communesData, selectedCommune);
  if (!feature) {
    if (maskSrc) maskSrc.setData(empty);
    if (selSrc) selSrc.setData(empty);
    return;
  }

  const holes = extractOuterRings(feature);
  const worldRing: number[][] = [
    [-180, -85],
    [180, -85],
    [180, 85],
    [-180, 85],
    [-180, -85],
  ];

  if (maskSrc) {
    maskSrc.setData({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { nom: selectedCommune },
          geometry: {
            type: 'Polygon',
            coordinates: [worldRing, ...holes],
          },
        },
      ],
    });
  }
  if (selSrc) {
    selSrc.setData({ type: 'FeatureCollection', features: [feature] });
  }
  try {
    const exactNom = feature.properties?.nom || selectedCommune;
    if (map.getLayer('communes-label')) {
      map.raw.setFilter('communes-label', ['==', ['get', 'nom'], exactNom]);
    }
  } catch {}
}

export function fitCommuneBounds(
  map: UnifiedMap,
  communesData: { polygons: any; labels: any } | null,
  selectedCommune: string | null
) {
  const feature = findCommuneFeature(communesData, selectedCommune);
  if (!feature) return;
  const rings = extractOuterRings(feature);
  let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
  for (const ring of rings) {
    for (const [lng, lat] of ring) {
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
  }
  if (!Number.isFinite(minLng)) return;
  map.fitBounds(
    [
      [minLng, minLat],
      [maxLng, maxLat],
    ],
    { padding: { top: 88, bottom: 130, left: 48, right: 56 }, maxZoom: 14.8, duration: 750 }
  );
}

export function applyModeFilterExpressions(map: UnifiedMap, modeFilter: MapModeFilter) {
  if (!map.isStyleLoaded()) return;
  const lineExpr =
    modeFilter === 'tram'
      ? ['==', ['get', 'mode'], 'tram']
      : modeFilter === 'bus'
        ? ['in', ['get', 'mode'], ['literal', ['bus', 'car']]]
        : null;
  const stopExpr =
    modeFilter === 'tram'
      ? ['==', ['get', 'hasTram'], 1]
      : modeFilter === 'bus'
        ? ['==', ['get', 'hasBus'], 1]
        : null;
  for (const id of ['network-lines-halo', 'network-lines-all']) {
    try {
      if (map.getLayer(id)) map.raw.setFilter(id, lineExpr);
    } catch {}
  }
  for (const id of ['stops-halo', 'stops-circle', 'stops-label']) {
    try {
      if (map.getLayer(id)) map.raw.setFilter(id, stopExpr);
    } catch {}
  }
}

function compareRouteStable(
  a: { shortName: string; mode: string; routeId: string },
  b: { shortName: string; mode: string; routeId: string }
): number {
  const aTram = a.mode === 'tram' ? 0 : 1;
  const bTram = b.mode === 'tram' ? 0 : 1;
  if (aTram !== bTram) return aTram - bTram;
  return (a.shortName || a.routeId).localeCompare(b.shortName || b.routeId, 'fr', {
    numeric: true,
    sensitivity: 'base',
  });
}

function quantizeCorridorCell(lon: number, lat: number): string {
  // ~45-55m corridor bucket so opposite lanes on the same boulevard share one bundle
  return `${Math.round(lon * 1800)}:${Math.round(lat * 2200)}`;
}

function canonicalizeSegmentCoords(coords: [number, number][]): [number, number][] {
  if (coords.length < 2) return coords;
  const first = coords[0];
  const last = coords[coords.length - 1];
  // Force consistent orientation along every shared avenue so MapLibre's line-offset never flips sides
  const shouldReverse =
    last[0] < first[0] || (Math.abs(last[0] - first[0]) < 1e-6 && last[1] < first[1]);
  return shouldReverse ? [...coords].reverse() : coords;
}

function assignNetworkBoundedOffsets(
  entries: Array<{ routeId: string; shortName: string; color: string; mode: string; coords: [number, number][] }>
): any[] {
  // Keep every full-network route as one smooth continuous LineString (prevents 9k micro-fragment jitter)
  // with bounded [-2.5, +2.5] offset slots so lines fan cleanly inside the avenue without entering buildings.
  const sorted = [...entries].sort(compareRouteStable);
  const uniqueRoutes = Array.from(
    new Map(sorted.map((item) => [item.routeId, item])).values()
  ).sort(compareRouteStable);
  const routeRankMap = new Map<string, number>();
  uniqueRoutes.forEach((r, idx) => routeRankMap.set(r.routeId, idx));

  const cellRoutes = new Map<string, Set<string>>();
  for (const item of sorted) {
    const step = Math.max(1, Math.floor(item.coords.length / 90));
    for (let i = 0; i < item.coords.length; i += step) {
      const key = quantizeCorridorCell(item.coords[i][0], item.coords[i][1]);
      let set = cellRoutes.get(key);
      if (!set) {
        set = new Set<string>();
        cellRoutes.set(key, set);
      }
      set.add(item.routeId);
    }
  }

  return sorted.map((item) => {
    let maxShared = 1;
    const step = Math.max(1, Math.floor(item.coords.length / 90));
    let dominantList: string[] = [item.routeId];
    for (let i = 0; i < item.coords.length; i += step) {
      const set = cellRoutes.get(quantizeCorridorCell(item.coords[i][0], item.coords[i][1]));
      if (set && set.size > maxShared) {
        maxShared = set.size;
        dominantList = Array.from(set);
      }
    }
    const ordered = dominantList.sort(
      (ra, rb) => (routeRankMap.get(ra) ?? 0) - (routeRankMap.get(rb) ?? 0)
    );
    const visualCount = Math.min(ordered.length, 6);
    const rawIdx = Math.max(0, ordered.indexOf(item.routeId));
    const slotIdx = visualCount <= 1 ? 0 : (rawIdx % visualCount) - (visualCount - 1) / 2;
    const offsetSlot = Math.max(-2.5, Math.min(2.5, Math.round(slotIdx * 100) / 100));

    return {
      type: 'Feature',
      properties: {
        routeId: item.routeId,
        shortName: item.shortName,
        color: item.color,
        mode: item.mode,
        offsetIndex: rawIdx,
        totalOnSegment: ordered.length,
        offsetSlot,
      },
      geometry: {
        type: 'LineString',
        coordinates: canonicalizeSegmentCoords(item.coords),
      },
    };
  });
}

function assignParallelCorridorOffsets(
  entries: Array<{ routeId: string; shortName: string; color: string; mode: string; coords: [number, number][] }>
): any[] {
  const sorted = [...entries].sort(compareRouteStable);

  // Build deterministic route rank map: trams first, then buses numerically
  const uniqueRoutes = Array.from(
    new Map(sorted.map((item) => [item.routeId, item])).values()
  ).sort(compareRouteStable);
  const routeRankMap = new Map<string, number>();
  uniqueRoutes.forEach((r, idx) => routeRankMap.set(r.routeId, idx));

  // Index which routes occupy each corridor cell
  const cellRoutes = new Map<string, Set<string>>();
  for (const item of sorted) {
    const pts = item.coords;
    for (let i = 0; i < pts.length; i++) {
      const key = quantizeCorridorCell(pts[i][0], pts[i][1]);
      let set = cellRoutes.get(key);
      if (!set) {
        set = new Set<string>();
        cellRoutes.set(key, set);
      }
      set.add(item.routeId);
    }
  }

  // Split each selected route polyline into contiguous runs sharing the same parallel corridor bundle
  const features: any[] = [];
  for (const item of sorted) {
    const pts = item.coords;
    if (pts.length < 2) continue;

    // Resolve bundle per vertex sorted by global deterministic rank
    const bundles: string[][] = pts.map(([lon, lat]) => {
      const key = quantizeCorridorCell(lon, lat);
      const set = cellRoutes.get(key);
      if (!set || set.size <= 1) return [item.routeId];
      return Array.from(set).sort(
        (ra, rb) => (routeRankMap.get(ra) ?? 0) - (routeRankMap.get(rb) ?? 0)
      );
    });
    const sigs = bundles.map((b) => b.join('|'));

    // Smooth isolated 1-point flickers between identical surrounding bundles
    for (let i = 1; i < sigs.length - 1; i++) {
      if (sigs[i] !== sigs[i - 1] && sigs[i - 1] === sigs[i + 1]) {
        sigs[i] = sigs[i - 1];
        bundles[i] = bundles[i - 1];
      }
    }

    let runStart = 0;
    for (let i = 1; i <= pts.length; i++) {
      if (i < pts.length && sigs[i] === sigs[runStart]) continue;
      // Overlap end vertex by 1 so contiguous sub-segments never leave visual gaps
      const segEnd = i < pts.length ? i + 1 : i;
      const segCoords = canonicalizeSegmentCoords(pts.slice(runStart, segEnd));
      if (segCoords.length >= 2) {
        const bundle = bundles[runStart];
        const totalOnSegment = Math.max(1, bundle.length);
        const rawIdx = Math.max(0, bundle.indexOf(item.routeId));
        const rawSlot =
          totalOnSegment <= 1 ? 0 : Math.round((rawIdx - (totalOnSegment - 1) / 2) * 100) / 100;
        const offsetSlot = Math.max(-4.5, Math.min(4.5, rawSlot));

        features.push({
          type: 'Feature',
          properties: {
            routeId: item.routeId,
            shortName: item.shortName,
            color: item.color,
            mode: item.mode,
            offsetIndex: rawIdx,
            totalOnSegment,
            offsetSlot,
          },
          geometry: {
            type: 'LineString',
            coordinates: segCoords,
          },
        });
      }
      runStart = i;
    }
  }

  return features;
}

export function setFullNetworkShapesData(
  map: UnifiedMap,
  shapesPayload: CityShapesPayload | null,
  routes: RouteItem[],
  modeFilter: MapModeFilter = 'all',
  cityId?: CityId
) {
  if (!map.isStyleLoaded()) return;
  const src = map.getSource(NETWORK_SRC);
  if (!src) return;
  if (!shapesPayload) {
    src.setData({ type: 'FeatureCollection', features: [] });
    applyModeFilterExpressions(map, modeFilter);
    return;
  }

  const routeById = new Map<string, RouteItem>();
  for (const r of routes) {
    routeById.set(r.id, r);
    routeById.set(r.id.replace(/^0+/, ''), r);
    routeById.set(r.shortName, r);
  }

  const areEndpointsNear = (a: [number, number], b: [number, number]) =>
    Math.abs(a[0] - b[0]) < 0.0005 && Math.abs(a[1] - b[1]) < 0.0005;

  const rawEntries: Array<{
    routeId: string;
    shortName: string;
    color: string;
    mode: string;
    coords: [number, number][];
  }> = [];

  for (const [routeId, dirMap] of Object.entries(shapesPayload)) {
    if (routeId === '__byShapeId') continue;
    const r = routeById.get(routeId) || routeById.get(routeId.replace(/^0+/, ''));
    const mode = r ? normalizeTransportMode(r, cityId) : normalizeTransportMode({ shortName: routeId }, cityId);
    // Strict isolation: purge non-matching shapes from GeoJSON payload immediately
    if (!matchesModeFilter(mode, modeFilter)) continue;

    const color = sanitizeHexColor(r?.color, mode === 'tram' ? '#E30613' : '#008E8C');
    const entries = (Object.values(dirMap || {}) as [number, number][][])
      .filter((pts) => Array.isArray(pts) && pts.length >= 2)
      .sort((a, b) => b.length - a.length);
    if (entries.length === 0) continue;

    // Emit distinct branches & non-overlapping return tracks while skipping near-identical reverse overlays
    const kept: [number, number][][] = [];
    for (const pts of entries) {
      const s = pts[0];
      const m = pts[Math.floor(pts.length / 2)];
      const e = pts[pts.length - 1];
      const isDuplicate = kept.some((k) => {
        const ks = k[0];
        const km = k[Math.floor(k.length / 2)];
        const ke = k[k.length - 1];
        const sameForward = areEndpointsNear(s, ks) && areEndpointsNear(m, km) && areEndpointsNear(e, ke);
        const sameReverse = areEndpointsNear(s, ke) && areEndpointsNear(m, km) && areEndpointsNear(e, ks);
        return sameForward || sameReverse;
      });
      if (isDuplicate) continue;
      kept.push(pts);
      rawEntries.push({
        routeId,
        shortName: r?.shortName || routeId,
        color,
        mode,
        coords: pts.map(([lat, lon]) => [lon, lat]),
      });
    }
  }

  const features = assignNetworkBoundedOffsets(rawEntries);
  src.setData({ type: 'FeatureCollection', features });
  applyModeFilterExpressions(map, modeFilter);
}

export function setRouteTraceData(
  map: UnifiedMap,
  traces:
    | Array<{ routeId: string; shortName: string; color: string; mode: string; shapeObj: Record<string, [number, number][]> }>
    | Record<string, [number, number][]>
    | null,
  fallbackColor = '#008E8C'
) {
  if (!map.isStyleLoaded()) return;
  const src = map.getSource(ROUTE_SRC);
  if (!src) return;
  if (!traces) {
    src.setData({ type: 'FeatureCollection', features: [] });
    return;
  }

  const rawEntries: Array<{
    routeId: string;
    shortName: string;
    color: string;
    mode: string;
    coords: [number, number][];
  }> = [];

  const areEndpointsNear = (a: [number, number], b: [number, number]) =>
    Math.abs(a[0] - b[0]) < 0.0005 && Math.abs(a[1] - b[1]) < 0.0005;

  if (Array.isArray(traces)) {
    for (const t of traces) {
      const color = sanitizeHexColor(t.color, fallbackColor);
      const sortedSegs = (Object.values(t.shapeObj || {}) as [number, number][][])
        .filter((pts) => Array.isArray(pts) && pts.length >= 2)
        .sort((a, b) => b.length - a.length);
      const kept: [number, number][][] = [];
      for (const pts of sortedSegs) {
        const s = pts[0];
        const m = pts[Math.floor(pts.length / 2)];
        const e = pts[pts.length - 1];
        const isDup = kept.some((k) => {
          const ks = k[0];
          const km = k[Math.floor(k.length / 2)];
          const ke = k[k.length - 1];
          return (
            (areEndpointsNear(s, ks) && areEndpointsNear(m, km) && areEndpointsNear(e, ke)) ||
            (areEndpointsNear(s, ke) && areEndpointsNear(m, km) && areEndpointsNear(e, ks))
          );
        });
        if (isDup) continue;
        kept.push(pts);
        rawEntries.push({
          routeId: t.routeId,
          shortName: t.shortName,
          color,
          mode: t.mode,
          coords: pts.map(([lat, lon]) => [lon, lat]),
        });
      }
    }
  } else {
    const color = sanitizeHexColor(fallbackColor);
    for (const pts of Object.values(traces)) {
      if (!Array.isArray(pts) || pts.length < 2) continue;
      rawEntries.push({
        routeId: 'selected',
        shortName: 'selected',
        color,
        mode: 'bus',
        coords: pts.map(([lat, lon]) => [lon, lat]),
      });
    }
  }

  const features = rawEntries.length > 0 ? assignParallelCorridorOffsets(rawEntries) : [];
  src.setData({ type: 'FeatureCollection', features });
}

export function setItineraryData(map: UnifiedMap, itinerary: ItineraryResult | null) {
  if (!map.isStyleLoaded()) return;
  const src = map.getSource(ITIN_SRC);
  if (!src) return;
  if (!itinerary) {
    src.setData({ type: 'FeatureCollection', features: [] });
    return;
  }

  const features: any[] = [];
  const boundsPts: [number, number][] = [];

  for (const leg of itinerary.legs) {
    if (leg.type === 'walk') {
      const coords: [number, number][] = [
        [leg.fromCoords[1], leg.fromCoords[0]],
        [leg.toCoords[1], leg.toCoords[0]],
      ];
      boundsPts.push(...coords);
      features.push({
        type: 'Feature',
        properties: { kind: 'walk' },
        geometry: { type: 'LineString', coordinates: coords },
      });
    } else {
      const raw = leg.pathCoords && leg.pathCoords.length > 0 ? leg.pathCoords : [leg.fromCoords, leg.toCoords];
      const coords: [number, number][] = raw.map(([lat, lon]) => [lon, lat]);
      boundsPts.push(...coords);
      features.push({
        type: 'Feature',
        properties: { kind: 'transit', color: sanitizeHexColor(leg.routeColor, '#008E8C') },
        geometry: { type: 'LineString', coordinates: coords },
      });
    }
  }

  src.setData({ type: 'FeatureCollection', features });

  if (boundsPts.length >= 2) {
    let minLng = boundsPts[0][0];
    let maxLng = boundsPts[0][0];
    let minLat = boundsPts[0][1];
    let maxLat = boundsPts[0][1];
    for (const [lng, lat] of boundsPts) {
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
    map.fitBounds(
      [
        [minLng, minLat],
        [maxLng, maxLat],
      ],
      { padding: { top: 80, bottom: 200, left: 60, right: 60 }, maxZoom: 16, duration: 700 }
    );
  }
}

export function fitRouteTraceBounds(
  map: UnifiedMap,
  shapeObj: Record<string, [number, number][]> | null,
  fallbackStops: StopItem[] = []
) {
  const pts: [number, number][] = [];
  if (shapeObj) {
    for (const seg of Object.values(shapeObj)) {
      if (Array.isArray(seg)) {
        for (const [lat, lon] of seg) {
          if (Number.isFinite(lon) && Number.isFinite(lat)) pts.push([lon, lat]);
        }
      }
    }
  }
  if (pts.length < 2 && fallbackStops.length > 0) {
    for (const s of fallbackStops) {
      if (Number.isFinite(s.lon) && Number.isFinite(s.lat)) pts.push([s.lon, s.lat]);
    }
  }
  if (pts.length < 2) return;

  let minLng = pts[0][0];
  let maxLng = pts[0][0];
  let minLat = pts[0][1];
  let maxLat = pts[0][1];
  for (const [lng, lat] of pts) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  map.fitBounds(
    [
      [minLng, minLat],
      [maxLng, maxLat],
    ],
    { padding: { top: 84, bottom: 130, left: 48, right: 48 }, maxZoom: 15.2, duration: 700 }
  );
}

function haversineStopM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function normalizeStopKeyName(name: string): string {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function setVisibleStopsData(
  map: UnifiedMap,
  stops: StopItem[],
  routes: RouteItem[],
  selectedRouteIdsInput: string[] | string | null,
  selectedStopId: string | null,
  activeItinerary: ItineraryResult | null,
  selectedCommune?: string | null,
  communesData?: { polygons: any; labels: any } | null,
  modeFilter: MapModeFilter = 'all',
  cityId?: CityId
) {
  if (!map.isStyleLoaded()) return;
  const src = map.getSource(STOPS_SRC);
  if (!src) return;

  const zoom = map.getZoom?.() ?? 15;
  const bounds = map.getBounds();
  const west = bounds.getWest() - 0.004;
  const east = bounds.getEast() + 0.004;
  const south = bounds.getSouth() - 0.004;
  const north = bounds.getNorth() + 0.004;

  const selectedIds = Array.isArray(selectedRouteIdsInput)
    ? selectedRouteIdsInput.filter(Boolean)
    : selectedRouteIdsInput
      ? [selectedRouteIdsInput]
      : [];
  const hasSelectedRoutes = selectedIds.length > 0;
  const selectedIdSet = new Set(selectedIds);
  const selectedRoutes = hasSelectedRoutes
    ? routes.filter((r) => selectedIdSet.has(r.id) || selectedIdSet.has(r.shortName))
    : [];
  const routeStopIds = new Set<string>();
  for (const sr of selectedRoutes) {
    if (sr.directions) {
      for (const d of Object.values(sr.directions)) {
        d.stopIds?.forEach((id) => routeStopIds.add(id));
      }
    }
  }

  const itinStopIds = new Set<string>();
  const itinNames = new Set<string>();
  const itineraryDirectFeatures: any[] = [];
  if (activeItinerary) {
    for (const leg of activeItinerary.legs) {
      if (leg.type !== 'transit') continue;
      const color = sanitizeHexColor(leg.routeColor, '#008E8C');
      if (Array.isArray(leg.pathStops) && leg.pathStops.length > 0) {
        leg.pathStops.forEach((ps, idx) => {
          itinStopIds.add(ps.id);
          const isTerminal = idx === 0 || idx === leg.pathStops!.length - 1;
          itineraryDirectFeatures.push({
            type: 'Feature',
            properties: {
              id: ps.id,
              name: ps.name,
              color,
              active: isTerminal || ps.id === selectedStopId ? 1 : 0,
              hasTram: 1,
              hasBus: 1,
            },
            geometry: { type: 'Point', coordinates: [ps.lon, ps.lat] },
          });
        });
      } else {
        if (leg.fromStopName) itinNames.add(leg.fromStopName.toLowerCase());
        if (leg.toStopName) itinNames.add(leg.toStopName.toLowerCase());
        leg.stops?.forEach((s) => itinNames.add(s.toLowerCase()));
      }
    }
    if (itineraryDirectFeatures.length > 0) {
      (map as any).__lastStopsSig = undefined;
      src.setData({ type: 'FeatureCollection', features: itineraryDirectFeatures });
      applyModeFilterExpressions(map, 'all');
      return;
    }
  }

  // Filter strictly to selected commune when isolated commune mode is active
  const normSelCommune = selectedCommune ? normCommuneName(selectedCommune) : '';
  let baseStops = normSelCommune
    ? stops.filter((s) => {
        if (s.commune && normCommuneName(s.commune) === normSelCommune) return true;
        return communesData ? isPointInCommune(s.lon, s.lat, communesData, selectedCommune || null) : false;
      })
    : stops;

  // Strict mode isolation on stops
  if (!activeItinerary && modeFilter !== 'all') {
    baseStops = baseStops.filter((s) =>
      (s.routes || []).some((r) => matchesModeFilter(normalizeTransportMode(r, cityId), modeFilter))
    );
  }

  let candidates = baseStops;
  if (!activeItinerary && !hasSelectedRoutes && !normSelCommune && zoom < 13.5 && modeFilter !== 'tram') {
    const inBounds = baseStops.filter(
      (s) => (s.lon >= west && s.lon <= east && s.lat >= south && s.lat <= north) || s.id === selectedStopId
    );
    inBounds.sort((a, b) => {
      const aTram = a.routes.some((r) => normalizeTransportMode(r, cityId) === 'tram') ? 10 : 0;
      const bTram = b.routes.some((r) => normalizeTransportMode(r, cityId) === 'tram') ? 10 : 0;
      return bTram + (b.routes?.length || 0) - (aTram + (a.routes?.length || 0));
    });
    const grid = new Set<string>();
    const sampled: StopItem[] = [];
    for (const s of inBounds) {
      if (s.id === selectedStopId) {
        sampled.push(s);
        continue;
      }
      const gx = Math.round(s.lon * 280);
      const gy = Math.round(s.lat * 280);
      const key = `${gx}:${gy}`;
      if (!grid.has(key) || s.routes.some((r) => normalizeTransportMode(r, cityId) === 'tram')) {
        grid.add(key);
        sampled.push(s);
        if (sampled.length >= 360) break;
      }
    }
    candidates = sampled;
  }

  const features: any[] = [];
  const dedupByParent = new Set<string>();
  const dedupByName = new Map<string, Array<{ lat: number; lon: number }>>();

  for (const s of candidates) {
    if (activeItinerary) {
      if (!itinStopIds.has(s.id) && !itinNames.has(s.name.toLowerCase())) continue;
    } else if (hasSelectedRoutes) {
      const onRoute =
        routeStopIds.has(s.id) ||
        s.routes.some((r) => selectedIdSet.has(r.id) || selectedIdSet.has(r.shortName));
      if (!onRoute && s.id !== selectedStopId) continue;
    } else if (!normSelCommune && zoom >= 13.5) {
      const inView = s.lon >= west && s.lon <= east && s.lat >= south && s.lat <= north;
      if (!inView && s.id !== selectedStopId) continue;
    }

    // Deduplicate opposite platforms (parent_station OR normalized stop_name within 25m)
    const isSelectedStop = s.id === selectedStopId;
    if (!isSelectedStop) {
      const parentKey = String((s as any).parentStation || (s as any).parent_station || '').trim();
      if (parentKey) {
        if (dedupByParent.has(parentKey)) continue;
        dedupByParent.add(parentKey);
      }
      const normName = normalizeStopKeyName(s.name);
      if (normName) {
        const seenCoords = dedupByName.get(normName) || [];
        // Deduplicate opposing boulevard / tram-bus platforms (up to 190m apart, e.g. Montessori, Foch-Maison Bleue)
        const isTooClose = seenCoords.some((c) => haversineStopM(c.lat, c.lon, s.lat, s.lon) < 190);
        if (isTooClose) continue;
        seenCoords.push({ lat: s.lat, lon: s.lon });
        dedupByName.set(normName, seenCoords);
      }
    }

    const stopModes = (s.routes || []).map((r) => ({
      route: r,
      mode: normalizeTransportMode(r, cityId),
    }));
    const hasTram = stopModes.some((m) => m.mode === 'tram') ? 1 : 0;
    const hasBus = stopModes.some((m) => m.mode === 'bus' || m.mode === 'car') ? 1 : 0;

    const matchingSelectedRoute = hasSelectedRoutes
      ? selectedRoutes.find((sr) => s.routes.some((r) => r.id === sr.id || r.shortName === sr.shortName))
      : undefined;
    const matchingRouteRef =
      matchingSelectedRoute ||
      (modeFilter !== 'all'
        ? stopModes.find((m) => matchesModeFilter(m.mode, modeFilter))?.route
        : stopModes[0]?.route);

    const color =
      matchingRouteRef?.color ||
      (hasTram ? '#E30613' : '#008E8C');

    features.push({
      type: 'Feature',
      properties: {
        id: s.id,
        name: s.name,
        color: sanitizeHexColor(color),
        active: isSelectedStop ? 1 : 0,
        hasTram,
        hasBus,
      },
      geometry: {
        type: 'Point',
        coordinates: [s.lon, s.lat],
      },
    });
  }

  let sig = `${activeItinerary ? 'itin' : modeFilter}|${selectedStopId || ''}|${features.length}|`;
  for (let i = 0; i < features.length; i++) {
    const p = features[i].properties;
    sig += `${p.id}:${p.color}:${p.active};`;
  }
  const cache = (map as any).__lastStopsSig as string | undefined;
  if (cache !== sig) {
    (map as any).__lastStopsSig = sig;
    src.setData({ type: 'FeatureCollection', features });
  }
  applyModeFilterExpressions(map, activeItinerary ? 'all' : modeFilter);
}

export function setVehicleExtrusionFallbackData(
  map: UnifiedMap,
  items: { lon: number; lat: number; bearingDeg: number; isTram: boolean; color: string }[],
  visible: boolean
) {
  if (!map.isStyleLoaded()) return;
  const src = map.getSource(VEH_FALLBACK_SRC);
  if (!src) return;
  if (!visible || items.length === 0) {
    if (map.getLayer('vehicles-extrusion-fallback')) {
      map.setLayoutProperty('vehicles-extrusion-fallback', 'visibility', 'none');
    }
    return;
  }
  const features = items.map((v) => {
    const halfLenM = v.isTram ? 16 : 6;
    const halfWidM = 1.3;
    const rad = (v.bearingDeg * Math.PI) / 180;
    const fx = Math.sin(rad);
    const fy = Math.cos(rad);
    const rx = Math.cos(rad);
    const ry = -Math.sin(rad);
    const mLat = 111320;
    const mLon = 111320 * Math.cos((v.lat * Math.PI) / 180);
    const pt = (sF: number, sR: number): [number, number] => [
      v.lon + (sF * halfLenM * fx + sR * halfWidM * rx) / mLon,
      v.lat + (sF * halfLenM * fy + sR * halfWidM * ry) / mLat,
    ];
    return {
      type: 'Feature',
      properties: { color: v.color },
      geometry: { type: 'Polygon', coordinates: [[pt(1, -1), pt(1, 1), pt(-1, 1), pt(-1, -1), pt(1, -1)]] },
    };
  });
  src.setData({ type: 'FeatureCollection', features });
  if (map.getLayer('vehicles-extrusion-fallback')) {
    map.setLayoutProperty('vehicles-extrusion-fallback', 'visibility', 'visible');
  }
}

export function updateLayerVisibility(
  map: UnifiedMap,
  showStops: boolean,
  showRouteTrace: boolean,
  options?: {
    hasSelectedRoute?: boolean;
    hasActiveItinerary?: boolean;
    showCommunes?: boolean;
    hasSelectedCommune?: boolean;
  }
) {
  if (!map.isStyleLoaded()) return;
  const hasActiveItinerary = Boolean(options?.hasActiveItinerary);
  const hasSelectedRoute = Boolean(options?.hasSelectedRoute);
  const hasSelectedCommune = Boolean(options?.hasSelectedCommune);
  const isolatedTrace = hasActiveItinerary || hasSelectedRoute;

  const communesVis = (options?.showCommunes ?? true) || hasSelectedRoute || hasSelectedCommune ? 'visible' : 'none';
  for (const id of ['communes-fill', 'communes-outline-casing', 'communes-outline', 'communes-label']) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', communesVis);
  }
  const maskVis = hasSelectedCommune ? 'visible' : 'none';
  for (const id of ['communes-mask', 'communes-selected-outline-glow', 'communes-selected-outline']) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', maskVis);
  }

  const stopVis = showStops || isolatedTrace ? 'visible' : 'none';
  for (const id of ['stops-halo', 'stops-circle', 'stops-label']) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', stopVis);
  }

  // Keep background network visible (dimmed when specific lines are isolated) so traces never disappear
  const networkVis = !hasActiveItinerary && showRouteTrace ? 'visible' : 'none';
  for (const id of ['network-lines-halo', 'network-lines-all']) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', networkVis);
  }
  try {
    if (map.getLayer('network-lines-all')) {
      map.raw.setPaintProperty('network-lines-all', 'line-opacity', hasSelectedRoute ? 0.22 : 0.92);
      map.raw.setPaintProperty(
        'network-lines-all',
        'line-width',
        hasSelectedRoute
          ? ['interpolate', ['linear'], ['zoom'], 10, 1.1, 12, 1.5, 14, 2.0, 16, 2.8, 18, 3.6]
          : ['interpolate', ['linear'], ['zoom'], 10, 1.8, 12, 2.4, 14, 3.2, 16, 4.4, 18, 5.6]
      );
    }
    if (map.getLayer('network-lines-halo')) {
      map.raw.setPaintProperty('network-lines-halo', 'line-opacity', hasSelectedRoute ? 0.24 : 0.82);
      map.raw.setPaintProperty(
        'network-lines-halo',
        'line-width',
        hasSelectedRoute
          ? ['interpolate', ['linear'], ['zoom'], 10, 1.8, 12, 2.4, 14, 3.2, 16, 4.2, 18, 5.4]
          : ['interpolate', ['linear'], ['zoom'], 10, 3.0, 12, 3.8, 14, 5.0, 16, 6.6, 18, 8.4]
      );
    }
  } catch {}

  const routeTraceVis = !hasActiveItinerary && hasSelectedRoute && showRouteTrace ? 'visible' : 'none';
  for (const id of ['route-trace-glow', 'lines-casing', 'lines-layer']) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', routeTraceVis);
  }

  const itinVis = hasActiveItinerary ? 'visible' : 'none';
  for (const id of ['itin-walk', 'itin-transit-casing', 'itin-transit']) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', itinVis);
  }

  enforceMouvLayerOrder(map);
}
