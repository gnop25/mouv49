import GtfsRealtimeBindings from 'gtfs-realtime-bindings';
import {
  buildTheoreticalVehicles,
  CityConfig,
  CityProvider,
  loadOrBuildCityGtfs,
  BuildGtfsOptions,
  RealtimeSnapshot,
  StaticNetworkData,
} from './types';

export interface GtfsRtEndpoints {
  vehiclePositionsUrl?: string;
  tripUpdatesUrl?: string;
  alertsUrl?: string;
}

function resolveRoute(routesById: Map<string, any>, rawRouteId: string) {
  if (!rawRouteId) return null;
  return (
    routesById.get(rawRouteId) ||
    routesById.get(rawRouteId.replace(/^0+/, '')) ||
    routesById.get(rawRouteId.split(':').pop() || rawRouteId) ||
    null
  );
}

export async function fetchGtfsRtSnapshot(
  staticData: StaticNetworkData,
  endpoints: GtfsRtEndpoints
): Promise<RealtimeSnapshot> {
  const now = Date.now();
  const routesById = new Map<string, any>();
  for (const r of staticData.routes) {
    routesById.set(r.id, r);
    routesById.set(r.shortName, r);
    routesById.set(String(r.id).replace(/^0+/, ''), r);
  }
  const stopsById = new Map<string, any>(staticData.stops.map((s) => [s.id, s]));

  const [vpRes, tuRes] = await Promise.allSettled([
    endpoints.vehiclePositionsUrl
      ? fetch(endpoints.vehiclePositionsUrl, {
          cache: 'no-store',
          headers: { Accept: 'application/octet-stream', 'Cache-Control': 'no-cache' },
          signal: AbortSignal.timeout(9000),
        })
      : Promise.resolve(null),
    endpoints.tripUpdatesUrl
      ? fetch(endpoints.tripUpdatesUrl, {
          cache: 'no-store',
          headers: { Accept: 'application/octet-stream', 'Cache-Control': 'no-cache' },
          signal: AbortSignal.timeout(9000),
        })
      : Promise.resolve(null),
  ]);

  const tripUpdates = new Map<string, any>();
  if (tuRes.status === 'fulfilled' && tuRes.value && tuRes.value.ok) {
    try {
      const buf = await tuRes.value.arrayBuffer();
      const feed = GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(new Uint8Array(buf));
      for (const ent of feed.entity) {
        if (ent.tripUpdate?.trip?.tripId) {
          tripUpdates.set(ent.tripUpdate.trip.tripId, ent.tripUpdate);
        }
      }
    } catch (e) {
      console.warn('[GTFS-RT] TripUpdates decode error:', e);
    }
  }

  const vehicles: any[] = [];
  let tramCount = 0;
  let busCount = 0;
  let timestamp = Math.floor(now / 1000);
  let isTheoretical = false;

  if (vpRes.status === 'fulfilled' && vpRes.value && vpRes.value.ok) {
    try {
      const buf = await vpRes.value.arrayBuffer();
      const feed = GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(new Uint8Array(buf));
      if (feed.header?.timestamp) timestamp = Number(feed.header.timestamp);

      for (const entity of feed.entity) {
        const v = entity.vehicle;
        if (!v?.position || v.position.latitude == null || v.position.longitude == null) continue;
        const rawRouteId = v.trip?.routeId || '';
        const route = resolveRoute(routesById, rawRouteId);
        const routeType = route ? route.type : 3;
        if (routeType === 0 || routeType === 1) tramCount++;
        else busCount++;

        const tripId = v.trip?.tripId || '';
        const tripShapes = staticData.tripShapes || {};
        const shapeId =
          (tripId &&
            (tripShapes[tripId] ||
              tripShapes[tripId.split(':').pop() || ''] ||
              '')) ||
          '';
        const tu = tripId ? tripUpdates.get(tripId) : null;
        let delaySeconds = 0;
        let nextStopId = '';
        let nextStopName = '';
        let nextStopTime: number | null = null;

        if (tu?.stopTimeUpdate?.length) {
          const nextStu =
            tu.stopTimeUpdate.find((stu: any) => {
              const t = stu.arrival?.time || stu.departure?.time;
              return t && Number(t) * 1000 > now - 60000;
            }) || tu.stopTimeUpdate[0];
          if (nextStu) {
            nextStopId = nextStu.stopId || '';
            nextStopName = stopsById.get(nextStopId)?.name || '';
            const t = nextStu.arrival?.time || nextStu.departure?.time;
            if (t) nextStopTime = Number(t);
            delaySeconds = Number(nextStu.arrival?.delay ?? nextStu.departure?.delay ?? 0);
          }
        }

        const directionId = v.trip?.directionId != null ? Number(v.trip.directionId) : undefined;
        const currentStopId = v.stopId || '';
        const currentStopName = stopsById.get(currentStopId)?.name || '';
        const headsign =
          (directionId != null ? route?.directions?.[directionId]?.headsign : route?.directions?.[0]?.headsign) ||
          route?.longName ||
          '';
        const vTs = v.timestamp ? Number(v.timestamp) : Math.floor(now / 1000);
        const livePing = Math.floor(now / 1000) - vTs <= 120;
        const rawStatus = v.currentStatus as number | string | null | undefined;
        const currentStatus =
          rawStatus === 0 || rawStatus === 'INCOMING_AT'
            ? 'INCOMING_AT'
            : rawStatus === 1 || rawStatus === 'STOPPED_AT'
              ? 'STOPPED_AT'
              : 'IN_TRANSIT_TO';

        vehicles.push({
          id: entity.id || `v-${vehicles.length}`,
          vehicleId: v.vehicle?.id || entity.id?.replace('vehicle:', '') || String(vehicles.length),
          routeId: route ? route.id : rawRouteId,
          routeShortName: route ? route.shortName : rawRouteId,
          routeLongName: route ? route.longName : '',
          routeColor: route ? route.color : '#008E8C',
          routeTextColor: route ? route.textColor : '#FFFFFF',
          routeType,
          category: route ? route.category : routeType === 0 ? 'tram' : 'majeure',
          tripId,
          shapeId,
          directionId: directionId ?? 0,
          headsign,
          latitude: v.position.latitude,
          longitude: v.position.longitude,
          bearing: v.position.bearing || 0,
          speed:
            v.position.speed != null
              ? Number(v.position.speed) > 0.2
                ? Math.round(Number(v.position.speed) * 3.6)
                : currentStatus === 'STOPPED_AT'
                  ? 0
                  : null
              : null,
          currentStopId,
          currentStopName,
          currentStatus,
          timestamp: vTs,
          delaySeconds,
          delayMinutes: Math.round(delaySeconds / 60),
          delayStatus: delaySeconds > 120 ? 'delayed' : delaySeconds < -60 ? 'early' : 'on_time',
          nextStopId,
          nextStopName,
          nextStopTime,
          isLiveGps: livePing,
          isTheoretical: false,
          dataSource: livePing ? 'live_gps' : 'historical_trend',
          confidenceLevel: livePing ? 'high' : 'estimated',
        });
      }
    } catch (e) {
      console.warn('[GTFS-RT] VehiclePositions decode error:', e);
    }
  }

  if (vehicles.length === 0) {
    const theo = buildTheoreticalVehicles(staticData, 260);
    isTheoretical = true;
    tramCount = theo.filter((v) => v.routeType === 0 || v.routeType === 1).length;
    busCount = theo.length - tramCount;
    return { vehicles: theo, tripUpdates, timestamp, tramCount, busCount, lastFetched: now, isTheoretical };
  }

  return { vehicles, tripUpdates, timestamp, tramCount, busCount, lastFetched: now, isTheoretical };
}

const HTML_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  rsquo: "'",
  lsquo: "'",
  ldquo: '"',
  rdquo: '"',
  ndash: '-',
  mdash: '—',
  hellip: '...',
  euro: '€',
  agrave: 'à',
  acirc: 'â',
  auml: 'ä',
  ccedil: 'ç',
  eacute: 'é',
  egrave: 'è',
  ecirc: 'ê',
  euml: 'ë',
  icirc: 'î',
  iuml: 'ï',
  ocirc: 'ô',
  ouml: 'ö',
  oelig: 'œ',
  ugrave: 'ù',
  ucirc: 'û',
  uuml: 'ü',
  Agrave: 'À',
  Eacute: 'É',
  Egrave: 'È',
  Ecirc: 'Ê',
  Ccedil: 'Ç',
};

export function cleanAlertText(raw?: string): string {
  if (!raw) return '';
  let text = String(raw);
  text = text
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*li[^>]*>/gi, '\n• ')
    .replace(/<\/\s*(p|div|h[1-6]|tr|ul|ol)\s*>/gi, '\n')
    .replace(/<\/\s*li\s*>/gi, '')
    .replace(/<[^>]+>/g, '');

  text = text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (_m, ent: string) => {
    if (ent.startsWith('#x') || ent.startsWith('#X')) {
      const code = parseInt(ent.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    }
    if (ent.startsWith('#')) {
      const code = parseInt(ent.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    }
    return HTML_ENTITIES[ent] ?? ' ';
  });

  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function fetchGtfsRtAlerts(staticData: StaticNetworkData, alertsUrl?: string): Promise<any[]> {
  if (!alertsUrl) return [];
  try {
    const res = await fetch(alertsUrl, { headers: { Accept: 'application/octet-stream, */*' }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return [];
    const buf = await res.arrayBuffer();
    const feed = GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(new Uint8Array(buf));
    const routesById = new Map<string, any>();
    for (const r of staticData.routes) {
      routesById.set(r.id, r);
      routesById.set(r.shortName, r);
      routesById.set(String(r.id).replace(/^0+/, ''), r);
    }
    const alerts: any[] = [];
    for (const ent of feed.entity || []) {
      const a = ent.alert;
      if (!a) continue;
      const header = cleanAlertText(a.headerText?.translation?.[0]?.text) || 'Perturbation sur le réseau';
      const description = cleanAlertText(a.descriptionText?.translation?.[0]?.text);
      const matched: any[] = [];
      const seen = new Set<string>();
      for (const ie of a.informedEntity || []) {
        const rawId = ie.routeId;
        if (!rawId) continue;
        const r = resolveRoute(routesById, rawId);
        const key = r ? r.shortName : rawId;
        if (seen.has(key)) continue;
        seen.add(key);
        matched.push(r ? { id: r.id, shortName: r.shortName, longName: r.longName, color: r.color, textColor: r.textColor, type: r.type } : { id: rawId, shortName: rawId, color: '#008E8C', textColor: '#FFFFFF', type: 3 });
      }
      const effect = a.effect != null ? String(a.effect) : 'OTHER_EFFECT';
      const severity: 'critical' | 'warning' | 'info' =
        effect === '1' || effect === 'NO_SERVICE' || effect === '3' || effect === 'SIGNIFICANT_DELAYS'
          ? 'critical'
          : effect === '4' || effect === 'DETOUR' || effect === '6' || effect === 'MODIFIED_SERVICE'
            ? 'warning'
            : 'info';
      alerts.push({
        id: ent.id,
        header,
        description,
        cause: String(a.cause || 'OTHER_CAUSE'),
        causeLabel: 'Perturbation',
        effect,
        effectLabel: 'Info trafic',
        url: a.url?.translation?.[0]?.text?.trim() || '',
        routes: matched,
        severity,
      });
    }
    return alerts;
  } catch (e) {
    console.warn('[GTFS-RT] Alerts fetch error:', e);
    return [];
  }
}

export function createStandardCityProvider(
  config: CityConfig,
  gtfsOpts: Omit<BuildGtfsOptions, 'cityId' | 'cityLabel'>,
  rtEndpoints: GtfsRtEndpoints
): CityProvider {
  let staticPromise: Promise<StaticNetworkData> | null = null;
  let staticCache: StaticNetworkData | null = null;
  let rtCache: RealtimeSnapshot | null = null;
  let alertsCache: { alerts: any[]; lastFetched: number } | null = null;

  const getStaticData = async (): Promise<StaticNetworkData> => {
    if (staticCache) return staticCache;
    if (!staticPromise) {
      staticPromise = loadOrBuildCityGtfs({
        ...gtfsOpts,
        cityId: config.id,
        cityLabel: config.name,
      })
        .then((data) => {
          staticCache = data;
          return data;
        })
        .catch((err) => {
          staticPromise = null;
          throw err;
        });
    }
    return staticPromise;
  };

  const getRealtimeData = async (): Promise<RealtimeSnapshot> => {
    const now = Date.now();
    if (rtCache && now - rtCache.lastFetched < 4000) return rtCache;
    const s = await getStaticData();
    const snap = await fetchGtfsRtSnapshot(s, rtEndpoints);
    rtCache = snap;
    return snap;
  };

  const getAlerts = async (): Promise<any[]> => {
    const now = Date.now();
    if (alertsCache && now - alertsCache.lastFetched < 25000) return alertsCache.alerts;
    const s = await getStaticData();
    const alerts = await fetchGtfsRtAlerts(s, rtEndpoints.alertsUrl);
    alertsCache = { alerts, lastFetched: now };
    return alerts;
  };

  return { config, getStaticData, getRealtimeData, getAlerts };
}
