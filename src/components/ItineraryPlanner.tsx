import React, { useState, useMemo, useEffect } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  Search,
  Clock,
  Compass,
  Train,
  Bus,
  ChevronRight,
  ChevronDown,
  Navigation,
  MapPin,
  Sliders,
  Check,
  AlertCircle,
  Radio,
  Filter,
  CheckCircle2,
  AlertTriangle,
  X,
  Pin,
  Bike,
  Edit2,
  Star,
  Crosshair,
  ShieldAlert,
  Sparkles,
  ExternalLink,
  Trash2,
  Footprints,
  Leaf
} from 'lucide-react';
import { LineBadge } from './LineBadge';
import {
  CityId,
  StopItem,
  RouteItem,
  RealtimeVehicle,
  ItineraryResult,
  RouteCategory,
  PinnedPlace,
  NetworkAlert,
  UserFavorite
} from '../types';
import { cleanAlertText } from '../utils/cleanText';

const CITY_CENTER_COORDS: Record<CityId, [number, number]> = {
  angers: [47.4716, -0.5526],
  saumur: [47.26, -0.0769],
  cholet: [47.0601, -0.8794],
  nantes: [47.2184, -1.5536],
  lemans: [48.0061, 0.1996],
  rennes: [48.1173, -1.6778],
  laroche: [46.6705, -1.4264],
  paris: [48.8534, 2.3488],
  montpellier: [43.6108, 3.8767],
  aleop: [47.25, -0.85],
};

function calcItineraryCo2Grams(item: ItineraryResult): number {
  let meters = 0;
  for (const leg of item.legs || []) {
    if (leg.type !== 'transit') continue;
    const pts = leg.pathCoords && leg.pathCoords.length >= 2 ? leg.pathCoords : [leg.fromCoords, leg.toCoords];
    for (let i = 0; i < pts.length - 1; i++) {
      const [lat1, lon1] = pts[i];
      const [lat2, lon2] = pts[i + 1];
      const dLat = (lat2 - lat1) * 111320;
      const dLon = (lon2 - lon1) * 111320 * Math.cos(((lat1 + lat2) * 0.5 * Math.PI) / 180);
      meters += Math.hypot(dLat, dLon);
    }
  }
  const km = Math.max(0.8, meters / 1000);
  return Math.round(km * 135);
}

interface ItineraryPlannerProps {
  cityId?: CityId;
  networkName?: string;
  stops: StopItem[];
  routes: RouteItem[];
  vehicles?: RealtimeVehicle[];
  alerts?: NetworkAlert[];
  onShowItineraryOnMap: (itinerary: ItineraryResult) => void;
  onSelectVehicleOnMap?: (vehicle: RealtimeVehicle) => void;
  onSelectRouteOnMap?: (routeId: string) => void;
  onSelectStopOnMap?: (stop: StopItem) => void;
  onBackToMap?: () => void;
  darkMode: boolean;
}

export const ItineraryPlanner: React.FC<ItineraryPlannerProps> = ({
  cityId = 'angers',
  networkName = 'Irigo',
  stops,
  routes,
  vehicles = [],
  alerts = [],
  onShowItineraryOnMap,
  onSelectVehicleOnMap,
  onSelectRouteOnMap,
  onSelectStopOnMap,
  onBackToMap,
}) => {
  // City-scoped storage keys so Angers never leaks into other cities
  const fromStorageKey = `mouv49_itinerary_from_${cityId}`;
  const toStorageKey = `mouv49_itinerary_to_${cityId}`;
  const resultsStorageKey = `mouv49_itinerary_results_${cityId}`;
  const favStorageKey = `mouv49_user_favorites_${cityId}`;

  // Sub-tab: Itinerary search vs Fleet
  const [plannerTab, setPlannerTab] = useState<'itinerary' | 'fleet'>(() => {
    try {
      const saved = localStorage.getItem('mouv49_planner_tab');
      if (saved === 'itinerary' || saved === 'fleet') return saved;
    } catch {}
    return 'itinerary';
  });

  // SIRI-SX Traffic Alerts banner state
  const [alertsExpanded, setAlertsExpanded] = useState<boolean>(false);

  // Itinerary form states scoped by cityId
  const [fromQuery, setFromQuery] = useState(() => {
    try {
      return localStorage.getItem(fromStorageKey) || '';
    } catch {
      return '';
    }
  });
  const [fromCoords, setFromCoords] = useState<[number, number] | null>(null);

  const [toQuery, setToQuery] = useState(() => {
    try {
      return localStorage.getItem(toStorageKey) || '';
    } catch {
      return '';
    }
  });
  const [toCoords, setToCoords] = useState<[number, number] | null>(null);

  const [departureType, setDepartureType] = useState<'now' | 'custom'>(() => {
    try {
      const saved = localStorage.getItem('mouv49_departure_type');
      if (saved === 'now' || saved === 'custom') return saved;
    } catch {}
    return 'now';
  });

  const [departureTime, setDepartureTime] = useState(() => {
    try {
      const saved = localStorage.getItem('mouv49_departure_time');
      if (saved) return saved;
    } catch {}
    return new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  });

  const [modePreference, setModePreference] = useState<'all' | 'tram' | 'bus'>(() => {
    try {
      const saved = localStorage.getItem('mouv49_mode_pref');
      if (saved === 'all' || saved === 'tram' || saved === 'bus') return saved;
    } catch {}
    return 'all';
  });

  const [walkerProfile, setWalkerProfile] = useState<'fast' | 'medium' | 'slow'>(() => {
    try {
      const saved = localStorage.getItem('mouv49_walker_profile');
      if (saved === 'fast' || saved === 'medium' || saved === 'slow') return saved;
    } catch {}
    return 'medium';
  });

  // City-scoped User Favorites (empty by default, zero Angers leaks)
  const [favorites, setFavorites] = useState<UserFavorite[]>(() => {
    try {
      const saved = localStorage.getItem(favStorageKey);
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });

  const saveFavorites = (newFavs: UserFavorite[]) => {
    setFavorites(newFavs);
    try {
      localStorage.setItem(favStorageKey, JSON.stringify(newFavs));
    } catch {}
  };

  const handleToggleFavoriteCurrentTrip = () => {
    if (!fromQuery.trim() || !toQuery.trim()) return;
    const existingIdx = favorites.findIndex(f => f.type === 'trip' && f.from?.toLowerCase() === fromQuery.trim().toLowerCase() && f.to?.toLowerCase() === toQuery.trim().toLowerCase());
    if (existingIdx !== -1) {
      saveFavorites(favorites.filter((_, idx) => idx !== existingIdx));
    } else {
      const newFav: UserFavorite = {
        id: `fav-trip-${Date.now()}`,
        type: 'trip',
        title: `${fromQuery.trim()} ➔ ${toQuery.trim()}`,
        from: fromQuery.trim(),
        to: toQuery.trim(),
        createdAt: Date.now(),
      };
      saveFavorites([newFav, ...favorites]);
    }
  };

  const isCurrentTripFavorite = useMemo(() => {
    if (!fromQuery.trim() || !toQuery.trim()) return false;
    return favorites.some(f => f.type === 'trip' && f.from?.toLowerCase() === fromQuery.trim().toLowerCase() && f.to?.toLowerCase() === toQuery.trim().toLowerCase());
  }, [favorites, fromQuery, toQuery]);

  // Geolocation for "Ma position actuelle"
  const [locating, setLocating] = useState(false);
  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setError("La géolocalisation n'est pas supportée par votre navigateur.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const { latitude, longitude } = pos.coords;
        let nearest = stops[0];
        let minDist = Infinity;
        for (const s of stops) {
          const d = Math.hypot(s.lat - latitude, s.lon - longitude);
          if (d < minDist) {
            minDist = d;
            nearest = s;
          }
        }
        setFromCoords([latitude, longitude]);
        if (nearest) {
          setFromQuery(nearest.name);
        } else {
          setFromQuery('Ma position');
        }
      },
      (err) => {
        setLocating(false);
        console.warn('Geolocation error:', err);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  // Modal / options toggles
  const [showPreferencesModal, setShowPreferencesModal] = useState(false);
  const [showTimeModal, setShowTimeModal] = useState(false);

  // Auto-complete suggestion lists
  const [fromSuggestionsOpen, setFromSuggestionsOpen] = useState(false);
  const [toSuggestionsOpen, setToSuggestionsOpen] = useState(false);

  // Results
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<ItineraryResult[] | null>(() => {
    try {
      const saved = localStorage.getItem(resultsStorageKey);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [error, setError] = useState<string | null>(null);

  // Fleet monitor states
  const [fleetSearch, setFleetSearch] = useState('');
  const [fleetCategory, setFleetCategory] = useState<RouteCategory>('all');
  const [fleetStatusFilter, setFleetStatusFilter] = useState<'all' | 'on_time' | 'delayed'>('all');

  // Reload all city-scoped fields & clear stale city state immediately when switching city
  useEffect(() => {
    try {
      setFromQuery(localStorage.getItem(fromStorageKey) || '');
      setToQuery(localStorage.getItem(toStorageKey) || '');
      const savedRes = localStorage.getItem(resultsStorageKey);
      setResults(savedRes ? JSON.parse(savedRes) : null);
      const savedFavs = localStorage.getItem(favStorageKey);
      setFavorites(savedFavs ? JSON.parse(savedFavs) : []);
    } catch {
      setFromQuery('');
      setToQuery('');
      setResults(null);
      setFavorites([]);
    }
    setFromCoords(null);
    setToCoords(null);
    setError(null);
    setFromSuggestionsOpen(false);
    setToSuggestionsOpen(false);
    setFleetSearch('');
    setFleetCategory('all');
  }, [cityId, fromStorageKey, toStorageKey, resultsStorageKey, favStorageKey]);

  useEffect(() => {
    try {
      localStorage.setItem(fromStorageKey, fromQuery);
    } catch {}
  }, [fromStorageKey, fromQuery]);

  useEffect(() => {
    try {
      localStorage.setItem(toStorageKey, toQuery);
    } catch {}
  }, [toStorageKey, toQuery]);

  useEffect(() => {
    try {
      localStorage.setItem('mouv49_planner_tab', plannerTab);
    } catch {}
  }, [plannerTab]);

  // Filter stop suggestions
  const fromSuggestions = useMemo(() => {
    if (!fromQuery.trim()) return [];
    const q = fromQuery.toLowerCase().trim();
    return stops.filter(s => s.name.toLowerCase().includes(q) || s.code.includes(q)).slice(0, 6);
  }, [stops, fromQuery]);

  const toSuggestions = useMemo(() => {
    if (!toQuery.trim()) return [];
    const q = toQuery.toLowerCase().trim();
    return stops.filter(s => s.name.toLowerCase().includes(q) || s.code.includes(q)).slice(0, 6);
  }, [stops, toQuery]);

  // Swap From / To
  const handleSwap = () => {
    const temp = fromQuery;
    const tempCoords = fromCoords;
    setFromQuery(toQuery);
    setToQuery(temp);
    setFromCoords(toCoords);
    setToCoords(tempCoords);
  };

  // Quick preset buttons for common hubs adapted to the active city
  const quickHubs = useMemo(() => {
    if (cityId === 'angers') {
      return [
        { label: 'Gare Saint-Laud', query: 'Gares' },
        { label: 'Ralliement', query: 'Ralliement' },
        { label: 'Foch-Maison Bleue', query: 'Foch' },
        { label: 'CHU-Hôpital', query: 'CHU' },
        { label: 'Belle-Beille', query: 'Belle-Beille' },
        { label: 'Roseraie', query: 'Roseraie' },
      ];
    }
    const seenNames = new Set<string>();
    const topStops: { label: string; query: string }[] = [];
    const sorted = [...stops].sort((a, b) => (b.routes?.length || 0) - (a.routes?.length || 0));
    for (const s of sorted) {
      const key = s.name.trim().toLowerCase();
      if (!key || seenNames.has(key)) continue;
      seenNames.add(key);
      topStops.push({ label: s.name, query: s.name });
      if (topStops.length >= 6) break;
    }
    return topStops;
  }, [cityId, stops]);

  // Search Itinerary (with optional Nominatim fallback for street addresses)
  const geocodeCityAddress = async (query: string): Promise<[number, number] | null> => {
    const trimmed = query.trim().toLowerCase();
    const hasExactStop = stops.some((s) => s.name.toLowerCase().includes(trimmed));
    if (hasExactStop || trimmed.length < 3) return null;
    try {
      const [cLat, cLon] = CITY_CENTER_COORDS[cityId] || [47.4716, -0.5526];
      const viewbox = `${cLon - 0.25},${cLat + 0.2},${cLon + 0.25},${cLat - 0.2}`;
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=fr&viewbox=${encodeURIComponent(viewbox)}&bounded=1&q=${encodeURIComponent(query)}`,
        { signal: AbortSignal.timeout(4500) }
      );
      if (!res.ok) return null;
      const arr = await res.json();
      if (Array.isArray(arr) && arr[0]?.lat && arr[0]?.lon) {
        return [parseFloat(arr[0].lat), parseFloat(arr[0].lon)];
      }
    } catch {}
    return null;
  };

  const handleSearch = async () => {
    if (!fromQuery.trim() || !toQuery.trim()) {
      setError('Veuillez renseigner un lieu de départ et d’arrivée');
      return;
    }

    setLoading(true);
    setError(null);
    setFromSuggestionsOpen(false);
    setToSuggestionsOpen(false);

    try {
      const [resolvedFromCoords, resolvedToCoords] = await Promise.all([
        fromCoords ? Promise.resolve(fromCoords) : geocodeCityAddress(fromQuery),
        toCoords ? Promise.resolve(toCoords) : geocodeCityAddress(toQuery),
      ]);

      const params = new URLSearchParams({
        city: cityId,
        from: fromQuery,
        to: toQuery,
        mode: modePreference,
        profile: walkerProfile,
      });
      if (resolvedFromCoords) {
        params.set('fromLat', String(resolvedFromCoords[0]));
        params.set('fromLon', String(resolvedFromCoords[1]));
      }
      if (resolvedToCoords) {
        params.set('toLat', String(resolvedToCoords[0]));
        params.set('toLon', String(resolvedToCoords[1]));
      }

      const url = `/api/gtfs/itinerary?${params.toString()}`;
      const res = await fetch(url);
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Aucun itinéraire trouvé pour cette recherche');
      }
      const data = await res.json();
      if (!data.itineraries || data.itineraries.length === 0) {
        setResults([]);
        setError(`Aucun itinéraire trouvé sur ${networkName} entre ces deux points.`);
      } else {
        setResults(data.itineraries);
        try {
          localStorage.setItem(resultsStorageKey, JSON.stringify(data.itineraries));
        } catch {}
      }
    } catch (err: any) {
      setError(err.message || 'Erreur lors de la recherche d’itinéraire');
    } finally {
      setLoading(false);
    }
  };

  // Filtered vehicles for fleet view
  const filteredFleet = useMemo(() => {
    return vehicles.filter(v => {
      if (fleetCategory !== 'all' && v.category !== fleetCategory) return false;
      if (fleetStatusFilter !== 'all' && v.delayStatus !== fleetStatusFilter) return false;
      if (fleetSearch.trim()) {
        const q = fleetSearch.toLowerCase().trim();
        const matchLine = v.routeShortName.toLowerCase().includes(q);
        const matchDest = v.headsign.toLowerCase().includes(q);
        const matchId = v.vehicleId.toLowerCase().includes(q);
        const matchStop = v.nextStopName.toLowerCase().includes(q) || v.currentStopName.toLowerCase().includes(q);
        return matchLine || matchDest || matchId || matchStop;
      }
      return true;
    });
  }, [vehicles, fleetCategory, fleetStatusFilter, fleetSearch]);

  return (
    <div className="max-w-4xl mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-4 sm:space-y-6 overflow-x-hidden">
      
      {/* 1. EN-TÊTE DE L'ONGLET: REAL-TIME TRAFFIC ALERTS (SIRI-SX) */}
      <div className="w-full">
        {alerts && alerts.length > 0 ? (
          <div className="bg-amber-500/10 dark:bg-amber-950/40 border border-amber-500/30 rounded-2xl sm:rounded-3xl p-3.5 sm:p-4 text-xs transition-all">
            <button
              onClick={() => setAlertsExpanded(!alertsExpanded)}
              className="w-full flex items-center justify-between text-left gap-2 font-bold text-amber-900 dark:text-amber-200"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="text-xs sm:text-sm font-extrabold tabular-nums">
                  Alertes trafic SIRI-SX : {alerts.length} perturbation{alerts.length > 1 ? 's' : ''} signalée{alerts.length > 1 ? 's' : ''} sur le réseau
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0 text-amber-700 dark:text-amber-300 text-[11px] font-semibold">
                <span>{alertsExpanded ? 'Masquer' : 'Voir le détail'}</span>
                <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${alertsExpanded ? 'rotate-180' : ''}`} />
              </div>
            </button>

            {/* Expanded Alerts list */}
            {alertsExpanded && (
              <div className="mt-3 pt-3 border-t border-amber-500/20 space-y-2.5 animate-in fade-in">
                {alerts.map(a => (
                  <div key={a.id} className="p-3 bg-white dark:bg-slate-900/90 rounded-2xl border border-amber-500/20 shadow-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-extrabold text-slate-900 dark:text-white text-xs">
                        {cleanAlertText(a.header)}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 uppercase">
                        {a.effectLabel || 'Perturbation'}
                      </span>
                    </div>
                    {a.description && (
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                        {cleanAlertText(a.description)}
                      </p>
                    )}
                    {a.routes && a.routes.length > 0 && (
                      <div className="flex items-center gap-1 pt-1 flex-wrap">
                        <span className="text-[10px] text-slate-400 font-medium">Lignes concernées :</span>
                        {a.routes.map(r => (
                          <span
                            key={r.id || r.shortName}
                            className="px-2 py-0.5 rounded-md text-[10px] font-black text-white shadow-xs"
                            style={{ backgroundColor: r.color || '#008E8C' }}
                          >
                            {r.shortName}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/80 text-emerald-800 dark:text-emerald-300 text-xs font-semibold">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>Trafic fluide • Aucune perturbation majeure sur le réseau {networkName}</span>
            </div>
            <span className="text-[10px] uppercase font-bold text-emerald-600 dark:text-emerald-400 tracking-wider">
              En direct
            </span>
          </div>
        )}
      </div>

      {/* Sub-navigation Switcher: Itinéraires vs Flotte */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold">
          <button
            onClick={() => setPlannerTab('itinerary')}
            className={`px-3.5 py-2 rounded-xl transition-all whitespace-nowrap flex items-center gap-1.5 ${
              plannerTab === 'itinerary'
                ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Navigation className="w-3.5 h-3.5 text-indigo-600" />
            <span>Itinéraires & Trajets</span>
          </button>

          <button
            onClick={() => setPlannerTab('fleet')}
            className={`px-3.5 py-2 rounded-xl transition-all whitespace-nowrap flex items-center gap-1.5 ${
              plannerTab === 'fleet'
                ? 'bg-white dark:bg-slate-700 text-teal-700 dark:text-teal-300 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Radio className="w-3.5 h-3.5 text-teal-600 animate-pulse" />
            <span>Flotte ({vehicles.length})</span>
          </button>
        </div>

        {onBackToMap && (
          <button
            onClick={onBackToMap}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs transition-colors"
          >
            <Compass className="w-3.5 h-3.5 text-teal-600" />
            <span>Retour Carte</span>
          </button>
        )}
      </div>

      {/* SECTION ITINÉRAIRE MULTI-LIGNES & FAVORIS */}
      {plannerTab === 'itinerary' && (
        <div className="space-y-4 sm:space-y-6">
          <div id="itinerary-search-container" className="bg-white/90 dark:bg-white/[0.03] rounded-[24px] shadow-sm dark:shadow-2xl border border-slate-200/80 dark:border-white/[0.08] backdrop-blur-xl p-5 sm:p-7 relative transition-colors">
            
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
                  <span>Recherche d'Itinéraire Multi-lignes</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Combinez tramways, bus majeurs, suburbains, scolaires et marche à pied
                </p>
              </div>

              {/* Toggle favorite for this current trip */}
              {fromQuery && toQuery && (
                <button
                  onClick={handleToggleFavoriteCurrentTrip}
                  className={`px-3 py-1.5 rounded-full border transition-all flex items-center gap-1.5 text-xs font-bold cursor-pointer ${
                    isCurrentTripFavorite
                      ? 'bg-amber-500/10 border-amber-500/40 text-amber-500'
                      : 'bg-slate-100 dark:bg-white/[0.05] border-slate-200 dark:border-white/[0.08] text-slate-500 hover:text-amber-500'
                  }`}
                  title={isCurrentTripFavorite ? 'Retirer ce trajet des favoris' : 'Enregistrer ce trajet dans vos favoris'}
                >
                  <Star className={`w-3.5 h-3.5 ${isCurrentTripFavorite ? 'fill-amber-500 text-amber-500' : ''}`} />
                  <span className="hidden sm:inline">{isCurrentTripFavorite ? 'Favori' : 'Ajouter favori'}</span>
                </button>
              )}
            </div>

            {/* Input Box: De / À with Swap & Geolocation button */}
            <div className="relative border border-slate-200/80 dark:border-white/[0.08] rounded-[20px] p-3.5 bg-slate-50/80 dark:bg-white/[0.02] backdrop-blur-md mb-3.5">
              
              {/* De : Input */}
              <div className="relative flex items-center gap-2.5 py-1.5">
                <span className="w-3.5 h-3.5 rounded-full border-2 border-indigo-600 dark:border-indigo-400 bg-white dark:bg-slate-900 shrink-0" />
                <div className="flex-1 min-w-0">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    Départ :
                  </label>
                  <input
                    type="text"
                    value={fromQuery}
                    placeholder="Arrêt, adresse ou position..."
                    onChange={(e) => {
                      setFromQuery(e.target.value);
                      setFromCoords(null);
                      setFromSuggestionsOpen(true);
                    }}
                    onFocus={() => setFromSuggestionsOpen(true)}
                    className="w-full bg-transparent text-sm font-semibold text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none"
                  />
                </div>

                {/* Geolocation Button "Ma position" */}
                <button
                  onClick={handleUseCurrentLocation}
                  disabled={locating}
                  className="px-3 py-1.5 bg-indigo-50 dark:bg-indigo-950/80 hover:bg-indigo-100 dark:hover:bg-indigo-900 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 rounded-full text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                  title="Utiliser ma position GPS actuelle"
                >
                  <Crosshair className={`w-3.5 h-3.5 ${locating ? 'animate-spin text-indigo-600' : ''}`} />
                  <span className="hidden sm:inline">Ma position</span>
                </button>

                {/* Suggestions for From */}
                {fromSuggestionsOpen && fromSuggestions.length > 0 && (
                  <div className="absolute left-0 right-10 top-full mt-1.5 z-30 bg-white dark:bg-[#0B0F19] rounded-[20px] shadow-2xl border border-slate-200/80 dark:border-white/[0.08] py-1.5 max-h-48 overflow-y-auto">
                    {fromSuggestions.map(s => (
                      <button
                        key={s.id}
                        onClick={() => {
                          setFromQuery(s.name);
                          setFromCoords([s.lat, s.lon]);
                          setFromSuggestionsOpen(false);
                        }}
                        className="w-full text-left px-3.5 py-2 text-xs hover:bg-slate-100 dark:hover:bg-white/[0.05] flex items-center justify-between cursor-pointer"
                      >
                        <span className="font-semibold text-slate-900 dark:text-white truncate">{s.name}</span>
                        <span className="text-[10px] text-slate-400 shrink-0 ml-2">Code {s.code}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="h-px bg-slate-200/80 dark:border-white/[0.06] my-1 ml-6 mr-10" />

              {/* À : Input */}
              <div className="relative flex items-center gap-2.5 py-1.5">
                <MapPin className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <div className="flex-1 min-w-0">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    Arrivée :
                  </label>
                  <input
                    type="text"
                    value={toQuery}
                    placeholder="Arrêt, commune ou destination..."
                    onChange={(e) => {
                      setToQuery(e.target.value);
                      setToCoords(null);
                      setToSuggestionsOpen(true);
                    }}
                    onFocus={() => setToSuggestionsOpen(true)}
                    className="w-full bg-transparent text-sm font-semibold text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none"
                  />
                </div>

                {/* Suggestions for To */}
                {toSuggestionsOpen && toSuggestions.length > 0 && (
                  <div className="absolute left-0 right-10 top-full mt-1.5 z-30 bg-white dark:bg-[#0B0F19] rounded-[20px] shadow-2xl border border-slate-200/80 dark:border-white/[0.08] py-1.5 max-h-48 overflow-y-auto">
                    {toSuggestions.map(s => (
                      <button
                        key={s.id}
                        onClick={() => {
                          setToQuery(s.name);
                          setToCoords([s.lat, s.lon]);
                          setToSuggestionsOpen(false);
                        }}
                        className="w-full text-left px-3.5 py-2 text-xs hover:bg-slate-100 dark:hover:bg-white/[0.05] flex items-center justify-between cursor-pointer"
                      >
                        <span className="font-semibold text-slate-900 dark:text-white truncate">{s.name}</span>
                        <span className="text-[10px] text-slate-400 shrink-0 ml-2">Code {s.code}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Swap Button ⇅ as rounded-full pill */}
              <button
                onClick={handleSwap}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-white dark:bg-white/[0.08] hover:bg-slate-100 dark:hover:bg-white/15 text-indigo-900 dark:text-indigo-300 shadow-xs border border-slate-200/80 dark:border-white/[0.08] transition-colors cursor-pointer"
                title="Inverser départ et arrivée"
              >
                <ArrowUpDown className="w-4 h-4" />
              </button>
            </div>

            {/* 2. SECTION FAVORIS (ACCÈS RAPIDE) */}
            <div className="border border-slate-100 dark:border-white/[0.06] rounded-[20px] p-3 bg-slate-50/60 dark:bg-white/[0.02] mb-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black uppercase tracking-wider text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                  <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                  <span>Mes Favoris (Accès rapide 1-clic)</span>
                </span>
                <span className="text-[10px] text-slate-400">
                  {favorites.length} enregistré{favorites.length > 1 ? 's' : ''}
                </span>
              </div>

              {favorites.length > 0 ? (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
                  {favorites.map(f => (
                    <div
                      key={f.id}
                      className="flex items-center gap-1 bg-white dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/[0.08] rounded-full px-3 py-1 text-xs font-semibold shadow-xs shrink-0 group"
                    >
                      <button
                        onClick={() => {
                          if (f.type === 'trip' && f.from && f.to) {
                            setFromQuery(f.from);
                            setToQuery(f.to);
                          } else if (f.type === 'stop' && f.stopName) {
                            setFromQuery(f.stopName);
                          } else if (f.type === 'route' && f.routeShortName && onSelectRouteOnMap) {
                            onSelectRouteOnMap(f.routeShortName);
                          }
                        }}
                        className="flex items-center gap-1.5 text-slate-800 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer"
                      >
                        <Star className="w-3 h-3 text-amber-500 fill-amber-500 shrink-0" />
                        <span className="truncate max-w-[150px]">{f.title}</span>
                      </button>

                      <button
                        onClick={() => saveFavorites(favorites.filter(item => item.id !== f.id))}
                        className="text-slate-300 hover:text-red-500 p-0.5 rounded-full transition-colors ml-1 cursor-pointer"
                        title="Supprimer ce favori"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-[11px] text-slate-400 italic">
                  Aucun favori enregistré. Cliquez sur l'étoile lors d'une recherche pour l'ajouter en favori !
                </div>
              )}
            </div>

            {/* Quick Hubs as rounded-full pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-2 mb-3.5 scrollbar-none">
              <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider shrink-0">
                Pôles rapides:
              </span>
              {quickHubs.map(hub => (
                <button
                  key={hub.label}
                  onClick={() => {
                    if (!fromQuery) setFromQuery(hub.query);
                    else setToQuery(hub.query);
                  }}
                  className="px-3 py-1 text-xs bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.05] dark:hover:bg-white/10 rounded-full text-slate-700 dark:text-slate-300 font-medium whitespace-nowrap transition-colors cursor-pointer"
                >
                  {hub.label}
                </button>
              ))}
            </div>

            {/* Options Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-4">
              {/* Row 1: Départ */}
              <button
                onClick={() => setShowTimeModal(!showTimeModal)}
                className="py-2.5 px-3.5 border border-slate-200 dark:border-slate-800 rounded-2xl flex items-center justify-between text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
              >
                <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                  <span className="text-slate-400 font-medium">Départ :</span>
                  <span className="font-bold text-indigo-700 dark:text-indigo-400">
                    {departureType === 'now' ? 'Maintenant' : `à ${departureTime}`}
                  </span>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </button>

              {/* Row 2: Préférences de mode */}
              <button
                onClick={() => setShowPreferencesModal(!showPreferencesModal)}
                className="py-2.5 px-3.5 border border-slate-200 dark:border-slate-800 rounded-2xl flex items-center justify-between text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
              >
                <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300 truncate">
                  <span className="text-slate-400 font-medium shrink-0">Mode :</span>
                  <span className="font-bold text-indigo-700 dark:text-indigo-400 truncate">
                    {modePreference === 'all'
                      ? 'Tout le réseau'
                      : modePreference === 'tram'
                      ? 'Tramway seul'
                      : 'Bus seul'}
                  </span>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            </div>

            {/* Time options modal */}
            {showTimeModal && (
              <div className="p-3 mb-3 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700 flex items-center gap-3 text-xs">
                <button
                  onClick={() => {
                    setDepartureType('now');
                    setShowTimeModal(false);
                  }}
                  className={`px-3 py-1.5 rounded-xl font-bold ${
                    departureType === 'now'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  Maintenant
                </button>
                <div className="flex items-center gap-2">
                  <span className="text-slate-500">Heure:</span>
                  <input
                    type="time"
                    value={departureTime}
                    onChange={(e) => {
                      setDepartureTime(e.target.value);
                      setDepartureType('custom');
                    }}
                    className="px-2.5 py-1 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            )}

            {/* Mode preferences modal */}
            {showPreferencesModal && (
              <div className="p-3 mb-3 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700 flex flex-wrap gap-2 text-xs">
                <button
                  onClick={() => { setModePreference('all'); setShowPreferencesModal(false); }}
                  className={`px-3 py-1.5 rounded-xl font-bold ${modePreference === 'all' ? 'bg-indigo-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-700'}`}
                >
                  Tout le réseau (Tramway & Bus)
                </button>
                <button
                  onClick={() => { setModePreference('tram'); setShowPreferencesModal(false); }}
                  className={`px-3 py-1.5 rounded-xl font-bold ${modePreference === 'tram' ? 'bg-indigo-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-700'}`}
                >
                  Tramway / Métro uniquement
                </button>
                <button
                  onClick={() => { setModePreference('bus'); setShowPreferencesModal(false); }}
                  className={`px-3 py-1.5 rounded-xl font-bold ${modePreference === 'bus' ? 'bg-indigo-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-700'}`}
                >
                  Bus uniquement
                </button>
              </div>
            )}

            {/* Primary Search CTA Button */}
            <button
              onClick={handleSearch}
              disabled={loading}
              className="w-full py-3.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm rounded-2xl shadow-lg transition-all flex items-center justify-center gap-2 disabled:opacity-50 min-h-[48px]"
            >
              {loading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Calcul et optimisation de l'itinéraire multi-lignes...</span>
                </>
              ) : (
                <div className="flex items-center gap-2">
                  <Search className="w-4 h-4" />
                  <span>Calculer l'itinéraire</span>
                </div>
              )}
            </button>

          </div>

          {/* Error Message */}
          {error && (
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs flex items-center gap-2.5">
              <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Results: Proposition Cards */}
          {results && results.length > 0 && (
            <div className="space-y-4">
              
              <div className="text-xs font-extrabold text-slate-800 dark:text-slate-200 uppercase tracking-wider flex items-center justify-between">
                <span>Itinéraires recommandés ({results.length})</span>
                <span className="text-[11px] font-normal text-slate-400">Cliquez sur une étape pour voir sur la carte</span>
              </div>

              {/* Itinerary Cards */}
              <div className="space-y-3">
                {results.map((item, idx) => (
                  <div
                    key={item.id || idx}
                    className="bg-white/90 dark:bg-white/[0.03] rounded-[22px] p-4.5 sm:p-5 border border-slate-200/80 dark:border-white/[0.08] backdrop-blur-xl shadow-xs hover:border-indigo-500/60 hover:shadow-md transition-all space-y-3.5"
                  >
                    {/* Top Row: Départ - Arrivée | Marche | CO2 */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 pb-2.5 border-b border-slate-100 dark:border-white/[0.06]">
                      <div className="tabular-nums">
                        Départ <span className="font-extrabold text-slate-900 dark:text-white">{item.departureTime}</span> - Arrivée <span className="font-extrabold text-slate-900 dark:text-white">{item.arrivalTime}</span>
                      </div>
                      <div className="flex items-center gap-3 tabular-nums">
                        <span className="inline-flex items-center gap-1 font-medium">
                          <Footprints className="w-3.5 h-3.5 text-slate-400" />
                          <span>{item.walkDurationMinutes} min</span>
                        </span>
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-bold">
                          <Leaf className="w-3.5 h-3.5" />
                          <span>-{calcItineraryCo2Grams(item)}g CO₂</span>
                        </span>
                      </div>
                    </div>

                    {/* Middle Row: Duration + Line Badges */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-baseline gap-1.5 tabular-nums">
                        <span className="text-3xl font-black text-slate-900 dark:text-white leading-none">
                          {item.totalDurationMinutes}
                        </span>
                        <span className="text-xs font-bold text-slate-400 uppercase">
                          min
                        </span>
                      </div>

                      {/* Legs summary badges */}
                      <div className="flex items-center gap-1.5 flex-wrap justify-end">
                        {item.legs.map((leg, lIdx) => (
                          <React.Fragment key={lIdx}>
                            {leg.type === 'walk' ? (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/[0.06] text-slate-500 dark:text-slate-300 text-[11px] font-semibold tabular-nums">
                                <Footprints className="w-3 h-3" />
                                <span>{leg.durationMinutes}'</span>
                              </span>
                            ) : (
                              <LineBadge
                                shortName={leg.routeShortName || '—'}
                                color={leg.routeColor}
                                textColor={leg.routeTextColor}
                                type={leg.mode === 'tram' ? 0 : 3}
                                size="sm"
                              />
                            )}
                            {lIdx < item.legs.length - 1 && (
                              <ChevronRight className="w-3 h-3 text-slate-300 dark:text-slate-600 shrink-0" />
                            )}
                          </React.Fragment>
                        ))}
                      </div>
                    </div>

                    {/* Continuous vertical thread breakdown */}
                    <div className="pt-2.5 border-t border-slate-100 dark:border-white/[0.06]">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-2">
                        Étapes du trajet
                      </span>
                      <div className="relative pl-5">
                        {/* Vertical connecting thread */}
                        <div
                          aria-hidden="true"
                          className="absolute left-[7px] top-3 bottom-3 w-[1.5px] bg-slate-200 dark:bg-white/15"
                        />
                        <div className="space-y-1">
                          {item.legs.map((leg, lIdx) => {
                            const nodeColor =
                              leg.type === 'walk' ? '#64748B' : leg.routeColor || '#0D9488';
                            return (
                              <button
                                key={lIdx}
                                type="button"
                                onClick={() => onShowItineraryOnMap(item)}
                                className="relative w-full text-left py-2 px-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-white/[0.04] flex items-start justify-between gap-3 transition-colors group cursor-pointer"
                                title="Visualiser cette étape sur la carte"
                              >
                                {/* Node dot on vertical rail */}
                                <span
                                  aria-hidden="true"
                                  className="absolute -left-[19px] top-3 w-3 h-3 rounded-full border-2 border-white dark:border-slate-900 shrink-0"
                                  style={{ backgroundColor: nodeColor }}
                                />

                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    {leg.type === 'walk' ? (
                                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                        <Footprints className="w-3.5 h-3.5" />
                                        <span>Marche</span>
                                      </span>
                                    ) : (
                                      <LineBadge
                                        shortName={leg.routeShortName || '—'}
                                        color={leg.routeColor}
                                        textColor={leg.routeTextColor}
                                        type={leg.mode === 'tram' ? 0 : 3}
                                        size="xs"
                                      />
                                    )}
                                    <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                      {leg.type === 'walk'
                                        ? `Vers ${leg.toStopName}`
                                        : `Direction ${leg.toStopName}`}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                    {leg.fromStopName} → {leg.toStopName}
                                  </div>
                                </div>

                                <div className="shrink-0 flex flex-col items-end tabular-nums">
                                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                                    {leg.durationMinutes} min
                                  </span>
                                  <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-0.5 opacity-80 group-hover:opacity-100">
                                    <span>Carte</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Primary CTA */}
                    <button
                      type="button"
                      onClick={() => onShowItineraryOnMap(item)}
                      className="w-full py-2.5 px-4 rounded-xl bg-teal-600 hover:bg-teal-500 active:scale-[0.99] text-white font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
                    >
                      <Compass className="w-4 h-4" />
                      <span>Voir sur la carte</span>
                    </button>

                  </div>
                ))}
              </div>

            </div>
          )}

        </div>
      )}

      {/* SECTION FLOTTE EN DIRECT */}
      {plannerTab === 'fleet' && (
        <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Flotte {networkName} en circulation ({filteredFleet.length} véhicules)
              </h2>
              <p className="text-xs text-slate-500">
                Positions GPS et retards mis à jour en direct
              </p>
            </div>

            {/* Quick search input in fleet */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Filtrer bus, tram, terminus..."
                value={fleetSearch}
                onChange={(e) => setFleetSearch(e.target.value)}
                className="pl-8 pr-3 py-1.5 text-xs bg-slate-100 dark:bg-slate-800 rounded-xl text-slate-900 dark:text-white focus:outline-none w-56"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[500px] overflow-y-auto pr-1">
            {filteredFleet.map(v => (
              <div
                key={v.id || v.vehicleId}
                onClick={() => onSelectVehicleOnMap && onSelectVehicleOnMap(v)}
                className="p-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 hover:border-teal-500 bg-slate-50 dark:bg-slate-800/40 cursor-pointer text-xs space-y-1.5 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <LineBadge
                    shortName={v.routeShortName || '—'}
                    color={v.routeColor}
                    textColor={v.routeTextColor}
                    type={v.routeType}
                    size="xs"
                  />
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md tabular-nums ${
                    v.delayStatus === 'delayed'
                      ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                      : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                  }`}>
                    {v.delayStatus === 'delayed' ? 'Retardé' : 'À l\'heure'}
                  </span>
                </div>
                <div className="font-bold text-slate-900 dark:text-white truncate">
                  Vers {v.headsign}
                </div>
                <div className="text-[10px] text-slate-400">
                  Prochain : {v.nextStopName || 'En transit'}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

    </div>
  );
};
