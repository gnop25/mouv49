import { useCallback, useEffect, useRef, useState } from 'react';
import { CityId, NetworkAlert, RealtimeVehicle, StopItem } from '../types';

export interface ArrivalWatch {
  id: string;
  cityId: CityId;
  stopId: string;
  stopName: string;
  routeId: string;
  routeShortName: string;
}

export interface DropoffWatch {
  stopId: string;
  stopName: string;
  lat: number;
  lon: number;
  vehicleId?: string;
}

export interface TransitToast {
  id: string;
  title: string;
  body: string;
  kind: 'arrival' | 'alert' | 'dropoff';
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function emitNativeNotification(title: string, body: string) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg?.showNotification) {
        await reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
        });
        return;
      }
    }
    new Notification(title, { body, icon: '/pwa-192x192.png' });
  } catch {}
}

export function useTransitNotifications(
  cityId: CityId,
  vehicles: RealtimeVehicle[],
  alerts: NetworkAlert[]
) {
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });
  const [arrivalWatch, setArrivalWatch] = useState<ArrivalWatch | null>(null);
  const [dropoffWatch, setDropoffWatch] = useState<DropoffWatch | null>(null);
  const [toasts, setToasts] = useState<TransitToast[]>([]);

  const notifiedKeysRef = useRef<Set<string>>(new Set());

  const pushToast = useCallback((toast: Omit<TransitToast, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [{ ...toast, id }, ...prev].slice(0, 3));
    void emitNativeNotification(toast.title, toast.body);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 7000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const ensurePermission = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission === 'default') {
      try {
        const res = await Notification.requestPermission();
        setPermission(res);
      } catch {}
    } else {
      setPermission(Notification.permission);
    }
  }, []);

  const toggleArrivalWatch = useCallback(
    async (stop: StopItem, routeShortName: string, routeId: string) => {
      await ensurePermission();
      setArrivalWatch((prev) => {
        if (prev && prev.stopId === stop.id && prev.routeShortName === routeShortName) {
          return null;
        }
        return {
          id: `${cityId}:${stop.id}:${routeShortName}`,
          cityId,
          stopId: stop.id,
          stopName: stop.name,
          routeId,
          routeShortName,
        };
      });
    },
    [cityId, ensurePermission]
  );

  const toggleDropoffWatch = useCallback(
    async (stop: StopItem, vehicleId?: string) => {
      await ensurePermission();
      setDropoffWatch((prev) => {
        if (prev && prev.stopId === stop.id) return null;
        return {
          stopId: stop.id,
          stopName: stop.name,
          lat: stop.lat,
          lon: stop.lon,
          vehicleId,
        };
      });
    },
    [ensurePermission]
  );

  // Monitor arrival <= 5 min on watched stop (piggybacks on existing 10s vehicle updates)
  useEffect(() => {
    if (!arrivalWatch) return;
    let active = true;

    fetch(
      `/api/gtfs/stop-departures/${encodeURIComponent(arrivalWatch.stopId)}?city=${encodeURIComponent(arrivalWatch.cityId)}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.departures) return;
        const match = data.departures.find(
          (d: any) =>
            d.routeId === arrivalWatch.routeId ||
            String(d.routeShortName).toUpperCase() === arrivalWatch.routeShortName.toUpperCase()
        );
        if (match && match.waitMinutes <= 5) {
          const key = `arrival:${arrivalWatch.id}:${match.tripId}`;
          if (!notifiedKeysRef.current.has(key)) {
            notifiedKeysRef.current.add(key);
            pushToast({
              kind: 'arrival',
              title: `Ligne ${arrivalWatch.routeShortName} dans ${Math.max(1, match.waitMinutes)} min`,
              body: `Ton passage à ${arrivalWatch.stopName} approche.`,
            });
            setArrivalWatch(null);
          }
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [arrivalWatch, vehicles, pushToast]);

  // Monitor drop-off proximity ("Descends maintenant")
  useEffect(() => {
    if (!dropoffWatch) return;
    const veh = dropoffWatch.vehicleId ? vehicles.find((v) => v.id === dropoffWatch.vehicleId) : null;
    if (veh) {
      const dist = haversineMeters(veh.latitude, veh.longitude, dropoffWatch.lat, dropoffWatch.lon);
      if (veh.nextStopId === dropoffWatch.stopId || dist <= 220) {
        const key = `dropoff:${dropoffWatch.stopId}:${veh.id}`;
        if (!notifiedKeysRef.current.has(key)) {
          notifiedKeysRef.current.add(key);
          pushToast({
            kind: 'dropoff',
            title: 'Descends maintenant !',
            body: `Arrêt ${dropoffWatch.stopName} imminent (${Math.round(dist)} m).`,
          });
          setDropoffWatch(null);
        }
      }
    }
  }, [dropoffWatch, vehicles, pushToast]);

  // Monitor critical / favorite-line disruptions
  useEffect(() => {
    if (permission !== 'granted' || alerts.length === 0) return;
    let subscribed: string[] = [];
    try {
      const raw = localStorage.getItem(`mouv49_siri_subscribed_lines_${cityId}`);
      subscribed = raw ? JSON.parse(raw) : [];
    } catch {}
    if (subscribed.length === 0) return;

    for (const a of alerts) {
      if (a.severity !== 'critical') continue;
      const relevant = a.routes?.some((r) => subscribed.includes(r.shortName));
      if (!relevant) continue;
      const key = `alert:${cityId}:${a.id}`;
      if (!notifiedKeysRef.current.has(key)) {
        notifiedKeysRef.current.add(key);
        pushToast({
          kind: 'alert',
          title: 'Perturbation sur une ligne suivie',
          body: a.header,
        });
        break;
      }
    }
  }, [alerts, cityId, permission, pushToast]);

  return {
    permission,
    ensurePermission,
    arrivalWatch,
    dropoffWatch,
    toasts,
    dismissToast,
    toggleArrivalWatch,
    toggleDropoffWatch,
  };
}
