import React, { useState, useEffect, useMemo } from 'react';
import {
  Star,
  Bookmark,
  Bell,
  WifiOff,
  Sparkles,
  Download,
  Trash2,
  MapPin,
  ChevronRight,
  AlertTriangle,
  CheckCircle2,
  Users,
  Cloud,
  User as UserIcon,
  Plus,
  Search,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { CityId, RouteItem, StopItem, NetworkAlert } from '../types';
import { CloudFavoriteItem } from '../hooks/useAuth';
import { cleanAlertText } from '../utils/cleanText';
import { compareLines } from '../utils/cityCategories';

interface HubTabProps {
  cityId?: CityId;
  networkName?: string;
  routes: RouteItem[];
  stops: StopItem[];
  alerts: NetworkAlert[];
  onSelectRouteOnMap: (routeId: string) => void;
  onSelectStopOnMap: (stop: StopItem) => void;
  onPlanTripFromPlace: (name: string) => void;
  onOpenScreenTab: (routeId: string) => void;
  canInstallPwa?: boolean;
  onInstallPwa?: () => void;
  user?: User | null;
  isGuest?: boolean;
  profileReady?: boolean;
  cloudFavorites?: CloudFavoriteItem[];
  onOpenAuth?: () => void;
  onSaveCloudFavorite?: (fav: Omit<CloudFavoriteItem, 'id'> & { id?: string }) => Promise<void>;
  onRemoveCloudFavorite?: (favId: string) => Promise<void>;
  darkMode: boolean;
}

interface FavoriteItem {
  id: string;
  type: 'line' | 'stop' | 'trip';
  title: string;
  subtitle: string;
  color?: string;
  textColor?: string;
  routeId?: string;
  stopId?: string;
  data?: any;
}

export const HubTab: React.FC<HubTabProps> = ({
  cityId = 'angers',
  networkName = 'Irigo',
  routes,
  stops,
  alerts,
  onSelectRouteOnMap,
  onSelectStopOnMap,
  canInstallPwa = false,
  onInstallPwa,
  user,
  isGuest = true,
  profileReady = true,
  cloudFavorites = [],
  onOpenAuth,
  onSaveCloudFavorite,
  onRemoveCloudFavorite,
}) => {
  const [loading, setLoading] = useState<boolean>(true);
  const [isOnline, setIsOnline] = useState<boolean>(() => {
    return typeof navigator !== 'undefined' ? navigator.onLine : true;
  });
  const [cacheTimestamp, setCacheTimestamp] = useState<string | null>(null);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );
  const [favLineFilter, setFavLineFilter] = useState('');
  const [alertLineFilter, setAlertLineFilter] = useState('');

  const favStorageKey = `mouv49_hub_favorites_${cityId}`;
  const subStorageKey = `mouv49_siri_subscribed_lines_${cityId}`;
  const [localFavorites, setLocalFavorites] = useState<FavoriteItem[]>(() => {
    try {
      const stored = localStorage.getItem(favStorageKey);
      if (stored) return JSON.parse(stored);
    } catch {}
    return [];
  });

  useEffect(() => {
    try {
      const stored = localStorage.getItem(favStorageKey);
      setLocalFavorites(stored ? JSON.parse(stored) : []);
    } catch {
      setLocalFavorites([]);
    }
  }, [favStorageKey]);

  // Migrate local favorites to Firestore once upon sign-in when profile doc is ready
  useEffect(() => {
    if (!user || !profileReady || !onSaveCloudFavorite || localFavorites.length === 0) return;
    const cloudTitles = new Set(cloudFavorites.map((c) => `${c.type}:${c.title}`));
    const pending = localFavorites.filter((lf) => !cloudTitles.has(`${lf.type}:${lf.title}`));
    if (pending.length === 0) return;

    pending.slice(0, 10).forEach((lf) => {
      void onSaveCloudFavorite({
        id: lf.id,
        cityId,
        type: lf.type,
        title: lf.title,
        subtitle: lf.subtitle || networkName,
        routeId: lf.routeId || lf.data?.routeId,
        stopId: lf.stopId || lf.data?.stopId,
        color: lf.color,
        textColor: lf.textColor,
      }).catch(() => {});
    });
  }, [user, profileReady, cityId, networkName, localFavorites, cloudFavorites, onSaveCloudFavorite]);

  const displayedFavorites: FavoriteItem[] = useMemo(() => {
    if (user && cloudFavorites.length > 0) {
      return cloudFavorites.map((cf) => ({
        id: cf.id,
        type: cf.type,
        title: cf.title,
        subtitle: cf.subtitle,
        color: cf.color,
        textColor: cf.textColor,
        routeId: cf.routeId,
        stopId: cf.stopId,
        data: { routeId: cf.routeId, stopId: cf.stopId },
      }));
    }
    return user ? [] : localFavorites;
  }, [user, cloudFavorites, localFavorites]);

  const [subscribedLines, setSubscribedLines] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem(subStorageKey);
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      const stored = localStorage.getItem(subStorageKey);
      setSubscribedLines(stored ? JSON.parse(stored) : []);
    } catch {
      setSubscribedLines([]);
    }
  }, [subStorageKey]);

  useEffect(() => {
    const timer = setTimeout(() => setLoading(false), 180);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => {
      setIsOnline(false);
      updateCacheDate();
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    try {
      let cached = localStorage.getItem('irigo_cache_timestamp');
      if (!cached) {
        const now = new Date().toLocaleString('fr-FR', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
        localStorage.setItem('irigo_cache_timestamp', now);
        setCacheTimestamp(now);
      } else {
        setCacheTimestamp(cached);
      }
    } catch {}
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const updateCacheDate = () => {
    try {
      const now = new Date().toLocaleString('fr-FR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
      localStorage.setItem('irigo_cache_timestamp', now);
      setCacheTimestamp(now);
    } catch {}
  };

  const addRouteFavorite = (route: RouteItem) => {
    const id = `line_${cityId}_${route.id}`;
    const item: FavoriteItem = {
      id,
      type: 'line',
      title: `Ligne ${route.shortName}`,
      subtitle: route.longName || networkName,
      color: route.color,
      textColor: route.textColor,
      routeId: route.id,
      data: { routeId: route.id },
    };

    if (user && onSaveCloudFavorite) {
      void onSaveCloudFavorite({
        id,
        cityId,
        type: 'line',
        title: item.title,
        subtitle: item.subtitle,
        routeId: route.id,
        color: route.color,
        textColor: route.textColor,
      }).catch(() => {});
      return;
    }

    if (!localFavorites.some((f) => f.id === id)) {
      const next = [...localFavorites, item];
      setLocalFavorites(next);
      try {
        localStorage.setItem(favStorageKey, JSON.stringify(next));
      } catch {}
    }
  };

  const removeFavorite = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (user && onRemoveCloudFavorite) {
      void onRemoveCloudFavorite(id).catch(() => {});
      return;
    }
    const next = localFavorites.filter((f) => f.id !== id);
    setLocalFavorites(next);
    try {
      localStorage.setItem(favStorageKey, JSON.stringify(next));
    } catch {}
  };

  const toggleLineSubscription = (lineShortName: string) => {
    try {
      const updated = subscribedLines.includes(lineShortName)
        ? subscribedLines.filter((l) => l !== lineShortName)
        : [...subscribedLines, lineShortName];
      setSubscribedLines(updated);
      localStorage.setItem(subStorageKey, JSON.stringify(updated));
    } catch {}
  };

  const handleEnableNotifs = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const res = await Notification.requestPermission();
      setNotifPerm(res);
    } catch {}
  };

  const sortedRoutes = useMemo(() => [...routes].sort(compareLines), [routes]);

  const filteredFavRoutes = useMemo(() => {
    const q = favLineFilter.trim().toLowerCase();
    if (!q) return sortedRoutes;
    return sortedRoutes.filter(
      (r) =>
        r.shortName.toLowerCase().includes(q) ||
        (r.longName || '').toLowerCase().includes(q)
    );
  }, [sortedRoutes, favLineFilter]);

  const subscriptionChoices = useMemo(() => {
    const q = alertLineFilter.trim().toLowerCase();
    const list = q
      ? sortedRoutes.filter(
          (r) =>
            r.shortName.toLowerCase().includes(q) ||
            (r.longName || '').toLowerCase().includes(q)
        )
      : sortedRoutes;
    return list;
  }, [sortedRoutes, alertLineFilter]);

  const subscribedAlerts = alerts.filter((alert) => {
    if (subscribedLines.length === 0) return true;
    if (!alert.routes || alert.routes.length === 0) return true;
    return alert.routes.some((r) => subscribedLines.includes(r.shortName));
  });

  if (loading) {
    return (
      <div className="w-full max-w-5xl mx-auto px-4 py-6 space-y-6 animate-pulse">
        <div className="h-8 bg-slate-200 dark:bg-white/10 rounded-full w-48" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="h-32 bg-slate-200 dark:bg-white/5 rounded-2xl" />
          <div className="h-32 bg-slate-200 dark:bg-white/5 rounded-2xl" />
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-5xl mx-auto px-4 py-6 sm:py-8 space-y-6">
      {!isOnline && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 p-3 sm:p-4 rounded-[20px] bg-amber-500/10 border border-amber-500/30 text-amber-200 backdrop-blur-xl shadow-lg"
        >
          <div className="flex items-center gap-2.5">
            <WifiOff className="w-5 h-5 text-amber-400 shrink-0" />
            <div>
              <p className="text-xs sm:text-sm font-bold text-amber-100">Mode hors-ligne actif</p>
              <p className="text-[11px] text-amber-300/80">
                Données en cache du {cacheTimestamp || 'récent'} · Consultation des lignes et arrêts disponible
              </p>
            </div>
          </div>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-950/80 border border-amber-700/50 text-amber-300 shrink-0">
            Hors-ligne
          </span>
        </div>
      )}

      {isOnline && (
        <div className="flex items-center justify-between gap-2 px-4 py-2 rounded-full bg-slate-100 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="font-medium">Mouv49 · Réseau {networkName} (GTFS & temps réel)</span>
          </div>
          <span className="text-[11px] font-mono text-slate-400 hidden sm:inline">
            Cache auto : {cacheTimestamp}
          </span>
        </div>
      )}

      {/* Top Hub Card + Account / Notifications / PWA Install */}
      <div className="rounded-[24px] bg-gradient-to-r from-slate-900/95 via-[#0B0F19]/95 to-slate-900/95 border border-white/10 p-5 sm:p-6 shadow-2xl relative overflow-hidden text-white">
        <div className="absolute top-0 right-0 w-64 h-64 bg-teal-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="p-1.5 rounded-xl bg-teal-500/20 text-teal-400 border border-teal-500/30">
                <Sparkles className="w-4 h-4" />
              </span>
              <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white">
                Mouv49 · Favoris & Profil
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-slate-400">
              {user
                ? `Connecté (${user.displayName || user.email || user.phoneNumber}) · Vos favoris sont synchronisés dans le cloud.`
                : isGuest
                ? 'Mode Invité actif · Connectez-vous pour retrouver vos favoris sur tous vos appareils.'
                : 'Gérez vos lignes suivies, rappels d’arrivée et consultation hors-ligne.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenAuth && (
              <button
                type="button"
                onClick={onOpenAuth}
                className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1.5 border border-white/15 transition-colors cursor-pointer"
              >
                {user ? <Cloud className="w-3.5 h-3.5 text-emerald-400" /> : <UserIcon className="w-3.5 h-3.5" />}
                <span>{user ? 'Mon compte' : 'Se connecter'}</span>
              </button>
            )}
            {notifPerm !== 'unsupported' && notifPerm !== 'granted' && (
              <button
                type="button"
                onClick={handleEnableNotifs}
                className="px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>Activer les notifications</span>
              </button>
            )}
            {canInstallPwa && onInstallPwa && (
              <button
                type="button"
                onClick={onInstallPwa}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Installer l&apos;appli</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Favoris Section */}
      <section className="space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
              Mes Favoris · {networkName}
            </h2>
            <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-300">
              {displayedFavorites.length}
            </span>
          </div>
          {user && (
            <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
              <Cloud className="w-3.5 h-3.5" />
              Synchronisation Firestore active
            </span>
          )}
        </div>

        {/* Quick add favorite line pills — all network lines available with quick search */}
        {sortedRoutes.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0 flex items-center gap-1">
                <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                Ajouter ({sortedRoutes.length} lignes) :
              </span>
              <div className="relative flex-1 min-w-[160px] max-w-[240px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" strokeWidth={1.75} />
                <input
                  type="text"
                  value={favLineFilter}
                  onChange={(e) => setFavLineFilter(e.target.value)}
                  placeholder="Filtrer une ligne..."
                  className="w-full pl-8 pr-2.5 py-1 rounded-full bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/10 text-[11px] text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-cyan-400"
                />
              </div>
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1.5 scrollbar-thin">
              {filteredFavRoutes.map((r) => {
                const already = displayedFavorites.some(
                  (f) => f.routeId === r.id || f.title === `Ligne ${r.shortName}`
                );
                return (
                  <button
                    key={r.id}
                    type="button"
                    disabled={already}
                    onClick={() => addRouteFavorite(r)}
                    title={r.longName || `Ligne ${r.shortName}`}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 transition-opacity cursor-pointer ${
                      already ? 'opacity-35 cursor-default' : 'hover:opacity-90'
                    }`}
                    style={{ backgroundColor: r.color || '#0D9488', color: r.textColor || '#FFFFFF' }}
                  >
                    {r.shortName}
                  </button>
                );
              })}
              {filteredFavRoutes.length === 0 && (
                <span className="text-[11px] text-slate-400 italic">Aucune ligne trouvée</span>
              )}
            </div>
          </div>
        )}

        {displayedFavorites.length === 0 ? (
          <div className="p-6 rounded-[20px] bg-white dark:bg-[#0B0F19]/60 border border-slate-200 dark:border-white/10 text-center">
            <Bookmark className="w-8 h-8 mx-auto text-slate-400 mb-2 opacity-50" />
            <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
              Aucun favori enregistré pour {networkName}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Ajoutez une ligne ci-dessus ou enregistrez un arrêt depuis sa fiche.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {displayedFavorites.map((fav) => (
              <div
                key={fav.id}
                onClick={() => {
                  if (fav.type === 'line' && (fav.routeId || fav.data?.routeId)) {
                    onSelectRouteOnMap(fav.routeId || fav.data.routeId);
                  } else if (fav.type === 'stop') {
                    const match = stops.find((s) => s.id === fav.stopId || s.name === fav.title);
                    if (match) onSelectStopOnMap(match);
                  }
                }}
                className="group relative p-3.5 rounded-[20px] bg-white dark:bg-[#0B0F19]/80 border border-slate-200/80 dark:border-white/10 hover:border-teal-500/50 shadow-md hover:shadow-lg transition-all cursor-pointer flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    style={{ backgroundColor: fav.color || '#0D9488', color: fav.textColor || '#FFFFFF' }}
                    className="w-9 h-9 rounded-xl flex items-center justify-center font-black text-xs shrink-0 shadow-sm"
                  >
                    {fav.type === 'line' ? fav.title.replace('Ligne ', '') : <MapPin className="w-4 h-4" />}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{fav.title}</p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{fav.subtitle}</p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={(e) => removeFavorite(fav.id, e)}
                    className="p-1.5 rounded-full text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                    title="Supprimer le favori"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <ChevronRight className="w-4 h-4 text-slate-400 group-hover:translate-x-0.5 transition-transform" />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Network Summary Card */}
      <section className="p-4 rounded-[20px] bg-white dark:bg-[#0B0F19]/80 border border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Users className="w-4 h-4 text-teal-500 shrink-0" />
          <div className="text-xs">
            <span className="font-extrabold text-slate-900 dark:text-white">{routes.length} lignes</span>
            <span className="text-slate-500 dark:text-slate-400"> · {stops.length} arrêts chargés sur {networkName}</span>
          </div>
        </div>
      </section>

      {/* Alert Subscriptions for Current City */}
      <section className="space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-indigo-500" />
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
              Alertes Trafic · {networkName}
            </h2>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Abonnez-vous pour recevoir les avis de perturbation
          </span>
        </div>

        {sortedRoutes.length > 0 && (
          <div className="p-4 rounded-[20px] bg-white dark:bg-[#0B0F19]/80 border border-slate-200/80 dark:border-white/10 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                Sélectionnez les lignes à suivre sur {networkName} ({sortedRoutes.length} lignes) :
              </p>
              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" strokeWidth={1.75} />
                <input
                  type="text"
                  value={alertLineFilter}
                  onChange={(e) => setAlertLineFilter(e.target.value)}
                  placeholder="Rechercher une ligne..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-full bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/10 text-[11.5px] text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-cyan-400"
                />
              </div>
            </div>
            <div className="max-h-56 overflow-y-auto pr-1 grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-1.5">
              {subscriptionChoices.map((r) => {
                const isSubscribed = subscribedLines.includes(r.shortName);
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => toggleLineSubscription(r.shortName)}
                    title={r.longName || `Ligne ${r.shortName}`}
                    className={`h-8 px-2 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer flex items-center justify-center gap-1 ${
                      isSubscribed
                        ? 'text-white shadow-md ring-2 ring-white/80'
                        : 'bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/12'
                    }`}
                    style={
                      isSubscribed
                        ? { backgroundColor: r.color || '#4F46E5', color: r.textColor || '#FFFFFF' }
                        : undefined
                    }
                  >
                    <span className="truncate">{r.shortName}</span>
                    {isSubscribed && <CheckCircle2 className="w-3 h-3 shrink-0" strokeWidth={2} />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="space-y-2">
          {subscribedAlerts.length === 0 ? (
            <div className="p-5 rounded-[20px] bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/40 text-center">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 mx-auto mb-1" />
              <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                Trafic normal sur vos lignes suivies
              </p>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-400/80">
                Aucune perturbation signalée sur le réseau {networkName}.
              </p>
            </div>
          ) : (
            subscribedAlerts.map((alert) => (
              <div
                key={alert.id}
                className="p-3.5 rounded-[20px] bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 flex items-start gap-3"
              >
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-amber-950 dark:text-amber-200">{cleanAlertText(alert.header)}</span>
                    {alert.routes?.map((route) => (
                      <span
                        key={route.id}
                        style={{ backgroundColor: route.color || '#F59E0B', color: route.textColor || '#FFFFFF' }}
                        className="text-[9px] font-black px-1.5 py-0.2 rounded-full shadow-xs"
                      >
                        Ligne {route.shortName}
                      </span>
                    ))}
                  </div>
                  {alert.description && (
                    <p className="text-[11px] text-amber-800 dark:text-amber-300/80 mt-1 whitespace-pre-line">{cleanAlertText(alert.description)}</p>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
};
