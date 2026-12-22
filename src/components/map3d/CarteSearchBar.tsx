import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  Clock,
  Map as MapIcon,
  MapPin,
  Moon,
  Navigation,
  Route as RouteIcon,
  Search,
  Settings,
  Star,
  Sun,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { ItineraryResult, RouteItem, StopItem } from '../../types';
import { CityNetwork } from './SelecteurVille';
import { getCleanLineLabel, sanitizeHexColor } from './vehicleIcons';

export type MapModeFilter = 'all' | 'tram' | 'bus';

interface AddressResult {
  id: string;
  label: string;
  lon: number;
  lat: number;
}

interface SearchHistoryEntry {
  kind: 'route' | 'stop' | 'place';
  id: string;
  label: string;
  color?: string;
  lon?: number;
  lat?: number;
}

interface CommuneOption {
  name: string;
  stopCount: number;
}

interface ExpressFavorite {
  id: string;
  type: 'line' | 'stop' | 'trip';
  title: string;
  routeId?: string;
  stopId?: string;
  color?: string;
}

interface CarteSearchBarProps {
  selectedCity: CityNetwork;
  onOpenCitySelector: () => void;
  vehicleCount?: number;
  alertsCount?: number;
  onOpenAlerts?: () => void;
  darkMode?: boolean;
  onToggleDarkMode?: () => void;
  user?: User | null;
  onOpenAuth?: () => void;
  onOpenSettings?: () => void;
  modeFilter?: MapModeFilter;
  onChangeModeFilter?: (mode: MapModeFilter) => void;
  expressFavorites?: ExpressFavorite[];
  routes: RouteItem[];
  stops: StopItem[];
  selectedLineIds: string[];
  onToggleLineId: (routeId: string) => void;
  onClearLineIds: () => void;
  onSelectStop: (stop: StopItem) => void;
  onSelectCoordinates?: (lon: number, lat: number, label: string) => void;
  activeItinerary: ItineraryResult | null;
  onClearItinerary: () => void;
  traceOnlyMode?: boolean;
  availableCommunes?: CommuneOption[];
  selectedCommune?: string | null;
  onSelectCommune?: (commune: string | null) => void;
  communeRoutes?: RouteItem[];
  followingVehicle?: boolean;
  onReleaseFollow?: () => void;
}

const HISTORY_KEY = 'mouv49_search_history_v1';

function normalizeFrenchText(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const CarteSearchBar: React.FC<CarteSearchBarProps> = ({
  selectedCity,
  onOpenCitySelector,
  vehicleCount = 0,
  alertsCount = 0,
  onOpenAlerts,
  darkMode = true,
  onToggleDarkMode,
  user,
  onOpenAuth,
  onOpenSettings,
  modeFilter = 'all',
  onChangeModeFilter,
  expressFavorites = [],
  routes,
  stops,
  selectedLineIds,
  onToggleLineId,
  onClearLineIds,
  onSelectStop,
  onSelectCoordinates,
  activeItinerary,
  onClearItinerary,
  traceOnlyMode = false,
  availableCommunes = [],
  selectedCommune = null,
  onSelectCommune,
  communeRoutes = [],
  followingVehicle = false,
  onReleaseFollow,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [communeFilter, setCommuneFilter] = useState('');
  const [communePanelOpen, setCommunePanelOpen] = useState(false);
  const [addressHits, setAddressHits] = useState<AddressResult[]>([]);
  const [history, setHistory] = useState<SearchHistoryEntry[]>(() => {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // Deduplicate & sort communes strictly alphabetically (accent-aware FR)
  const cleanCommunes = useMemo(() => {
    const map = new Map<string, CommuneOption>();
    for (const c of availableCommunes) {
      const name = String(c?.name || '').trim();
      if (!name) continue;
      const key = normalizeFrenchText(name);
      const prev = map.get(key);
      if (!prev || c.stopCount > prev.stopCount) {
        map.set(key, { name, stopCount: (prev?.stopCount || 0) + (c.stopCount || 0) });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
  }, [availableCommunes]);

  const filteredCommunes = useMemo(() => {
    const f = normalizeFrenchText(communeFilter);
    if (!f) return cleanCommunes;
    return cleanCommunes.filter((c) => normalizeFrenchText(c.name).includes(f));
  }, [cleanCommunes, communeFilter]);

  useEffect(() => {
    setCommuneFilter('');
    setCommunePanelOpen(false);
  }, [selectedCity.id]);

  const pushHistory = (entry: SearchHistoryEntry) => {
    setHistory((prev) => {
      const filtered = prev.filter((item) => !(item.kind === entry.kind && item.id === entry.id));
      const next = [entry, ...filtered].slice(0, 5);
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const clearHistory = () => {
    setHistory([]);
    try {
      localStorage.removeItem(HISTORY_KEY);
    } catch {}
  };

  const matchingRoutes = useMemo(() => {
    const q = normalizeFrenchText(searchQuery);
    if (!q) return [];
    return routes
      .filter((r) => normalizeFrenchText(r.shortName).includes(q) || normalizeFrenchText(r.longName).includes(q))
      .slice(0, 5);
  }, [routes, searchQuery]);

  const matchingStops = useMemo(() => {
    const q = normalizeFrenchText(searchQuery);
    if (q.length < 2) return [];
    return stops.filter((s) => normalizeFrenchText(s.name).includes(q)).slice(0, 6);
  }, [stops, searchQuery]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 4 || !searchOpen || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setAddressHits([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const scoped = `${q}, ${selectedCity.name}, France`;
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&limit=3&countrycodes=fr&q=${encodeURIComponent(scoped)}`,
          { signal: controller.signal, headers: { Accept: 'application/json' } }
        );
        if (!res.ok) return;
        const data = await res.json();
        if (Array.isArray(data)) {
          setAddressHits(
            data
              .filter((d) => Number.isFinite(Number(d.lon)) && Number.isFinite(Number(d.lat)))
              .map((d) => ({
                id: String(d.place_id),
                label: String(d.display_name || q).split(',').slice(0, 2).join(', '),
                lon: Number(d.lon),
                lat: Number(d.lat),
              }))
          );
        }
      } catch {}
    }, 380);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery, searchOpen, selectedCity.name]);

  const userInitial = (user?.displayName || user?.email || user?.phoneNumber || 'M').charAt(0).toUpperCase();

  return (
    <div
      className="fixed left-3 right-3 z-30 flex flex-col gap-2 pointer-events-none"
      style={{ top: 'max(0.75rem, env(safe-area-inset-top))' }}
    >
      {/* SINGLE Ultra-thin floating Dynamic Pill top bar */}
      <div className="flex items-center justify-between gap-2 w-full">
        {/* Left: M49 + active city + live pulsing dot */}
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={onOpenCitySelector}
            title={`Réseau ${selectedCity.networkName} · ${vehicleCount} véhicules actifs`}
            className="pointer-events-auto h-10 pl-1.5 pr-3 rounded-full bg-slate-950/60 hover:bg-slate-900/75 backdrop-blur-xl border border-white/12 shadow-[0_8px_28px_rgba(2,6,23,0.48)] flex items-center gap-2 text-white cursor-pointer transition-all active:scale-95 min-w-0"
          >
            <img
              src="/assets/icon-mouv49.svg"
              alt="Mouv49"
              className="w-7 h-7 rounded-full shrink-0 shadow-xs object-cover"
            />
            <span className="text-xs font-extrabold tracking-tight truncate max-w-[125px] sm:max-w-[180px]">
              {selectedCity.name}
            </span>
            <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-200/90 tabular-nums shrink-0">
              <span className={`w-1.5 h-1.5 rounded-full ${vehicleCount > 0 ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
              {vehicleCount}
            </span>
            <span className="sm:hidden w-1.5 h-1.5 rounded-full shrink-0 bg-emerald-400 animate-pulse" />
            <ChevronDown className="w-3.5 h-3.5 text-slate-300 shrink-0" />
          </button>

          {alertsCount > 0 && onOpenAlerts && (
            <button
              type="button"
              onClick={onOpenAlerts}
              title="Voir les perturbations signalées"
              className="pointer-events-auto h-8 px-2.5 rounded-full bg-amber-500/20 hover:bg-amber-500/30 backdrop-blur-xl border border-amber-400/35 text-amber-200 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer tabular-nums shrink-0"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
              <span>{alertsCount}</span>
            </button>
          )}
        </div>

        {/* Center/Expand: slim translucent search pill (desktop/tablet inline) */}
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="pointer-events-auto hidden md:flex flex-1 max-w-xs h-10 px-3.5 rounded-full bg-slate-950/55 hover:bg-slate-900/72 backdrop-blur-xl border border-white/12 shadow-[0_8px_28px_rgba(2,6,23,0.4)] items-center gap-2 text-xs text-slate-300 cursor-pointer transition-colors"
        >
          <Search className="w-3.5 h-3.5 text-cyan-300 shrink-0" strokeWidth={1.75} />
          <span className="truncate">
            {selectedCommune ? `Commune : ${selectedCommune}` : 'Ligne, arrêt, commune...'}
          </span>
        </button>

        {/* Right: ONLY 2 small circular icon buttons (theme + profile) + mobile search icon */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Rechercher"
            className="pointer-events-auto md:hidden w-10 h-10 rounded-full bg-slate-950/60 hover:bg-slate-900/75 backdrop-blur-xl border border-white/12 shadow-[0_8px_24px_rgba(2,6,23,0.45)] flex items-center justify-center text-cyan-300 cursor-pointer active:scale-95"
          >
            <Search className="w-4 h-4" strokeWidth={1.75} />
          </button>

          {onToggleDarkMode && (
            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label="Basculer le mode jour/nuit"
              title={darkMode ? 'Passer en mode jour' : 'Passer en mode nuit'}
              className="pointer-events-auto w-10 h-10 rounded-full bg-slate-950/60 hover:bg-slate-900/75 backdrop-blur-xl border border-white/12 shadow-[0_8px_24px_rgba(2,6,23,0.45)] flex items-center justify-center text-slate-100 cursor-pointer active:scale-95"
            >
              {darkMode ? (
                <Sun className="w-4 h-4 text-amber-300" strokeWidth={1.75} />
              ) : (
                <Moon className="w-4 h-4 text-cyan-200" strokeWidth={1.75} />
              )}
            </button>
          )}

          {onOpenAuth && (
            <button
              type="button"
              onClick={onOpenAuth}
              aria-label="Compte utilisateur"
              title={user ? `Compte : ${user.displayName || user.email}` : 'Connexion / Invité'}
              className="pointer-events-auto w-10 h-10 rounded-full bg-slate-950/60 hover:bg-slate-900/75 backdrop-blur-xl border border-white/12 shadow-[0_8px_24px_rgba(2,6,23,0.45)] flex items-center justify-center overflow-hidden cursor-pointer active:scale-95"
            >
              {user?.photoURL ? (
                <img src={user.photoURL} alt="" className="w-full h-full object-cover" />
              ) : user ? (
                <span className="w-full h-full bg-gradient-to-br from-[#0EA5E9] to-[#22D3EE] text-slate-950 text-xs font-black flex items-center justify-center">
                  {userInitial}
                </span>
              ) : (
                <UserIcon className="w-4 h-4 text-slate-200" strokeWidth={1.75} />
              )}
            </button>
          )}
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Paramètres et statistiques"
              title="Paramètres & Statistiques"
              className="pointer-events-auto w-10 h-10 rounded-full bg-slate-950/60 hover:bg-slate-900/75 backdrop-blur-xl border border-white/12 shadow-[0_8px_24px_rgba(2,6,23,0.45)] flex items-center justify-center text-slate-300 hover:text-white cursor-pointer active:scale-95"
            >
              <Settings className="w-4 h-4" strokeWidth={1.75} />
            </button>
          )}
        </div>
      </div>

      {/* Slim compact contextual chips row ONLY when active (itinerary / routes / commune / follow / mode) */}
      <div className="flex flex-wrap items-center gap-1.5 pointer-events-none">
        {onChangeModeFilter && !activeItinerary && selectedLineIds.length === 0 && !traceOnlyMode && (
          <div className="pointer-events-auto inline-flex items-center p-0.5 rounded-full bg-slate-950/55 backdrop-blur-xl border border-white/10 text-[10.5px] font-bold">
            {(
              [
                { id: 'all', label: 'Tous' },
                { id: 'tram', label: 'Tram' },
                { id: 'bus', label: 'Bus' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeModeFilter(opt.id)}
                className={`px-2.5 py-1 rounded-full transition-all cursor-pointer ${
                  modeFilter === opt.id
                    ? 'bg-gradient-to-r from-[#0EA5E9] to-[#22D3EE] text-slate-950 shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        {followingVehicle && onReleaseFollow && (
          <button
            type="button"
            onClick={onReleaseFollow}
            className="pointer-events-auto h-7 px-3 rounded-full bg-gradient-to-r from-[#0EA5E9] to-[#22D3EE] text-slate-950 text-[11px] font-extrabold flex items-center gap-1.5 shadow-lg cursor-pointer"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-slate-950 animate-pulse" />
            <span>Suivi actif · Libérer</span>
            <X className="w-3 h-3" />
          </button>
        )}

        {selectedCommune && onSelectCommune && (
          <button
            type="button"
            onClick={() => onSelectCommune(null)}
            className="pointer-events-auto h-7 px-3 rounded-full bg-teal-500/90 text-slate-950 text-[11px] font-extrabold flex items-center gap-1.5 shadow-md cursor-pointer"
          >
            <MapIcon className="w-3 h-3" />
            <span>{selectedCommune}</span>
            <X className="w-3 h-3" />
          </button>
        )}

        {activeItinerary && (
          <button
            type="button"
            onClick={onClearItinerary}
            className="pointer-events-auto h-7 px-3 rounded-full bg-gradient-to-r from-[#0EA5E9] to-[#22D3EE] text-slate-950 text-[11px] font-extrabold flex items-center gap-1.5 shadow-md cursor-pointer tabular-nums"
          >
            <RouteIcon className="w-3 h-3" />
            <span>Itinéraire · {activeItinerary.totalDurationMinutes} min</span>
            <X className="w-3 h-3" />
          </button>
        )}

        {!activeItinerary && selectedLineIds.length > 0 && (
          <div
            aria-label="Lignes sélectionnées sur la carte"
            className="pointer-events-auto flex items-center gap-1.5 max-w-[calc(100vw-6rem)] overflow-x-auto scrollbar-none py-0.5"
          >
            {selectedLineIds.map((rid) => {
              const matched = routes.find((r) => r.id === rid || r.shortName === rid);
              const label = matched?.shortName || rid;
              const bg = sanitizeHexColor(matched?.color, '#0EA5E9');
              const fg = matched?.textColor ? sanitizeHexColor(matched.textColor, '#FFFFFF') : '#FFFFFF';
              return (
                <button
                  key={rid}
                  type="button"
                  onClick={() => onToggleLineId(rid)}
                  className="h-7 px-2.5 rounded-full text-[11px] font-extrabold flex items-center gap-1.5 shadow-md cursor-pointer shrink-0 border border-white/20 hover:brightness-110 transition-all"
                  style={{ backgroundColor: bg, color: fg }}
                  title={`Retirer la ligne ${label}`}
                >
                  <RouteIcon className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                  <span>{label}</span>
                  <X className="w-3 h-3 shrink-0" strokeWidth={2} />
                </button>
              );
            })}
            {selectedLineIds.length >= 2 && (
              <button
                type="button"
                onClick={onClearLineIds}
                className="h-7 px-2.5 rounded-full bg-slate-950/85 hover:bg-slate-900 border border-white/20 text-slate-100 text-[10.5px] font-bold flex items-center gap-1 shadow-md cursor-pointer shrink-0 transition-colors"
              >
                <X className="w-3 h-3" strokeWidth={1.75} />
                <span>Tout effacer</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Isolated Commune Bus/Tram Pastilles Ribbon */}
      {selectedCommune && communeRoutes.length > 0 && (
        <div
          aria-label={`Lignes desservant ${selectedCommune}`}
          className="mouv-sheet-in w-full flex items-center gap-1.5 overflow-x-auto py-0.5 pointer-events-auto scrollbar-none"
        >
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-950/75 backdrop-blur-xl border border-white/12 shadow-lg">
            <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-200 pr-1 shrink-0 tabular-nums">
              {communeRoutes.length} {communeRoutes.length > 1 ? 'lignes' : 'ligne'}
            </span>
            {communeRoutes.map((r) => {
              const label = getCleanLineLabel(r.shortName) || r.shortName;
              const bg = sanitizeHexColor(r.color, '#0EA5E9');
              const isSelected = selectedLineIds.includes(r.id) || selectedLineIds.includes(r.shortName);
              const hasSelection = selectedLineIds.length > 0;
              return (
                <button
                  key={`${r.id}-${label}`}
                  type="button"
                  onClick={() => onToggleLineId(r.id)}
                  className={`min-w-[26px] h-6 px-2 rounded-lg text-[11px] font-extrabold leading-none flex items-center justify-center shrink-0 transition-all cursor-pointer active:scale-95 ${
                    isSelected
                      ? 'ring-2 ring-cyan-300 scale-105 shadow-md'
                      : hasSelection
                        ? 'opacity-45 hover:opacity-100'
                        : 'hover:scale-105'
                  }`}
                  style={{
                    backgroundColor: bg,
                    color: r.textColor ? sanitizeHexColor(r.textColor, '#FFFFFF') : '#FFFFFF',
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Expandable Unified Search + Commune + Express Favorites Glassmorphic Drawer */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-[1080] bg-slate-950/55 backdrop-blur-sm flex items-start justify-center p-3 pt-16 pointer-events-auto"
          onClick={() => setSearchOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="mouv-sheet-in w-full max-w-md max-h-[76dvh] bg-slate-950/92 backdrop-blur-2xl rounded-3xl border border-white/14 shadow-2xl flex flex-col overflow-hidden text-white"
          >
            {/* Input Header */}
            <div className="p-3 border-b border-white/10 flex items-center gap-2">
              <Search className="w-4 h-4 text-cyan-300 shrink-0" />
              <input
                type="text"
                value={searchQuery}
                autoFocus
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Ligne, arrêt, adresse à ${selectedCity.name}...`}
                className="flex-1 bg-transparent text-sm text-white placeholder-slate-400 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="px-2.5 py-1 rounded-full bg-white/8 hover:bg-white/15 text-[11px] font-bold text-slate-200 cursor-pointer"
              >
                Fermer
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              {/* Express Favorites (2-3 pinned shortcuts) */}
              {searchQuery.trim().length === 0 && expressFavorites.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-300/90 flex items-center gap-1 px-1">
                    <Star className="w-3 h-3 fill-cyan-300 text-cyan-300" />
                    Favoris express
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {expressFavorites.slice(0, 3).map((fav) => (
                      <button
                        key={fav.id}
                        type="button"
                        onClick={() => {
                          if (fav.type === 'line' && fav.routeId) {
                            onToggleLineId(fav.routeId);
                          } else if (fav.type === 'stop' && fav.stopId) {
                            const found = stops.find((s) => s.id === fav.stopId);
                            if (found) onSelectStop(found);
                          }
                          setSearchOpen(false);
                        }}
                        className="px-3 py-1.5 rounded-full bg-white/8 hover:bg-white/14 border border-white/12 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: sanitizeHexColor(fav.color, '#22D3EE') }}
                        />
                        <span className="max-w-[130px] truncate">{fav.title}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Commune Filter Accordion (deduplicated, sorted alphabetically FR) */}
              {searchQuery.trim().length === 0 && onSelectCommune && cleanCommunes.length > 0 && (
                <div className="rounded-2xl bg-white/[0.04] border border-white/10 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setCommunePanelOpen((v) => !v)}
                    className="w-full px-3 py-2.5 flex items-center justify-between text-xs font-bold text-slate-100 hover:bg-white/5 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <MapIcon className="w-4 h-4 text-cyan-300" />
                      {selectedCommune ? `Commune isolée : ${selectedCommune}` : `Filtrer par commune (${cleanCommunes.length})`}
                    </span>
                    <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${communePanelOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {communePanelOpen && (
                    <div className="px-2.5 pb-2.5 space-y-2">
                      <input
                        type="text"
                        value={communeFilter}
                        onChange={(e) => setCommuneFilter(e.target.value)}
                        placeholder="Filtrer une commune..."
                        className="w-full px-3 py-1.5 rounded-xl bg-slate-900/90 border border-white/10 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-cyan-400"
                      />
                      <div className="max-h-48 overflow-y-auto space-y-0.5 pr-1">
                        {selectedCommune && (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectCommune(null);
                              setSearchOpen(false);
                            }}
                            className="w-full px-2.5 py-2 rounded-xl text-left text-xs font-bold text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                          >
                            Tout afficher (quitter l’isolation)
                          </button>
                        )}
                        {filteredCommunes.map((c) => (
                          <button
                            key={c.name}
                            type="button"
                            onClick={() => {
                              onSelectCommune(c.name);
                              setSearchOpen(false);
                            }}
                            className={`w-full px-2.5 py-2 rounded-xl flex items-center justify-between text-xs cursor-pointer transition-colors ${
                              selectedCommune === c.name
                                ? 'bg-cyan-500/20 text-cyan-200 font-bold'
                                : 'text-slate-200 hover:bg-white/8'
                            }`}
                          >
                            <span className="truncate">{c.name}</span>
                            <span className="text-[10px] text-slate-400 tabular-nums shrink-0">{c.stopCount} arr.</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Search Results */}
              {searchQuery.trim().length > 0 && (
                <div className="space-y-1">
                  {matchingRoutes.map((r) => {
                    const color = sanitizeHexColor(r.color, '#0EA5E9');
                    const label = getCleanLineLabel(r.shortName) || r.shortName;
                    const isActive = selectedLineIds.includes(r.id) || selectedLineIds.includes(r.shortName);
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => {
                          onToggleLineId(r.id);
                          pushHistory({ kind: 'route', id: r.id, label, color });
                        }}
                        className={`w-full px-2.5 py-2 rounded-xl flex items-center gap-2.5 text-left cursor-pointer transition-colors ${
                          isActive ? 'bg-cyan-500/15 ring-1 ring-cyan-400/50' : 'hover:bg-white/8'
                        }`}
                      >
                        <span
                          className="px-2 py-0.5 rounded-md text-xs font-extrabold text-white shrink-0"
                          style={{ backgroundColor: color }}
                        >
                          {label}
                        </span>
                        <span className="text-xs font-medium text-slate-200 truncate flex-1">{r.longName}</span>
                        {isActive && (
                          <span className="text-[10px] font-bold text-cyan-300 shrink-0">Active</span>
                        )}
                      </button>
                    );
                  })}
                  {matchingStops.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        onSelectStop(s);
                        pushHistory({ kind: 'stop', id: s.id, label: s.name });
                        setSearchOpen(false);
                      }}
                      className="w-full px-2.5 py-2 rounded-xl flex items-center gap-2 hover:bg-white/8 text-left cursor-pointer"
                    >
                      <MapPin className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                      <span className="text-xs font-medium text-slate-200 truncate">{s.name}</span>
                    </button>
                  ))}
                  {addressHits.map((addr) => (
                    <button
                      key={addr.id}
                      type="button"
                      onClick={() => {
                        onSelectCoordinates?.(addr.lon, addr.lat, addr.label);
                        pushHistory({ kind: 'place', id: addr.id, label: addr.label, lon: addr.lon, lat: addr.lat });
                        setSearchOpen(false);
                      }}
                      className="w-full px-2.5 py-2 rounded-xl flex items-center gap-2 hover:bg-white/8 text-left cursor-pointer"
                    >
                      <Navigation className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      <span className="text-xs font-medium text-slate-200 truncate">{addr.label}</span>
                    </button>
                  ))}
                  {matchingRoutes.length === 0 && matchingStops.length === 0 && addressHits.length === 0 && (
                    <p className="text-xs text-slate-400 text-center py-4">Aucun résultat pour « {searchQuery} »</p>
                  )}
                </div>
              )}

              {/* Recent History */}
              {searchQuery.trim().length === 0 && history.length > 0 && (
                <div className="space-y-1">
                  <div className="px-1 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    <span>Recherches récentes</span>
                    <button
                      type="button"
                      onClick={clearHistory}
                      className="flex items-center gap-1 text-slate-400 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Effacer</span>
                    </button>
                  </div>
                  {history.map((item) => (
                    <button
                      key={`${item.kind}-${item.id}`}
                      type="button"
                      onClick={() => {
                        if (item.kind === 'route') onToggleLineId(item.id);
                        else if (item.kind === 'stop') {
                          const found = stops.find((s) => s.id === item.id || s.name === item.label);
                          if (found) onSelectStop(found);
                        } else if (item.kind === 'place' && item.lon != null && item.lat != null) {
                          onSelectCoordinates?.(item.lon, item.lat, item.label);
                        }
                        setSearchOpen(false);
                      }}
                      className="w-full px-2.5 py-2 rounded-xl flex items-center gap-2 hover:bg-white/8 text-left cursor-pointer"
                    >
                      <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      {item.kind === 'route' && item.color && (
                        <span
                          className="px-1.5 py-0.5 rounded text-[10px] font-extrabold text-white shrink-0"
                          style={{ backgroundColor: item.color }}
                        >
                          {item.label}
                        </span>
                      )}
                      <span className="text-xs text-slate-200 truncate">{item.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
