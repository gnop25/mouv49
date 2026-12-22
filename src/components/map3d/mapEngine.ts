export type MapProvider = 'mapbox' | 'maplibre';

export interface UnifiedMapBounds {
  contains: (lngLat: [number, number]) => boolean;
  getWest: () => number;
  getEast: () => number;
  getSouth: () => number;
  getNorth: () => number;
}

export interface UnifiedMap {
  readonly provider: MapProvider;
  readonly raw: any;
  getCenter: () => { lng: number; lat: number };
  getZoom: () => number;
  getPitch: () => number;
  getBearing: () => number;
  getBounds: () => UnifiedMapBounds;
  project: (lngLat: [number, number]) => { x: number; y: number };
  flyTo: (opts: { center: [number, number]; zoom?: number; bearing?: number; pitch?: number; duration?: number; essential?: boolean }) => void;
  easeTo: (opts: { center?: [number, number]; zoom?: number; bearing?: number; pitch?: number; duration?: number }) => void;
  jumpTo: (opts: { center?: [number, number]; zoom?: number; bearing?: number; pitch?: number }) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  setZoomImmediate: (zoom: number) => void;
  setPitch: (pitchDeg: number) => void;
  setBearing: (bearingDeg: number) => void;
  fitBounds: (
    bounds: [[number, number], [number, number]],
    opts?: {
      padding?: number | { top?: number; bottom?: number; left?: number; right?: number };
      maxZoom?: number;
      duration?: number;
    }
  ) => void;
  setStyleMode: (isDark: boolean) => void;
  set2DMode: (is2D: boolean, duration?: number) => void;
  resize: () => void;
  on: (event: string, layerOrCb: any, cb?: any) => void;
  off: (event: string, layerOrCb: any, cb?: any) => void;
  getSource: (id: string) => any;
  addSource: (id: string, source: any) => void;
  getLayer: (id: string) => any;
  addLayer: (layer: any, beforeId?: string) => void;
  setLayoutProperty: (layerId: string, name: string, value: any) => void;
  isStyleLoaded: () => boolean;
  triggerRepaint: () => void;
  getCanvas: () => HTMLCanvasElement;
  remove: () => void;
}

export interface CreateMapEngineOptions {
  container: HTMLElement;
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
  isDark: boolean;
  onStyleReady: () => void;
  onFirstIdle: () => void;
  onMapError: (message: string | null) => void;
}

const FRANCE_BOUNDS: [[number, number], [number, number]] = [
  [-5.8, 41.0],
  [10.0, 51.5],
];

export const MAP_MIN_ZOOM = 9.5;
export const MAP_MAX_ZOOM = 19.0;
export const MAP_DEFAULT_PITCH = 56;
/**
 * MapLibre GL 6.22.0 accepts maxPitch up to 180 in constructor/setMaxPitch;
 * TypeScript docs note 0-85° as stable camera horizon range and >60° as experimental.
 * We expose 90° on the engine and clamp safely only right inside dense buildings.
 */
export const MAP_MAX_PITCH = 90;

/**
 * Dynamic anti-clipping ceiling: permits full 90° tilt across city views while gently
 * moderating horizon extreme pitch only at tight street-corner zooms.
 */
export function computeAntiClipMaxPitch(zoom: number): number {
  if (zoom >= 18.85) return 76;
  if (zoom >= 18.4) return 82;
  return MAP_MAX_PITCH;
}

const OPENFREEMAP_LIGHT = 'https://tiles.openfreemap.org/styles/liberty';
const OPENFREEMAP_DARK = 'https://tiles.openfreemap.org/styles/dark';
const CARTO_LIGHT = 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json';
const CARTO_DARK = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';

async function fetchNormalizedStyle(styleUrl: string): Promise<any> {
  try {
    const res = await fetch(styleUrl);
    if (!res.ok) return styleUrl;
    const style = await res.json();
    const isOpenFreeMap = typeof style?.glyphs === 'string' && style.glyphs.includes('tiles.openfreemap.org/fonts');
    const isCarto = typeof style?.glyphs === 'string' && style.glyphs.includes('cartocdn.com');
    if ((isOpenFreeMap || isCarto) && Array.isArray(style.layers)) {
      for (const layer of style.layers) {
        if (layer?.type !== 'symbol') continue;
        if (!layer.layout) continue;
        if (layer.layout['text-font'] || layer.layout['text-field']) {
          const rawFont = JSON.stringify(layer.layout['text-font'] || '');
          if (/bold|semibold|medium/i.test(rawFont)) {
            layer.layout['text-font'] = ['Noto Sans Bold'];
          } else if (/italic/i.test(rawFont) && !isCarto) {
            layer.layout['text-font'] = ['Noto Sans Italic'];
          } else {
            layer.layout['text-font'] = ['Noto Sans Regular'];
          }
        }
      }
    }
    return style;
  } catch {
    return styleUrl;
  }
}

const MINOR_STREET_LAYER_RE = /highway_minor|highway_path|road_minor|road_service|street|pedestrian|track|path|living_street/i;
const ROAD_LABEL_LAYER_RE = /highway_name|highway-name|road_label|road-label|street|transportation_name/i;

function isMinorStreetLabelLayer(layer: any): boolean {
  const id = String(layer?.id || '');
  if (MINOR_STREET_LAYER_RE.test(id) && !/motorway|trunk|primary|secondary|major/i.test(id)) return true;
  const fStr = JSON.stringify(layer?.filter || '');
  return /"minor"|"service"|"track"|"path"|"pedestrian"|"tertiary"/i.test(fStr) && !/"primary"|"secondary"|"trunk"|"motorway"/i.test(fStr);
}

export function updateStreetLabelDensity(map: any, pitchDeg: number, zoom: number) {
  if (!map?.getStyle) return;
  const layers = map.getStyle()?.layers || [];
  const hideMinor = pitchDeg > 48 || zoom < 14.8;
  for (const layer of layers) {
    if (layer.type !== 'symbol' || layer.id === 'stops-label' || layer.id === 'communes-label' || layer.id === 'mouv49-pois-layer') continue;
    if (!layer.layout?.['text-field']) continue;
    if (!isMinorStreetLabelLayer(layer)) continue;
    try {
      const targetVis = hideMinor ? 'none' : 'visible';
      if (map.getLayoutProperty(layer.id, 'visibility') !== targetVis) {
        map.setLayoutProperty(layer.id, 'visibility', targetVis);
      }
    } catch {}
  }
}

function enhanceRoadAndStreetLabels(map: any, isDark: boolean) {
  const layers = map.getStyle()?.layers || [];
  for (const layer of layers) {
    if (layer.type !== 'symbol' || layer.id === 'stops-label' || layer.id === 'communes-label' || layer.id === 'mouv49-pois-layer' || !layer.layout?.['text-field']) continue;
    const id = layer.id;
    const isRoad = ROAD_LABEL_LAYER_RE.test(id) || id.includes('place_');
    if (!isRoad) continue;
    const isPlace = id.includes('place_');
    try {
      map.setPaintProperty(id, 'text-color', isDark ? (isPlace ? '#bfdbfe' : '#e0f2fe') : '#1e293b');
      map.setPaintProperty(id, 'text-halo-color', isDark ? '#061230' : '#ffffff');
      map.setPaintProperty(id, 'text-halo-width', isDark ? 1.9 : 1.6);
      if (!isPlace && layer.layout?.['symbol-placement'] === 'line') {
        map.setLayoutProperty(id, 'symbol-spacing', 560);
        map.setLayoutProperty(id, 'text-padding', 18);
        map.setLayoutProperty(id, 'text-max-angle', 26);
        map.setLayoutProperty(id, 'text-optional', true);
      } else if (!isPlace) {
        map.setLayoutProperty(id, 'text-padding', 16);
        map.setLayoutProperty(id, 'text-optional', true);
      } else {
        map.setLayoutProperty(id, 'text-padding', 10);
      }
    } catch {}
  }
  try {
    updateStreetLabelDensity(map, map.getPitch?.() ?? 55, map.getZoom?.() ?? 15);
  } catch {}
}

function applyDayRefinedPalette(map: any) {
  for (const layer of map.getStyle()?.layers || []) {
    const id = layer.id;
    try {
      if (layer.type === 'background') {
        map.setPaintProperty(id, 'background-color', '#eef3f8');
      } else if (id === 'water') {
        map.setPaintProperty(id, 'fill-color', '#7dd3fc');
      } else if (id.includes('waterway')) {
        if (layer.type === 'line') map.setPaintProperty(id, 'line-color', '#38bdf8');
      } else if (id.includes('park') || id.includes('wood') || id.includes('grass') || id.includes('forest')) {
        if (layer.type === 'fill') map.setPaintProperty(id, 'fill-color', '#bbf7d0');
      } else if (id === 'building' && layer.type === 'fill') {
        map.setPaintProperty(id, 'fill-color', '#e2e8f0');
      } else if (layer.type === 'line') {
        if (id.includes('motorway_inner') || id.includes('trunk_inner')) {
          map.setPaintProperty(id, 'line-color', '#fde047');
        } else if (id.includes('motorway_casing') || id.includes('trunk_casing')) {
          map.setPaintProperty(id, 'line-color', '#eab308');
        } else if (id.includes('major_inner') || id.includes('primary')) {
          map.setPaintProperty(id, 'line-color', '#ffffff');
        } else if (id.includes('major_casing')) {
          map.setPaintProperty(id, 'line-color', '#cbd5e1');
        }
      }
    } catch {}
  }
}

function applyTraceCobaltNightPalette(map: any) {
  for (const layer of map.getStyle()?.layers || []) {
    const id = layer.id;
    try {
      if (layer.type === 'background') {
        map.setPaintProperty(id, 'background-color', '#091436');
      } else if (id === 'water' || (layer.type === 'fill' && id.includes('water'))) {
        map.setPaintProperty(id, 'fill-color', '#061A42');
      } else if (id.includes('waterway') && layer.type === 'line') {
        map.setPaintProperty(id, 'line-color', '#0E3A85');
      } else if (id.includes('park') || id.includes('wood') || id.includes('grass') || id.includes('forest')) {
        if (layer.type === 'fill') map.setPaintProperty(id, 'fill-color', '#0E3438');
      } else if (id.includes('residential') || id.includes('landuse') || id.includes('aeroway-area')) {
        if (layer.type === 'fill') map.setPaintProperty(id, 'fill-color', '#0B1A42');
      } else if (id === 'building' && layer.type === 'fill') {
        map.setPaintProperty(id, 'fill-color', '#122659');
      } else if (layer.type === 'line') {
        if (id.includes('motorway_inner') || id.includes('trunk_inner')) {
          map.setPaintProperty(id, 'line-color', '#2B63D9');
        } else if (id.includes('primary')) {
          map.setPaintProperty(id, 'line-color', '#2455BD');
        } else if (id.includes('major_inner') || id.includes('secondary') || id.includes('tertiary')) {
          map.setPaintProperty(id, 'line-color', '#1E46A1');
        } else if (id.includes('major_casing') || id.includes('motorway_casing') || id.includes('trunk_casing')) {
          map.setPaintProperty(id, 'line-color', '#0C1D4A');
        } else if (id.includes('highway_minor') || id.includes('road') || id.includes('street')) {
          map.setPaintProperty(id, 'line-color', '#173780');
        } else if (id.includes('highway_path') || id.includes('subtle') || id.includes('pedestrian')) {
          map.setPaintProperty(id, 'line-color', '#122B66');
        } else if (id.includes('railway')) {
          map.setPaintProperty(id, 'line-color', '#5082E8');
        }
      }
    } catch {}
  }
}

function apply3DAndAtmosphere(map: any, provider: MapProvider, isDark: boolean) {
  const rawHeightExpr = ['coalesce', ['get', 'render_height'], ['get', 'height'], 11];
  const heightExpr: any = [
    'interpolate',
    ['linear'],
    rawHeightExpr,
    0, 0,
    24, 24,
    45, 36,
    80, 44,
    180, 50,
  ];
  const baseExpr = ['coalesce', ['get', 'render_min_height'], ['get', 'min_height'], 0];

  // Differentiated architectural tones: height ramp + optional building class nuance
  const buildingColorExpr = isDark
    ? [
        'case',
        ['==', ['coalesce', ['get', 'class'], ['get', 'building'], ''], 'commercial'],
        ['interpolate', ['linear'], rawHeightExpr, 0, '#142B66', 18, '#22479E', 45, '#386CE0'],
        ['==', ['coalesce', ['get', 'class'], ['get', 'building'], ''], 'public'],
        ['interpolate', ['linear'], rawHeightExpr, 0, '#16306E', 18, '#2650AD', 45, '#3E75E8'],
        [
          'interpolate',
          ['linear'],
          rawHeightExpr,
          0, '#11224F',
          10, '#183270',
          22, '#244A9E',
          40, '#3260C7',
          70, '#4A7FF0',
        ],
      ]
    : [
        'interpolate',
        ['linear'],
        rawHeightExpr,
        0, '#f1f5f9',
        12, '#e2e8f0',
        25, '#cbd5e1',
        50, '#94a3b8',
      ];

  if (provider === 'mapbox') {
    try {
      map.setConfigProperty?.('basemap', 'lightPreset', isDark ? 'night' : 'day');
      map.setConfigProperty?.('basemap', 'show3dObjects', true);
    } catch {}

    if (map.getSource('composite') && !map.getLayer('building-3d-fallback')) {
      try {
        map.addLayer({
          id: 'building-3d-fallback',
          source: 'composite',
          'source-layer': 'building',
          filter: ['==', 'extrude', 'true'],
          type: 'fill-extrusion',
          minzoom: 13,
          paint: {
            'fill-extrusion-color': buildingColorExpr,
            'fill-extrusion-height': heightExpr,
            'fill-extrusion-base': baseExpr,
            'fill-extrusion-vertical-gradient': true,
            'fill-extrusion-opacity': 0.94,
          },
        });
      } catch {}
    }

    map.setFog?.({
      range: [0.8, 8.5],
      color: isDark ? '#0B1D4A' : '#e0f2fe',
      'horizon-blend': 0.38,
      'high-color': isDark ? '#061230' : '#93c5fd',
      'space-color': isDark ? '#050E26' : '#bfdbfe',
    });
    enhanceRoadAndStreetLabels(map, isDark);
    return;
  }

  // MapLibre + OpenFreeMap / CARTO
  if (isDark) {
    applyTraceCobaltNightPalette(map);
  } else {
    applyDayRefinedPalette(map);
  }

  const vecSource = map.getSource('openmaptiles')
    ? 'openmaptiles'
    : map.getSource('carto')
      ? 'carto'
      : null;

  if (vecSource) {
    const labelLayer = (map.getStyle()?.layers || []).find(
      (l: any) => l.type === 'symbol' && l.layout && l.layout['text-field']
    )?.id;

    const darkExtrusionColor: any = buildingColorExpr;

    const buildingOpacityExpr: any = isDark
      ? [
          'interpolate',
          ['linear'],
          ['zoom'],
          12.5, 0.82,
          13.0, 0.42,
          14.0, 0.20,
          18.0, 0.16,
        ]
      : [
          'interpolate',
          ['linear'],
          ['zoom'],
          12.5, 0.78,
          13.0, 0.38,
          14.0, 0.18,
          18.0, 0.14,
        ];

    if (map.getLayer('building-3d')) {
      try {
        map.setLayerZoomRange?.('building-3d', 12.5, 24);
        map.setLayoutProperty('building-3d', 'visibility', 'visible');
        map.setPaintProperty('building-3d', 'fill-extrusion-color', darkExtrusionColor);
        map.setPaintProperty('building-3d', 'fill-extrusion-height', heightExpr);
        map.setPaintProperty('building-3d', 'fill-extrusion-base', baseExpr);
        map.setPaintProperty('building-3d', 'fill-extrusion-vertical-gradient', true);
        map.setPaintProperty('building-3d', 'fill-extrusion-opacity', buildingOpacityExpr);
      } catch {}
    } else {
      try {
        map.addLayer(
          {
            id: 'building-3d',
            type: 'fill-extrusion',
            source: vecSource,
            'source-layer': 'building',
            minzoom: 12.5,
            filter: ['!', ['has', 'hide_3d']],
            paint: {
              'fill-extrusion-color': darkExtrusionColor,
              'fill-extrusion-height': heightExpr,
              'fill-extrusion-base': baseExpr,
              'fill-extrusion-vertical-gradient': true,
              'fill-extrusion-opacity': buildingOpacityExpr,
            },
          },
          labelLayer
        );
      } catch {}
    }

    // Crisp luminous cobalt roof/footprint edge contrast layer
    if (!map.getLayer('building-3d-roof-outline')) {
      try {
        map.addLayer(
          {
            id: 'building-3d-roof-outline',
            type: 'line',
            source: vecSource,
            'source-layer': 'building',
            minzoom: 13.8,
            paint: {
              'line-color': isDark ? '#60A5FA' : '#94a3b8',
              'line-width': ['interpolate', ['linear'], ['zoom'], 13.8, 0.5, 17, 1.0],
              'line-opacity': isDark ? 0.24 : 0.2,
            },
          },
          'building-3d'
        );
      } catch {}
    } else {
      try {
        map.setPaintProperty('building-3d-roof-outline', 'line-color', isDark ? '#60A5FA' : '#94a3b8');
        map.setPaintProperty('building-3d-roof-outline', 'line-opacity', isDark ? 0.24 : 0.2);
      } catch {}
    }
  }

  enhanceRoadAndStreetLabels(map, isDark);
  try {
    map.setLight?.({
      anchor: 'viewport',
      color: isDark ? '#dbeafe' : '#fff8eb',
      intensity: isDark ? 0.92 : 0.6,
      position: [1.45, 220, 42],
    });
  } catch {}
  try {
    map.setSky?.({
      'sky-color': isDark ? '#06102E' : '#38bdf8',
      'horizon-color': isDark ? '#1A3A8A' : '#e0f2fe',
      'fog-color': isDark ? '#0B1D4A' : '#f1f5f9',
      'fog-ground-blend': 0.38,
      'horizon-fog-blend': 0.55,
      'sky-horizon-blend': 0.52,
    });
  } catch {}
}

function toggle3DBuildingsVisibility(map: any, provider: MapProvider, show3D: boolean) {
  if (provider === 'mapbox') {
    try {
      map.setConfigProperty?.('basemap', 'show3dObjects', show3D);
    } catch {}
  }
  const vis = show3D ? 'visible' : 'none';
  for (const layer of map.getStyle()?.layers || []) {
    if (layer.type === 'fill-extrusion' && layer.id !== 'vehicles-extrusion-fallback') {
      try {
        map.setLayoutProperty(layer.id, 'visibility', vis);
      } catch {}
    }
  }
  for (const id of ['building-3d', 'building-3d-fallback', '3d-buildings']) {
    if (map.getLayer(id)) {
      try {
        map.setLayoutProperty(id, 'visibility', vis);
      } catch {}
    }
  }
}

export async function createMapEngine(options: CreateMapEngineOptions): Promise<UnifiedMap> {
  const rawToken = (import.meta.env.VITE_MAPBOX_TOKEN as string | undefined)?.trim() || '';
  const token = /^pk\.[A-Za-z0-9._-]{16,}$/.test(rawToken) ? rawToken : '';
  let provider: MapProvider = token ? 'mapbox' : 'maplibre';
  let currentDark = options.isDark;
  let current2D = false;
  let styleLoadedFlag = false;
  let idleFired = false;
  let fallbackUsed = false;
  let map: any = null;
  const boundListeners: Array<{ event: string; layerOrCb: any; cb?: any }> = [];

  // Dynamic anti-clipping listener keeps camera out of tall buildings without calling React setState
  const attachAntiClipZoomGuard = (instance: any) => {
    const syncMaxPitch = () => {
      try {
        const z = instance.getZoom?.() ?? 15.5;
        const maxP = computeAntiClipMaxPitch(z);
        instance.setMaxPitch?.(maxP);
        const curP = instance.getPitch?.() ?? 0;
        if (curP > maxP) {
          instance.jumpTo?.({ pitch: maxP });
        }
      } catch {}
    };
    instance.on('zoom', syncMaxPitch);
    syncMaxPitch();
  };

  const bindBaseListeners = (instance: any, activeProvider: MapProvider, onFatalOrFallback: (err: any) => void) => {
    instance.on('style.load', () => {
      styleLoadedFlag = true;
      options.onMapError(null);
      apply3DAndAtmosphere(instance, activeProvider, currentDark);
      if (current2D) toggle3DBuildingsVisibility(instance, activeProvider, false);
      options.onStyleReady();
    });

    instance.on('idle', () => {
      if (!idleFired) {
        idleFired = true;
        options.onFirstIdle();
      }
    });

    instance.on('error', (ev: any) => {
      const errObj = ev?.error || ev;
      const msg = String(errObj?.message || errObj || '');
      // Ignore expected tile cancellations during fast pans/zooms
      if (errObj?.name === 'AbortError' || /abort|cancel/i.test(msg)) return;
      onFatalOrFallback(errObj);
    });
  };

  const initMapLibre = async () => {
    provider = 'maplibre';
    styleLoadedFlag = false;
    const maplibreglModule = await import('maplibre-gl');
    const maplibregl = (maplibreglModule as any).default || maplibreglModule;
    if (typeof maplibregl.setWorkerUrl === 'function') {
      const staticWorkerUrl = new URL('/vendor/maplibre-gl-worker.mjs', window.location.origin).href;
      try {
        // Test that static worker endpoint is clean JS without Vite /@vite/client injection
        const probe = await fetch(staticWorkerUrl, { method: 'GET', cache: 'no-cache' });
        if (probe.ok) {
          const code = await probe.text();
          if (code && !code.includes('/@vite/client')) {
            const blob = new Blob([code], { type: 'text/javascript' });
            maplibregl.setWorkerUrl(URL.createObjectURL(blob));
          } else {
            maplibregl.setWorkerUrl(staticWorkerUrl);
          }
        } else {
          maplibregl.setWorkerUrl(staticWorkerUrl);
        }
      } catch {
        maplibregl.setWorkerUrl(staticWorkerUrl);
      }
    }

    options.container.innerHTML = '';
    const styleUrl = currentDark ? OPENFREEMAP_DARK : OPENFREEMAP_LIGHT;
    const normalizedStyle = await fetchNormalizedStyle(styleUrl);

    const instance = new maplibregl.Map({
      container: options.container,
      style: normalizedStyle,
      center: options.center,
      zoom: options.zoom,
      pitch: options.pitch,
      bearing: options.bearing,
      minZoom: MAP_MIN_ZOOM,
      maxZoom: MAP_MAX_ZOOM,
      maxPitch: MAP_MAX_PITCH,
      maxBounds: FRANCE_BOUNDS,
      scrollZoom: true,
      boxZoom: true,
      dragRotate: true,
      pitchWithRotate: true,
      dragPan: true,
      keyboard: true,
      touchZoomRotate: true,
      touchPitch: true,
      doubleClickZoom: true,
      attributionControl: false,
      canvasContextAttributes: { antialias: true },
    } as any);

    // Explicitly guarantee wheel/trackpad, free 360° orbit drag & touch rotation handlers are active
    try {
      instance.scrollZoom?.enable?.();
      instance.dragRotate?.enable?.();
      instance.touchZoomRotate?.enable?.();
      instance.touchZoomRotate?.enableRotation?.();
      instance.touchPitch?.enable?.();
      instance.doubleClickZoom?.enable?.();
    } catch {}
    attachAntiClipZoomGuard(instance);

    // Silence missing sprite warnings (e.g. 'office', 'sports_centre' on OpenFreeMap liberty)
    instance.on('styleimagemissing', (e: any) => {
      const id = e?.id;
      if (id && !instance.hasImage?.(id)) {
        try {
          instance.addImage(id, { width: 1, height: 1, data: new Uint8Array([0, 0, 0, 0]) });
        } catch {}
      }
    });

    try {
      const canvas = instance.getCanvas();
      canvas.addEventListener('webglcontextlost', (e: Event) => {
        e.preventDefault();
      });
    } catch {}

    let cartoFallbackApplied = false;
    bindBaseListeners(instance, 'maplibre', (errObj) => {
      const msg = String(errObj?.message || errObj || 'Erreur inconnue MapLibre');
      const status = errObj?.status;
      const isStyleFailure =
        !styleLoadedFlag &&
        (status >= 400 || /failed to fetch|network|style/i.test(msg)) &&
        !/glyph|sprite|image|layer|zoom|expression/i.test(msg);
      if (isStyleFailure && !cartoFallbackApplied) {
        cartoFallbackApplied = true;
        styleLoadedFlag = false;
        console.warn('[MapEngine] OpenFreeMap indisponible, repli CARTO:', status || '', msg);
        const fallbackUrl = currentDark ? CARTO_DARK : CARTO_LIGHT;
        fetchNormalizedStyle(fallbackUrl)
          .then((styleObj) => instance.setStyle(styleObj))
          .catch(() => instance.setStyle(fallbackUrl));
      } else if (/webgl|worker/i.test(msg) || (status >= 400 && !styleLoadedFlag)) {
        console.warn('[MapEngine] Erreur carte:', status || '', msg);
        options.onMapError(`Erreur fond de carte (${status || 'MapLibre'}) : ${msg}`);
      } else {
        console.warn('[MapEngine] Avertissement non bloquant:', status || '', msg);
      }
    });

    return instance;
  };

  if (provider === 'mapbox' && token) {
    try {
      const [mapboxglModule] = await Promise.all([
        import('mapbox-gl'),
        import('mapbox-gl/dist/mapbox-gl.css'),
      ]);
      const mapboxgl = (mapboxglModule as any).default || mapboxglModule;
      mapboxgl.accessToken = token;

      options.container.innerHTML = '';
      map = new mapboxgl.Map({
        container: options.container,
        style: 'mapbox://styles/mapbox/standard',
        center: options.center,
        zoom: options.zoom,
        pitch: options.pitch,
        bearing: options.bearing,
        minZoom: MAP_MIN_ZOOM,
        maxZoom: MAP_MAX_ZOOM,
        maxPitch: MAP_MAX_PITCH,
        maxBounds: FRANCE_BOUNDS,
        scrollZoom: true,
        boxZoom: true,
        dragRotate: true,
        pitchWithRotate: true,
        dragPan: true,
        keyboard: true,
        touchZoomRotate: true,
        doubleClickZoom: true,
        antialias: true,
        attributionControl: false,
      });
      try {
        map.scrollZoom?.enable?.();
        map.dragRotate?.enable?.();
        map.touchZoomRotate?.enable?.();
        map.touchZoomRotate?.enableRotation?.();
        map.doubleClickZoom?.enable?.();
      } catch {}
      attachAntiClipZoomGuard(map);

      bindBaseListeners(map, 'mapbox', async (errObj) => {
        const status = errObj?.status;
        const msg = String(errObj?.message || errObj || '');
        const shouldFallback =
          status === 401 ||
          status === 403 ||
          status >= 400 ||
          !styleLoadedFlag ||
          /401|403|unauthorized|access token|failed to fetch|network|style/i.test(msg);
        if (shouldFallback && !fallbackUsed) {
          fallbackUsed = true;
          options.onMapError(null);
          try {
            map.remove();
          } catch {}
          map = await initMapLibre();
          for (const l of boundListeners) {
            if (l.cb) map.on(l.event, l.layerOrCb, l.cb);
            else map.on(l.event, l.layerOrCb);
          }
          return;
        }
        if (/webgl/i.test(msg)) {
          options.onMapError(`Erreur carte (${status || 'WebGL'}) : ${msg}`);
        }
      });
    } catch {
      map = await initMapLibre();
    }
  } else {
    map = await initMapLibre();
  }

  const resizeObserver = new ResizeObserver(() => {
    try {
      map?.resize?.();
    } catch {}
  });
  resizeObserver.observe(options.container);

  return {
    get provider() {
      return provider;
    },
    get raw() {
      return map;
    },
    getCenter: () => map.getCenter(),
    getZoom: () => map.getZoom(),
    getPitch: () => map.getPitch(),
    getBearing: () => map.getBearing(),
    getBounds: () => map.getBounds(),
    project: (lngLat: [number, number]) => map.project(lngLat),
    flyTo: (opts) => map.flyTo(opts),
    easeTo: (opts) => map.easeTo(opts),
    jumpTo: (opts) => map.jumpTo(opts),
    zoomIn: () => {
      try { map?.stop?.(); } catch {}
      const next = Math.min(MAP_MAX_ZOOM, (map?.getZoom?.() ?? 16) + 0.9);
      map?.easeTo?.({ zoom: next, duration: 220 });
    },
    zoomOut: () => {
      try { map?.stop?.(); } catch {}
      const next = Math.max(MAP_MIN_ZOOM, (map?.getZoom?.() ?? 16) - 0.9);
      map?.easeTo?.({ zoom: next, duration: 220 });
    },
    setZoomImmediate: (zoom: number) => {
      const clamped = Math.max(MAP_MIN_ZOOM, Math.min(MAP_MAX_ZOOM, zoom));
      const maxP = computeAntiClipMaxPitch(clamped);
      const curP = map?.getPitch?.() ?? 0;
      map?.jumpTo?.(curP > maxP ? { zoom: clamped, pitch: maxP } : { zoom: clamped });
    },
    setPitch: (pitchDeg: number) => {
      const maxP = computeAntiClipMaxPitch(map?.getZoom?.() ?? 15.5);
      const clamped = Math.max(0, Math.min(maxP, pitchDeg));
      map?.jumpTo?.({ pitch: clamped });
      try {
        updateStreetLabelDensity(map, clamped, map.getZoom?.() ?? 15);
      } catch {}
    },
    setBearing: (bearingDeg: number) => {
      const norm = ((bearingDeg % 360) + 360) % 360;
      if (typeof map?.setBearing === 'function') {
        map.setBearing(norm);
      } else {
        map?.jumpTo?.({ bearing: norm });
      }
    },
    fitBounds: (bounds, opts) => map.fitBounds(bounds, opts),
    setStyleMode: (isDark: boolean) => {
      if (currentDark === isDark) return;
      currentDark = isDark;
      if (provider === 'mapbox') {
        try {
          map.setConfigProperty?.('basemap', 'lightPreset', isDark ? 'night' : 'day');
          apply3DAndAtmosphere(map, 'mapbox', isDark);
          return;
        } catch {
          styleLoadedFlag = false;
          map.setStyle(isDark ? 'mapbox://styles/mapbox/dark-v11' : 'mapbox://styles/mapbox/streets-v12');
          return;
        }
      }
      styleLoadedFlag = false;
      const targetUrl = isDark ? OPENFREEMAP_DARK : OPENFREEMAP_LIGHT;
      fetchNormalizedStyle(targetUrl)
        .then((styleObj) => {
          if (currentDark === isDark && map) {
            map.setStyle(styleObj);
          }
        })
        .catch(() => {
          if (currentDark === isDark && map) {
            map.setStyle(targetUrl);
          }
        });
    },
    set2DMode: (is2D: boolean, duration = 320) => {
      current2D = is2D;
      toggle3DBuildingsVisibility(map, provider, !is2D);
      map.easeTo({ pitch: is2D ? 0 : 55, duration });
      try {
        updateStreetLabelDensity(map, is2D ? 0 : 55, map.getZoom?.() ?? 15);
      } catch {}
    },
    resize: () => map?.resize?.(),
    on: (event, layerOrCb, cb) => {
      boundListeners.push({ event, layerOrCb, cb });
      return cb ? map.on(event, layerOrCb, cb) : map.on(event, layerOrCb);
    },
    off: (event, layerOrCb, cb) => (cb ? map.off(event, layerOrCb, cb) : map.off(event, layerOrCb)),
    getSource: (id: string) => map.getSource(id),
    addSource: (id: string, source: any) => map.addSource(id, source),
    getLayer: (id: string) => map.getLayer(id),
    addLayer: (layer: any, beforeId?: string) => map.addLayer(layer, beforeId),
    setLayoutProperty: (layerId: string, name: string, value: any) => map.setLayoutProperty(layerId, name, value),
    isStyleLoaded: () => {
      try {
        return Boolean(styleLoadedFlag && map?.getStyle?.());
      } catch {
        return false;
      }
    },
    triggerRepaint: () => map?.triggerRepaint?.(),
    getCanvas: () => map.getCanvas(),
    remove: () => {
      resizeObserver.disconnect();
      map?.remove?.();
    },
  };
}

export function locateUserOnce(
  map: UnifiedMap | null,
  fallbackCenter: [number, number],
  cityName: string,
  is2D: boolean,
  onStart: () => void,
  onSuccess: (coords: [number, number]) => void,
  onDenied: (msg: string) => void
) {
  let denied = false;
  try {
    denied = localStorage.getItem('mouv49_geo_denied') === 'true';
  } catch {}
  if (denied || !navigator.geolocation) {
    onDenied(`Localisation indisponible, carte centrée sur ${cityName}.`);
    map?.flyTo({ center: fallbackCenter, zoom: 16.4, pitch: is2D ? 0 : 55, duration: 600 });
    return;
  }
  onStart();
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const pt: [number, number] = [pos.coords.longitude, pos.coords.latitude];
      onSuccess(pt);
      map?.flyTo({ center: pt, zoom: 16.6, pitch: is2D ? 0 : 55, duration: 800 });
    },
    () => {
      try {
        localStorage.setItem('mouv49_geo_denied', 'true');
      } catch {}
      onDenied(`Localisation refusée, carte centrée sur ${cityName}.`);
      map?.flyTo({ center: fallbackCenter, zoom: 16.4, pitch: is2D ? 0 : 55, duration: 600 });
    },
    { timeout: 8000 }
  );
}
