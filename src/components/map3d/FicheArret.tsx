import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, BellOff, Check, LocateFixed, Radio, Share2, Star, X } from 'lucide-react';
import { CityId, RealtimeVehicle, RouteItem, StopDeparture, StopItem } from '../../types';
import { AffluenceChart } from '../AffluenceChart';
import { getCleanLineLabel, sanitizeHexColor } from './vehicleIcons';

interface FicheArretProps {
  cityId?: CityId;
  stop: StopItem | null;
  vehicle: RealtimeVehicle | null;
  routes: RouteItem[];
  stops: StopItem[];
  followingVehicle?: boolean;
  onToggleFollowVehicle?: () => void;
  hasArrivalWatch?: boolean;
  onWatchArrival?: (stop: StopItem, routeShortName: string, routeId: string) => void;
  hasDropoffWatch?: boolean;
  onWatchDropoff?: (stop: StopItem, vehicleId?: string) => void;
  isStopFavorite?: boolean;
  onToggleStopFavorite?: (stop: StopItem) => void;
  onClose: () => void;
  onSelectRoute: (routeId: string) => void;
}

interface PassageRow {
  id: string;
  routeId: string;
  lineLabel: string;
  color: string;
  textColor: string;
  headsign: string;
  nextStopLabel: string;
  timeLabel: string;
  waitLabel: string;
  isTheoretical: boolean;
  correspondences?: Array<{ label: string; color: string }>;
}

function formatWaitLabel(waitMinutes: number): string {
  if (waitMinutes <= 0) return 'dans < 1 min';
  return `dans ${waitMinutes} min`;
}

export const FicheArret: React.FC<FicheArretProps> = ({
  cityId = 'angers',
  stop,
  vehicle,
  routes,
  stops,
  followingVehicle = false,
  onToggleFollowVehicle,
  hasArrivalWatch = false,
  onWatchArrival,
  hasDropoffWatch = false,
  onWatchDropoff,
  isStopFavorite = false,
  onToggleStopFavorite,
  onClose,
  onSelectRoute,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [closing, setClosing] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [departures, setDepartures] = useState<StopDeparture[]>([]);
  const [inactiveRoutesAtStop, setInactiveRoutesAtStop] = useState<string[]>([]);
  const [serviceDayLabel, setServiceDayLabel] = useState<string>('');
  const [hasFetchedStop, setHasFetchedStop] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [nowSec, setNowSec] = useState<number>(() => Math.floor(Date.now() / 1000));
  const vibratedStopRef = useRef<string | null>(null);

  const dragStartYRef = useRef<number | null>(null);
  const dragDeltaRef = useRef<number>(0);
  const sheetRef = useRef<HTMLDivElement | null>(null);

  const isOpen = Boolean(stop || vehicle);

  useEffect(() => {
    if (!isOpen) return;
    setNowSec(Math.floor(Date.now() / 1000));
    const t = window.setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => window.clearInterval(t);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      setClosing(false);
      setExpanded(false);
      setDragOffsetY(0);
    }
  }, [stop?.id, vehicle?.id, isOpen]);

  // Poll stop departures every 15s silently without flicker/jump
  useEffect(() => {
    if (!stop) {
      setDepartures([]);
      setInactiveRoutesAtStop([]);
      setServiceDayLabel('');
      setHasFetchedStop(false);
      return;
    }

    let active = true;
    let controller: AbortController | null = null;
    setHasFetchedStop(false);
    setDepartures([]);
    setInactiveRoutesAtStop([]);

    const load = async () => {
      controller?.abort();
      controller = new AbortController();
      try {
        const res = await fetch(
          `/api/gtfs/stop-departures/${encodeURIComponent(stop.id)}?city=${encodeURIComponent(cityId)}`,
          { signal: controller.signal }
        );
        if (!res.ok || !active) return;
        const data = await res.json();
        if (!active) return;
        setDepartures(Array.isArray(data.departures) ? data.departures : []);
        setInactiveRoutesAtStop(Array.isArray(data.inactiveRoutesAtStop) ? data.inactiveRoutesAtStop : []);
        setServiceDayLabel(typeof data.serviceDayLabel === 'string' ? data.serviceDayLabel : '');
        setHasFetchedStop(true);
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (active) setHasFetchedStop(true);
      }
    };

    load();
    const timer = window.setInterval(load, 15000);

    return () => {
      active = false;
      window.clearInterval(timer);
      controller?.abort();
    };
  }, [stop?.id, cityId]);

  const rows: PassageRow[] = useMemo(() => {
    if (stop) {
      if (departures.length === 0) return [];
      return departures.slice(0, 4).map((dep, idx) => {
        const timeLabel = new Date(dep.expectedTime * 1000).toLocaleTimeString('fr-FR', {
          hour: '2-digit',
          minute: '2-digit',
        });
        return {
          id: `${dep.tripId}-${idx}`,
          routeId: dep.routeId,
          lineLabel: getCleanLineLabel(dep.routeShortName) || '•',
          color: sanitizeHexColor(dep.routeColor),
          textColor: dep.routeTextColor || '#FFFFFF',
          headsign: dep.headsign || dep.routeLongName || `Ligne ${dep.routeShortName}`,
          nextStopLabel: dep.headsign || stop.name,
          timeLabel,
          waitLabel: formatWaitLabel(dep.waitMinutes),
          isTheoretical: !dep.isRealtime,
        };
      });
    }

    if (vehicle) {
      const route = routes.find((r) => r.id === vehicle.routeId || r.shortName === vehicle.routeShortName);
      const dir = route?.directions?.[vehicle.directionId] || (route?.directions ? Object.values(route.directions)[0] : null);
      const stopIds = dir?.stopIds || [];
      const currentRefId = vehicle.nextStopId || vehicle.currentStopId;
      const startIdx = Math.max(0, stopIds.indexOf(currentRefId));
      const upcomingIds = stopIds.slice(startIdx, startIdx + 3);

      const nowMs = Date.now();
      const baseWaitMin = vehicle.nextStopTime
        ? Math.max(1, Math.round((vehicle.nextStopTime * 1000 - nowMs) / 60000))
        : 1;

      if (upcomingIds.length > 0 && vehicle.nextStopTime) {
        return upcomingIds.map((sid, idx) => {
          const st = stops.find((s) => s.id === sid);
          const waitMin = baseWaitMin + idx * 2;
          const t = new Date(nowMs + waitMin * 60000).toLocaleTimeString('fr-FR', {
            hour: '2-digit',
            minute: '2-digit',
          });
          const curLbl = getCleanLineLabel(vehicle.routeShortName).toLowerCase();
          const corresp: Array<{ label: string; color: string }> = [];
          if (st?.routes?.length) {
            const seen = new Set<string>([curLbl]);
            for (const sr of st.routes) {
              const lbl = getCleanLineLabel(sr.shortName);
              const k = lbl.toLowerCase();
              if (!lbl || seen.has(k)) continue;
              seen.add(k);
              corresp.push({ label: lbl, color: sanitizeHexColor(sr.color) });
              if (corresp.length >= 4) break;
            }
          }
          return {
            id: `veh-stop-${sid}-${idx}`,
            routeId: vehicle.routeId,
            lineLabel: getCleanLineLabel(vehicle.routeShortName) || '•',
            color: sanitizeHexColor(vehicle.routeColor),
            textColor: vehicle.routeTextColor || '#FFFFFF',
            headsign: vehicle.headsign || vehicle.routeLongName,
            nextStopLabel: st?.name || vehicle.nextStopName || 'Prochain arrêt',
            timeLabel: t,
            waitLabel: formatWaitLabel(waitMin),
            isTheoretical: idx > 0,
            correspondences: corresp,
          };
        });
      }

      if (vehicle.nextStopName || vehicle.currentStopName) {
        return [
          {
            id: `veh-single-${vehicle.id}`,
            routeId: vehicle.routeId,
            lineLabel: getCleanLineLabel(vehicle.routeShortName) || '•',
            color: sanitizeHexColor(vehicle.routeColor),
            textColor: vehicle.routeTextColor || '#FFFFFF',
            headsign: vehicle.headsign || vehicle.routeLongName,
            nextStopLabel: vehicle.nextStopName || vehicle.currentStopName || 'En service',
            timeLabel: vehicle.nextStopTime
              ? new Date(vehicle.nextStopTime * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
              : '—',
            waitLabel: vehicle.nextStopTime ? formatWaitLabel(baseWaitMin) : 'En direct',
            isTheoretical: !vehicle.nextStopTime,
          },
        ];
      }
    }

    return [];
  }, [stop, vehicle, departures, routes, stops]);

  // Remaining stops countdown while watching dropoff / riding vehicle
  const remainingStopsCount = useMemo(() => {
    if (!vehicle) return null;
    const route = routes.find((r) => r.id === vehicle.routeId || r.shortName === vehicle.routeShortName);
    const dir = route?.directions?.[vehicle.directionId] || (route?.directions ? Object.values(route.directions)[0] : null);
    const stopIds = dir?.stopIds || [];
    if (stopIds.length < 2) return null;
    const curIdx = stopIds.indexOf(vehicle.nextStopId || vehicle.currentStopId);
    if (curIdx < 0) return null;
    return Math.max(0, stopIds.length - 1 - curIdx);
  }, [vehicle, routes]);

  useEffect(() => {
    if (hasDropoffWatch && vehicle && remainingStopsCount === 1 && vibratedStopRef.current !== vehicle.nextStopId) {
      vibratedStopRef.current = vehicle.nextStopId || 'approaching';
      try {
        const capHaptics = (window as unknown as { Capacitor?: { Plugins?: { Haptics?: { impact?: (o: { style: string }) => Promise<void> } } } })?.Capacitor?.Plugins?.Haptics;
        if (capHaptics?.impact) {
          void capHaptics.impact({ style: 'LIGHT' }).catch(() => {});
        } else {
          navigator.vibrate?.([140, 70, 140]);
        }
      } catch {}
    }
  }, [hasDropoffWatch, vehicle, remainingStopsCount]);

  if (!isOpen) return null;

  const primaryRow = rows[0];
  const headerLineLabel = stop
    ? primaryRow?.lineLabel || getCleanLineLabel(stop.routes[0]?.shortName) || '•'
    : getCleanLineLabel(vehicle?.routeShortName) || '•';
  const headerColor = stop
    ? primaryRow?.color || sanitizeHexColor(stop.routes[0]?.color)
    : sanitizeHexColor(vehicle?.routeColor);
  const fallbackOtherRoutes = stop
    ? Array.from(
        new Set(
          stop.routes
            .map((r) => getCleanLineLabel(r.shortName))
            .filter((lbl) => Boolean(lbl) && lbl !== headerLineLabel)
        )
      )
    : [];
  const fallbackPrimaryLongName = stop
    ? routes.find((r) => r.id === stop.routes[0]?.id || r.shortName === stop.routes[0]?.shortName)?.longName || ''
    : '';
  const cleanedLongName =
    fallbackPrimaryLongName &&
    getCleanLineLabel(fallbackPrimaryLongName).toLowerCase() !== headerLineLabel.toLowerCase()
      ? fallbackPrimaryLongName
      : '';
  const headerTerminus = stop
    ? primaryRow?.headsign ||
      (fallbackOtherRoutes.length > 0 ? fallbackOtherRoutes.join(' · ') : cleanedLongName)
    : (() => {
        const dest = vehicle?.headsign || vehicle?.routeLongName || '';
        const sensLabel =
          vehicle?.directionId === 1
            ? 'Sens Retour'
            : vehicle?.directionId === 0
            ? 'Sens Aller'
            : '';
        if (sensLabel && dest) return `${sensLabel} · ${dest}`;
        return dest || sensLabel;
      })();
  const titleName = stop
    ? stop.name
    : vehicle?.nextStopName || vehicle?.currentStopName || `Ligne ${headerLineLabel}`;

  const handleClose = () => {
    setClosing(true);
    window.setTimeout(() => {
      onClose();
      setClosing(false);
    }, 250);
  };

  const onDragStart = (clientY: number) => {
    dragStartYRef.current = clientY;
    dragDeltaRef.current = 0;
  };

  const onDragMove = (clientY: number) => {
    if (dragStartYRef.current == null) return;
    const delta = clientY - dragStartYRef.current;
    dragDeltaRef.current = delta;
    if (delta > 0) setDragOffsetY(Math.min(delta, 140));
  };

  const onDragEnd = () => {
    const delta = dragDeltaRef.current;
    dragStartYRef.current = null;
    dragDeltaRef.current = 0;
    setDragOffsetY(0);

    if (delta < -35) {
      setExpanded(true);
    } else if (delta > 35) {
      if (expanded) setExpanded(false);
      else handleClose();
    }
  };

  const sheetTranslateY = closing ? '100%' : `${dragOffsetY}px`;
  const targetDropoffStop = stop || (vehicle?.nextStopId ? stops.find((s) => s.id === vehicle.nextStopId) || null : null);

  // Source transparency badge (GPS / Estimé / Théorique) + live data age
  const sourceBadge = (() => {
    if (vehicle) {
      if (vehicle.isLiveGps || vehicle.dataSource === 'live_gps') {
        return { label: 'GPS', cls: 'bg-emerald-500/18 text-emerald-300 border-emerald-400/35' };
      }
      if (vehicle.isTheoretical || vehicle.dataSource === 'theoretical') {
        return { label: 'Théorique', cls: 'bg-amber-500/18 text-amber-200 border-amber-400/35' };
      }
      return { label: 'Estimé', cls: 'bg-cyan-500/18 text-cyan-200 border-cyan-400/35' };
    }
    const anyRt = departures.some((d) => d.isRealtime);
    return anyRt
      ? { label: 'GPS', cls: 'bg-emerald-500/18 text-emerald-300 border-emerald-400/35' }
      : { label: 'Théorique', cls: 'bg-amber-500/18 text-amber-200 border-amber-400/35' };
  })();

  const dataAgeSec = vehicle?.timestamp ? Math.max(0, nowSec - Math.floor(vehicle.timestamp > 1e12 ? vehicle.timestamp / 1000 : vehicle.timestamp)) : null;
  const dataAgeLabel =
    dataAgeSec != null
      ? dataAgeSec < 60
        ? `il y a ${dataAgeSec} s`
        : `il y a ${Math.floor(dataAgeSec / 60)} min`
      : null;

  const handleShareVehicle = async () => {
    if (!vehicle) return;
    const shareText = `Mouv49 · Ligne ${headerLineLabel} (${vehicle.headsign || ''}) — ${vehicle.nextStopName || 'En circulation'}`;
    const shareUrl = `${window.location.origin}/?city=${encodeURIComponent(cityId)}&route=${encodeURIComponent(vehicle.routeId)}`;
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: `Ligne ${headerLineLabel} · Mouv49`, text: shareText, url: shareUrl });
        return;
      }
      await navigator.clipboard?.writeText(`${shareText} — ${shareUrl}`);
      setCopiedShare(true);
      window.setTimeout(() => setCopiedShare(false), 2000);
    } catch {}
  };

  return (
    <div
      ref={sheetRef}
      role="dialog"
      aria-label={titleName}
      style={{
        bottom: 'max(4.85rem, calc(env(safe-area-inset-bottom) + 4.4rem))',
        minHeight: expanded ? '46vh' : '180px',
        maxHeight: expanded ? '68vh' : '356px',
        transform: `translate3d(0, ${sheetTranslateY}, 0)`,
      }}
      className="fixed left-2 right-2 md:left-1/2 md:right-auto md:-translate-x-1/2 md:w-full md:max-w-lg z-[1050] bg-[#0F141D]/95 border border-white/15 backdrop-blur-md text-slate-100 rounded-[22px] shadow-[0_18px_48px_rgba(2,6,23,0.68)] transition-[max-height,transform] duration-[250ms] ease-[cubic-bezier(0.22,1,0.36,1)] flex flex-col overflow-hidden"
    >
      {/* Drag Handle */}
      <div
        onTouchStart={(e) => onDragStart(e.touches[0].clientY)}
        onTouchMove={(e) => onDragMove(e.touches[0].clientY)}
        onTouchEnd={onDragEnd}
        onMouseDown={(e) => onDragStart(e.clientY)}
        onMouseMove={(e) => onDragMove(e.clientY)}
        onMouseUp={onDragEnd}
        onClick={() => setExpanded((v) => !v)}
        className="w-full pt-2.5 pb-1.5 flex items-center justify-center cursor-grab active:cursor-grabbing shrink-0"
      >
        <div className="w-[36px] h-[4px] rounded-full bg-white/25" />
      </div>

      {/* Content in exact order: 1. Line pill + terminus (+ actions + X), 2. Stop name 17px semibold, 3. Three upcoming departures */}
      <div className="px-4 pb-4 flex-1 overflow-y-auto flex flex-col">
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => {
                const rid = primaryRow?.routeId || vehicle?.routeId || stop?.routes[0]?.id;
                if (rid) onSelectRoute(rid);
              }}
              className="px-2.5 py-0.5 rounded-lg text-xs font-extrabold text-white shadow-xs shrink-0 cursor-pointer"
              style={{ backgroundColor: headerColor }}
            >
              {headerLineLabel}
            </button>
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 truncate">
              {headerTerminus}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {vehicle && onToggleFollowVehicle && (
              <button
                type="button"
                onClick={onToggleFollowVehicle}
                title={followingVehicle ? 'Arrêter le suivi' : 'Suivre ce véhicule'}
                className={`px-2 py-1 rounded-full text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer ${
                  followingVehicle
                    ? 'bg-teal-600 text-white'
                    : 'bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-200 hover:bg-teal-50 dark:hover:bg-teal-950/50'
                }`}
              >
                <LocateFixed className="w-3 h-3" />
                <span>{followingVehicle ? 'Suivi' : 'Suivre'}</span>
              </button>
            )}

            {stop && onWatchArrival && (
              <button
                type="button"
                onClick={() =>
                  onWatchArrival(
                    stop,
                    headerLineLabel,
                    primaryRow?.routeId || stop.routes[0]?.id || headerLineLabel
                  )
                }
                title={hasArrivalWatch ? 'Désactiver alerte arrivée 5 min' : 'Alerte arrivée dans 5 min'}
                className={`px-2 py-1 rounded-full text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer ${
                  hasArrivalWatch
                    ? 'bg-amber-500 text-white'
                    : 'bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                }`}
              >
                {hasArrivalWatch ? <BellOff className="w-3 h-3" /> : <Bell className="w-3 h-3" />}
                <span>5 min</span>
              </button>
            )}

            {stop && onToggleStopFavorite && (
              <button
                type="button"
                onClick={() => onToggleStopFavorite(stop)}
                aria-label={isStopFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                title={isStopFavorite ? 'Retirer des favoris' : 'Ajouter cet arrêt aux favoris'}
                className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  isStopFavorite
                    ? 'bg-amber-400/20 text-amber-500'
                    : 'bg-slate-100 dark:bg-white/10 text-slate-400 hover:text-amber-500'
                }`}
              >
                <Star className={`w-3.5 h-3.5 ${isStopFavorite ? 'fill-amber-400 text-amber-500' : ''}`} />
              </button>
            )}

            {vehicle && targetDropoffStop && onWatchDropoff && (
              <button
                type="button"
                onClick={() => onWatchDropoff(targetDropoffStop, vehicle.id)}
                title={hasDropoffWatch ? 'Arrêter alerte descente' : 'Me prévenir pour descendre'}
                className={`px-2 py-1 rounded-full text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer ${
                  hasDropoffWatch
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
                }`}
              >
                <Bell className="w-3 h-3" />
                <span>Descente</span>
              </button>
            )}

            {vehicle && (
              <button
                type="button"
                onClick={handleShareVehicle}
                title="Partager la position du véhicule"
                aria-label="Partager la position du véhicule"
                className="w-7 h-7 rounded-full flex items-center justify-center bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-slate-300 hover:text-cyan-400 transition-colors cursor-pointer"
              >
                {copiedShare ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Share2 className="w-3.5 h-3.5" />}
              </button>
            )}

            <button
              type="button"
              onClick={handleClose}
              aria-label="Fermer la fiche"
              className="w-8 h-8 -mr-1 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 2. Nom de l'arrêt en 17px semi-gras + badge transparence source / âge / suivi trajet */}
        <h3 className="text-[17px] font-semibold text-slate-900 dark:text-white leading-tight line-clamp-2 break-words [hyphens:auto] mt-0.5 mb-1 shrink-0">
          {titleName}
        </h3>
        <div className="flex items-center flex-wrap gap-1.5 mb-2 shrink-0">
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${sourceBadge.cls}`}>
            <Radio className="w-2.5 h-2.5" />
            {sourceBadge.label}
          </span>
          {dataAgeLabel && (
            <span className="text-[10.5px] font-mono text-slate-400 tabular-nums">
              {dataAgeLabel}
            </span>
          )}
          {vehicle && remainingStopsCount != null && remainingStopsCount > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/25 tabular-nums">
              plus que {remainingStopsCount} arrêt{remainingStopsCount > 1 ? 's' : ''}
            </span>
          )}
        </div>

        {/* 3. Liste des prochains passages (strictement réels / officiels du jour) */}
        <div className="space-y-1.5">
          {stop && !hasFetchedStop ? (
            <div className="space-y-1.5 py-0.5" aria-busy="true">
              {[0, 1].map((i) => (
                <div
                  key={i}
                  className="h-7 rounded-xl bg-slate-100/90 dark:bg-white/[0.06] animate-pulse"
                />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <div className="rounded-xl bg-slate-100/80 dark:bg-white/[0.05] px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
              <p className="font-semibold">Aucun passage prévu actuellement</p>
              {stop && inactiveRoutesAtStop.length > 0 && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Hors service ce {serviceDayLabel || 'jour'} : {inactiveRoutesAtStop.join(', ')}
                </p>
              )}
            </div>
          ) : (
            rows.slice(0, 3).map((row) => (
              <button
                key={row.id}
                type="button"
                onClick={() => onSelectRoute(row.routeId)}
                className="w-full flex items-center justify-between gap-2 py-1 px-1.5 -mx-1.5 rounded-xl hover:bg-slate-100/80 dark:hover:bg-white/5 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span
                    className="w-5 h-5 rounded-md text-[10px] font-extrabold text-white flex items-center justify-center shrink-0"
                    style={{ backgroundColor: row.color }}
                  >
                    {row.lineLabel}
                  </span>
                  <div className="min-w-0 flex flex-col">
                    <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                      {row.nextStopLabel}
                    </span>
                    {row.correspondences && row.correspondences.length > 0 && (
                      <span className="flex items-center gap-1 mt-0.5 flex-wrap">
                        {row.correspondences.map((c) => (
                          <span
                            key={c.label}
                            className="px-1 rounded text-[9px] font-extrabold text-white leading-[13px]"
                            style={{ backgroundColor: c.color }}
                          >
                            {c.label}
                          </span>
                        ))}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {row.timeLabel}
                    {row.isTheoretical && (
                      <span className="ml-1 text-[10px] text-slate-400 dark:text-slate-500">
                        officiel
                      </span>
                    )}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-teal-50 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300 tabular-nums">
                    {row.waitLabel}
                  </span>
                </div>
              </button>
            ))
          )}
          {stop && hasFetchedStop && rows.length > 0 && inactiveRoutesAtStop.length > 0 && (
            <p className="text-[10.5px] text-slate-500 dark:text-slate-400 pt-0.5 px-0.5">
              Hors service ce {serviceDayLabel || 'jour'} : {inactiveRoutesAtStop.join(', ')}
            </p>
          )}
        </div>

        {/* Hourly crowding forecast chart (visible on stop sheets) */}
        {stop && <AffluenceChart stop={stop} variant="dark" compact={!expanded} />}

        {/* Extended details visible when dragged up */}
        {expanded && stop && stop.routes.length > 1 && (
          <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-white/10">
            <div className="text-[11px] font-medium text-slate-400 mb-1.5">
              Lignes à cet arrêt
            </div>
            <div className="flex flex-wrap gap-1.5">
              {stop.routes.map((r) => {
                const lbl = getCleanLineLabel(r.shortName);
                if (!lbl) return null;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => onSelectRoute(r.id)}
                    className="px-2 py-0.5 rounded-md text-[11px] font-bold text-white cursor-pointer"
                    style={{ backgroundColor: sanitizeHexColor(r.color) }}
                  >
                    {lbl}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
