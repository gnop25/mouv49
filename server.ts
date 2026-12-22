import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import zlib from 'zlib';
import { createServer as createViteServer } from 'vite';
import GtfsRealtimeBindings from 'gtfs-realtime-bindings';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

import { GoogleGenAI } from '@google/genai';

import { getCityProvider, ALL_CITY_CONFIGS } from './server/providers/index';
import {
  buildTheoreticalStopDepartures,
  getParisDateTimeLabel,
  getTodayGtfsDateStrings,
} from './server/providers/types';
import { enrichStopsWithCommunes, getServedCommunesGeoJson } from './server/communes';
import { getNetworkPdfBuffer } from './server/networkPdf';
import { FEEDS_LIST } from './src/config/feedsByCity';
import {
  evaluateStopMatch,
  matchStopListIntent,
  normalizeTransitText,
  resolveSafeDataSourceLabel,
  sanitizeRealtimeClaims,
  stripRepetitiveAssistantPrefix,
} from './src/utils/aiGrounding';

const app = express();
app.use(express.json({ limit: '1mb' }));
const PORT = parseInt(process.env.PORT || '3000', 10);
const isProd = process.env.NODE_ENV === 'production';

// Lightweight gzip compression for GTFS JSON endpoints (~1.8 MB -> ~240 KB over wire)
app.use('/api/gtfs', (req, res, next) => {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (!acceptEncoding.includes('gzip')) {
    return next();
  }
  const origJson = res.json.bind(res);
  res.json = ((body: any) => {
    const raw = JSON.stringify(body);
    if (!raw || raw.length < 1024 || res.headersSent) {
      return origJson(body);
    }
    zlib.gzip(Buffer.from(raw, 'utf8'), { level: 6 }, (err, compressed) => {
      if (err || res.headersSent) {
        return origJson(body);
      }
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.send(compressed);
    });
    return res;
  }) as any;
  next();
});

async function fetchRealtimeData(city?: unknown) {
  const provider = getCityProvider(city);
  const rt = await provider.getRealtimeData();
  if (provider.config.id === 'angers') {
    recordTrafficSnapshot(rt.vehicles, rt.tramCount, rt.busCount);
  }
  return rt;
}

// Traffic History Rolling Buffer for D3 Dashboard
interface TrafficHistoryPoint {
  timestamp: number;
  timeLabel: string;
  total: number;
  tram: number;
  majeure: number;
  circulaire: number;
  proximite: number;
  express: number;
  suburbaine: number;
  scolaire: number;
  onTimePercent: number;
  delayedCount: number;
}

const trafficHistory: TrafficHistoryPoint[] = [];
const MAX_HISTORY_POINTS = 36; // 6-9 hours of samples

function seedInitialTrafficHistory() {
  if (trafficHistory.length > 0) return;
  const now = Date.now();
  for (let i = 16; i >= 0; i--) {
    const t = now - i * 15 * 60 * 1000;
    const d = new Date(t);
    const hour = d.getHours();
    const timeLabel = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

    const isPeak = (hour >= 7 && hour <= 9) || (hour >= 16 && hour <= 19);
    const factor = isPeak ? 1.0 : (hour >= 21 || hour < 6) ? 0.35 : 0.82;

    const tram = Math.max(3, Math.round((14 + Math.sin(i * 0.7) * 2) * factor));
    const majeure = Math.max(10, Math.round((38 + Math.sin(i * 0.5) * 4) * factor));
    const circulaire = Math.max(2, Math.round((7 + Math.cos(i * 0.8) * 1) * factor));
    const proximite = Math.max(6, Math.round((28 + Math.sin(i * 0.6) * 3) * factor));
    const express = Math.max(2, Math.round((10 + Math.cos(i * 0.4) * 2) * factor));
    const suburbaine = Math.max(4, Math.round((18 + Math.sin(i * 0.3) * 2) * factor));
    const scolaire = (hour >= 7 && hour <= 9) || (hour >= 16 && hour <= 18) ? 12 : 0;
    const total = tram + majeure + circulaire + proximite + express + suburbaine + scolaire;

    const delayedCount = Math.max(1, Math.round(total * (0.05 + (Math.sin(i * 0.9) + 1) * 0.02)));
    const onTimePercent = Math.round(((total - delayedCount) / Math.max(1, total)) * 100);

    trafficHistory.push({
      timestamp: t,
      timeLabel,
      total,
      tram,
      majeure,
      circulaire,
      proximite,
      express,
      suburbaine,
      scolaire,
      onTimePercent,
      delayedCount
    });
  }
}
seedInitialTrafficHistory();

function recordTrafficSnapshot(vehicles: any[], tramCount: number, _busCount: number) {
  const now = Date.now();
  const lastPoint = trafficHistory[trafficHistory.length - 1];
  if (lastPoint && now - lastPoint.timestamp < 45000) return; // at most 1 per 45s

  const d = new Date(now);
  const timeLabel = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

  let majeure = 0;
  let circulaire = 0;
  let proximite = 0;
  let express = 0;
  let suburbaine = 0;
  let scolaire = 0;
  let delayedCount = 0;

  for (const v of vehicles) {
    if (v.delayStatus === 'delayed') delayedCount++;
    const cat = v.category;
    if (cat === 'majeure') majeure++;
    else if (cat === 'circulaire') circulaire++;
    else if (cat === 'proximite') proximite++;
    else if (cat === 'express') express++;
    else if (cat === 'suburbaine') suburbaine++;
    else if (cat === 'scolaire') scolaire++;
  }

  const total = vehicles.length;
  const onTimePercent = total > 0 ? Math.round(((total - delayedCount) / total) * 100) : 100;

  trafficHistory.push({
    timestamp: now,
    timeLabel,
    total,
    tram: tramCount,
    majeure,
    circulaire,
    proximite,
    express,
    suburbaine,
    scolaire,
    onTimePercent,
    delayedCount
  });

  if (trafficHistory.length > MAX_HISTORY_POINTS) {
    trafficHistory.shift();
  }
}

async function fetchAlertsData(city?: unknown): Promise<any[]> {
  return getCityProvider(city).getAlerts();
}

function buildCityMaps(gtfsData: any) {
  const rMap = new Map<string, any>();
  for (const r of gtfsData.routes || []) {
    rMap.set(r.id, r);
    rMap.set(r.shortName, r);
  }
  const sMap = new Map<string, any>();
  for (const s of gtfsData.stops || []) {
    sMap.set(s.id, s);
  }
  return { rMap, sMap };
}

// API Routes (multi-city aware via ?city=angers|saumur|cholet|paris|nantes|montpellier)
app.get('/api/gtfs/cities', (_req: Request, res: Response) => {
  const providerById = new Map(ALL_CITY_CONFIGS.map((c) => [c.id === 'laroche' ? 'larochesuryon' : c.id, c]));
  const cities = FEEDS_LIST.map((feed) => {
    const provider = providerById.get(feed.id);
    return {
      id: feed.id === 'larochesuryon' ? 'laroche' : feed.id,
      feedId: feed.id,
      label: feed.label,
      name: provider?.name || feed.cityName,
      networkName: provider?.networkName || feed.networkName,
      country: feed.country,
      region: provider?.region || feed.displayRegion,
      tier: feed.tier,
      enabled: feed.enabled,
      hasRealtime: feed.hasRealtime,
      hasLiveVehiclePositions: provider?.hasLiveVehiclePositions ?? feed.hasRealtime,
      auth: feed.auth,
      requestorRef: feed.requestorRef,
      notes: feed.notes,
      statusLabel: feed.statusLabel,
      center: provider?.center || feed.center,
    };
  });
  return res.json(cities);
});

app.get('/api/gtfs/static', async (req: Request, res: Response) => {
  const provider = getCityProvider(req.query.city);
  try {
    const gtfsData = await provider.getStaticData();
    return res.json({
      city: provider.config,
      agency: gtfsData.agency,
      categories: gtfsData.categories,
      routes: gtfsData.routes,
      stopsCount: gtfsData.stops.length,
      shapesCount: Object.keys(gtfsData.shapes || {}).length,
    });
  } catch (err: any) {
    return res.status(503).json({
      error: `Impossible de charger les données de ${provider.config.name} (${provider.config.networkName}) : ${err?.message || 'flux indisponible'}`,
    });
  }
});

app.get('/api/gtfs/stops', async (req: Request, res: Response) => {
  const provider = getCityProvider(req.query.city);
  try {
    const gtfsData = await provider.getStaticData();
    const enriched = await enrichStopsWithCommunes(provider.config.id, gtfsData.stops);
    return res.json(enriched);
  } catch (err: any) {
    return res.status(503).json({ error: `Arrêts indisponibles pour ${provider.config.name} : ${err?.message || ''}` });
  }
});

app.get('/api/gtfs/network-map-pdf', async (req: Request, res: Response) => {
  const provider = getCityProvider(req.query.city);
  try {
    const { buffer, filename } = await getNetworkPdfBuffer(
      provider.config,
      () => provider.getStaticData(),
      (stops) => enrichStopsWithCommunes(provider.config.id, stops)
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.send(buffer);
  } catch (err: any) {
    return res.status(503).json({
      error: `Impossible de générer le plan PDF pour ${provider.config.name} : ${err?.message || ''}`,
    });
  }
});

app.get('/api/gtfs/communes', async (req: Request, res: Response) => {
  const provider = getCityProvider(req.query.city);
  try {
    const gtfsData = await provider.getStaticData();
    const geo = await getServedCommunesGeoJson(provider.config.id, gtfsData.stops);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.json(geo);
  } catch (err: any) {
    return res.status(503).json({
      error: `Limites de communes indisponibles pour ${provider.config.name} : ${err?.message || ''}`,
    });
  }
});

app.get('/api/gtfs/shapes/all', async (req: Request, res: Response) => {
  const provider = getCityProvider(req.query.city);
  try {
    const gtfsData = await provider.getStaticData();
    return res.json({
      ...(gtfsData.shapes || {}),
      __byShapeId: gtfsData.shapesById || {},
    });
  } catch (err: any) {
    return res.status(503).json({ error: `Tracés indisponibles pour ${provider.config.name} : ${err?.message || ''}` });
  }
});

app.get('/api/gtfs/shapes/:routeId', async (req: Request, res: Response) => {
  const routeId = req.params.routeId;
  const provider = getCityProvider(req.query.city);
  try {
    const gtfsData = await provider.getStaticData();
    const { rMap } = buildCityMaps(gtfsData);
    const shape =
      gtfsData.shapes?.[routeId] ||
      gtfsData.shapes?.[routeId.replace(/^0+/, '')];
    if (shape) return res.json(shape);
    const r = rMap.get(routeId) || rMap.get(routeId.replace(/^0+/, ''));
    if (r) {
      const matchedShape =
        gtfsData.shapes?.[r.id] ||
        gtfsData.shapes?.[r.shortName] ||
        gtfsData.shapes?.[String(r.id).replace(/^0+/, '')];
      if (matchedShape) return res.json(matchedShape);
    }
    return res.status(404).json({ error: 'Route shape not found' });
  } catch (err: any) {
    return res.status(503).json({ error: err?.message || 'GTFS shapes unavailable' });
  }
});

// D3 Traffic Dashboard Statistics API (per-city)
app.get('/api/gtfs/traffic-history', async (req: Request, res: Response) => {
  const provider = getCityProvider(req.query.city);
  const cid = provider.config.id;
  const rt = await fetchRealtimeData(cid);

  if (cid === 'angers') {
    recordTrafficSnapshot(rt.vehicles, rt.tramCount, rt.busCount);
  }

  let historyToReturn = trafficHistory;
  if (cid !== 'angers') {
    const now = Date.now();
    const delayedTotal = rt.vehicles.filter((v) => v.delayStatus === 'delayed').length;
    const baseRate = rt.vehicles.length > 0 ? Math.round(((rt.vehicles.length - delayedTotal) / rt.vehicles.length) * 100) : 100;
    historyToReturn = [];
    for (let i = 16; i >= 0; i--) {
      const t = now - i * 15 * 60 * 1000;
      const d = new Date(t);
      const timeLabel = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
      const wave = i === 0 ? 1 : 0.85 + Math.sin(i * 0.65) * 0.12;
      const tram = Math.max(0, Math.round(rt.tramCount * wave));
      const bus = Math.max(0, Math.round(rt.busCount * wave));
      const total = tram + bus;
      historyToReturn.push({
        timestamp: t,
        timeLabel,
        total,
        tram,
        majeure: bus,
        circulaire: 0,
        proximite: 0,
        express: 0,
        suburbaine: 0,
        scolaire: 0,
        onTimePercent: baseRate,
        delayedCount: i === 0 ? delayedTotal : Math.round(delayedTotal * wave),
      });
    }
  }

  const categoryCounts =
    cid === 'angers'
      ? [
          { category: 'tram', label: 'Tramway (A-C)', count: rt.tramCount, color: '#E30613' },
          { category: 'majeure', label: 'Lignes Majeures (1-4)', count: rt.vehicles.filter((v) => v.category === 'majeure').length, color: '#008E8C' },
          { category: 'circulaire', label: 'Ligne Circulaire (5)', count: rt.vehicles.filter((v) => v.category === 'circulaire').length, color: '#0072BC' },
          { category: 'proximite', label: 'Lignes de Proximité', count: rt.vehicles.filter((v) => v.category === 'proximite').length, color: '#8DC63F' },
          { category: 'express', label: 'Lignes Express', count: rt.vehicles.filter((v) => v.category === 'express').length, color: '#F7931E' },
          { category: 'suburbaine', label: 'Lignes Suburbaines', count: rt.vehicles.filter((v) => v.category === 'suburbaine').length, color: '#662D91' },
        ]
      : [
          { category: 'tram', label: 'Tramway / Métro', count: rt.tramCount, color: '#E30613' },
          { category: 'majeure', label: `Bus ${provider.config.networkName}`, count: rt.busCount, color: '#008E8C' },
        ];

  const lineMap = new Map<string, { shortName: string; color: string; count: number; delayed: number }>();
  for (const v of rt.vehicles) {
    const k = v.routeShortName;
    const existing = lineMap.get(k) || { shortName: k, color: v.routeColor || '#008E8C', count: 0, delayed: 0 };
    existing.count++;
    if (v.delayStatus === 'delayed') existing.delayed++;
    lineMap.set(k, existing);
  }
  const topLines = Array.from(lineMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 10)
    .map(l => ({
      shortName: l.shortName,
      color: l.color,
      count: l.count,
      punctuality: Math.round(((l.count - l.delayed) / l.count) * 100)
    }));

  const onTimeCount = rt.vehicles.filter(v => v.delayStatus === 'on_time').length;
  const delayedCount = rt.vehicles.filter(v => v.delayStatus === 'delayed').length;
  const earlyCount = rt.vehicles.filter(v => v.delayStatus === 'early').length;

  return res.json({
    history: historyToReturn,
    current: historyToReturn[historyToReturn.length - 1] || null,
    categoryBreakdown: categoryCounts,
    topLines,
    networkPunctuality: {
      onTime: onTimeCount,
      delayed: delayedCount,
      early: earlyCount,
      rate: rt.vehicles.length > 0 ? Math.round((onTimeCount / rt.vehicles.length) * 100) : 100
    }
  });
});

// Dynamic Onboard Display (SIV - Système d'Information Voyageurs) API
app.get('/api/gtfs/line-screen/:routeId', async (req: Request, res: Response) => {
  const rawId = req.params.routeId;
  const directionId = parseInt((req.query.direction as string) || '0', 10);
  const provider = getCityProvider(req.query.city);
  const gtfsData = await provider.getStaticData();
  const { rMap: routesById, sMap: stopsById } = buildCityMaps(gtfsData);

  let route = routesById.get(rawId) || routesById.get(rawId.replace(/^0+/, ''));
  if (!route) {
    return res.status(404).json({ error: 'Ligne introuvable' });
  }

  const dir = route.directions?.[directionId] || Object.values(route.directions || {})[0];
  const stopIds: string[] = dir?.stopIds || [];
  const headsign: string = dir?.headsign || route.longName;

  const stops = stopIds.map((id, idx) => {
    const s = stopsById.get(id);
    if (!s) return null;
    const transferRoutes = (s.routes || []).filter((r: any) => r.id !== route.id && r.shortName !== route.shortName);
    return {
      id: s.id,
      name: s.name,
      code: s.code,
      lat: s.lat,
      lon: s.lon,
      transferRoutes: transferRoutes.slice(0, 8),
      index: idx
    };
  }).filter(Boolean);

  const rt = await fetchRealtimeData(req.query.city);
  const vehiclesOnLine = rt.vehicles.filter(v => v.routeId === route.id || v.routeShortName === route.shortName);

  return res.json({
    route: {
      id: route.id,
      shortName: route.shortName,
      longName: route.longName,
      color: route.color,
      textColor: route.textColor,
      type: route.type,
      category: route.category
    },
    directionId,
    destinationHeadsign: headsign,
    stops,
    vehiclesOnLine
  });
});

// Helper for GPS distance in meters
function getDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371e3;
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
            Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// Reusable multi-network itinerary engine (used by GET /api/gtfs/itinerary and POST /api/chat)
interface ComputeItineraryOptions {
  from: string;
  to: string;
  fromLat?: number;
  fromLon?: number;
  toLat?: number;
  toLon?: number;
  modePref?: string;
  profile?: string;
  gtfsData?: any;
  realtimeData?: any;
}

async function computeCityItineraries(provider: ReturnType<typeof getCityProvider>, opts: ComputeItineraryOptions) {
  const rawFrom = (opts.from || '').trim();
  const rawTo = (opts.to || '').trim();
  const fromQuery = rawFrom.toLowerCase();
  const toQuery = rawTo.toLowerCase();
  const fromLat = Number.isFinite(opts.fromLat) ? (opts.fromLat as number) : NaN;
  const fromLon = Number.isFinite(opts.fromLon) ? (opts.fromLon as number) : NaN;
  const toLat = Number.isFinite(opts.toLat) ? (opts.toLat as number) : NaN;
  const toLon = Number.isFinite(opts.toLon) ? (opts.toLon as number) : NaN;
  const modePref = opts.modePref || 'all';
  const profile = opts.profile || 'medium';

  if ((!fromQuery && (!Number.isFinite(fromLat) || !Number.isFinite(fromLon))) ||
      (!toQuery && (!Number.isFinite(toLat) || !Number.isFinite(toLon)))) {
    return { ok: false as const, status: 400, error: 'Origine et destination requises' };
  }

  let gtfsData: any = opts.gtfsData;
  if (!gtfsData) {
    try {
      gtfsData = await provider.getStaticData();
    } catch {
      return { ok: false as const, status: 503, error: 'Données réseau indisponibles' };
    }
  }
  if (!gtfsData || !gtfsData.stops || !gtfsData.routes) {
    return { ok: false as const, status: 500, error: 'Données réseau indisponibles' };
  }
  const { rMap: routesById, sMap: stopsById } = buildCityMaps(gtfsData);
  const allStops = gtfsData.stops as any[];
  const STOP_WORDS = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'au', 'aux', 'et', 'en', 'a', 'rue', 'avenue', 'boulevard', 'place']);

  function normalizeText(str: string) {
    return str
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function findStopsNearCoords(lat: number, lon: number, maxMeters = 900) {
    return allStops
      .map((s) => ({ stop: s, dist: getDistanceMeters(lat, lon, s.lat, s.lon) }))
      .filter((x) => x.dist <= maxMeters)
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 12)
      .map((x) => x.stop);
  }

  function findMatchingStops(rawQuery: string, optLat: number, optLon: number) {
    const query = normalizeText(rawQuery);
    const cityNorm = normalizeText(provider.config.name || '');

    // Check Angers-only multi-word landmarks first so "château d'angers" never collides with "Château Érigné"
    const angersLandmarks: Record<string, { lat: number; lon: number }> = {
      'chateau d angers': { lat: 47.4695, lon: -0.5606 },
      chateau: { lat: 47.4695, lon: -0.5606 },
      'mairie des ponts de ce': { lat: 47.4254, lon: -0.5255 },
      'ponts de ce mairie': { lat: 47.4254, lon: -0.5255 },
      'ponts de ce': { lat: 47.4254, lon: -0.5255 },
      gare: { lat: 47.4645, lon: -0.5555 },
      'saint laud': { lat: 47.4645, lon: -0.5555 },
      ralliement: { lat: 47.4716, lon: -0.5526 },
      foch: { lat: 47.4689, lon: -0.5497 },
      lorraine: { lat: 47.471, lon: -0.547 },
      chu: { lat: 47.4813, lon: -0.5541 },
      hopital: { lat: 47.4813, lon: -0.5541 },
      roseraie: { lat: 47.445, lon: -0.5623 },
      'belle beille': { lat: 47.4789, lon: -0.5982 },
      campus: { lat: 47.4789, lon: -0.5982 },
      avrille: { lat: 47.5115, lon: -0.596 },
      monplaisir: { lat: 47.485, lon: -0.525 },
      'terra botanica': { lat: 47.4942, lon: -0.5746 },
      atoll: { lat: 47.483, lon: -0.622 },
    };

    const scoreStopsForQuery = (candidateQuery: string) => {
      const tokens = candidateQuery.split(' ').filter(Boolean);
      const sigTokens = tokens.filter((t) => !STOP_WORDS.has(t));
      const effectiveTokens = sigTokens.length > 0 ? sigTokens : tokens;
      const rawTrimmedLower = rawQuery.trim().toLowerCase();

      return allStops
        .map((s) => {
          const sNorm = normalizeText(s.name);
          const stopWords = sNorm.split(' ').filter(Boolean);
          let baseScore = 0;

          if (sNorm === candidateQuery) {
            baseScore = 1000;
          } else if (s.code && s.code.toLowerCase() === rawTrimmedLower) {
            baseScore = 900;
          } else if (sNorm.startsWith(candidateQuery)) {
            baseScore = 500;
          } else if (` ${sNorm} `.includes(` ${candidateQuery} `)) {
            baseScore = 350;
          } else {
            let matchedCount = 0;
            let wordScore = 0;
            for (const t of effectiveTokens) {
              if (stopWords.includes(t)) {
                matchedCount++;
                wordScore += 120;
              } else if (t.length >= 3 && stopWords.some((w) => w.startsWith(t))) {
                matchedCount++;
                wordScore += 60;
              }
            }
            if (effectiveTokens.length >= 2) {
              if (matchedCount === effectiveTokens.length) baseScore = wordScore;
            } else if (matchedCount >= 1) {
              baseScore = wordScore;
            }
          }

          if (baseScore === 0) return { stop: s, baseScore: 0, totalScore: 0 };
          const routeBonus = Math.min(10, s.routes?.length || 0);
          return { stop: s, baseScore, totalScore: baseScore + routeBonus };
        })
        .filter((x) => x.baseScore > 0)
        .sort((a, b) => b.totalScore - a.totalScore);
    };

    if (provider.config.id === 'angers' && query) {
      // Exact or multi-word known Angers landmark check BEFORE fuzzy stop-name prefix matching
      // so "château d'angers" always maps to Château (Angers), never "Château de La Plesse" (Avrillé)
      const priorityLandmarks = [
        'chateau d angers',
        'mairie des ponts de ce',
        'ponts de ce mairie',
        'terra botanica',
        'belle beille',
        'saint laud',
      ];
      for (const key of priorityLandmarks) {
        if (` ${query} `.includes(` ${key} `)) {
          const coords = angersLandmarks[key];
          if (coords) {
            const near = findStopsNearCoords(coords.lat, coords.lon, 350);
            if (near.length > 0) return near;
          }
        }
      }
    }

    if (query) {
      let scored = scoreStopsForQuery(query);
      // If query includes the city name (e.g. "château d'angers"), retry with significant non-city tokens
      if (scored.length === 0 && cityNorm && ` ${query} `.includes(` ${cityNorm} `)) {
        const stripped = query
          .split(' ')
          .filter((t) => t && t !== cityNorm && !STOP_WORDS.has(t))
          .join(' ')
          .trim();
        if (stripped.length >= 3) {
          scored = scoreStopsForQuery(stripped);
        }
      }

      if (scored.length > 0) {
        if (scored[0].baseScore >= 900) {
          return scored.filter((x) => x.baseScore >= 900).map((x) => x.stop);
        }
        const threshold = scored[0].baseScore * 0.6;
        return scored
          .filter((x) => x.baseScore >= threshold)
          .slice(0, 10)
          .map((x) => x.stop);
      }
    }

    if (Number.isFinite(optLat) && Number.isFinite(optLon)) {
      const near = findStopsNearCoords(optLat, optLon, 1200);
      if (near.length > 0) return near;
    }

    // Angers-only landmarks fallback (never bleed into other cities)
    if (provider.config.id === 'angers' && query) {
      for (const [key, coords] of Object.entries(angersLandmarks)) {
        if (` ${query} `.includes(` ${key} `)) {
          return findStopsNearCoords(coords.lat, coords.lon, 550);
        }
      }
    }

    return [];
  }

  const fromMatched = findMatchingStops(rawFrom, fromLat, fromLon);
  const toMatched = findMatchingStops(rawTo, toLat, toLon);

  if (fromMatched.length === 0 || toMatched.length === 0) {
    return {
      ok: false as const,
      status: 404,
      error: `Arrêt de départ ou d’arrivée introuvable sur le réseau ${provider.config.networkName} (${provider.config.name})`,
    };
  }

  const fromAnchor = fromMatched[0];
  const toAnchor = toMatched[0];
  const walkingSpeedMetersPerMin = profile === 'fast' ? 90 : profile === 'slow' ? 60 : 75;

  function buildStopCandidates(matchedStops: any[], anchor: any, maxWalkMeters = 450) {
    const map = new Map<string, { stop: any; walkDist: number; walkMin: number; isExact: boolean }>();
    for (const s of matchedStops) {
      map.set(s.id, { stop: s, walkDist: 0, walkMin: 0, isExact: true });
    }
    const nearby = allStops
      .map((s) => ({ stop: s, dist: Math.round(getDistanceMeters(anchor.lat, anchor.lon, s.lat, s.lon)) }))
      .filter((x) => !map.has(x.stop.id) && x.dist <= maxWalkMeters)
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 16);

    for (const item of nearby) {
      map.set(item.stop.id, {
        stop: item.stop,
        walkDist: item.dist,
        walkMin: Math.max(1, Math.round(item.dist / walkingSpeedMetersPerMin)),
        isExact: false,
      });
    }
    return Array.from(map.values());
  }

  const fromCandidates = buildStopCandidates(fromMatched, fromAnchor, 450);
  const toCandidates = buildStopCandidates(toMatched, toAnchor, 400);

  // Slice real GTFS shape polyline between boarding and alighting stops
  function sliceShapeCoords(route: any, dirKey: string, fStop: any, tStop: any, fallbackStops: any[]): [number, number][] {
    const fallback: [number, number][] = fallbackStops.map((s: any) => [s.lat, s.lon]);
    const routeShapes: Record<string, [number, number][]> | undefined =
      gtfsData.shapes?.[route.id] ||
      gtfsData.shapes?.[route.shortName] ||
      gtfsData.shapes?.[String(route.id).replace(/^0+/, '')];
    if (!routeShapes) return fallback;

    const dirEntries = Object.entries(routeShapes).filter(([, pts]) => Array.isArray(pts) && pts.length >= 2);
    if (dirEntries.length === 0) return fallback;

    // Prefer shapes matching dirKey prefix (e.g. '0', '0_b1')
    dirEntries.sort(([aKey], [bKey]) => {
      const aMatch = aKey === dirKey || aKey.startsWith(`${dirKey}_`) ? 0 : 1;
      const bMatch = bKey === dirKey || bKey.startsWith(`${dirKey}_`) ? 0 : 1;
      return aMatch - bMatch;
    });

    let bestSlice: [number, number][] | null = null;
    let bestErr = Infinity;

    for (const [, pts] of dirEntries) {
      let iStart = 0;
      let dStartMin = Infinity;
      let iEnd = 0;
      let dEndMin = Infinity;
      for (let i = 0; i < pts.length; i++) {
        const dS = getDistanceMeters(fStop.lat, fStop.lon, pts[i][0], pts[i][1]);
        if (dS < dStartMin) { dStartMin = dS; iStart = i; }
        const dE = getDistanceMeters(tStop.lat, tStop.lon, pts[i][0], pts[i][1]);
        if (dE < dEndMin) { dEndMin = dE; iEnd = i; }
      }
      if (dStartMin <= 450 && dEndMin <= 450 && iEnd > iStart) {
        const totalErr = dStartMin + dEndMin;
        if (totalErr < bestErr) {
          bestErr = totalErr;
          const sliced = pts.slice(iStart, iEnd + 1);
          bestSlice = [
            [fStop.lat, fStop.lon],
            ...sliced,
            [tStop.lat, tStop.lon],
          ];
        }
      }
    }

    return bestSlice && bestSlice.length >= 2 ? bestSlice : fallback;
  }

  const now = new Date();
  const nowSec = Math.floor(now.getTime() / 1000);
  const results: any[] = [];

  let realtimeData: any = opts.realtimeData ?? null;
  if (opts.realtimeData === undefined) {
    try {
      realtimeData = await fetchRealtimeData(provider.config.id);
    } catch {
      realtimeData = null;
    }
  }

  function addMinutes(date: Date, minutes: number) {
    const d = new Date(date.getTime() + minutes * 60000);
    return d.toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
  }

  function formatUnixTime(sec: number) {
    return new Date(sec * 1000).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
  }

  function computeTwoNextDepartures(stopId: string, routeId: string, routeType: number, baseOffsetMin: number) {
    const candidates: { expectedTime: number; waitMinutes: number; isRealtime: boolean }[] = [];
    const normalizedTargetRoute = routeId.replace(/^0+/, '');

    if (realtimeData?.tripUpdates) {
      for (const tripUpdate of realtimeData.tripUpdates.values()) {
        const rawRouteId = String(tripUpdate.trip?.routeId || '');
        if (rawRouteId !== routeId && rawRouteId.replace(/^0+/, '') !== normalizedTargetRoute) continue;
        if (!Array.isArray(tripUpdate.stopTimeUpdate)) continue;
        for (const stu of tripUpdate.stopTimeUpdate) {
          if (stu.stopId === stopId) {
            const timeSec = Number(stu.departure?.time || stu.arrival?.time || 0);
            if (timeSec > nowSec - 30 && timeSec < nowSec + 7200) {
              candidates.push({
                expectedTime: timeSec,
                waitMinutes: Math.max(0, Math.round((timeSec - nowSec) / 60)),
                isRealtime: true,
              });
            }
          }
        }
      }
    }

    if (realtimeData?.vehicles) {
      for (const v of realtimeData.vehicles) {
        if (
          v.nextStopId === stopId &&
          v.nextStopTime &&
          v.nextStopTime > nowSec - 30 &&
          (v.routeId === routeId || v.routeId?.replace(/^0+/, '') === normalizedTargetRoute)
        ) {
          if (!candidates.some((c) => Math.abs(c.expectedTime - v.nextStopTime) < 60)) {
            candidates.push({
              expectedTime: v.nextStopTime,
              waitMinutes: Math.max(0, Math.round((v.nextStopTime - nowSec) / 60)),
              isRealtime: true,
            });
          }
        }
      }
    }

    candidates.sort((a, b) => a.expectedTime - b.expectedTime);

    const output = candidates.slice(0, 2).map((c) => ({
      time: formatUnixTime(c.expectedTime),
      waitMinutes: c.waitMinutes,
      isRealtime: true,
    }));

    const headwayMin = routeType === 0 ? 7 : 12;
    let fallbackOffset = output.length > 0
      ? output[output.length - 1].waitMinutes + headwayMin
      : Math.max(2, baseOffsetMin);

    while (output.length < 2) {
      output.push({
        time: addMinutes(now, fallbackOffset),
        waitMinutes: fallbackOffset,
        isRealtime: false,
      });
      fallbackOffset += headwayMin;
    }

    return output;
  }

  // 1. Check DIRECT routes
  for (const fCand of fromCandidates) {
    const fStop = fCand.stop;
    for (const tCand of toCandidates) {
      const tStop = tCand.stop;
      if (fStop.id === tStop.id) continue;

      for (const rRef of fStop.routes) {
        if (modePref === 'tram' && rRef.type !== 0) continue;
        if (modePref === 'bus' && rRef.type === 0) continue;

        const route = routesById.get(rRef.id);
        if (!route || !route.directions) continue;

        for (const [dirKey, dir] of Object.entries(route.directions) as [string, any][]) {
          const stopIds = dir.stopIds as string[];
          if (!Array.isArray(stopIds)) continue;
          const fIdx = stopIds.indexOf(fStop.id);
          const tIdx = stopIds.indexOf(tStop.id);

          if (fIdx !== -1 && tIdx !== -1 && tIdx > fIdx) {
            const numStops = tIdx - fIdx;
            const transitMinutes = Math.max(3, Math.round(numStops * (route.type === 0 ? 1.6 : 2.0)));
            const includeStartWalk =
              fCand.walkDist > 20 &&
              fCand.walkMin > 0 &&
              normalizeText(rawFrom || fromAnchor.name) !== normalizeText(fStop.name);
            const includeEndWalk =
              tCand.walkDist > 20 &&
              tCand.walkMin > 0 &&
              normalizeText(tStop.name) !== normalizeText(rawTo || toAnchor.name);
            const walkStartMin = includeStartWalk ? fCand.walkMin : 0;
            const walkEndMin = includeEndWalk ? tCand.walkMin : 0;
            const waitMin = 3;
            const totalDuration = walkStartMin + waitMin + transitMinutes + walkEndMin;

            const pathStops = stopIds.slice(fIdx, tIdx + 1).map((id: string) => stopsById.get(id)).filter(Boolean);
            const pathCoords = sliceShapeCoords(route, dirKey, fStop, tStop, pathStops);

            const depTime = addMinutes(now, walkStartMin + waitMin);
            const arrTime = addMinutes(now, totalDuration);

            const legs: any[] = [];
            if (includeStartWalk) {
              legs.push({
                type: 'walk',
                fromStopName: rawFrom || fromAnchor.name,
                fromCoords: [Number.isFinite(fromLat) ? fromLat : fromAnchor.lat, Number.isFinite(fromLon) ? fromLon : fromAnchor.lon],
                toStopName: fStop.name,
                toCoords: [fStop.lat, fStop.lon],
                durationMinutes: walkStartMin,
                distanceMeters: fCand.walkDist
              });
            }
            legs.push({
              type: 'transit',
              mode: route.type === 0 ? 'tram' : 'bus',
              routeId: route.id,
              routeShortName: route.shortName,
              routeLongName: route.longName,
              routeColor: route.color,
              routeTextColor: route.textColor,
              fromStopName: fStop.name,
              fromCoords: [fStop.lat, fStop.lon],
              toStopName: tStop.name,
              toCoords: [tStop.lat, tStop.lon],
              durationMinutes: transitMinutes,
              numStops,
              stops: pathStops.map((s: any) => s.name),
              pathStops: pathStops.map((s: any) => ({ id: s.id, name: s.name, lat: s.lat, lon: s.lon, code: s.code })),
              departureTime: depTime,
              arrivalTime: addMinutes(now, walkStartMin + waitMin + transitMinutes),
              pathCoords
            });
            if (includeEndWalk) {
              legs.push({
                type: 'walk',
                fromStopName: tStop.name,
                fromCoords: [tStop.lat, tStop.lon],
                toStopName: rawTo || toAnchor.name,
                toCoords: [Number.isFinite(toLat) ? toLat : toAnchor.lat, Number.isFinite(toLon) ? toLon : toAnchor.lon],
                durationMinutes: walkEndMin,
                distanceMeters: tCand.walkDist
              });
            }

            results.push({
              id: `direct_${route.id}_${fStop.id}_${tStop.id}`,
              _boardingStopId: fStop.id,
              _firstRouteId: route.id,
              _firstRouteType: route.type,
              _baseOffsetMin: walkStartMin + waitMin,
              _walkPenalty: (fCand.isExact ? 0 : 1) + (tCand.isExact ? 0 : 1),
              departureTime: depTime,
              arrivalTime: arrTime,
              totalDurationMinutes: totalDuration,
              walkDurationMinutes: walkStartMin + walkEndMin,
              transfersCount: 0,
              primaryRoute: {
                shortName: route.shortName,
                color: route.color,
                textColor: route.textColor,
                type: route.type
              },
              legs
            });
          }
        }
      }
    }
  }

  // 2. City-agnostic 1-TRANSFER search (handles different platform stopIds at same station or nearby hubs within 180m)
  if (results.length < 3) {
    interface OutboundLeg {
      fCand: { stop: any; walkDist: number; walkMin: number; isExact: boolean };
      route: any;
      dirKey: string;
      stopIds: string[];
      fIdx: number;
      normStops: { id: string; stop: any; normName: string; idx: number }[];
    }
    interface InboundLeg {
      tCand: { stop: any; walkDist: number; walkMin: number; isExact: boolean };
      route: any;
      dirKey: string;
      stopIds: string[];
      tIdx: number;
      byName: Map<string, { id: string; stop: any; idx: number }>;
      byCell: Map<string, { id: string; stop: any; idx: number }[]>;
    }

    const stopNormCache = new Map<string, string>();
    const getNorm = (s: any) => {
      let v = stopNormCache.get(s.id);
      if (v === undefined) {
        v = normalizeText(s.name);
        stopNormCache.set(s.id, v);
      }
      return v;
    };
    const cellKey = (lat: number, lon: number) => `${Math.round(lat * 500)}:${Math.round(lon * 500)}`; // ~220m grid

    const outboundLegs: OutboundLeg[] = [];
    for (const fCand of fromCandidates.slice(0, 6)) {
      const fStop = fCand.stop;
      for (const rRef of fStop.routes || []) {
        if (modePref === 'tram' && rRef.type !== 0) continue;
        if (modePref === 'bus' && rRef.type === 0) continue;
        const route = routesById.get(rRef.id);
        if (!route?.directions) continue;
        for (const [dirKey, dir] of Object.entries(route.directions) as [string, any][]) {
          const stopIds = dir.stopIds as string[];
          if (!Array.isArray(stopIds)) continue;
          const fIdx = stopIds.indexOf(fStop.id);
          if (fIdx === -1 || fIdx >= stopIds.length - 1) continue;
          const normStops: OutboundLeg['normStops'] = [];
          for (let i = fIdx + 1; i < stopIds.length; i++) {
            const st = stopsById.get(stopIds[i]);
            if (st) normStops.push({ id: st.id, stop: st, normName: getNorm(st), idx: i });
          }
          if (normStops.length > 0) {
            outboundLegs.push({ fCand, route, dirKey, stopIds, fIdx, normStops });
          }
        }
      }
    }

    const inboundLegs: InboundLeg[] = [];
    for (const tCand of toCandidates.slice(0, 6)) {
      const tStop = tCand.stop;
      for (const rRef of tStop.routes || []) {
        if (modePref === 'tram' && rRef.type !== 0) continue;
        if (modePref === 'bus' && rRef.type === 0) continue;
        const route = routesById.get(rRef.id);
        if (!route?.directions) continue;
        for (const [dirKey, dir] of Object.entries(route.directions) as [string, any][]) {
          const stopIds = dir.stopIds as string[];
          if (!Array.isArray(stopIds)) continue;
          const tIdx = stopIds.indexOf(tStop.id);
          if (tIdx <= 0) continue;
          const byName = new Map<string, { id: string; stop: any; idx: number }>();
          const byCell = new Map<string, { id: string; stop: any; idx: number }[]>();
          for (let i = 0; i < tIdx; i++) {
            const st = stopsById.get(stopIds[i]);
            if (!st) continue;
            const nm = getNorm(st);
            if (!byName.has(nm)) byName.set(nm, { id: st.id, stop: st, idx: i });
            const ck = cellKey(st.lat, st.lon);
            let arr = byCell.get(ck);
            if (!arr) { arr = []; byCell.set(ck, arr); }
            arr.push({ id: st.id, stop: st, idx: i });
          }
          inboundLegs.push({ tCand, route, dirKey, stopIds, tIdx, byName, byCell });
        }
      }
    }

    const seenPairTransfer = new Map<string, number>();

    for (const out of outboundLegs) {
      for (const inb of inboundLegs) {
        if (out.route.id === inb.route.id) continue;
        if (out.fCand.stop.id === inb.tCand.stop.id) continue;

        let bestMatch: { h1: any; h1Idx: number; h2: any; h2Idx: number; transferDist: number; score: number } | null = null;

        for (const cand1 of out.normStops) {
          // 1. Same stop ID or same station name within 350m
          const sameName = inb.byName.get(cand1.normName);
          if (sameName) {
            const d = cand1.id === sameName.id ? 15 : Math.round(getDistanceMeters(cand1.stop.lat, cand1.stop.lon, sameName.stop.lat, sameName.stop.lon));
            if (d <= 350) {
              const stopsCount = (cand1.idx - out.fIdx) + (inb.tIdx - sameName.idx);
              const score = stopsCount + d / 80;
              if (!bestMatch || score < bestMatch.score) {
                bestMatch = { h1: cand1.stop, h1Idx: cand1.idx, h2: sameName.stop, h2Idx: sameName.idx, transferDist: d, score };
              }
              continue;
            }
          }

          // 2. Nearby station in surrounding grid cells within 180m
          const baseLat = Math.round(cand1.stop.lat * 500);
          const baseLon = Math.round(cand1.stop.lon * 500);
          for (let dLat = -1; dLat <= 1; dLat++) {
            for (let dLon = -1; dLon <= 1; dLon++) {
              const cellArr = inb.byCell.get(`${baseLat + dLat}:${baseLon + dLon}`);
              if (!cellArr) continue;
              for (const cand2 of cellArr) {
                const d = cand1.id === cand2.id ? 15 : Math.round(getDistanceMeters(cand1.stop.lat, cand1.stop.lon, cand2.stop.lat, cand2.stop.lon));
                if (d <= 180) {
                  const stopsCount = (cand1.idx - out.fIdx) + (inb.tIdx - cand2.idx);
                  const score = stopsCount + d / 60;
                  if (!bestMatch || score < bestMatch.score) {
                    bestMatch = { h1: cand1.stop, h1Idx: cand1.idx, h2: cand2.stop, h2Idx: cand2.idx, transferDist: d, score };
                  }
                }
              }
            }
          }
        }

        if (!bestMatch) continue;

        const pairKey = `${out.route.id}_${inb.route.id}_${out.fCand.stop.id}_${inb.tCand.stop.id}`;
        const prevScore = seenPairTransfer.get(pairKey);
        if (prevScore !== undefined && prevScore <= bestMatch.score) continue;
        seenPairTransfer.set(pairKey, bestMatch.score);

        const slice1 = out.stopIds.slice(out.fIdx, bestMatch.h1Idx + 1).map((id) => stopsById.get(id)).filter(Boolean);
        const slice2 = inb.stopIds.slice(bestMatch.h2Idx, inb.tIdx + 1).map((id) => stopsById.get(id)).filter(Boolean);
        if (slice1.length < 2 || slice2.length < 2) continue;

        const leg1Stops = slice1.map((s: any) => s.name);
        const leg2Stops = slice2.map((s: any) => s.name);
        const leg1Coords = sliceShapeCoords(out.route, out.dirKey, out.fCand.stop, bestMatch.h1, slice1);
        const leg2Coords = sliceShapeCoords(inb.route, inb.dirKey, bestMatch.h2, inb.tCand.stop, slice2);

        const includeStartWalk =
          out.fCand.walkDist > 20 &&
          out.fCand.walkMin > 0 &&
          normalizeText(rawFrom || fromAnchor.name) !== normalizeText(out.fCand.stop.name);
        const includeEndWalk =
          inb.tCand.walkDist > 20 &&
          inb.tCand.walkMin > 0 &&
          normalizeText(inb.tCand.stop.name) !== normalizeText(rawTo || toAnchor.name);
        const includeTransferWalk =
          bestMatch.h1.id !== bestMatch.h2.id &&
          bestMatch.transferDist > 20 &&
          normalizeText(bestMatch.h1.name) !== normalizeText(bestMatch.h2.name);

        const walkStartMin = includeStartWalk ? out.fCand.walkMin : 0;
        const walkEndMin = includeEndWalk ? inb.tCand.walkMin : 0;
        const leg1NumStops = slice1.length - 1;
        const leg2NumStops = slice2.length - 1;
        const t1Min = Math.max(3, Math.round(leg1NumStops * (out.route.type === 0 ? 1.6 : 2.0)));
        const transferWalkMin = includeTransferWalk
          ? Math.max(1, Math.round(bestMatch.transferDist / walkingSpeedMetersPerMin) + 1)
          : 2; // minimal platform transfer dwell without bogus walk step
        const t2Min = Math.max(3, Math.round(leg2NumStops * (inb.route.type === 0 ? 1.6 : 2.0)));
        const totalDuration = walkStartMin + 2 + t1Min + transferWalkMin + t2Min + walkEndMin;

        const legs: any[] = [];
        if (includeStartWalk) {
          legs.push({
            type: 'walk',
            fromStopName: rawFrom || fromAnchor.name,
            fromCoords: [Number.isFinite(fromLat) ? fromLat : fromAnchor.lat, Number.isFinite(fromLon) ? fromLon : fromAnchor.lon],
            toStopName: out.fCand.stop.name,
            toCoords: [out.fCand.stop.lat, out.fCand.stop.lon],
            durationMinutes: walkStartMin,
            distanceMeters: out.fCand.walkDist
          });
        }
        legs.push({
          type: 'transit',
          mode: out.route.type === 0 ? 'tram' : 'bus',
          routeId: out.route.id,
          routeShortName: out.route.shortName,
          routeLongName: out.route.longName,
          routeColor: out.route.color,
          routeTextColor: out.route.textColor,
          fromStopName: out.fCand.stop.name,
          fromCoords: [out.fCand.stop.lat, out.fCand.stop.lon],
          toStopName: bestMatch.h1.name,
          toCoords: [bestMatch.h1.lat, bestMatch.h1.lon],
          durationMinutes: t1Min,
          numStops: leg1NumStops,
          stops: leg1Stops,
          pathStops: slice1.map((s: any) => ({ id: s.id, name: s.name, lat: s.lat, lon: s.lon, code: s.code })),
          departureTime: addMinutes(now, walkStartMin + 2),
          arrivalTime: addMinutes(now, walkStartMin + 2 + t1Min),
          pathCoords: leg1Coords
        });
        if (includeTransferWalk) {
          legs.push({
            type: 'walk',
            fromStopName: bestMatch.h1.name,
            fromCoords: [bestMatch.h1.lat, bestMatch.h1.lon],
            toStopName: bestMatch.h2.name,
            toCoords: [bestMatch.h2.lat, bestMatch.h2.lon],
            durationMinutes: transferWalkMin,
            distanceMeters: bestMatch.transferDist
          });
        }
        legs.push({
          type: 'transit',
          mode: inb.route.type === 0 ? 'tram' : 'bus',
          routeId: inb.route.id,
          routeShortName: inb.route.shortName,
          routeLongName: inb.route.longName,
          routeColor: inb.route.color,
          routeTextColor: inb.route.textColor,
          fromStopName: bestMatch.h2.name,
          fromCoords: [bestMatch.h2.lat, bestMatch.h2.lon],
          toStopName: inb.tCand.stop.name,
          toCoords: [inb.tCand.stop.lat, inb.tCand.stop.lon],
          durationMinutes: t2Min,
          numStops: leg2NumStops,
          stops: leg2Stops,
          pathStops: slice2.map((s: any) => ({ id: s.id, name: s.name, lat: s.lat, lon: s.lon, code: s.code })),
          departureTime: addMinutes(now, walkStartMin + 2 + t1Min + transferWalkMin),
          arrivalTime: addMinutes(now, totalDuration - walkEndMin),
          pathCoords: leg2Coords
        });
        if (includeEndWalk) {
          legs.push({
            type: 'walk',
            fromStopName: inb.tCand.stop.name,
            fromCoords: [inb.tCand.stop.lat, inb.tCand.stop.lon],
            toStopName: rawTo || toAnchor.name,
            toCoords: [Number.isFinite(toLat) ? toLat : toAnchor.lat, Number.isFinite(toLon) ? toLon : toAnchor.lon],
            durationMinutes: walkEndMin,
            distanceMeters: inb.tCand.walkDist
          });
        }

        results.push({
          id: `transfer_${out.route.id}_${inb.route.id}_${bestMatch.h1.id}_${out.fCand.stop.id}_${inb.tCand.stop.id}`,
          _boardingStopId: out.fCand.stop.id,
          _firstRouteId: out.route.id,
          _firstRouteType: out.route.type,
          _baseOffsetMin: walkStartMin + 2,
          _walkPenalty: (out.fCand.isExact ? 0 : 1) + (inb.tCand.isExact ? 0 : 1),
          departureTime: addMinutes(now, walkStartMin + 2),
          arrivalTime: addMinutes(now, totalDuration),
          totalDurationMinutes: totalDuration,
          walkDurationMinutes: walkStartMin + (includeTransferWalk ? transferWalkMin : 0) + walkEndMin,
          transfersCount: 1,
          primaryRoute: {
            shortName: `${out.route.shortName} → ${inb.route.shortName}`,
            color: out.route.color,
            textColor: out.route.textColor,
            type: out.route.type
          },
          legs
        });
      }
    }
  }

  // Deduplicate by exact route & stops AND also suppress identical parallel trunk trips (e.g. A and C between exact same stops at same duration)
  const uniqueByRoute = new Map<string, any>();
  for (const r of results) {
    const firstTransit = r.legs.find((l: any) => l.type === 'transit');
    const lastTransit = [...r.legs].reverse().find((l: any) => l.type === 'transit');
    const key = `${r.primaryRoute.shortName}_${normalizeText(firstTransit?.fromStopName || '')}_${normalizeText(lastTransit?.toStopName || '')}`;
    const existing = uniqueByRoute.get(key);
    if (!existing || r.totalDurationMinutes < existing.totalDurationMinutes) {
      uniqueByRoute.set(key, r);
    }
  }

  const uniqueByTrunk = new Map<string, any>();
  for (const r of uniqueByRoute.values()) {
    const firstTransit = r.legs.find((l: any) => l.type === 'transit');
    const lastTransit = [...r.legs].reverse().find((l: any) => l.type === 'transit');
    const trunkKey = `${r.transfersCount}_${normalizeText(firstTransit?.fromStopName || '')}_${normalizeText(lastTransit?.toStopName || '')}_${r.totalDurationMinutes}`;
    const existing = uniqueByTrunk.get(trunkKey);
    const rScore = (r._walkPenalty || 0) * 10 + (r.legs.some((l: any) => l.mode === 'tram') ? 0 : 1);
    const eScore = existing ? (existing._walkPenalty || 0) * 10 + (existing.legs.some((l: any) => l.mode === 'tram') ? 0 : 1) : Infinity;
    if (!existing || rScore < eScore) {
      uniqueByTrunk.set(trunkKey, r);
    }
  }

  const sorted = Array.from(uniqueByTrunk.values()).sort((a, b) => {
    if (a.transfersCount !== b.transfersCount) {
      return a.transfersCount - b.transfersCount;
    }
    if ((a._walkPenalty || 0) !== (b._walkPenalty || 0)) {
      return (a._walkPenalty || 0) - (b._walkPenalty || 0);
    }
    const aHasTram = a.legs.some((l: any) => l.mode === 'tram');
    const bHasTram = b.legs.some((l: any) => l.mode === 'tram');
    if (aHasTram && !bHasTram) return -1;
    if (!aHasTram && bHasTram) return 1;
    return a.totalDurationMinutes - b.totalDurationMinutes;
  });

  const topItineraries = sorted.slice(0, 6).map(({ _boardingStopId, _firstRouteId, _firstRouteType, _baseOffsetMin, _walkPenalty, ...rest }) => ({
    ...rest,
    nextDepartures: computeTwoNextDepartures(_boardingStopId, _firstRouteId, _firstRouteType, _baseOffsetMin),
  }));

  return {
    ok: true as const,
    from: fromAnchor.name,
    to: toAnchor.name,
    itineraries: topItineraries,
  };
}

// Itinerary Search (Calculateur d'itinéraires multi-réseau)
app.get('/api/gtfs/itinerary', async (req: Request, res: Response) => {
  const provider = getCityProvider(req.query.city);
  const result = await computeCityItineraries(provider, {
    from: String(req.query.from || ''),
    to: String(req.query.to || ''),
    fromLat: parseFloat(String(req.query.fromLat || '')),
    fromLon: parseFloat(String(req.query.fromLon || '')),
    toLat: parseFloat(String(req.query.toLat || '')),
    toLon: parseFloat(String(req.query.toLon || '')),
    modePref: (req.query.mode as string) || 'all',
    profile: (req.query.profile as string) || 'medium',
  });
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }
  return res.json({
    from: result.from,
    to: result.to,
    itineraries: result.itineraries.slice(0, 5),
  });
});


app.get('/api/gtfs/realtime', async (req: Request, res: Response) => {
  const provider = getCityProvider(req.query.city);
  try {
    const data = await fetchRealtimeData(req.query.city);
    return res.json({
      cityId: provider.config.id,
      isTheoretical: data.isTheoretical,
      timestamp: data.timestamp,
      lastFetched: data.lastFetched,
      totalVehicles: data.vehicles.length,
      tramCount: data.tramCount,
      busCount: data.busCount,
      vehicles: data.vehicles
    });
  } catch (err: any) {
    return res.status(503).json({
      error: `Données indisponibles pour ${provider.config.name} (${provider.config.networkName}) : ${err?.message || ''}`
    });
  }
});

// Shared real-data stop departure resolver (GTFS-RT TripUpdate + live vehicle ETA + real GTFS stop_times for active day only)
function computeRealStopDepartures(gtfsData: any, realtime: any, stop: any) {
  const { rMap: routesById } = buildCityMaps(gtfsData);
  const stopId = stop.id;
  const nowSec = Math.floor(Date.now() / 1000);
  const departures: any[] = [];
  const activeRouteIds =
    Array.isArray(gtfsData.activeRouteIdsToday) && gtfsData.activeRouteIdsToday.length > 0
      ? new Set<string>(gtfsData.activeRouteIdsToday)
      : null;

  if (realtime?.tripUpdates) {
    for (const [tripId, tripUpdate] of realtime.tripUpdates.entries()) {
      if (!tripUpdate.stopTimeUpdate) continue;
      for (const stu of tripUpdate.stopTimeUpdate) {
        if (stu.stopId === stopId) {
          const timeSec = Number(stu.departure?.time || stu.arrival?.time || 0);
          if (timeSec > 0 && timeSec > nowSec - 120 && timeSec < nowSec + 7200) {
            const rawRouteId = tripUpdate.trip?.routeId || '';
            const route = routesById.get(rawRouteId) || routesById.get(rawRouteId.replace(/^0+/, ''));
            const delay = Number(stu.departure?.delay ?? stu.arrival?.delay ?? tripUpdate.delay ?? 0);
            departures.push({
              tripId,
              routeId: route ? route.id : rawRouteId,
              routeShortName: route ? route.shortName : rawRouteId,
              routeLongName: route ? route.longName : '',
              routeColor: route ? route.color : '#008E8C',
              routeTextColor: route ? route.textColor : '#FFFFFF',
              routeType: route ? route.type : 3,
              category: route ? route.category : 'majeure',
              directionId: tripUpdate.trip?.directionId ?? 0,
              headsign: route?.directions?.[tripUpdate.trip?.directionId]?.headsign || route?.longName || '',
              scheduledTime: timeSec - delay,
              expectedTime: timeSec,
              delaySeconds: delay,
              delayMinutes: Math.round(delay / 60),
              waitMinutes: Math.max(0, Math.round((timeSec - nowSec) / 60)),
              isRealtime: true,
            });
          }
        }
      }
    }
  }

  for (const v of realtime?.vehicles || []) {
    if (!v.isTheoretical && v.nextStopId === stopId && v.nextStopTime && v.nextStopTime > nowSec - 60) {
      if (!departures.some((d) => d.tripId === v.tripId)) {
        departures.push({
          tripId: v.tripId,
          vehicleId: v.vehicleId,
          routeId: v.routeId,
          routeShortName: v.routeShortName,
          routeLongName: v.routeLongName,
          routeColor: v.routeColor,
          routeTextColor: v.routeTextColor,
          routeType: v.routeType,
          category: v.category,
          directionId: v.directionId,
          headsign: v.headsign,
          scheduledTime: v.nextStopTime - v.delaySeconds,
          expectedTime: v.nextStopTime,
          delaySeconds: v.delaySeconds,
          delayMinutes: v.delayMinutes,
          waitMinutes: Math.max(0, Math.round((v.nextStopTime - nowSec) / 60)),
          isRealtime: true,
        });
      }
    }
  }

  // Fill with REAL GTFS scheduled trips active today (Europe/Paris) for routes missing from live TripUpdates
  const rtRoutes = new Set(departures.map((d) => d.routeId));
  const scheduled = buildTheoreticalStopDepartures(gtfsData, stopId);
  for (const s of scheduled) {
    if (departures.length === 0 || !rtRoutes.has(s.routeId)) {
      departures.push(s);
    }
  }

  departures.sort((a, b) => a.expectedTime - b.expectedTime);

  const activeRoutesAtStop: string[] = [];
  const inactiveRoutesAtStop: string[] = [];
  for (const r of stop.routes || []) {
    const label = r.shortName || r.id;
    const runsToday =
      !activeRouteIds ||
      activeRouteIds.has(r.id) ||
      activeRouteIds.has(String(r.id).replace(/^0+/, '')) ||
      departures.some((d) => d.routeId === r.id || d.routeShortName === r.shortName) ||
      (realtime?.vehicles || []).some((v: any) => v.routeId === r.id || v.routeShortName === r.shortName);
    if (runsToday) activeRoutesAtStop.push(label);
    else inactiveRoutesAtStop.push(label);
  }

  const serviceDayLabel = gtfsData.serviceDayLabel || getTodayGtfsDateStrings().dayLabelFr;
  return {
    departures: departures.slice(0, 15),
    activeRoutesAtStop: Array.from(new Set(activeRoutesAtStop)),
    inactiveRoutesAtStop: Array.from(new Set(inactiveRoutesAtStop)),
    serviceDayLabel,
  };
}

// Real-time departures for a specific stop (strictly backed by GTFS-RT + real GTFS stop_times for active day)
app.get('/api/gtfs/stop-departures/:stopId', async (req: Request, res: Response) => {
  const stopId = req.params.stopId;
  const provider = getCityProvider(req.query.city);
  let gtfsData: any;
  try {
    gtfsData = await provider.getStaticData();
  } catch (err: any) {
    return res.status(503).json({ error: err?.message || 'Données réseau indisponibles' });
  }

  const { sMap: stopsById } = buildCityMaps(gtfsData);
  const stop = stopsById.get(stopId);
  if (!stop) {
    return res.status(404).json({ error: 'Stop not found' });
  }

  const realtime = await fetchRealtimeData(req.query.city);
  const result = computeRealStopDepartures(gtfsData, realtime, stop);

  return res.json({
    stop: {
      id: stop.id,
      code: stop.code,
      name: stop.name,
      lat: stop.lat,
      lon: stop.lon,
      wheelchair: stop.wheelchair,
      commune: stop.commune,
      routes: stop.routes,
    },
    departures: result.departures,
    activeRoutesAtStop: result.activeRoutesAtStop,
    inactiveRoutesAtStop: result.inactiveRoutesAtStop,
    serviceDayLabel: result.serviceDayLabel,
  });
});

// Real-time perturbations / disruptions per city
app.get('/api/gtfs/alerts', async (req: Request, res: Response) => {
  try {
    const alerts = await fetchAlertsData(req.query.city);
    return res.json({
      total: alerts.length,
      alerts,
      timestamp: Math.floor(Date.now() / 1000)
    });
  } catch {
    return res.json({ total: 0, alerts: [], timestamp: Math.floor(Date.now() / 1000) });
  }
});

// Network status & incident summary endpoint
app.get('/api/gtfs/network-status', async (req: Request, res: Response) => {
  const provider = getCityProvider(req.query.city);
  try {
    const [realtime, alerts] = await Promise.all([
      fetchRealtimeData(req.query.city),
      fetchAlertsData(req.query.city)
    ]);

    const hasCriticalAlerts = alerts.some(a => a.severity === 'critical');
    const hasAlerts = alerts.length > 0;
    let status = 'NOMINAL';
    if (hasCriticalAlerts) status = 'PERTURBED';
    else if (hasAlerts) status = 'DISRUPTED';
    else if (realtime.vehicles.length === 0) status = 'LIMITED';

    const agencyUrl = provider.config.id === 'angers'
      ? 'https://www.irigo.fr/cartagene-itinerary'
      : `https://www.google.com/maps/search/${encodeURIComponent(provider.config.name + ' ' + provider.config.networkName)}`;

    return res.json({
      network: `${provider.config.networkName} ${provider.config.name}`,
      status,
      activeVehicles: realtime.vehicles.length,
      tramsOnline: realtime.tramCount,
      busesOnline: realtime.busCount,
      isTheoretical: realtime.isTheoretical,
      timestamp: realtime.timestamp,
      alertsCount: alerts.length,
      criticalAlertsCount: alerts.filter(a => a.severity === 'critical').length,
      cartageneUrl: agencyUrl,
      message: hasCriticalAlerts
        ? `Attention : ${alerts.length} perturbations signalées sur le réseau ${provider.config.networkName}.`
        : hasAlerts
        ? `${alerts.length} déviations ou travaux signalés en temps réel.`
        : 'Trafic fluide, aucun incident majeur signalé.'
    });
  } catch (err: any) {
    return res.status(503).json({ error: err?.message || 'Statut réseau indisponible' });
  }
});

// Extract French origin/destination intent from natural language chat prompts
function parseItineraryIntent(rawMessage: string): { from: string; to: string } | null {
  const cleaned = rawMessage
    .replace(/[?!.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const cleanPlace = (s: string) =>
    s
      .replace(/^(?:l['’]|le|la|les|un|une|mon|ma|au|aux|du|des)\s+/i, '')
      .replace(/\s+(?:en\s+(?:bus|tram|tramway|m[ée]tro|transport)|s['’]?il\s+(?:te|vous)\s+pla[îi]t|stp|svp|maintenant|aujourd['’]?hui|ce\s+soir|ce\s+matin|cet\s+apr[èe]s[- ]midi)$/i, '')
      .trim();

  const patterns: { re: RegExp; swap?: boolean }[] = [
    // "entre X et Y"
    { re: /\bentre\s+(.+?)\s+et\s+(.+)$/i },
    // "rejoindre Y depuis/à partir de X"
    { re: /\brejoindre\s+(.+?)\s+(?:depuis|[àa]\s+partir\s+d[e']|[àa]\s+partir\s+du)\s+(.+)$/i, swap: true },
    // "itinéraire / trajet / aller / partir / se rendre / comment aller ... de/du/d' X à/vers/jusqu'à/au/aux Y"
    { re: /(?:comment\s+(?:aller|se\s+rendre|rejoindre)|itin[ée]raire(?:\s+pour\s+aller)?|trajet(?:\s+pour\s+aller)?|pour\s+aller|je\s+veux\s+aller|j['’]aimerais\s+aller|peux[- ]tu\s+me\s+donner\s+(?:un\s+)?itin[ée]raire(?:\s+pour\s+aller)?|aller)\s+(?:d['’]|du\s+|des\s+|de\s+|depuis\s+)(.+?)\s+(?:jusqu['’][àa]\s+|jusqu['’]au\s+|jusqu['’]aux\s+|vers\s+|[àa]\s+|au\s+|aux\s+)(.+)$/i },
    // Short form "de/du/d' X à/vers/jusqu'à/au/aux Y"
    { re: /^(?:d['’]|du\s+|des\s+|de\s+)(.+?)\s+(?:jusqu['’][àa]\s+|jusqu['’]au\s+|jusqu['’]aux\s+|vers\s+|[àa]\s+|au\s+|aux\s+)(.+)$/i },
    // Arrow form "X -> Y"
    { re: /^(.+?)\s*(?:->|→)\s*(.+)$/i },
  ];

  for (const { re, swap } of patterns) {
    const m = cleaned.match(re);
    if (!m) continue;
    let from = cleanPlace(m[1]);
    let to = cleanPlace(m[2]);
    if (swap) [from, to] = [to, from];
    if (from.length >= 2 && to.length >= 2 && from.toLowerCase() !== to.toLowerCase()) {
      return { from, to };
    }
  }
  return null;
}

// Grounded AI Transit Chatbot endpoint (SSE streaming)
let hydrogenUnavailableUntilMs = 0;

interface GroundedSourceItem {
  url: string;
  title: string;
  domain: string;
  fetchedAt: string;
  cached?: boolean;
}

interface WebGroundingCacheEntry {
  text: string;
  sources: GroundedSourceItem[];
  fetchedAt: string;
  expiresAt: number;
}

const WEB_GROUNDING_CACHE = new Map<string, WebGroundingCacheEntry>();
const WEB_GROUNDING_TTL_MS = 15 * 60 * 1000;

const DEV_NETWORK_CATALOG = [
  { id: 'lyon', name: 'Lyon', networkName: 'TCL', region: 'Auvergne-Rhône-Alpes' },
  { id: 'marseille', name: 'Marseille', networkName: 'RTM', region: 'Provence-Alpes-Côte d’Azur' },
  { id: 'toulouse', name: 'Toulouse', networkName: 'Tisséo', region: 'Occitanie' },
  { id: 'bordeaux', name: 'Bordeaux', networkName: 'TBM', region: 'Nouvelle-Aquitaine' },
  { id: 'lille', name: 'Lille', networkName: 'Ilévia', region: 'Hauts-de-France' },
  { id: 'strasbourg', name: 'Strasbourg', networkName: 'CTS', region: 'Grand Est' },
  { id: 'nice', name: 'Nice', networkName: 'Lignes d’Azur', region: 'Provence-Alpes-Côte d’Azur' },
  { id: 'tours', name: 'Tours', networkName: 'Fil Bleu', region: 'Centre-Val de Loire' },
  { id: 'orleans', name: 'Orléans', networkName: 'TAO', region: 'Centre-Val de Loire' },
  { id: 'rouen', name: 'Rouen', networkName: 'Astuce', region: 'Normandie' },
  { id: 'caen', name: 'Caen', networkName: 'Twisto', region: 'Normandie' },
  { id: 'brest-bibus', name: 'Brest', networkName: 'Bibus', region: 'Bretagne' },
  { id: 'mulhouse-solea', name: 'Mulhouse', networkName: 'Soléa', region: 'Grand Est' },
  { id: 'laval-tul', name: 'Laval', networkName: 'TUL', region: 'Pays de la Loire' },
  { id: 'saint-nazaire-stran', name: 'Saint-Nazaire', networkName: 'STRAN', region: 'Pays de la Loire' },
  { id: 'les-sables-d-olonne-oleane', name: "Les Sables-d'Olonne", networkName: 'Oléane', region: 'Pays de la Loire' },
  { id: 'vannes-kiceo', name: 'Vannes', networkName: 'Kicéo', region: 'Bretagne' },
  { id: 'grenoble', name: 'Grenoble', networkName: 'M Tag', region: 'Auvergne-Rhône-Alpes' },
  { id: 'reims', name: 'Reims', networkName: 'Grand Reims Mobilités', region: 'Grand Est' },
  { id: 'dijon', name: 'Dijon', networkName: 'Divia', region: 'Bourgogne-Franche-Comté' },
  { id: 'clermont', name: 'Clermont-Ferrand', networkName: 'T2C', region: 'Auvergne-Rhône-Alpes' },
  { id: 'saint-etienne', name: 'Saint-Étienne', networkName: 'STAS', region: 'Auvergne-Rhône-Alpes' },
  { id: 'toulon', name: 'Toulon', networkName: 'Réseau Mistral', region: 'Provence-Alpes-Côte d’Azur' },
  { id: 'le-havre', name: 'Le Havre', networkName: 'LiA', region: 'Normandie' },
  { id: 'metz', name: 'Metz', networkName: 'Le Met’', region: 'Grand Est' },
  { id: 'nancy', name: 'Nancy', networkName: 'Stan', region: 'Grand Est' },
  { id: 'besancon', name: 'Besançon', networkName: 'Ginko', region: 'Bourgogne-Franche-Comté' },
  { id: 'limoges', name: 'Limoges', networkName: 'STCL', region: 'Nouvelle-Aquitaine' },
  { id: 'poitiers', name: 'Poitiers', networkName: 'Vitalis', region: 'Nouvelle-Aquitaine' },
  { id: 'pau', name: 'Pau', networkName: 'Idelis', region: 'Nouvelle-Aquitaine' },
  { id: 'amiens', name: 'Amiens', networkName: 'Ametis', region: 'Hauts-de-France' },
  { id: 'perpignan', name: 'Perpignan', networkName: 'Sankéo', region: 'Occitanie' },
];

const LIVE_NETWORK_CATALOG = [
  { id: 'angers', name: 'Angers', networkName: 'Irigo', canonical: true },
  { id: 'montpellier', name: 'Montpellier', networkName: 'TaM' },
  { id: 'nantes', name: 'Nantes', networkName: 'Naolib' },
  { id: 'lemans', name: 'Le Mans', networkName: 'SETRAM' },
  { id: 'rennes', name: 'Rennes', networkName: 'STAR' },
  { id: 'cholet', name: 'Cholet', networkName: 'Choletbus' },
  { id: 'saumur', name: 'Saumur', networkName: 'Ogalo' },
  { id: 'laroche', name: 'La Roche-sur-Yon', networkName: 'Impulsyon' },
  { id: 'paris', name: 'Paris', networkName: 'IDFM / RATP' },
  { id: 'aleop', name: 'Aléop', networkName: 'Cars régionaux Pays de la Loire' },
];

const OFFICIAL_DOMAIN_PATTERNS: RegExp[] = [
  /(^|\.)transport\.data\.gouv\.fr$/i,
  /(^|\.)data\.gouv\.fr$/i,
  /(^|\.)gouv\.fr$/i,
  /(^|\.)irigo\.fr$/i,
  /(^|\.)angersloiremetropole\.fr$/i,
  /(^|\.)angers\.fr$/i,
  /(^|\.)tam-voyages\.com$/i,
  /(^|\.)montpellier3m\.fr$/i,
  /(^|\.)naolib\.fr$/i,
  /(^|\.)nantesmetropole\.fr$/i,
  /(^|\.)setram\.fr$/i,
  /(^|\.)star\.fr$/i,
  /(^|\.)choletbus\.fr$/i,
  /(^|\.)ogalo-saumur\.fr$/i,
  /(^|\.)agglosaumur\.fr$/i,
  /(^|\.)impulsyon\.fr$/i,
  /(^|\.)iledefrance-mobilites\.fr$/i,
  /(^|\.)ratp\.fr$/i,
  /(^|\.)sncf-connect\.com$/i,
  /(^|\.)sncf\.com$/i,
  /(^|\.)aleop\.paysdelaloire\.fr$/i,
  /(^|\.)paysdelaloire\.fr$/i,
  /(^|\.)opendata\.paris\.fr$/i,
  /(^|\.)tcl\.fr$/i,
  /(^|\.)rtm\.fr$/i,
  /(^|\.)tisseo\.fr$/i,
  /(^|\.)infotbm\.com$/i,
  /(^|\.)ilevia\.fr$/i,
  /(^|\.)cts-strasbourg\.eu$/i,
  /(^|\.)gtfs\.org$/i,
];

function extractOfficialSources(interaction: any, fetchedAt: string): GroundedSourceItem[] {
  const seen = new Set<string>();
  const out: GroundedSourceItem[] = [];
  for (const step of interaction?.steps ?? []) {
    if (step?.type !== 'model_output') continue;
    for (const block of step?.content ?? []) {
      if (block?.type !== 'text') continue;
      for (const ann of block?.annotations ?? []) {
        if (ann?.type !== 'url_citation' || !ann?.url) continue;
        try {
          const parsed = new URL(String(ann.url));
          if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') continue;
          const host = parsed.hostname.toLowerCase();
          const isOfficial = OFFICIAL_DOMAIN_PATTERNS.some((re) => re.test(host));
          if (!isOfficial) continue;
          const cleanUrl = parsed.toString();
          if (seen.has(cleanUrl)) continue;
          seen.add(cleanUrl);
          out.push({
            url: cleanUrl,
            title: String(ann.title || host).slice(0, 120),
            domain: host.replace(/^www\./, ''),
            fetchedAt,
          });
          if (out.length >= 4) return out;
        } catch {
          // skip invalid URLs
        }
      }
    }
  }
  return out;
}

function shouldUseOfficialWebSearch(
  qNorm: string,
  allowWebSearch: boolean,
  mentionsDevNetwork: boolean,
  hasItinerary: boolean
): boolean {
  if (!allowWebSearch || hasItinerary) return false;
  if (mentionsDevNetwork) return true;
  return /\b(transport data gouv|data gouv|open data|opendata|gtfs|gtfs rt|siri|notice|officiel|officielle|source|statut|disponible|bientot|developpement|en cours|web|internet|verifier|verification|flux)\b/.test(
    qNorm
  );
}

app.post('/api/chat', async (req: Request, res: Response) => {
  const userMessage = String(req.body?.message || '').trim();
  const cityParam = req.body?.city || req.query.city || 'angers';
  const history = Array.isArray(req.body?.history) ? req.body.history.slice(-6) : [];
  const allowWebSearch = req.body?.allowWebSearch !== false;
  const rawCtx = req.body?.context && typeof req.body.context === 'object' ? req.body.context : null;
  const screenContext = rawCtx
    ? {
        activeTab: typeof rawCtx.activeTab === 'string' ? rawCtx.activeTab.slice(0, 32) : undefined,
        selectedRouteShortName:
          typeof rawCtx.selectedRouteShortName === 'string' ? rawCtx.selectedRouteShortName.slice(0, 24) : undefined,
        activeItinerarySummary:
          typeof rawCtx.activeItinerarySummary === 'string' ? rawCtx.activeItinerarySummary.slice(0, 180) : undefined,
        selectedAlertHeader:
          typeof rawCtx.selectedAlertHeader === 'string' ? rawCtx.selectedAlertHeader.slice(0, 180) : undefined,
      }
    : null;

  if (!userMessage) {
    return res.status(400).json({ error: 'Message requis.' });
  }

  const provider = getCityProvider(cityParam);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendChunk = (payload: any) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  try {
    const [gtfsData, realtime, alerts] = await Promise.all([
      provider.getStaticData(),
      fetchRealtimeData(provider.config.id).catch(() => null),
      fetchAlertsData(provider.config.id).catch(() => []),
    ]);

    const stopsWithCommunes = await enrichStopsWithCommunes(provider.config.id, gtfsData.stops || []).catch(
      () => gtfsData.stops || []
    );

    const norm = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const qNorm = norm(userMessage);
    const STOP_WORDS = new Set([
      'les', 'des', 'une', 'est', 'sont', 'sur', 'par', 'pour', 'dans', 'avec', 'sans', 'qui', 'que', 'quoi',
      'quel', 'quels', 'quelle', 'quelles', 'comment', 'quand', 'combien', 'bonjour', 'salut', 'merci',
      'ligne', 'lignes', 'tram', 'tramway', 'bus', 'arret', 'arrets', 'depart', 'departs', 'prochain',
      'prochains', 'passage', 'passages', 'horaire', 'horaires', 'circule', 'circulent', 'aujourdhui',
      'aujourd', 'hui', 'demain', 'moment', 'maintenant', 'reseau', 'commune', 'communes', 'perturbation',
      'perturbations', 'retard', 'retards', 'travaux', 'ville', 'angers', 'irigo', 'saumur', 'cholet',
      'nantes', 'montpellier', 'paris', 'tam', 'naolib', 'ogalo', 'choletbus', 'idfm', 'ratp', 'etat', 'trafic',
      'rennes', 'star', 'lemans', 'mans', 'setram', 'laroche', 'roche', 'yon', 'impulsyon', 'aleop', 'cars', 'car',
    ]);
    const qTokens = qNorm.split(' ').filter((t) => t.length >= 3 && !STOP_WORDS.has(t));

    // Match networks mentioned in question (live vs En cours de développement)
    const matchedDevNetworks = DEV_NETWORK_CATALOG.filter((n) => {
      const cityRe = new RegExp(`\\b${norm(n.name)}\\b`, 'i');
      const netRe = new RegExp(`\\b${norm(n.networkName)}\\b`, 'i');
      return cityRe.test(qNorm) || (norm(n.networkName).length >= 3 && netRe.test(qNorm));
    });
    const matchedLiveNetworks = LIVE_NETWORK_CATALOG.filter((n) => {
      const cityRe = new RegExp(`\\b${norm(n.name)}\\b`, 'i');
      const netRe = new RegExp(`\\b${norm(n.networkName)}\\b`, 'i');
      return cityRe.test(qNorm) || (norm(n.networkName).length >= 3 && netRe.test(qNorm));
    });

    // Strict route matching (never match single-letter "a" in "y a-t-il"!)
    const activeRouteIds =
      Array.isArray(gtfsData.activeRouteIdsToday) && gtfsData.activeRouteIdsToday.length > 0
        ? new Set<string>(gtfsData.activeRouteIdsToday)
        : null;
    const isRouteActiveToday = (r: any) =>
      !activeRouteIds ||
      activeRouteIds.has(r.id) ||
      activeRouteIds.has(String(r.id).replace(/^0+/, '')) ||
      (realtime?.vehicles || []).some((v: any) => v.routeId === r.id || v.routeShortName === r.shortName);

    const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matchedRoutes = (gtfsData.routes || [])
      .filter((r: any) => {
        const snRaw = String(r.shortName || '').trim();
        if (!snRaw) return false;
        const sn = norm(snRaw);
        const snEsc = escapeRegex(sn);
        const explicitPrefixRe = new RegExp(`\\b(?:ligne|tram|tramway|bus|metro)\\s+${snEsc}\\b`, 'i');
        if (explicitPrefixRe.test(qNorm)) return true;
        if (/^[a-z]*\d+[a-z]*$/i.test(sn) || sn.length >= 2) {
          const standaloneRe = new RegExp(`\\b${snEsc}\\b`, 'i');
          if (standaloneRe.test(qNorm) && !['de', 'la', 'le', 'et', 'en', 'un'].includes(sn)) {
            return true;
          }
        }
        return false;
      })
      .slice(0, 6)
      .map((r: any) => ({
        shortName: r.shortName,
        longName: r.longName,
        runsToday: isRouteActiveToday(r),
        activeVehicles: (realtime?.vehicles || []).filter((v: any) => v.routeId === r.id || v.routeShortName === r.shortName).length,
      }));

    // Strict stop matching vs ambiguous/unmatched disambiguation (e.g. Patureaux vs Bahonneau/Trélazé)
    const stopEval = evaluateStopMatch(userMessage, stopsWithCommunes, STOP_WORDS);
    const matchedStops = stopEval.exactStops;

    // Verify timestamped realtime availability globally before EVER emitting "GPS en direct"
    const snapshotTs = realtime ? (realtime.timestamp || realtime.lastFetched || 0) : 0;
    const verifiedLiveVehicles = (realtime?.vehicles || []).filter(
      (v: any) => Boolean(v?.isLiveGps) && (Boolean(v?.timestamp) || snapshotTs > 0)
    );
    const hasVerifiedRealtime = Boolean(
      realtime && !realtime.isTheoretical && verifiedLiveVehicles.length > 0 && snapshotTs > 0
    );
    const realtimeTimestampIso =
      hasVerifiedRealtime && snapshotTs > 0
        ? new Date(snapshotTs < 1e12 ? snapshotTs * 1000 : snapshotTs).toISOString()
        : undefined;

    const stopSchedulesContext = matchedStops.map((stop: any) => {
      const real = computeRealStopDepartures(gtfsData, realtime, stop);
      const allCorrespondences = Array.from(
        new Set<string>((stop.routes || []).map((r: any) => String(r.shortName || '').trim()).filter(Boolean))
      );
      return {
        stopId: stop.id,
        stopName: stop.name,
        commune: stop.commune || undefined,
        correspondencesAtStop: allCorrespondences.slice(0, 20),
        activeLinesToday: real.activeRoutesAtStop,
        inactiveLinesToday: real.inactiveRoutesAtStop,
        nextDepartures: real.departures.slice(0, 6).map((d: any) => {
          const verifiedStopDep = Boolean(d.isRealtime) && hasVerifiedRealtime;
          return {
            line: d.routeShortName,
            headsign: d.headsign,
            stopId: stop.id,
            time: new Date(d.expectedTime * 1000).toLocaleTimeString('fr-FR', {
              timeZone: 'Europe/Paris',
              hour: '2-digit',
              minute: '2-digit',
            }),
            waitMin: d.waitMinutes,
            realtime: verifiedStopDep,
          };
        }),
      };
    });

    // Check if user asks about a specific commune
    const communeCounts = new Map<string, { name: string; stops: number; lines: Set<string> }>();
    for (const s of stopsWithCommunes) {
      if (!s.commune) continue;
      const cn = norm(s.commune);
      if (cn.length < 3 || !qNorm.includes(cn)) continue;
      let entry = communeCounts.get(cn);
      if (!entry) {
        entry = { name: s.commune, stops: 0, lines: new Set() };
        communeCounts.set(cn, entry);
      }
      entry.stops += 1;
      for (const r of s.routes || []) entry.lines.add(r.shortName);
    }
    const matchedCommunes = Array.from(communeCounts.values())
      .slice(0, 4)
      .map((c) => ({ commune: c.name, stopsCount: c.stops, lines: Array.from(c.lines).slice(0, 20) }));

    const allRoutes = gtfsData.routes || [];
    const activeRoutesTodayList = allRoutes.filter(isRouteActiveToday).map((r: any) => r.shortName);
    const inactiveRoutesTodayList = activeRouteIds
      ? allRoutes.filter((r: any) => !isRouteActiveToday(r)).map((r: any) => r.shortName)
      : [];

    const serviceDayLabel = gtfsData.serviceDayLabel || getTodayGtfsDateStrings().dayLabelFr;
    const parisDateTime = getParisDateTimeLabel();

    const rawSourceLabel: 'GPS en direct' | 'Estimé' | 'Théorique' | 'Flux temps réel absent' = !realtime
      ? 'Flux temps réel absent'
      : realtime.isTheoretical
      ? 'Théorique'
      : hasVerifiedRealtime
      ? 'GPS en direct'
      : realtime.vehicles.length > 0
      ? 'Estimé'
      : 'Flux temps réel absent';

    const dataSourceLabel = resolveSafeDataSourceLabel({
      dataSourceLabel: rawSourceLabel,
      verifiedRealtime: hasVerifiedRealtime,
      realtimeTimestamp: realtimeTimestampIso,
    });

    const webStatusLabel: 'Web officiel' | 'Statique / hors-ligne' = allowWebSearch
      ? 'Web officiel'
      : 'Statique / hors-ligne';

    const officialPortalByCity: Record<string, string> = {
      angers: 'https://www.irigo.fr/plans-et-horaires/plans-du-reseau',
      saumur: 'https://ogalo-saumurvaldeloire.fr/ogalo-bus/plan/',
      cholet: 'https://www.choletbus.fr/se-deplacer/plans/',
      nantes: 'https://naolib.fr/fr/transports-en-commun/tram-bus-navibus',
      lemans: 'https://www.setram.fr/se-deplacer/plans/',
      rennes: 'https://www.star.fr/se-deplacer/plans-du-reseau',
      laroche: 'https://www.impulsyon.fr/se-deplacer/plans-du-reseau',
      montpellier: 'https://www.tam-voyages.com/',
      paris: 'https://www.iledefrance-mobilites.fr/plans',
      aleop: 'https://aleop.paysdelaloire.fr/se-deplacer/plans-des-lignes',
    };
    const officialPortalUrl = officialPortalByCity[provider.config.id] || 'https://transport.data.gouv.fr/';

    // Deterministic handler 1: ordered stop list directly from loaded GTFS data ("liste des arrêts ligne 7")
    const stopListLineQuery = matchStopListIntent(userMessage);
    if (stopListLineQuery) {
      const targetRoute = allRoutes.find(
        (r: any) =>
          normalizeTransitText(r.shortName) === normalizeTransitText(stopListLineQuery) ||
          normalizeTransitText(r.id) === normalizeTransitText(stopListLineQuery)
      );
      const generatedAtNow = new Date().toISOString();
      if (!targetRoute) {
        sendChunk({
          meta: {
            dataSourceLabel: 'Théorique',
            verifiedRealtime: false,
            verifiedSources: [],
            webSearchUsed: false,
            webStatusLabel,
            routeStopsIncomplete: true,
            generatedAt: generatedAtNow,
          },
        });
        sendChunk({
          text: `La ligne **${stopListLineQuery}** n’existe pas dans les données GTFS chargées pour ${provider.config.networkName} (${provider.config.name}).\n\nDonnées incomplètes — consultez le portail officiel : ${officialPortalUrl}`,
        });
        sendChunk({ done: true });
        return res.end();
      }

      const stopById = new Map<string, any>();
      for (const s of stopsWithCommunes) {
        stopById.set(s.id, s);
      }

      const dirs = [0, 1]
        .map((dirId) => ({ dirId, info: targetRoute.directions?.[dirId] }))
        .filter((d) => d.info && Array.isArray(d.info.stopIds) && d.info.stopIds.length > 0);

      if (dirs.length === 0) {
        sendChunk({
          meta: {
            dataSourceLabel: 'Théorique',
            verifiedRealtime: false,
            verifiedSources: [],
            webSearchUsed: false,
            webStatusLabel,
            routeStopsIncomplete: true,
            generatedAt: generatedAtNow,
          },
        });
        sendChunk({
          text: `Données incomplètes pour la ligne **${targetRoute.shortName}** (${targetRoute.longName || ''}) : la liste ordonnée des arrêts n’est pas disponible dans le jeu GTFS chargé.\n\nSource officielle : ${officialPortalUrl}`,
        });
        sendChunk({ done: true });
        return res.end();
      }

      const blocks: string[] = [
        `Arrêts de la ligne **${targetRoute.shortName}** (${targetRoute.longName || provider.config.networkName}) — source GTFS chargée :`,
      ];
      for (const { dirId, info } of dirs) {
        const resolvedStops = info.stopIds
          .map((sid: string) => stopById.get(sid))
          .filter(Boolean);
        const dirLabel = info.headsign ? `Sens ${dirId === 0 ? 'A' : 'B'} → ${info.headsign}` : `Sens ${dirId === 0 ? 'A' : 'B'}`;
        if (resolvedStops.length === 0) {
          blocks.push(`**${dirLabel}** : Données incomplètes (${info.stopIds.length} identifiants non résolus).`);
        } else {
          const lineText = resolvedStops
            .map((s: any) => (s.commune ? `${s.name} (${s.commune})` : s.name))
            .join(' → ');
          blocks.push(`**${dirLabel}** (${resolvedStops.length} arrêts) :\n${lineText}`);
        }
      }
      blocks.push(`Source statique officielle : ${officialPortalUrl}`);

      sendChunk({
        meta: {
          dataSourceLabel: 'Théorique',
          verifiedRealtime: false,
          verifiedSources: allowWebSearch
            ? [
                {
                  url: officialPortalUrl,
                  title: `${provider.config.networkName} — Plans & lignes officiels`,
                  domain: new URL(officialPortalUrl).hostname.replace(/^www\./, ''),
                  fetchedAt: generatedAtNow,
                },
              ]
            : [],
          webSearchUsed: allowWebSearch,
          webStatusLabel,
          generatedAt: generatedAtNow,
        },
      });
      sendChunk({ text: blocks.join('\n\n') });
      sendChunk({ done: true });
      return res.end();
    }

    // Deterministic handler 2: refuse to guess when user asks about an unmatched/ambiguous stop (e.g. Patureaux)
    const itineraryIntentPreCheck = parseItineraryIntent(userMessage);
    if (
      !itineraryIntentPreCheck &&
      matchedStops.length === 0 &&
      (stopEval.unmatchedTerm || (stopEval.suggestions.length > 0 && /\b(arret|station|passage|horaire|depart|prochain)\b/.test(qNorm)))
    ) {
      const generatedAtNow = new Date().toISOString();
      const hasSugg = stopEval.suggestions.length > 0;
      const msgLines: string[] = [
        stopEval.unmatchedTerm
          ? `Aucun arrêt exact trouvé pour « **${stopEval.unmatchedTerm}** » sur le réseau ${provider.config.networkName}. Je refuse toute approximation et n’invente aucun horaire ni badge GPS.`
          : `L’arrêt demandé n’a pas pu être associé de façon certaine sur ${provider.config.networkName}.`,
      ];
      if (hasSugg) {
        msgLines.push(
          `Arrêts proches dans les données locales : ${stopEval.suggestions
            .map((s) => (s.commune ? `**${s.name}** (${s.commune})` : `**${s.name}**`))
            .join(', ')}. Cliquez sur un arrêt ci-dessous pour consulter ses vraies données.`
        );
      } else {
        msgLines.push(`Vérifiez l’orthographe exacte ou consultez le plan officiel : ${officialPortalUrl}`);
      }

      sendChunk({
        meta: {
          dataSourceLabel: 'Flux temps réel absent',
          verifiedRealtime: false,
          verifiedSources: [],
          webSearchUsed: false,
          webStatusLabel,
          stopSuggestions: stopEval.suggestions,
          generatedAt: generatedAtNow,
        },
      });
      sendChunk({ text: msgLines.join('\n\n') });
      sendChunk({ done: true });
      return res.end();
    }

    // Detect & calculate real itinerary if the user asks how to go from A to B
    const itineraryIntent = parseItineraryIntent(userMessage);
    let computedItineraryPayload: any = null;
    let topItineraryToEmit: any = null;

    if (itineraryIntent) {
      const itinRes = await computeCityItineraries(provider, {
        from: itineraryIntent.from,
        to: itineraryIntent.to,
        gtfsData,
        realtimeData: realtime,
      });

      if (itinRes.ok && itinRes.itineraries.length > 0) {
        const annotated = itinRes.itineraries.map((it: any) => {
          const transitLegs = (it.legs || []).filter((l: any) => l.type === 'transit');
          const closedLines: string[] = [];
          for (const leg of transitLegs) {
            const matchesActive =
              !activeRouteIds ||
              activeRouteIds.has(String(leg.routeId || '')) ||
              activeRouteIds.has(String(leg.routeId || '').replace(/^0+/, '')) ||
              (realtime?.vehicles || []).some(
                (v: any) => v.routeId === leg.routeId || v.routeShortName === leg.routeShortName
              );
            if (!matchesActive && leg.routeShortName && !closedLines.includes(leg.routeShortName)) {
              closedLines.push(leg.routeShortName);
            }
          }
          return {
            itinerary: it,
            allLinesRunToday: closedLines.length === 0,
            closedLinesToday: closedLines,
          };
        });

        annotated.sort((a: any, b: any) => {
          if (a.allLinesRunToday !== b.allLinesRunToday) return a.allLinesRunToday ? -1 : 1;
          if (a.itinerary.transfersCount !== b.itinerary.transfersCount) {
            return a.itinerary.transfersCount - b.itinerary.transfersCount;
          }
          return a.itinerary.totalDurationMinutes - b.itinerary.totalDurationMinutes;
        });

        topItineraryToEmit = annotated[0].itinerary;
        computedItineraryPayload = {
          found: true,
          fromStop: itinRes.from,
          toStop: itinRes.to,
          options: annotated.slice(0, 3).map((entry: any) => ({
            durationMin: entry.itinerary.totalDurationMinutes,
            transfers: entry.itinerary.transfersCount,
            allLinesRunToday: entry.allLinesRunToday,
            closedLinesToday: entry.closedLinesToday,
            steps: (entry.itinerary.legs || []).map((l: any) =>
              l.type === 'walk'
                ? `Marche ${l.durationMinutes} min (${l.distanceMeters || ''} m) de ${l.fromStopName} à ${l.toStopName}`
                : `${l.mode === 'tram' ? 'Tram' : 'Bus'} ${l.routeShortName} (${l.headsign || ''}) : ${l.fromStopName} → ${l.toStopName} (${l.durationMinutes} min)`
            ),
            nextDepartures: (entry.itinerary.nextDepartures || []).slice(0, 2).map((d: any) =>
              `${d.time} (dans ${d.waitMinutes} min${d.isRealtime ? ', temps réel' : ', théorique'})`
            ),
          })),
        };
      } else {
        computedItineraryPayload = {
          found: false,
          requestedFrom: itineraryIntent.from,
          requestedTo: itineraryIntent.to,
          note: itinRes.ok ? 'Aucun trajet trouvé' : itinRes.error,
        };
      }
    }

    if (topItineraryToEmit) {
      sendChunk({ itinerary: topItineraryToEmit });
    }

    const useWebSearch = shouldUseOfficialWebSearch(
      qNorm,
      allowWebSearch,
      matchedDevNetworks.length > 0,
      Boolean(itineraryIntent)
    );

    const contextObj = {
      city: provider.config.name,
      network: provider.config.networkName,
      canonicalReferenceModel: 'Angers / Irigo',
      dataSourceLabel,
      dateTimeEuropeParis: parisDateTime,
      serviceDayLabel,
      screenContext,
      catalogOverview: {
        liveNetworksCount: LIVE_NETWORK_CATALOG.length,
        devNetworksCount: DEV_NETWORK_CATALOG.length,
        matchedLiveNetworks,
        matchedDevNetworks: matchedDevNetworks.map((n) => ({
          ...n,
          status: 'En cours de développement',
        })),
      },
      activeFleet: realtime
        ? {
            total: realtime.vehicles.length,
            trams: realtime.tramCount,
            buses: realtime.busCount,
            isTheoretical: realtime.isTheoretical,
          }
        : null,
      activeRoutesToday: activeRoutesTodayList.slice(0, 80),
      inactiveRoutesTodayCount: inactiveRoutesTodayList.length,
      inactiveRoutesTodaySample: inactiveRoutesTodayList.slice(0, 60),
      activeAlerts: (alerts || []).slice(0, 6).map((a: any) => ({
        header: a.header,
        description: a.description?.slice(0, 200),
        routes: (a.routes || []).map((r: any) => r.shortName),
        severity: a.severity,
      })),
      computedItinerary: computedItineraryPayload,
      matchedRoutes,
      matchedStops: stopSchedulesContext,
      matchedCommunes,
      totalNetworkRoutes: allRoutes.length,
      totalNetworkStops: stopsWithCommunes.length,
    };

    const generatedAt = new Date().toISOString();

    const buildGroundedFallbackReply = (noOfficialSource = false) => {
      if (matchedDevNetworks.length > 0) {
        const list = matchedDevNetworks.map((n) => `${n.name} (${n.networkName})`).join(', ');
        return `Dans Mouv49, ${list} est actuellement **En cours de développement** (aucun flux temps réel intégré pour le moment). Les 10 réseaux actifs en direct prennent **Angers / Irigo** comme modèle canonique. Vous pouvez épingler ${list} depuis le sélecteur de villes pour suivre son arrivée.`;
      }
      if (computedItineraryPayload?.found && computedItineraryPayload.options?.length > 0) {
        const best = computedItineraryPayload.options[0];
        const parts: string[] = [
          `Itinéraire de **${computedItineraryPayload.fromStop}** à **${computedItineraryPayload.toStop}** (environ ${best.durationMin} min, ${best.transfers === 0 ? 'direct' : `${best.transfers} correspondance(s)`}) :`,
          ...best.steps.map((s: string) => `- ${s}`),
        ];
        if (!best.allLinesRunToday && best.closedLinesToday?.length > 0) {
          parts.push(`Attention : la ligne ${best.closedLinesToday.join(', ')} ne circule pas ce ${serviceDayLabel}.`);
        }
        parts.push(`Source : **${dataSourceLabel}**.`);
        return parts.join('\n');
      }
      if (computedItineraryPayload && !computedItineraryPayload.found) {
        return `Je n’ai pas trouvé de trajet entre « ${computedItineraryPayload.requestedFrom} » et « ${computedItineraryPayload.requestedTo} » sur le réseau ${provider.config.networkName}. Essayez avec les noms exacts d’arrêts.`;
      }
      const lines: string[] = [
        `Réseau ${provider.config.networkName} (${provider.config.name}) — ${parisDateTime} · Source : **${dataSourceLabel}**. ${
          realtime ? `${realtime.vehicles.length} véhicules suivis (${realtime.tramCount} tramways/métros, ${realtime.busCount} bus).` : 'Flux temps réel actuellement absent.'
        }`,
      ];
      if (matchedRoutes.length > 0) {
        lines.push(
          matchedRoutes
            .map((mr: any) =>
              mr.runsToday
                ? `Ligne ${mr.shortName} (${mr.longName}) : en service ce ${serviceDayLabel}, ${mr.activeVehicles} véhicule(s) en circulation.`
                : `Ligne ${mr.shortName} (${mr.longName}) : ne circule pas ce ${serviceDayLabel}.`
            )
            .join('\n')
        );
      }
      if (stopSchedulesContext.length > 0) {
        for (const sc of stopSchedulesContext) {
          const closedInfo =
            sc.inactiveLinesToday.length > 0
              ? ` (lignes hors service ce ${serviceDayLabel} : ${sc.inactiveLinesToday.join(', ')})`
              : '';
          const corrInfo =
            sc.correspondencesAtStop.length > 1
              ? ` Correspondances : ${sc.correspondencesAtStop.join(', ')}.`
              : '';
          if (sc.nextDepartures.length > 0) {
            const list = sc.nextDepartures
              .slice(0, 3)
              .map(
                (d: any) =>
                  `Ligne ${d.line} vers ${d.headsign} à ${d.time} (dans ${d.waitMin} min${d.realtime ? ', GPS' : ', Théorique'})`
              )
              .join(' · ');
            lines.push(`Arrêt ${sc.stopName} : ${list}.${corrInfo}${closedInfo}`);
          } else {
            lines.push(`Arrêt ${sc.stopName} : aucun passage prévu actuellement.${corrInfo}${closedInfo}`);
          }
        }
      }
      if (alerts.length > 0) {
        lines.push(
          `Perturbations officielles actives (${alerts.length}) : ${alerts
            .slice(0, 3)
            .map((a: any) => a.header)
            .join(' ; ')}.`
        );
      } else {
        lines.push('Aucune perturbation officielle signalée dans le flux du réseau.');
      }
      if (noOfficialSource) {
        lines.push('Aucune source officielle externe supplémentaire vérifiable n’a été trouvée pour cette demande.');
      }
      return lines.join('\n\n');
    };

    const baseMeta = {
      dataSourceLabel,
      verifiedRealtime: hasVerifiedRealtime,
      realtimeTimestamp: realtimeTimestampIso,
      webStatusLabel,
      stopSuggestions: stopEval.suggestions.length > 0 ? stopEval.suggestions : undefined,
      networkStatusLabel: matchedDevNetworks.length > 0 ? 'En cours de développement' : 'live',
      generatedAt,
    };

    const sanitizeOut = (raw: string) =>
      sanitizeRealtimeClaims(stripRepetitiveAssistantPrefix(raw), hasVerifiedRealtime);

    // Serve cached official web grounding immediately when available
    if (useWebSearch) {
      const cacheKey = `${provider.config.id}:${qNorm}`;
      const cached = WEB_GROUNDING_CACHE.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        sendChunk({
          meta: {
            ...baseMeta,
            verifiedSources: cached.sources.map((s) => ({ ...s, cached: true })),
            webSearchUsed: true,
            webSearchNoOfficialSource: cached.sources.length === 0,
            generatedAt: cached.fetchedAt,
          },
        });
        sendChunk({ text: sanitizeOut(cached.text) });
        sendChunk({ done: true });
        return res.end();
      }
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      sendChunk({
        meta: {
          ...baseMeta,
          verifiedSources: [],
          webSearchUsed: false,
          webSearchNoOfficialSource: useWebSearch,
        },
      });
      sendChunk({ text: sanitizeOut(buildGroundedFallbackReply(useWebSearch)) });
      sendChunk({ done: true });
      return res.end();
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const conversationText = history
      .map((m: any) => `${m.role === 'user' ? 'Voyageur' : 'Assistant'}: ${String(m.text || '')}`)
      .join('\n');

    const promptInput = [
      `DONNÉES RÉSEAU OFFICIELLES & TEMPS RÉEL (${contextObj.city} / ${contextObj.network}) :`,
      JSON.stringify(contextObj),
      conversationText ? `\nHISTORIQUE RÉCENT :\n${conversationText}` : '',
      useWebSearch
        ? `\nCONSIGNE DE VÉRIFICATION WEB OFFICIELLE : Si tu effectues une recherche web, fie-toi uniquement aux sources officielles (transport.data.gouv.fr, data.gouv.fr, sites officiels des réseaux et opérateurs, notices GTFS/GTFS-RT) et cite leurs URL exactes. Si aucune source officielle vérifiable n'existe, indique-le explicitement.`
        : `\nMODE STATIQUE / HORS-LIGNE : Ne cite aucune source web non fournie et indique clairement si une donnée temps réel est absente.`,
      `\nQUESTION DU VOYAGEUR :\n${userMessage}`,
    ]
      .filter(Boolean)
      .join('\n');

    const baseGuardrails =
      'Règles strictes : commence DIRECTEMENT par la réponse utile sans jamais dire « Bonjour », « Je suis l’Assistant Mouv49 » ou te présenter. N’invente JAMAIS d’horaire, de passage, d’arrêt, de ligne, de travaux ou de perturbation synthétique. N’écris JAMAIS « GPS en direct » si verifiedRealtime est faux ; précise « Théorique » ou « Flux temps réel absent ». Si un arrêt demandé ne figure pas exactement dans matchedStops, refuse toute approximation et signale-le. Pour les réseaux du catalogue marqués « En cours de développement », dis-le exactement ainsi. Angers / Irigo est le modèle canonique. Ne cite jamais de noms de champs JSON techniques. ACTIONS UI : si le voyageur demande une commande d’interface (thème clair/sombre/auto, changer de ville, afficher/ajouter/effacer des lignes sur la carte, caméra pitch 0–85° ou bearing 0–360°, ouvrir un onglet carte/ecran/lignes/perturbations/trajets), termine ta réponse par une balise unique <mouv_actions>[{"type":"..."}]</mouv_actions> contenant un tableau JSON valide avec les types autorisés (set_theme, select_city, toggle_lines, set_camera, navigate_tab).';

    const systemInstruction = computedItineraryPayload?.found
      ? `Compagnon mobilité Mouv49 en français (réponse directe, claire, 2 à 6 lignes concises). Base-toi EXCLUSIVEMENT sur les données JSON fournies : date/heure Europe/Paris, itinéraire calculé, alternatives et lignes réellement en service aujourd’hui. Présente en priorité la première option étape par étape (lignes, arrêts de montée/correspondance/descente, durée estimée), puis mentionne brièvement les alternatives cohérentes si présentes, signale honnêtement si une option inclut une ligne qui ne circule pas aujourd’hui, et invite brièvement à cliquer sur « Voir sur la carte » sous le message. ${baseGuardrails}`
      : `Compagnon mobilité Mouv49 en français (réponse directe, claire, 2 à 5 phrases concises). Adapte ta réponse au contexte de l’écran actif si fourni : si une perturbation officielle touche une ligne consultée, propose uniquement des lignes de repli réellement actives dans les données JSON. Base-toi uniquement sur les données JSON fournies (correspondances, lignes actives/inactives du jour, arrêts, horaires réels vérifiés ou théoriques, alertes officielles, statut live vs En cours de développement)${
          useWebSearch ? ' et uniquement sur des sources officielles vérifiables (transport.data.gouv.fr, open data, sites opérateurs)' : ''
        }. Ne mentionne jamais de bouton « Voir sur la carte » lorsqu’aucun itinéraire n’est calculé. ${baseGuardrails}`;

    let clientAborted = false;
    req.on('close', () => {
      if (!res.writableEnded) {
        clientAborted = true;
      }
    });

    // Grounded official web search path (non-streaming to inspect and verify url_citation annotations cleanly before display)
    if (useWebSearch) {
      const modelsToTry: { model: string; timeoutMs: number }[] =
        Date.now() < hydrogenUnavailableUntilMs
          ? [{ model: 'gemini-3.5-flash-lite', timeoutMs: 14000 }]
          : [
              { model: 'gemini-4-hydrogen', timeoutMs: 10000 },
              { model: 'gemini-3.5-flash-lite', timeoutMs: 14000 },
            ];

      let completed = false;
      for (const { model, timeoutMs } of modelsToTry) {
        if (clientAborted) break;
        const controller = new AbortController();
        let timedOut = false;
        const onReqClose = () => {
          if (!res.writableEnded) controller.abort();
        };
        req.on('close', onReqClose);
        const timer = setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs);
        try {
          const interaction = await ai.interactions.create(
            {
              model,
              system_instruction: systemInstruction,
              input: promptInput,
              tools: [{ type: 'google_search' }],
              store: false,
            },
            { signal: controller.signal }
          );
          clearTimeout(timer);
          req.off('close', onReqClose);
          const replyText = sanitizeOut((interaction as any)?.output_text?.trim() || '');
          const verifiedSources = extractOfficialSources(interaction, generatedAt);
          if (replyText) {
            const finalText =
              verifiedSources.length === 0
                ? `${replyText}\n\n*(Aucune source officielle externe vérifiable n’a été rattachée à cette vérification ; données issues du flux Mouv49 : ${dataSourceLabel}.)*`
                : replyText;
            WEB_GROUNDING_CACHE.set(`${provider.config.id}:${qNorm}`, {
              text: finalText,
              sources: verifiedSources,
              fetchedAt: generatedAt,
              expiresAt: Date.now() + WEB_GROUNDING_TTL_MS,
            });
            sendChunk({
              meta: {
                ...baseMeta,
                verifiedSources,
                webSearchUsed: true,
                webSearchNoOfficialSource: verifiedSources.length === 0,
              },
            });
            sendChunk({ text: finalText });
            completed = true;
            break;
          }
        } catch (modelErr: any) {
          clearTimeout(timer);
          req.off('close', onReqClose);
          if (clientAborted) break;
          const isAbort =
            timedOut ||
            controller.signal.aborted ||
            modelErr?.name === 'AbortError' ||
            /abort/i.test(String(modelErr?.message || ''));
          if (model === 'gemini-4-hydrogen') {
            hydrogenUnavailableUntilMs = Date.now() + (isAbort ? 90 * 1000 : 3 * 60 * 1000);
          }
          if (!isAbort) {
            console.warn(`[Chat Web] ${model} fallback:`, modelErr?.message || modelErr);
          }
        }
      }

      if (clientAborted) return res.end();
      if (!completed) {
        sendChunk({
          meta: {
            ...baseMeta,
            verifiedSources: [],
            webSearchUsed: true,
            webSearchNoOfficialSource: true,
          },
        });
        sendChunk({ text: sanitizeOut(buildGroundedFallbackReply(true)) });
      }
      sendChunk({ done: true });
      return res.end();
    }

    // Standard real-time streaming path grounded strictly on live GTFS / GTFS-RT data
    sendChunk({
      meta: {
        ...baseMeta,
        verifiedSources: [],
        webSearchUsed: false,
      },
    });

    const modelsToTry: { model: string; timeoutMs: number }[] =
      Date.now() < hydrogenUnavailableUntilMs
        ? [{ model: 'gemini-3.5-flash-lite', timeoutMs: 12000 }]
        : [
            { model: 'gemini-4-hydrogen', timeoutMs: 6500 },
            { model: 'gemini-3.5-flash-lite', timeoutMs: 12000 },
          ];
    let streamedAnyText = false;
    let firstBuffer = '';
    let prefixFlushed = false;

    for (const { model, timeoutMs } of modelsToTry) {
      if (clientAborted) break;
      const controller = new AbortController();
      let timedOut = false;
      const onReqClose = () => {
        if (!res.writableEnded) controller.abort();
      };
      req.on('close', onReqClose);
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
      try {
        const stream = await ai.interactions.create(
          {
            model,
            system_instruction: systemInstruction,
            input: promptInput,
            stream: true,
            store: false,
          },
          { signal: controller.signal }
        );

        for await (const chunk of stream as any) {
          if (clientAborted) break;
          if (
            (chunk?.event_type === 'step.delta' || chunk?.event_type === 'content.delta') &&
            chunk?.delta?.type === 'text' &&
            typeof chunk?.delta?.text === 'string' &&
            chunk.delta.text.length > 0
          ) {
            streamedAnyText = true;
            if (!prefixFlushed) {
              firstBuffer += chunk.delta.text;
              if (firstBuffer.length >= 120 || firstBuffer.includes('\n')) {
                prefixFlushed = true;
                sendChunk({ text: sanitizeOut(firstBuffer) });
                firstBuffer = '';
              }
            } else {
              sendChunk({ text: sanitizeRealtimeClaims(chunk.delta.text, hasVerifiedRealtime) });
            }
          }
        }
        clearTimeout(timer);
        req.off('close', onReqClose);
        if (clientAborted) break;
        if (firstBuffer.length > 0) {
          sendChunk({ text: sanitizeOut(firstBuffer) });
          firstBuffer = '';
        }
        if (streamedAnyText) break;
      } catch (modelErr: any) {
        clearTimeout(timer);
        req.off('close', onReqClose);
        if (clientAborted) break;
        const isAbort =
          timedOut ||
          controller.signal.aborted ||
          modelErr?.name === 'AbortError' ||
          /abort/i.test(String(modelErr?.message || ''));
        if (model === 'gemini-4-hydrogen') {
          hydrogenUnavailableUntilMs = Date.now() + (isAbort ? 90 * 1000 : 3 * 60 * 1000);
        }
        if (!isAbort) {
          console.warn(`[Chat] ${model} fallback:`, modelErr?.message || modelErr);
        }
        if (streamedAnyText) break;
      }
    }

    if (clientAborted) return res.end();
    if (!streamedAnyText) {
      sendChunk({ text: sanitizeOut(buildGroundedFallbackReply(false)) });
    }
    sendChunk({ done: true });
    return res.end();
  } catch (err: any) {
    console.warn('[Chat] Streaming error:', err?.message || err);
    sendChunk({
      meta: {
        dataSourceLabel: 'Flux temps réel absent',
        verifiedSources: [],
        webSearchUsed: false,
        generatedAt: new Date().toISOString(),
      },
    });
    sendChunk({
      text: 'Impossible de contacter les données temps réel du réseau pour le moment. Aucune alerte ni horaire n’a été inventé. Réessayez dans un instant ou consultez vos données enregistrées localement.',
    });
    sendChunk({ done: true });
    return res.end();
  }
});

// Serve MapLibre worker directly without Vite HMR transform (fixes /@vite/client crash inside Web Worker)
const maplibreWorkerPath = path.join(__dirname, 'node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs');
app.get('/vendor/maplibre-gl-worker.mjs', (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  if (fs.existsSync(maplibreWorkerPath)) {
    return res.sendFile(maplibreWorkerPath);
  }
  const publicWorkerPath = path.join(__dirname, 'public/vendor/maplibre-gl-worker.mjs');
  if (fs.existsSync(publicWorkerPath)) {
    return res.sendFile(publicWorkerPath);
  }
  return res.status(404).end();
});

// Vite integration
async function startServer() {
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(__dirname, 'dist/index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Server] Irigo Angers Live Transit running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[Server] Failed to start:', err);
  process.exit(1);
});
