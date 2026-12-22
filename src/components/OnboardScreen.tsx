import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Train,
  Bus,
  Clock,
  Radio,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  ChevronRight,
  ArrowRight,
  Sparkles,
  MapPin,
  CheckCircle2,
  Compass,
  Search,
  AlertCircle,
  Moon,
  Info
} from 'lucide-react';
import { CityId, RouteItem, StopItem, RealtimeVehicle, LineScreenData } from '../types';
import { LineBadge } from './LineBadge';
import { getCityScreenCategories, sortRoutesNaturally } from '../utils/cityCategories';
import { splitStopCommuneAndName } from '../utils/formatStopLabel';

export type TftTheme = 'night' | 'contrast' | 'led';

interface OnboardScreenProps {
  cityId?: CityId;
  networkName?: string;
  routes: RouteItem[];
  stops: StopItem[];
  vehicles: RealtimeVehicle[];
  selectedRouteId?: string | null;
  onSelectRouteId?: (id: string | null) => void;
  onSelectStopOnMap?: (stop: StopItem) => void;
  darkMode: boolean;
  tftTheme?: TftTheme;
  onChangeTftTheme?: (theme: TftTheme) => void;
}

export const OnboardScreen: React.FC<OnboardScreenProps> = ({
  cityId = 'angers',
  networkName = 'Irigo',
  routes,
  stops,
  vehicles,
  selectedRouteId: propSelectedRouteId,
  onSelectRouteId,
  onSelectStopOnMap,
  tftTheme: propTftTheme,
  onChangeTftTheme,
}) => {
  const [localTftTheme, setLocalTftTheme] = useState<TftTheme>(() => {
    try {
      const saved = localStorage.getItem('mouv49_tft_theme');
      if (saved === 'night' || saved === 'contrast' || saved === 'led') return saved;
    } catch {}
    return 'night';
  });
  const activeTftTheme = propTftTheme || localTftTheme;
  const setTftTheme = (next: TftTheme) => {
    setLocalTftTheme(next);
    try {
      localStorage.setItem('mouv49_tft_theme', next);
    } catch {}
    onChangeTftTheme?.(next);
  };
  // 1. Line Selection (categories adapted per city)
  const cityCategories = useMemo(() => getCityScreenCategories(cityId, networkName), [cityId, networkName]);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [lineSearch, setLineSearch] = useState<string>('');

  const sortedRoutes = useMemo(() => sortRoutesNaturally(routes), [routes]);

  const [selectedRouteId, setSelectedRouteId] = useState<string>(() => {
    return propSelectedRouteId || routes.find(r => r.shortName === '1')?.id || routes[0]?.id || '';
  });

  useEffect(() => {
    setSelectedCategory('all');
    setLineSearch('');
    setDirectionId(0);
    setActiveStopIndex(0);
  }, [cityId]);

  useEffect(() => {
    if (propSelectedRouteId && routes.some((r) => r.id === propSelectedRouteId)) {
      setSelectedRouteId(propSelectedRouteId);
      return;
    }
    if (sortedRoutes.length > 0 && !sortedRoutes.some((r) => r.id === selectedRouteId)) {
      const preferred =
        sortedRoutes.find((r) => vehicles.some((v) => v.routeId === r.id)) ||
        sortedRoutes[0];
      if (preferred) setSelectedRouteId(preferred.id);
    }
  }, [propSelectedRouteId, sortedRoutes, selectedRouteId, vehicles, routes]);

  const [directionId, setDirectionId] = useState<number>(0);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<string>('');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);

  // Screen data state
  const [screenData, setScreenData] = useState<LineScreenData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [activeStopIndex, setActiveStopIndex] = useState<number>(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const trackScrollRef = useRef<HTMLDivElement>(null);
  const activeStopRef = useRef<HTMLDivElement>(null);

  // Digital clock update
  useEffect(() => {
    const updateTime = () => {
      const d = new Date();
      setCurrentTime(d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    };
    updateTime();
    const timer = setInterval(updateTime, 1000);
    return () => clearInterval(timer);
  }, []);

  // Map of active vehicle counts per route to identify lines currently in service
  const vehicleCountByRoute = useMemo(() => {
    const map = new Map<string, number>();
    for (const v of vehicles) {
      if (v.routeId) map.set(v.routeId, (map.get(v.routeId) || 0) + 1);
      if (v.routeShortName) map.set(v.routeShortName, (map.get(v.routeShortName) || 0) + 1);
    }
    return map;
  }, [vehicles]);

  // List of all routes that have at least one active vehicle right now
  const activeRoutesWithVehicles = useMemo(() => {
    return routes
      .map(r => ({
        route: r,
        count: vehicleCountByRoute.get(r.id) || vehicleCountByRoute.get(r.shortName) || 0
      }))
      .filter(item => item.count > 0);
  }, [routes, vehicleCountByRoute]);

  // Filtered routes according to active city category and search
  const filteredRoutes = useMemo(() => {
    const activeCat = cityCategories.find((c) => c.id === selectedCategory) || cityCategories[0];
    return sortedRoutes.filter((r) => {
      if (activeCat && !activeCat.match(r)) return false;
      if (lineSearch.trim()) {
        const q = lineSearch.toLowerCase().trim();
        return r.shortName.toLowerCase().includes(q) || r.longName.toLowerCase().includes(q);
      }
      return true;
    });
  }, [sortedRoutes, cityCategories, selectedCategory, lineSearch]);

  // Sound chime synthesizer (Classic French Tramway Ding-Dong)
  const playChime = () => {
    if (!soundEnabled) return;
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const now = ctx.currentTime;

      // Note 1: High chime (F#5 ~ 740 Hz)
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(740, now);
      gain1.gain.setValueAtTime(0.2, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.6);

      // Note 2: Harmonic tone (C#5 ~ 554 Hz)
      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(554, now + 0.22);
      gain2.gain.setValueAtTime(0.25, now + 0.22);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(now + 0.22);
      osc2.stop(now + 0.95);
    } catch (e) {
      console.warn('Audio chime warning:', e);
    }
  };

  // Fetch line screen data from API
  useEffect(() => {
    if (!selectedRouteId) return;
    let isMounted = true;
    async function loadLineScreen() {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/gtfs/line-screen/${encodeURIComponent(selectedRouteId)}?direction=${directionId}&city=${encodeURIComponent(cityId)}`
        );
        if (!res.ok) throw new Error('Erreur lors du chargement des arrêts de la ligne');
        const data: LineScreenData = await res.json();
        if (isMounted) {
          setScreenData(data);
        }
      } catch (e) {
        console.warn('Failed to load line screen:', e);
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    loadLineScreen();
    return () => { isMounted = false; };
  }, [selectedRouteId, directionId, cityId]);

  // Live vehicles currently active on the selected line
  const liveVehiclesOnLine = useMemo(() => {
    const r = routes.find(r => r.id === selectedRouteId || r.shortName === selectedRouteId);
    if (!r) return [];
    return vehicles.filter(v => v.routeId === r.id || v.routeShortName === r.shortName);
  }, [vehicles, selectedRouteId, routes]);

  // VALIDATION: Check if line has vehicles in service right now
  const isLineInService = liveVehiclesOnLine.length > 0;

  // Real-time Vehicle Position Tracking in useEffect (STOPPED_AT / INCOMING_AT / IN_TRANSIT_TO progression, zero artificial timer)
  const vehicleStatusLabel = useMemo(() => {
    const st = liveVehiclesOnLine[0]?.currentStatus;
    if (st === 'STOPPED_AT') return 'À l’arrêt';
    if (st === 'INCOMING_AT') return 'En approche';
    return 'En trajet';
  }, [liveVehiclesOnLine]);

  useEffect(() => {
    if (!isLineInService || !screenData || screenData.stops.length === 0) return;

    const activeVehicle = liveVehiclesOnLine[0];
    const targetId =
      activeVehicle.currentStatus === 'STOPPED_AT' || activeVehicle.currentStatus === 'INCOMING_AT'
        ? activeVehicle.currentStopId || activeVehicle.nextStopId
        : activeVehicle.nextStopId || activeVehicle.currentStopId;

    if (targetId) {
      const matchedIdx = screenData.stops.findIndex(
        (s) => s.id === targetId || (s.code && s.code === targetId)
      );
      if (matchedIdx !== -1) {
        if (matchedIdx !== activeStopIndex) {
          setActiveStopIndex(matchedIdx);
          playChime();
        }
        return;
      }
    }

    if (activeVehicle.latitude != null && activeVehicle.longitude != null) {
      let nearestIdx = 0;
      let minDistance = Infinity;

      screenData.stops.forEach((stop, idx) => {
        const dist = Math.hypot(stop.lat - activeVehicle.latitude, stop.lon - activeVehicle.longitude);
        if (dist < minDistance) {
          minDistance = dist;
          nearestIdx = idx;
        }
      });

      if (nearestIdx !== activeStopIndex) {
        setActiveStopIndex(nearestIdx);
        playChime();
      }
    }
  }, [isLineInService, liveVehiclesOnLine, screenData, activeStopIndex]);

  // Smoothly scroll the station track container to center the active stop using useRef
  useEffect(() => {
    if (!isLineInService) return;
    if (activeStopRef.current && trackScrollRef.current) {
      activeStopRef.current.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    }
  }, [activeStopIndex, isLineInService, screenData]);

  const currentRoute = screenData?.route || routes.find(r => r.id === selectedRouteId) || routes[0] || {
    id: '',
    shortName: '—',
    longName: `Réseau ${networkName}`,
    color: '#008E8C',
    textColor: '#FFFFFF',
    type: 3,
  };
  const allStops = screenData?.stops || [];
  const currentStop = allStops[activeStopIndex] || allStops[0];

  const isTram = currentRoute.type === 0;
  const activeVehicle = liveVehiclesOnLine[0];

  // Destination headsign cleanly formatted (e.g. "ANGERS Lorraine")
  const destinationText = useMemo(() => {
    if (currentRoute.directions && currentRoute.directions[directionId]?.headsign) {
      return currentRoute.directions[directionId].headsign;
    }
    const parts = currentRoute.longName.split(' - ');
    return directionId === 1 && parts.length > 1 ? parts[0] : (parts[1] || parts[0]);
  }, [currentRoute, directionId]);

  const handleToggleFullscreen = () => {
    if (!isFullscreen) {
      if (containerRef.current?.requestFullscreen) {
        containerRef.current.requestFullscreen();
      }
      setIsFullscreen(true);
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen();
      }
      setIsFullscreen(false);
    }
  };

  return (
    <div
      ref={containerRef}
      className={`flex-1 w-full max-w-7xl mx-auto px-2 sm:px-6 lg:px-8 py-3 sm:py-6 space-y-4 sm:space-y-6 overflow-x-hidden ${
        isFullscreen ? 'fixed inset-0 z-50 bg-slate-950 p-3 sm:p-6 flex flex-col justify-center max-w-none' : ''
      }`}
    >
      {/* Top Header & Line Picker with fine pills & live service indicators */}
      {!isFullscreen && (
        <div className="bg-white/90 dark:bg-white/[0.03] backdrop-blur-xl rounded-[24px] p-4 sm:p-5 border border-slate-200/80 dark:border-white/[0.08] shadow-xs dark:shadow-2xl space-y-3.5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
            
            {/* Title & Badge */}
            <div className="flex items-center gap-3">
              <LineBadge
                shortName={currentRoute.shortName}
                color={currentRoute.color || '#008E8C'}
                textColor={currentRoute.textColor}
                type={currentRoute.type}
                category={currentRoute.category}
                size="lg"
                className="w-auto min-w-[44px] h-11 sm:h-12"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tracking-tight truncate">
                    Écran Voyageurs à Bord (SIV)
                  </h2>
                  {isLineInService ? (
                    <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                      · En circulation ({liveVehiclesOnLine.length})
                    </span>
                  ) : (
                    <span className="text-xs font-medium text-amber-600 dark:text-amber-400 whitespace-nowrap">
                      · Hors circulation
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  Affichage embarqué asservi aux positions des véhicules du réseau {networkName}
                </p>
              </div>
            </div>

            {/* Direction selector when multiple directions exist */}
            {isLineInService && currentRoute.directions && Object.keys(currentRoute.directions).length > 1 && (
              <div className="flex items-center bg-slate-100/90 dark:bg-white/[0.05] border border-slate-200/60 dark:border-white/[0.08] backdrop-blur-md p-1 rounded-full text-xs font-semibold max-w-full overflow-x-auto">
                {Object.entries(currentRoute.directions).map(([dId, dir]: any) => (
                  <button
                    key={dId}
                    onClick={() => setDirectionId(parseInt(dId, 10))}
                    className={`px-3.5 py-1.5 rounded-full transition-all whitespace-nowrap cursor-pointer ${
                      directionId === parseInt(dId, 10)
                        ? 'bg-white dark:bg-white dark:text-slate-900 text-teal-700 shadow-xs font-bold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Vers {dir.headsign?.split(' - ')[0] || `Dir. ${dId}`}
                  </button>
                ))}
              </div>
            )}

          </div>

          {/* Network Categories & Line Selector */}
          <div className="pt-2.5 border-t border-slate-100 dark:border-white/[0.06] space-y-2.5">
            
            {/* Fine city-adapted category chips */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none text-xs">
              {cityCategories.map(cat => (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`min-h-[34px] px-3.5 py-1 rounded-full border font-semibold whitespace-nowrap transition-all cursor-pointer active:scale-[0.96] ${
                    selectedCategory === cat.id
                      ? 'bg-white text-slate-950 border-white shadow-xs font-bold'
                      : 'bg-slate-100 dark:bg-white/[0.04] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-white/10 hover:bg-slate-200 dark:hover:bg-white/10'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {/* Quick Line Badges for the selected category with green dot if active */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
              {filteredRoutes.slice(0, 32).map(r => {
                const count = vehicleCountByRoute.get(r.id) || vehicleCountByRoute.get(r.shortName) || 0;
                const isSelected = selectedRouteId === r.id;

                return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        setSelectedRouteId(r.id);
                        if (onSelectRouteId) onSelectRouteId(r.id);
                      }}
                      className={`shrink-0 flex items-center gap-1.5 rounded-md transition-opacity cursor-pointer ${
                        isSelected
                          ? 'ring-2 ring-slate-900 dark:ring-white ring-offset-1 opacity-100'
                          : count > 0
                            ? 'opacity-95 hover:opacity-100'
                            : 'opacity-50 hover:opacity-85'
                      }`}
                    >
                      <LineBadge
                        shortName={r.shortName}
                        color={r.color || '#008E8C'}
                        textColor={r.textColor}
                        type={r.type}
                        category={r.category}
                        size="sm"
                      />
                    </button>
                );
              })}
              {filteredRoutes.length > 32 && (
                <span className="text-xs text-slate-400 italic px-2">+{filteredRoutes.length - 32} lignes...</span>
              )}
            </div>

          </div>

        </div>
      )}

      {/* VALIDATION: Check if line currently operates */}
      {!isLineInService ? (
        /* Empty State when line is NOT operating */
        <div className="bg-white/90 dark:bg-white/[0.03] backdrop-blur-xl rounded-[24px] p-8 sm:p-12 border border-slate-200/80 dark:border-white/[0.08] shadow-md dark:shadow-2xl text-center max-w-2xl mx-auto space-y-6 animate-in fade-in duration-300">
          
          <div className="w-20 h-20 rounded-[22px] bg-amber-500/10 border border-amber-500/20 text-amber-500 mx-auto flex items-center justify-center shadow-inner">
            <Moon className="w-10 h-10" />
          </div>

          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-xs font-extrabold uppercase tracking-wider">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              Service inactif actuellement
            </div>
            
            <h3 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
              Cette ligne ne circule pas actuellement
            </h3>
            
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
              Aucun bus ou tramway n'est actuellement détecté en service sur la <strong className="text-slate-900 dark:text-white">Ligne {currentRoute.shortName}</strong> ({currentRoute.longName}). L'écran TFT voyageur s'active automatiquement dès la prise de service d'un véhicule.
            </p>
          </div>

          {/* Lines that ARE currently in service right now for quick 1-click switch */}
          {activeRoutesWithVehicles.length > 0 && (
            <div className="pt-5 border-t border-slate-100 dark:border-slate-800/80 text-left space-y-3">
              <div className="flex items-center justify-between text-xs font-bold text-slate-600 dark:text-slate-300">
                <span>Lignes actuellement en circulation sur le réseau {networkName} :</span>
                <span className="text-[11px] text-emerald-500 font-semibold">{activeRoutesWithVehicles.length} ligne(s) active(s)</span>
              </div>
              
              <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto pr-1">
                {activeRoutesWithVehicles.map(({ route, count }) => (
                  <button
                    key={route.id}
                    onClick={() => {
                      setSelectedRouteId(route.id);
                      if (onSelectRouteId) onSelectRouteId(route.id);
                    }}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 transition-all text-xs font-bold text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 group"
                  >
                    <span
                      className="w-6 h-6 rounded-lg text-white font-black text-xs flex items-center justify-center shrink-0 shadow-xs"
                      style={{ backgroundColor: route.color || '#008E8C' }}
                    >
                      {route.shortName}
                    </span>
                    <span className="truncate max-w-[140px]">{route.shortName} - {route.longName.split(' - ')[0]}</span>
                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono flex items-center gap-1 font-bold">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      {count}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

        </div>
      ) : (
        /* Main SIV TFT Hardware Display (Active only when vehicle is in circulation) */
        <div
          key={`${currentRoute.id}-${activeTftTheme}`}
          className={`mouv-siv-swap relative rounded-2xl overflow-hidden shadow-2xl border-2 font-sans w-full ${
            activeTftTheme === 'contrast'
              ? 'border-yellow-400 bg-black text-white'
              : activeTftTheme === 'led'
                ? 'border-slate-800 bg-black text-amber-300 font-mono'
                : 'border-slate-800 bg-[#050914] text-white'
          }`}
        >
          
          {/* Top Screen Status Bar */}
          <div
            className={`border-b px-3.5 sm:px-6 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 ${
              activeTftTheme === 'contrast'
                ? 'bg-black border-yellow-400/50'
                : activeTftTheme === 'led'
                  ? 'bg-black border-amber-500/35'
                  : 'bg-[#091020] border-slate-800/80'
            }`}
          >
            
            {/* Left: Line Badge & Destination with responsive wrapping */}
            <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0 flex-1">
              <LineBadge
                shortName={currentRoute.shortName}
                color={currentRoute.color || '#008E8C'}
                textColor={currentRoute.textColor}
                type={currentRoute.type}
                category={currentRoute.category}
                size="lg"
              />

              <div className="min-w-0 flex-1">
                <span className={`text-[10px] sm:text-[11px] font-medium block ${
                  activeTftTheme === 'led' ? 'text-amber-500/80' : 'text-slate-400'
                }`}>
                  Direction
                </span>
                <h3
                  className="text-sm sm:text-lg md:text-xl font-bold text-white leading-tight line-clamp-2 break-words [hyphens:auto]"
                  style={{ fontSize: 'clamp(0.95rem, 2.8vw, 1.3rem)' }}
                >
                  {destinationText}
                </h3>
              </div>
            </div>

            {/* Right: Clock, restrained delay text & Audio/Fullscreen Controls */}
            <div className="flex items-center gap-2 sm:gap-3.5 shrink-0 ml-auto">
              <div className="text-right">
                <span className={`text-base sm:text-2xl font-mono font-bold tracking-wider tabular-nums ${
                  activeTftTheme === 'led' ? 'text-amber-300' : 'text-slate-100'
                }`}>
                  {currentTime}
                </span>
                <div className="flex items-center justify-end gap-2 text-[11px] font-medium tabular-nums">
                  <span className={activeTftTheme === 'led' ? 'text-amber-400' : 'text-slate-300'}>
                    {vehicleStatusLabel}
                  </span>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span
                    className={
                      (activeVehicle?.delaySeconds ?? 0) >= 90
                        ? 'text-amber-400'
                        : 'text-emerald-400'
                    }
                  >
                    {(activeVehicle?.delaySeconds ?? 0) >= 60
                      ? `+${Math.round((activeVehicle?.delaySeconds ?? 0) / 60)} min`
                      : "À l'heure"}
                  </span>
                </div>
              </div>

              {/* Discreet TFT Theme Selector */}
              <div className="hidden sm:flex items-center p-0.5 rounded-xl bg-white/6 border border-white/10 text-[9.5px] font-bold">
                {(
                  [
                    { id: 'night', label: 'Nuit' },
                    { id: 'contrast', label: 'Contraste' },
                    { id: 'led', label: 'LED' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTftTheme(t.id)}
                    className={`px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                      activeTftTheme === t.id
                        ? 'bg-white text-slate-950 font-bold'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1 border-l border-slate-800 pl-2 sm:pl-3">
                <button
                  onClick={() => setSoundEnabled(!soundEnabled)}
                  className={`p-2 rounded-xl transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center ${
                    soundEnabled ? 'text-teal-400 hover:bg-slate-800' : 'text-slate-500 hover:bg-slate-800'
                  }`}
                  title={soundEnabled ? 'Désactiver le carillon' : 'Activer le carillon sonore'}
                >
                  {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                </button>

                <button
                  onClick={handleToggleFullscreen}
                  className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center"
                  title={isFullscreen ? 'Quitter le plein écran' : 'Mode écran plein écran'}
                >
                  {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
              </div>
            </div>

          </div>

          {/* Central Display: Fluid Horizontal Scrollable Station Frise */}
          <div
            className={`p-3 sm:p-6 relative ${
              activeTftTheme === 'led' || activeTftTheme === 'contrast'
                ? 'bg-black'
                : 'bg-gradient-to-b from-[#050914] via-[#0a1226] to-[#050914]'
            }`}
          >
            
            {/* Scroll container with touch inertia and automatic centering */}
            <div
              ref={trackScrollRef}
              className="overflow-x-auto overflow-y-hidden py-6 sm:py-8 scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-transparent select-none relative"
              style={{
                WebkitOverflowScrolling: 'touch',
                scrollSnapType: 'x proximity',
                WebkitMaskImage: 'linear-gradient(to right, transparent 0, black 32px, black calc(100% - 32px), transparent 100%)',
                maskImage: 'linear-gradient(to right, transparent 0, black 32px, black calc(100% - 32px), transparent 100%)',
              }}
            >
              <div
                className="relative inline-flex items-start justify-start px-6 gap-2 sm:gap-3"
                style={{
                  minWidth: `${Math.max(allStops.length * 136, 600)}px`,
                }}
              >
                {/* The Continuous Horizontal Track Line aligned cleanly with the station circle nodes */}
                <div
                  className="absolute left-16 right-16 h-3 rounded-full bg-slate-800 top-[94px] sm:top-[104px] -translate-y-1/2 z-0"
                >
                  <div
                    className="h-full rounded-full transition-all duration-700 ease-out"
                    style={{
                      backgroundColor: currentRoute.color || '#008E8C',
                      width: `${allStops.length > 0 ? ((activeStopIndex + 0.5) / allStops.length) * 100 : 0}%`,
                    }}
                  />
                </div>

                {/* Stop nodes with generous width & 2-line commune/stop wrapping (never 1 char per line) */}
                {allStops.map((stop, sIdx) => {
                  const isPassed = sIdx < activeStopIndex;
                  const isCurrent = sIdx === activeStopIndex;
                  const isNext = sIdx === activeStopIndex + 1;
                  const labelParts = splitStopCommuneAndName(stop.name);

                  return (
                    <div
                      key={stop.id || sIdx}
                      ref={isCurrent ? activeStopRef : undefined}
                      style={{ scrollSnapAlign: 'center' }}
                      className="flex flex-col items-center group relative cursor-pointer w-[118px] sm:w-[130px] shrink-0 z-10"
                      onClick={() => {
                        if (onSelectStopOnMap) {
                          const fullStop = stops.find(s => s.id === stop.id);
                          if (fullStop) onSelectStopOnMap(fullStop);
                        }
                      }}
                    >
                      {/* Upper Station Name Label - fixed commune slot min-h-[14px] so stop names never shift vertically */}
                      <div className="h-[68px] sm:h-[76px] flex flex-col items-center justify-end mb-2.5 w-full px-1">
                        <span className="min-h-[14px] flex items-center text-[9px] font-extrabold uppercase tracking-wider text-slate-400 leading-tight max-w-full truncate mb-0.5">
                          {labelParts.communePrefix || ''}
                        </span>
                        <span
                          lang="fr"
                          className={`text-[11px] sm:text-xs font-bold transition-all text-center leading-[1.2] line-clamp-2 break-words [hyphens:auto] max-w-full ${
                            isCurrent
                              ? 'text-teal-400 font-black drop-shadow-[0_2px_8px_rgba(20,184,166,0.6)]'
                              : isPassed
                              ? 'text-slate-500'
                              : isNext
                              ? 'text-slate-100 font-extrabold'
                              : 'text-slate-300'
                          }`}
                          title={stop.name}
                        >
                          {labelParts.mainName}
                        </span>
                      </div>

                      {/* Circle Node on the line */}
                      <div
                        className={`relative w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center transition-transform duration-300 z-10 my-1 ${
                          isCurrent
                            ? 'ring-4 ring-white/40 bg-white text-slate-900 scale-125'
                            : isPassed
                            ? 'bg-slate-800 text-slate-400 border-2 border-slate-700'
                            : 'bg-black text-slate-300 border-2 border-slate-700 hover:border-slate-500'
                        }`}
                      >
                        {isCurrent ? (
                          <div
                            className="w-2.5 h-2.5 rounded-full"
                            style={{ backgroundColor: currentRoute.color || '#008E8C' }}
                          />
                        ) : isPassed ? (
                          <CheckCircle2 className="w-3 h-3 text-slate-400" />
                        ) : (
                          <div className="w-1.5 h-1.5 rounded-full bg-slate-500" />
                        )}
                      </div>

                      {/* Lower transfers icons below the node: strictly max 3 items in a neat horizontal row */}
                      <div className="mt-2.5 flex items-center justify-center gap-1 w-full overflow-hidden">
                        {stop.transferRoutes && stop.transferRoutes.slice(0, 3).map((tr: any) => (
                          <span
                            key={tr.id || tr.shortName}
                            className="px-1.5 py-0.5 rounded text-[8px] sm:text-[9px] font-black text-white shrink-0 shadow-xs"
                            style={{ backgroundColor: tr.color || '#008E8C' }}
                          >
                            {tr.shortName}
                          </span>
                        ))}
                        {stop.transferRoutes && stop.transferRoutes.length > 3 && (
                          <span className="text-[8px] font-bold text-slate-400 px-0.5">
                            +{stop.transferRoutes.length - 3}
                          </span>
                        )}
                      </div>

                    </div>
                  );
                })}
              </div>

            </div>

            {/* Bottom Card: Prochain Arrêt, slim segment progress bar & transfers */}
            <div
              className={`mt-4 sm:mt-6 rounded-xl p-4 sm:p-6 border grid grid-cols-1 md:grid-cols-[1fr_auto] gap-4 items-center ${
                activeTftTheme === 'led' || activeTftTheme === 'contrast'
                  ? 'bg-black border-slate-800'
                  : 'bg-[#091020] border-slate-800'
              }`}
            >
              
              {/* Left: Next Stop Information & Transfers */}
              <div className="space-y-2 min-w-0">
                <div className="flex items-center gap-2 flex-wrap tabular-nums">
                  <span className={`text-[11px] font-semibold ${
                    activeTftTheme === 'led' ? 'text-amber-400' : 'text-cyan-300'
                  }`}>
                    Station en cours
                  </span>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span className="text-[11px] font-mono text-slate-400">
                    Arrêt {activeStopIndex + 1}/{allStops.length || 1}
                  </span>
                  {activeVehicle && (
                    <span className="text-[11px] text-slate-500 font-mono hidden sm:inline">
                      · #{activeVehicle.vehicleId}
                    </span>
                  )}
                </div>

                <h3 className="text-lg sm:text-2xl md:text-3xl font-bold text-white tracking-tight flex items-start gap-2">
                  <MapPin className={`w-5 h-5 shrink-0 mt-1.5 ${
                    activeTftTheme === 'led' ? 'text-amber-400' : 'text-cyan-300'
                  }`} strokeWidth={1.75} />
                  <span lang="fr" className="line-clamp-2 break-words [hyphens:auto]">{currentStop?.name || 'Arrêt en cours'}</span>
                </h3>

                {/* Slim inter-station progress bar + ETA in seconds */}
                {allStops.length > 1 && (() => {
                  const progressPct =
                    activeVehicle?.currentStatus === 'STOPPED_AT'
                      ? 100
                      : activeVehicle?.currentStatus === 'INCOMING_AT'
                        ? 78
                        : Math.max(18, Math.round(((activeStopIndex + 1) / allStops.length) * 100));
                  const nextStopObj = allStops[activeStopIndex + 1];
                  const etaSeconds =
                    activeVehicle?.currentStatus === 'STOPPED_AT'
                      ? 0
                      : activeVehicle?.currentStatus === 'INCOMING_AT'
                        ? 18
                        : Math.max(25, Math.round((100 - progressPct) * 0.9));
                  return (
                    <div className="pt-1 space-y-1.5 max-w-md">
                      <div className="flex items-center gap-2.5">
                        <div className="h-[4px] flex-1 rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{
                              backgroundColor: activeTftTheme === 'led' ? '#FBBF24' : currentRoute.color || '#22D3EE',
                              width: `${progressPct}%`,
                            }}
                          />
                        </div>
                        <span className="text-[11px] font-mono font-bold tabular-nums text-cyan-300 shrink-0">
                          {etaSeconds === 0 ? 'À quai' : `~${etaSeconds} s`}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                        <span className="truncate max-w-[46%]">{currentStop?.name || 'Départ'}</span>
                        <span className="truncate max-w-[46%]">
                          {nextStopObj?.name ? `Suivant : ${nextStopObj.name}` : 'Terminus'}
                        </span>
                      </div>
                    </div>
                  );
                })()}
                
                {/* Transfer badges */}
                <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                  <span className="text-xs text-slate-400">Correspondances :</span>
                  {currentStop?.transferRoutes && currentStop.transferRoutes.length > 0 ? (
                    currentStop.transferRoutes.slice(0, 6).map((tr: any) => (
                      <LineBadge
                        key={tr.id || tr.shortName}
                        shortName={tr.shortName}
                        color={tr.color || '#008E8C'}
                        textColor={tr.textColor || '#FFFFFF'}
                        type={tr.type}
                        size="xs"
                        showGlyph={false}
                      />
                    ))
                  ) : (
                    <span className="text-xs text-slate-500">Liaison directe</span>
                  )}
                </div>
              </div>

              {/* Right on PC / Below on Mobile: Sound Button */}
              <div className="flex items-center justify-end gap-3 pt-2 md:pt-0 border-t md:border-t-0 border-slate-800/80 shrink-0">
                <button
                  onClick={playChime}
                  className="min-h-[46px] px-5 py-2.5 bg-teal-600 hover:bg-teal-500 text-white rounded-2xl text-xs font-bold shadow-md transition-all active:scale-95 flex items-center gap-2 cursor-pointer"
                  title="Déclencher le carillon sonore du bus"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>Sonnerie d'arrêt</span>
                </button>
              </div>

            </div>

          </div>

        </div>
      )}

    </div>
  );
};
