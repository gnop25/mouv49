import { useCallback, useEffect, useRef, useState } from 'react';
import { CityId, NetworkAlert, RealtimeVehicle } from '../types';
import { apiUrl, decodeGtfsRtBase64 } from '../utils/apiClient';

export interface VehicleTelemetrySummary {
  total: number;
  tramCount: number;
  busCount: number;
}

type VehiclesListener = (vehicles: RealtimeVehicle[]) => void;

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dp / 2) * Math.sin(dp / 2) +
    Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function computeBearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function useVehiculesTempsReel(cityId: CityId, autoRefresh = true) {
  const activeCityRef = useRef<CityId>(cityId);
  activeCityRef.current = cityId;

  const vehiclesRef = useRef<RealtimeVehicle[]>([]);
  const listenersRef = useRef<Set<VehiclesListener>>(new Set());
  const prevSamplesRef = useRef<Map<string, { lat: number; lon: number; ts: number; bearing: number }>>(new Map());
  const abortRef = useRef<AbortController | null>(null);
  const alertsAbortRef = useRef<AbortController | null>(null);
  const tickCountRef = useRef(0);

  const [vehicles, setVehicles] = useState<RealtimeVehicle[]>([]);
  const [alerts, setAlerts] = useState<NetworkAlert[]>([]);
  const [summary, setSummary] = useState<VehicleTelemetrySummary>({ total: 0, tramCount: 0, busCount: 0 });
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [realtimeUnavailable, setRealtimeUnavailable] = useState(false);
  const [isTheoretical, setIsTheoretical] = useState(false);
  const [realtimeError, setRealtimeError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number>(0);

  const subscribeVehicles = useCallback((listener: VehiclesListener) => {
    listenersRef.current.add(listener);
    if (vehiclesRef.current.length > 0) {
      listener(vehiclesRef.current);
    }
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const enrichVehicles = useCallback((rawList: RealtimeVehicle[]): RealtimeVehicle[] => {
    const nowSec = Math.floor(Date.now() / 1000);
    const nextSamples = new Map<string, { lat: number; lon: number; ts: number; bearing: number }>();

    const enriched = rawList.map((raw) => {
      const ts = raw.timestamp || nowSec;
      const prev = prevSamplesRef.current.get(raw.id);
      let bearing = Number.isFinite(raw.bearing) ? raw.bearing : 0;
      let speed = raw.speed;

      if (prev) {
        const dist = haversineMeters(prev.lat, prev.lon, raw.latitude, raw.longitude);
        const dt = Math.max(1, ts - prev.ts);
        if (dist > 3) {
          if (!bearing || bearing === 0) {
            bearing = Math.round(computeBearingDeg(prev.lat, prev.lon, raw.latitude, raw.longitude));
          }
          if (speed == null || speed <= 0) {
            speed = Math.min(85, Math.round((dist / dt) * 3.6));
          }
        } else if ((!bearing || bearing === 0) && prev.bearing > 0) {
          bearing = prev.bearing;
        }
      }

      nextSamples.set(raw.id, { lat: raw.latitude, lon: raw.longitude, ts, bearing });
      return { ...raw, bearing, speed: speed ?? null, timestamp: ts };
    });

    prevSamplesRef.current = nextSamples;
    return enriched;
  }, []);

  const fetchAlerts = useCallback(async () => {
    const reqCity = cityId;
    alertsAbortRef.current?.abort();
    const controller = new AbortController();
    alertsAbortRef.current = controller;

    try {
      const res = await fetch(apiUrl(`/api/gtfs/alerts?city=${encodeURIComponent(reqCity)}`), { signal: controller.signal });
      if (!res.ok || activeCityRef.current !== reqCity) return;
      const data = await res.json();
      if (activeCityRef.current !== reqCity) return;
      if (Array.isArray(data?.alerts) && data.alerts.length > 0) {
        setAlerts(data.alerts);
      } else if (data?.feed?.ok && data.feed.dataBase64) {
        const decoded = decodeGtfsRtBase64(data.feed);
        setAlerts(
          decoded.alerts.map((a) => ({
            id: a.id,
            header: a.header,
            description: a.description,
            cause: 'UNKNOWN_CAUSE',
            effect: 'UNKNOWN_EFFECT',
            url: a.url,
            routes: [],
            severity: 'warning',
          }))
        );
      } else {
        setAlerts([]);
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
    }
  }, [cityId]);

  const fetchRealtime = useCallback(
    async (isManual = false) => {
      const reqCity = cityId;
      if (isManual) setIsRefreshing(true);

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch(apiUrl(`/api/gtfs/realtime?city=${encodeURIComponent(reqCity)}`), { signal: controller.signal });
        if (activeCityRef.current !== reqCity) return;
        if (!res.ok) {
          let errMsg = 'Données temps réel indisponibles pour cette ville.';
          try {
            const errJson = await res.json();
            if (errJson?.error) errMsg = errJson.error;
          } catch {}
          if (activeCityRef.current !== reqCity) return;
          setRealtimeUnavailable(true);
          setRealtimeError(errMsg);
          return;
        }

        const data = await res.json();
        if (activeCityRef.current !== reqCity) return;
        let rawList: RealtimeVehicle[] = Array.isArray(data?.vehicles) ? data.vehicles : [];
        let feedUnavailable = false;
        if (rawList.length === 0 && data?.feed) {
          const decoded = decodeGtfsRtBase64(data.feed);
          if (decoded.status === 'missing_url' || decoded.status === 'feed_error') {
            feedUnavailable = true;
          } else if (decoded.vehicles.length > 0) {
            rawList = decoded.vehicles.map((v) => ({
              id: v.id,
              vehicleId: v.vehicleId,
              routeId: v.routeId,
              routeShortName: v.routeId || '?',
              routeLongName: '',
              routeColor: '#008E8C',
              routeTextColor: '#FFFFFF',
              routeType: 3,
              category: 'majeure',
              tripId: v.tripId,
              directionId: v.directionId,
              headsign: '',
              latitude: v.latitude,
              longitude: v.longitude,
              bearing: v.bearing,
              speed: v.speed,
              currentStopId: v.currentStopId,
              currentStopName: '',
              currentStatus: v.currentStatus,
              timestamp: v.timestamp || Math.floor(Date.now() / 1000),
              delaySeconds: 0,
              delayMinutes: 0,
              delayStatus: 'on_time',
              nextStopId: '',
              nextStopName: '',
              nextStopTime: null,
              isLiveGps: true,
              isTheoretical: false,
              dataSource: 'live_gps',
              confidenceLevel: 'high',
            }));
          }
        }
        const enriched = enrichVehicles(rawList);

        vehiclesRef.current = enriched;
        setRealtimeUnavailable(feedUnavailable);
        setRealtimeError(feedUnavailable ? 'Temps réel indisponible pour ce réseau.' : null);
        setIsTheoretical(Boolean(data?.isTheoretical));
        setVehicles(enriched);

        const tramCount = enriched.filter((v) => v.routeType === 0).length;
        setSummary({
          total: enriched.length,
          tramCount,
          busCount: enriched.length - tramCount,
        });
        setLastUpdated(Date.now());

        listenersRef.current.forEach((cb) => cb(enriched));
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (activeCityRef.current !== reqCity) return;
        setRealtimeUnavailable(true);
        setRealtimeError('Impossible de joindre le flux véhicules.');
      } finally {
        if (isManual && activeCityRef.current === reqCity) setIsRefreshing(false);
      }
    },
    [cityId, enrichVehicles]
  );

  useEffect(() => {
    // Clear old city vehicle markers immediately, while keeping previous header summary until new city's response arrives (prevents 0->N flicker)
    prevSamplesRef.current.clear();
    vehiclesRef.current = [];
    setVehicles([]);
    setAlerts([]);
    setRealtimeUnavailable(false);
    setRealtimeError(null);
    setIsTheoretical(false);
    listenersRef.current.forEach((cb) => cb([]));

    fetchRealtime(false);
    fetchAlerts();

    if (!autoRefresh) {
      return () => {
        abortRef.current?.abort();
        alertsAbortRef.current?.abort();
      };
    }

    const interval = window.setInterval(() => {
      tickCountRef.current += 1;
      fetchRealtime(false);
      if (tickCountRef.current % 5 === 0) {
        fetchAlerts();
      }
    }, 6000);

    return () => {
      window.clearInterval(interval);
      abortRef.current?.abort();
      alertsAbortRef.current?.abort();
    };
  }, [cityId, autoRefresh, fetchRealtime, fetchAlerts]);

  return {
    vehiclesRef,
    vehicles,
    alerts,
    summary,
    isRefreshing,
    realtimeUnavailable,
    isTheoretical,
    realtimeError,
    lastUpdated,
    subscribeVehicles,
    refreshNow: () => {
      fetchRealtime(true);
      fetchAlerts();
    },
  };
}
