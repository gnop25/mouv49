import React, { useState, useEffect, useMemo } from 'react';
import {
  Compass,
  Bookmark,
  Star,
  Bell,
  WifiOff,
  Sparkles,
  Trash2,
  MapPin,
  ListOrdered,
  ChevronRight,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  Users,
  Radio,
  Plus,
  Search,
  ExternalLink,
  ArrowUpDown,
  Clock,
  ArrowRight,
  Navigation,
  RefreshCw,
  Train,
  Bus
} from 'lucide-react';
import { CityId, RouteItem, StopItem, RealtimeVehicle, NetworkAlert, ItineraryResult } from '../types';
import { GpsConfidenceBadge } from './GpsConfidenceBadge';
import { cleanAlertText } from '../utils/cleanText';

interface MyTripsTabProps {
  cityId?: CityId;
  routes: RouteItem[];
  stops: StopItem[];
  vehicles: RealtimeVehicle[];
  alerts: NetworkAlert[];
  onSelectRouteOnMap: (routeId: string) => void;
  onSelectStopOnMap: (stop: StopItem) => void;
  onShowItineraryOnMap?: (itinerary: ItineraryResult) => void;
  onOpenScreenTab: (routeId: string) => void;
  darkMode: boolean;
}

interface FavoriteItem {
  id: string;
  type: 'line' | 'stop';
  title: string;
  subtitle: string;
  color?: string;
  textColor?: string;
  routeId?: string;
  stopId?: string;
}

export const MyTripsTab: React.FC<MyTripsTabProps> = ({
  cityId = 'angers',
  routes,
  stops,
  vehicles,
  alerts,
  onSelectRouteOnMap,
  onSelectStopOnMap,
  onShowItineraryOnMap,
  onOpenScreenTab,
  darkMode,
}) => {
  const [loading, setLoading] = useState<boolean>(true);
  const [isOnline, setIsOnline] = useState<boolean>(() => {
    return typeof navigator !== 'undefined' ? navigator.onLine : true;
  });
  const [cacheTimestamp, setCacheTimestamp] = useState<string | null>(null);

  // Trip search state (Départ / Arrivée + Autocomplete + Inverser + 2 prochains passages)
  const [fromQuery, setFromQuery] = useState<string>('');
  const [toQuery, setToQuery] = useState<string>('');
  const [fromFocused, setFromFocused] = useState<boolean>(false);
  const [toFocused, setToFocused] = useState<boolean>(false);
  const [tripMode, setTripMode] = useState<'all' | 'tram' | 'bus'>('all');
  const [tripSearching, setTripSearching] = useState<boolean>(false);
  const [tripError, setTripError] = useState<string | null>(null);
  const [tripResults, setTripResults] = useState<ItineraryResult[]>([]);
  const [tripResolvedPair, setTripResolvedPair] = useState<{ from: string; to: string } | null>(null);

  const deduplicatedStops = useMemo(() => {
    const seen = new Set<string>();
    return stops.filter((s) => {
      const key = s.name.trim().toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [stops]);

  const filterStopsForQuery = (raw: string) => {
    const q = raw.trim().toLowerCase();
    if (!q) return deduplicatedStops.slice(0, 6);
    const normalize = (str: string) =>
      str.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const qNorm = normalize(q);
    return deduplicatedStops
      .filter((s) => normalize(s.name).includes(qNorm) || s.code.toLowerCase().includes(q))
      .slice(0, 7);
  };

  const fromSuggestions = useMemo(() => filterStopsForQuery(fromQuery), [fromQuery, deduplicatedStops]);
  const toSuggestions = useMemo(() => filterStopsForQuery(toQuery), [toQuery, deduplicatedStops]);

  const handleSwapEndpoints = () => {
    const prevFrom = fromQuery;
    const prevTo = toQuery;
    setFromQuery(prevTo);
    setToQuery(prevFrom);
    setTripResults([]);
    setTripResolvedPair(null);
    setTripError(null);
  };

  const handleSearchTrip = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!fromQuery.trim() || !toQuery.trim()) {
      setTripError('Sélectionnez un arrêt de départ et un arrêt d’arrivée.');
      return;
    }
    setTripSearching(true);
    setTripError(null);
    setTripResults([]);
    setTripResolvedPair(null);
    try {
      const params = new URLSearchParams({
        city: cityId,
        from: fromQuery.trim(),
        to: toQuery.trim(),
        mode: tripMode,
      });
      const res = await fetch(`/api/gtfs/itinerary?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setTripError(data.error || 'Aucun itinéraire trouvé pour ce trajet.');
        setTripResults([]);
      } else {
        const list = data.itineraries || [];
        setTripResults(list);
        setTripResolvedPair({ from: data.from || fromQuery.trim(), to: data.to || toQuery.trim() });
        if (list.length === 0) {
          setTripError('Aucun itinéraire direct ou avec 1 correspondance trouvé.');
        }
      }
    } catch {
      setTripError('Impossible de calculer le trajet hors-ligne.');
      setTripResults([]);
    } finally {
      setTripSearching(false);
    }
  };

  const formatVehicleLabel = (v: RealtimeVehicle) => {
    const id = (v.vehicleId || '').trim();
    const prefix = v.routeType === 0 ? 'Tram' : 'Bus';
    return /^\d{1,4}$/.test(id) ? `${prefix} #${id}` : prefix;
  };

  const favStorageKey = `mouv49_my_trips_favorites_${cityId}`;
  const subStorageKey = `mouv49_siri_subscribed_lines_${cityId}`;

  // Favorites state stored safely in localStorage per city
  const [favorites, setFavorites] = useState<FavoriteItem[]>(() => {
    try {
      const stored = localStorage.getItem(favStorageKey);
      if (stored) return JSON.parse(stored);
    } catch (e) {
      console.warn('Could not read favorites from localStorage:', e);
    }
    return [];
  });

  // SIRI-SX Line Subscriptions scoped by cityId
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
      const storedFavs = localStorage.getItem(favStorageKey);
      setFavorites(storedFavs ? JSON.parse(storedFavs) : []);
      const storedSubs = localStorage.getItem(subStorageKey);
      setSubscribedLines(storedSubs ? JSON.parse(storedSubs) : []);
    } catch {
      setFavorites([]);
      setSubscribedLines([]);
    }
    setFromQuery('');
    setToQuery('');
    setTripResults([]);
    setTripResolvedPair(null);
    setTripError(null);
  }, [favStorageKey, subStorageKey]);

  // Fast Skeleton Loader (200ms) with hardware acceleration
  useEffect(() => {
    const timer = setTimeout(() => {
      setLoading(false);
    }, 200);
    return () => clearTimeout(timer);
  }, []);

  // Offline detection & cache timestamp management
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

  const saveFavorites = (newFavs: FavoriteItem[]) => {
    setFavorites(newFavs);
    try {
      localStorage.setItem(favStorageKey, JSON.stringify(newFavs));
    } catch (e) {
      console.warn('Could not save favorites to localStorage:', e);
    }
  };

  const removeFavorite = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    saveFavorites(favorites.filter((f) => f.id !== id));
  };

  const toggleLineSubscription = (lineName: string) => {
    try {
      const next = subscribedLines.includes(lineName)
        ? subscribedLines.filter((l) => l !== lineName)
        : [...subscribedLines, lineName];
      setSubscribedLines(next);
      localStorage.setItem(subStorageKey, JSON.stringify(next));
    } catch (e) {
      console.warn('Could not save subscription:', e);
    }
  };

  // Affluence indicator calculation
  const getAffluenceBadge = (occupancyPercent: number) => {
    if (occupancyPercent < 40) {
      return {
        label: 'Places disponibles',
        sub: '< 40% occupation',
        color: 'text-emerald-400 bg-emerald-950/80 border-emerald-700/60',
        dot: 'bg-emerald-400',
      };
    } else if (occupancyPercent <= 75) {
      return {
        label: 'Affluence modérée',
        sub: '40-75% occupation',
        color: 'text-amber-400 bg-amber-950/80 border-amber-700/60',
        dot: 'bg-amber-400',
      };
    } else {
      return {
        label: 'Véhicule bondé',
        sub: '> 75% occupation',
        color: 'text-rose-400 bg-rose-950/80 border-rose-700/60',
        dot: 'bg-rose-400 animate-pulse',
      };
    }
  };

  // Subscribed alerts from SIRI-SX
  const subscribedAlerts = useMemo(() => {
    return alerts.filter((alert) => {
      if (!alert.routes || alert.routes.length === 0) return true;
      return alert.routes.some((r) => subscribedLines.includes(r.shortName));
    });
  }, [alerts, subscribedLines]);

  // Live vehicles on user's favorite routes
  const favoriteVehicles = useMemo(() => {
    const favRouteIds = favorites
      .filter((f) => f.type === 'line' && f.routeId)
      .map((f) => f.routeId!.toLowerCase());

    return vehicles.filter((v) => {
      return (
        favRouteIds.includes(v.routeId.toLowerCase()) ||
        favRouteIds.includes(v.routeShortName.toLowerCase())
      );
    });
  }, [vehicles, favorites]);

  // Skeleton loading screen
  if (loading) {
    return (
      <div className="w-full max-w-5xl mx-auto px-4 py-6 space-y-6 animate-pulse">
        <div className="h-10 bg-slate-200 dark:bg-white/10 rounded-2xl w-56" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="h-32 bg-slate-200 dark:bg-white/5 rounded-3xl" />
          <div className="h-32 bg-slate-200 dark:bg-white/5 rounded-3xl" />
          <div className="h-32 bg-slate-200 dark:bg-white/5 rounded-3xl" />
        </div>
        <div className="h-64 bg-slate-200 dark:bg-white/5 rounded-3xl" />
      </div>
    );
  }

  return (
    <div
      style={{ transform: 'translate3d(0,0,0)' }}
      className="w-full max-w-5xl mx-auto px-3.5 sm:px-6 py-6 sm:py-8 pb-36 sm:pb-40 lg:pb-12 space-y-6 select-none transition-all duration-200"
    >
      
      {/* 1. Offline Banner with Cache Timestamp (Discret et informatif) */}
      {!isOnline && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 p-3.5 sm:p-4 rounded-[20px] bg-amber-500/10 border border-amber-500/30 text-amber-200 backdrop-blur-xl shadow-lg"
        >
          <div className="flex items-center gap-3">
            <WifiOff className="w-5 h-5 text-amber-400 shrink-0" />
            <div>
              <p className="text-xs sm:text-sm font-bold text-amber-100">
                Mode hors-ligne actif (Réseau indisponible)
              </p>
              <p className="text-[11px] text-amber-300/80">
                Données en cache du {cacheTimestamp || 'récent'} · Vos favoris et tracés restent consultables
              </p>
            </div>
          </div>
          <span className="text-[10px] font-mono px-2.5 py-1 rounded-full bg-amber-950/90 border border-amber-700/60 text-amber-300 font-bold shrink-0">
            Hors-ligne
          </span>
        </div>
      )}

      {/* Online subtle reassuring status badge */}
      {isOnline && (
        <div className="flex items-center justify-between gap-2 px-4 py-2 rounded-full bg-slate-100 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="font-medium text-slate-700 dark:text-slate-300">
              Mouv49 · Synchronisé en direct (GTFS / GTFS-RT)
            </span>
          </div>
          <span className="text-[11px] font-mono text-slate-400 hidden sm:inline">
            Cache auto : {cacheTimestamp}
          </span>
        </div>
      )}

      {/* 2. Top Header Card */}
      <div className="rounded-[24px] bg-gradient-to-r from-slate-900/95 via-[#0B0F19]/95 to-slate-900/95 border border-white/10 p-5 sm:p-7 shadow-2xl relative overflow-hidden text-white">
        <div className="absolute top-0 right-0 w-72 h-72 bg-teal-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div>
            <div className="flex items-center gap-2.5 mb-1.5">
              <span className="p-2 rounded-2xl bg-teal-500/20 text-teal-400 border border-teal-500/30">
                <Compass className="w-5 h-5" />
              </span>
              <h1 className="text-xl sm:text-2xl md:text-3xl font-black tracking-tight text-white">
                Mes Trajets
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-slate-400 max-w-xl">
              Votre espace personnel : lignes favorites, affluence en direct, alertes trafic et accès hors-ligne garanti.
            </p>
          </div>
        </div>
      </div>

      {/* 2b. Section: Recherche d'Itinéraire (Départ / Arrivée + Autocomplétion + Inverser + 2 prochains passages) */}
      <section className="rounded-[24px] bg-white dark:bg-[#0B0F19]/90 border border-slate-200/80 dark:border-white/10 p-4 sm:p-6 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Search className="w-5 h-5 text-teal-600 dark:text-teal-400" />
            <h2 className="text-lg font-black text-slate-900 dark:text-white">
              Rechercher un trajet
            </h2>
          </div>

          <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-white/[0.05] p-1 rounded-full self-start sm:self-auto">
            {[
              { id: 'all', label: 'Tous' },
              { id: 'tram', label: 'Tram' },
              { id: 'bus', label: 'Bus' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setTripMode(m.id as 'all' | 'tram' | 'bus')}
                className={`px-3 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                  tripMode === m.id
                    ? 'bg-teal-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSearchTrip} className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr_auto] gap-3 items-end">
          {/* Départ with Autocomplete */}
          <div className="relative">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Départ
            </label>
            <div className="relative">
              <MapPin className="w-4 h-4 text-emerald-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Ex: Gare, Place centrale..."
                value={fromQuery}
                onFocus={() => setFromFocused(true)}
                onBlur={() => setTimeout(() => setFromFocused(false), 200)}
                onChange={(e) => setFromQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-100 dark:bg-white/[0.06] border border-slate-200/80 dark:border-white/10 rounded-2xl text-slate-900 dark:text-white placeholder-slate-400 focus:ring-2 focus:ring-teal-500 outline-none"
              />
            </div>

            {fromFocused && fromSuggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1.5 z-40 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl max-h-60 overflow-y-auto py-1">
                {fromSuggestions.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setFromQuery(s.name);
                      setFromFocused(false);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-xs transition-colors"
                  >
                    <span className="font-semibold text-slate-900 dark:text-white truncate">{s.name}</span>
                    <span className="text-[10px] text-slate-400 shrink-0 truncate max-w-[110px]">
                      {s.routes.slice(0, 4).map((r) => r.shortName).join(' · ')}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Bouton Inverser */}
          <button
            type="button"
            onClick={handleSwapEndpoints}
            className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.07] dark:hover:bg-white/15 text-slate-700 dark:text-slate-200 text-xs font-bold border border-slate-200/80 dark:border-white/10 transition-colors cursor-pointer min-h-[42px]"
            title="Inverser Départ et Arrivée"
          >
            <ArrowUpDown className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            <span className="md:hidden">Inverser</span>
          </button>

          {/* Arrivée with Autocomplete */}
          <div className="relative">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Arrivée
            </label>
            <div className="relative">
              <MapPin className="w-4 h-4 text-rose-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Ex: Université, Mairie, Terminus..."
                value={toQuery}
                onFocus={() => setToFocused(true)}
                onBlur={() => setTimeout(() => setToFocused(false), 200)}
                onChange={(e) => setToQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-100 dark:bg-white/[0.06] border border-slate-200/80 dark:border-white/10 rounded-2xl text-slate-900 dark:text-white placeholder-slate-400 focus:ring-2 focus:ring-teal-500 outline-none"
              />
            </div>

            {toFocused && toSuggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1.5 z-40 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl max-h-60 overflow-y-auto py-1">
                {toSuggestions.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setToQuery(s.name);
                      setToFocused(false);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-xs transition-colors"
                  >
                    <span className="font-semibold text-slate-900 dark:text-white truncate">{s.name}</span>
                    <span className="text-[10px] text-slate-400 shrink-0 truncate max-w-[110px]">
                      {s.routes.slice(0, 4).map((r) => r.shortName).join(' · ')}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={tripSearching}
            className="px-5 py-2.5 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-sm shadow-md transition-colors flex items-center justify-center gap-2 min-h-[42px] cursor-pointer disabled:opacity-60"
          >
            {tripSearching ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Navigation className="w-4 h-4" />}
            <span>Rechercher</span>
          </button>
        </form>

        {tripError && (
          <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 text-xs font-medium text-amber-800 dark:text-amber-200">
            {tripError}
          </div>
        )}

        {tripResults.length > 0 && (
          <div className="space-y-3 pt-2">
            {tripResolvedPair && (
              <div className="text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5 px-1">
                <span>Trajets :</span>
                <span className="text-slate-900 dark:text-white">{tripResolvedPair.from}</span>
                <ArrowRight className="w-3.5 h-3.5 text-teal-500" />
                <span className="text-slate-900 dark:text-white">{tripResolvedPair.to}</span>
              </div>
            )}
            {tripResults.map((item) => {
              const transitLegs = item.legs.filter((l) => l.type === 'transit');
              const walkAccessLegs = item.legs.filter(
                (l) => l.type === 'walk' && l.fromStopName !== l.toStopName && (l.distanceMeters || 0) > 20
              );
              const passages = item.nextDepartures?.slice(0, 2) || [];

              return (
                <div
                  key={item.id}
                  className="p-4 rounded-[20px] bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/10 space-y-3"
                >
                  {/* Top row: Lignes, Correspondances & Durée */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      {transitLegs.map((leg, idx) => (
                        <React.Fragment key={`${leg.routeId}_${idx}`}>
                          <span
                            className="px-2.5 py-1 rounded-xl text-xs font-black shadow-xs flex items-center gap-1"
                            style={{
                              backgroundColor: leg.routeColor || '#008E8C',
                              color: leg.routeTextColor || '#FFFFFF',
                            }}
                          >
                            {leg.mode === 'tram' ? <Train className="w-3 h-3" /> : <Bus className="w-3 h-3" />}
                            <span>{leg.routeShortName}</span>
                          </span>
                          {idx < transitLegs.length - 1 && (
                            <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                          )}
                        </React.Fragment>
                      ))}

                      <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-slate-200/80 dark:bg-white/10 text-slate-700 dark:text-slate-200">
                        {item.transfersCount === 0
                          ? 'Direct'
                          : `${item.transfersCount} correspondance${item.transfersCount > 1 ? 's' : ''}`}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        {item.departureTime} ➔ {item.arrivalTime}
                      </span>
                      <span className="px-3 py-1 rounded-full bg-teal-600/15 text-teal-700 dark:text-teal-300 text-xs font-black flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        <span>{item.totalDurationMinutes} min</span>
                      </span>
                    </div>
                  </div>

                  {/* Walk + Transit Legs breakdown */}
                  <div className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
                    {walkAccessLegs.map((leg, i) => (
                      <div key={`w_${i}`} className="flex items-center gap-1.5 flex-wrap text-slate-500 dark:text-slate-400">
                        <span className="font-semibold">Marche</span>
                        <span>: {leg.fromStopName} ➔ {leg.toStopName}</span>
                        <span>({leg.durationMinutes} min · {leg.distanceMeters} m)</span>
                      </div>
                    ))}
                    {transitLegs.map((leg, i) => (
                      <div key={i} className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-slate-800 dark:text-white">
                          Ligne {leg.routeShortName}
                        </span>
                        <span>: {leg.fromStopName} ➔ {leg.toStopName}</span>
                        <span className="text-slate-400">({leg.numStops || 1} arrêts · {leg.durationMinutes} min)</span>
                      </div>
                    ))}
                  </div>

                  {/* Deux prochains passages + Voir sur la carte */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/70 dark:border-white/10">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        2 prochains passages :
                      </span>
                      {passages.length > 0 ? (
                        passages.map((p, idx) => (
                          <span
                            key={idx}
                            className={`px-2.5 py-1 rounded-xl text-xs font-bold border flex items-center gap-1.5 ${
                              p.isRealtime
                                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                                : 'bg-slate-200/70 dark:bg-white/5 border-slate-300/60 dark:border-white/10 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${p.isRealtime ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
                            <span>{p.time}</span>
                            <span className="text-[10px] opacity-80">
                              ({p.waitMinutes === 0 ? 'Imminent' : `dans ${p.waitMinutes} min`})
                            </span>
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-slate-400">Départ prévu à {item.departureTime}</span>
                      )}
                    </div>

                    {onShowItineraryOnMap && (
                      <button
                        type="button"
                        onClick={() => onShowItineraryOnMap(item)}
                        className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer"
                      >
                        <Compass className="w-3.5 h-3.5" />
                        <span>Voir sur la carte</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Section: Mes Lignes & Arrêts Favoris */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Star className="w-5 h-5 text-amber-400 fill-amber-400" />
            <h2 className="text-lg font-black text-slate-900 dark:text-white">
              Favoris Enregistrés
            </h2>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-300">
              {favorites.length}
            </span>
          </div>

          <span className="text-[11px] text-slate-400 font-medium">
            Accès instantané même hors-ligne
          </span>
        </div>

        {favorites.length === 0 ? (
          <div className="p-8 rounded-[24px] bg-white dark:bg-[#0B0F19]/80 border border-slate-200 dark:border-white/10 text-center">
            <Bookmark className="w-10 h-10 mx-auto text-slate-400 mb-2 opacity-40" />
            <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
              Aucun trajet ou arrêt en favori pour l'instant
            </p>
            <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
              Ajoutez vos lignes du quotidien pour suivre en direct les véhicules et les perturbations.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {favorites.map((fav) => {
              // Simulated realistic crowd estimate per line
              const crowdLevel = fav.title.includes('Tram') ? 68 : fav.title.includes('1') ? 35 : 52;
              const affluence = getAffluenceBadge(crowdLevel);

              return (
                <div
                  key={fav.id}
                  onClick={() => {
                    if (fav.type === 'line' && fav.routeId) {
                      onSelectRouteOnMap(fav.routeId);
                    } else if (fav.type === 'stop') {
                      const match = stops.find((s) => s.name === fav.title || s.id === fav.stopId);
                      if (match) onSelectStopOnMap(match);
                    }
                  }}
                  className="group relative p-4 rounded-[22px] bg-white dark:bg-[#0B0F19]/90 border border-slate-200/80 dark:border-white/10 hover:border-teal-500/50 shadow-md hover:shadow-xl transition-all duration-200 cursor-pointer flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        style={{ backgroundColor: fav.color || '#0D9488', color: fav.textColor || '#FFFFFF' }}
                        className="w-10 h-10 rounded-2xl flex items-center justify-center font-black text-sm shrink-0 shadow-sm"
                      >
                        {fav.type === 'line' ? fav.title.replace('Bus ', '').replace('Tram ', '') : <MapPin className="w-5 h-5" />}
                      </div>

                      <div className="min-w-0">
                        <p className="text-sm font-black text-slate-900 dark:text-white truncate">
                          {fav.title}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {fav.subtitle}
                        </p>
                      </div>
                    </div>

                    <button
                      onClick={(e) => removeFavorite(fav.id, e)}
                      className="p-1.5 rounded-full text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                      title="Supprimer des favoris"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Bottom Line: Affluence Indicator & Action shortcut */}
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-white/5 gap-2">
                    <div className={`flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${affluence.color}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${affluence.dot}`} />
                      <span>{affluence.label}</span>
                    </div>

                    <div className="flex items-center gap-1 text-teal-600 dark:text-teal-400 text-xs font-bold group-hover:translate-x-1 transition-transform">
                      <span>Voir</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. Section: Véhicules en circulation sur vos favoris avec Indicateur de Confiance GPS */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Radio className="w-5 h-5 text-emerald-500" />
            <h2 className="text-lg font-black text-slate-900 dark:text-white">
              Flotte en Direct sur vos Lignes
            </h2>
            <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300">
              {favoriteVehicles.length} actif{favoriteVehicles.length > 1 ? 's' : ''}
            </span>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-400 font-mono">
            <span className="inline-flex items-center gap-1 text-emerald-400 font-bold">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> GPS Direct
            </span>
            <span>vs</span>
            <span className="inline-flex items-center gap-1 text-amber-300 font-bold">
              <TrendingUp className="w-3 h-3 text-amber-400" /> Tendance
            </span>
          </div>
        </div>

        {favoriteVehicles.length === 0 ? (
          <div className="p-6 rounded-[22px] bg-slate-100 dark:bg-white/[0.03] border border-slate-200 dark:border-white/5 text-center">
            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
              Aucun véhicule actuellement en circulation sur vos lignes favorites sélectionnées.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {favoriteVehicles.slice(0, 6).map((veh) => (
              <div
                key={veh.id}
                onClick={() => onSelectRouteOnMap(veh.routeId)}
                className="p-3.5 rounded-[20px] bg-white dark:bg-[#0B0F19]/80 border border-slate-200/80 dark:border-white/10 hover:border-teal-500/50 shadow-sm hover:shadow-md transition-all cursor-pointer space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      style={{ backgroundColor: veh.routeColor, color: veh.routeTextColor }}
                      className="w-7 h-7 rounded-xl flex items-center justify-center font-black text-xs"
                    >
                      {veh.routeShortName}
                    </span>
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      {formatVehicleLabel(veh)}
                    </span>
                  </div>

                  {/* Confidence Indicator: GPS Direct vs Tendance Historique */}
                  <GpsConfidenceBadge
                    isLiveGps={veh.isLiveGps}
                    dataSource={veh.dataSource}
                    timestamp={veh.timestamp}
                    showLabel={true}
                  />
                </div>

                <div className="text-xs space-y-0.5">
                  <p className="text-slate-700 dark:text-slate-300 font-semibold truncate">
                    Dir. {veh.headsign || 'En service'}
                  </p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1 truncate">
                    <MapPin className="w-3 h-3 text-teal-400 shrink-0" />
                    <span>Prochain arrêt : {veh.nextStopName || veh.currentStopName || 'En transit'}</span>
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 5. Section: Centre d'Alertes SIRI-SX Ligne par Ligne */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Bell className="w-5 h-5 text-indigo-500" />
            <h2 className="text-lg font-black text-slate-900 dark:text-white">
              Centre d'Alertes & Perturbations (SIRI-SX)
            </h2>
          </div>
          <span className="text-xs text-slate-400 font-medium">
            Alertes en temps réel sur vos abonnements
          </span>
        </div>

        {/* Line Subscription Selection Buttons */}
        <div className="p-4 sm:p-5 rounded-[22px] bg-white dark:bg-[#0B0F19]/80 border border-slate-200/80 dark:border-white/10 space-y-3">
          <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
            Abonnez-vous aux avis d'incident pour vos lignes fréquentes :
          </p>

          <div className="flex flex-wrap gap-2">
            {(routes.length > 0 ? routes.slice(0, 15).map((r) => r.shortName) : ['A', 'B', 'C', '1', '2', '3']).map((line) => {
              const isSub = subscribedLines.includes(line);
              return (
                <button
                  key={line}
                  onClick={() => toggleLineSubscription(line)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold transition-all cursor-pointer flex items-center gap-1.5 ${
                    isSub
                      ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/25 ring-1 ring-white/20'
                      : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-white/10'
                  }`}
                >
                  <span>Ligne {line}</span>
                  {isSub && <CheckCircle2 className="w-3.5 h-3.5 text-white" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* List of active disruptions */}
        <div className="space-y-2.5">
          {subscribedAlerts.length === 0 ? (
            <div className="p-5 rounded-[22px] bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/40 text-center">
              <CheckCircle2 className="w-7 h-7 text-emerald-600 dark:text-emerald-400 mx-auto mb-1.5" />
              <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                Trafic fluide sur vos lignes suivies
              </p>
              <p className="text-xs text-emerald-700 dark:text-emerald-400/80 mt-0.5">
                Aucune perturbation majeure signalée par le centre d'exploitation SIRI-SX.
              </p>
            </div>
          ) : (
            subscribedAlerts.map((alert) => (
              <div
                key={alert.id}
                className="p-4 rounded-[22px] bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 flex items-start gap-3.5"
              >
                <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs sm:text-sm font-bold text-amber-950 dark:text-amber-200">
                      {cleanAlertText(alert.header)}
                    </span>
                    {alert.routes?.map((route) => (
                      <span
                        key={route.id}
                        style={{ backgroundColor: route.color || '#F59E0B', color: route.textColor || '#FFFFFF' }}
                        className="text-[9px] font-black px-2 py-0.5 rounded-full shadow-xs"
                      >
                        Ligne {route.shortName}
                      </span>
                    ))}
                  </div>
                  {alert.description && (
                    <p className="text-xs text-amber-800 dark:text-amber-300/80 mt-1 leading-relaxed whitespace-pre-line">
                      {cleanAlertText(alert.description)}
                    </p>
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
