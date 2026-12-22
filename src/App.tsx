import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, MessageSquare, Radio } from 'lucide-react';
import { Header } from './components/Header';
import { FloatingNav, NavTab } from './components/FloatingNav';
import { AlertBanner } from './components/AlertBanner';
import { Carte3D } from './components/map3d/Carte3D';
import { MapModeFilter } from './components/map3d/CarteSearchBar';
import { CityNetwork, getCityNetworkById } from './components/map3d/SelecteurVille';
import { ChatbotSheet } from './components/ChatbotSheet';
import { SplashScreen } from './components/SplashScreen';
import { TftTheme } from './components/OnboardScreen';
import { useThemePreference } from './hooks/useThemePreference';
import { useVehiculesTempsReel } from './hooks/useVehiculesTempsReel';
import { useAuth } from './hooks/useAuth';
import { AuthModal } from './components/AuthModal';
import { readCachedCityRoutes, writeCachedCityRoutes } from './utils/networkMetaCache';
import { getSplashSoundEnabled, setSplashSoundEnabled } from './utils/splashAudio';
import { IS_PRO_LOCAL_KEY, MAP_IS2D_KEY, MAP_PITCH_KEY, PREFERRED_COMMUNE_KEY } from './utils/localFirstMerge';
import { AgentActionHandlers, AgentTabTarget } from './agent/agentActions';
import { CityId, ItineraryResult, NetworkStatus, RealtimeVehicle, RouteItem, StopItem } from './types';

const CITY_STORAGE_KEY = 'mouv49_selected_city';
const TFT_THEME_KEY = 'mouv49_tft_theme';
const MODE_FILTER_KEY = 'mouv49_mode_filter';

const OnboardScreen = lazy(() =>
  import('./components/OnboardScreen').then((m) => ({ default: React.memo(m.OnboardScreen) }))
);
const LinesExplorer = lazy(() =>
  import('./components/LinesExplorer').then((m) => ({ default: React.memo(m.LinesExplorer) }))
);
const PerturbationsInfosTab = lazy(() =>
  import('./components/PerturbationsInfosTab').then((m) => ({ default: React.memo(m.PerturbationsInfosTab) }))
);
const ParametresTab = lazy(() =>
  import('./components/ParametresTab').then((m) => ({ default: React.memo(m.ParametresTab) }))
);
const ItineraryPlanner = lazy(() =>
  import('./components/ItineraryPlanner').then((m) => ({ default: React.memo(m.ItineraryPlanner) }))
);
const HubTab = lazy(() =>
  import('./components/HubTab').then((m) => ({ default: React.memo(m.HubTab) }))
);

function getInitialCityId(): CityId {
  try {
    const saved = localStorage.getItem(CITY_STORAGE_KEY);
    if (saved) return getCityNetworkById(saved).id;
  } catch {}
  return 'angers';
}

const TabFallback: React.FC = () => (
  <div className="flex-1 flex items-center justify-center p-12 text-xs text-slate-400">
    Chargement...
  </div>
);

export default function App() {
  const [cityId, setCityId] = useState<CityId>(getInitialCityId);
  const selectedCity = getCityNetworkById(cityId);

  const [currentTab, setCurrentTab] = useState<NavTab>(() => {
    try {
      const urlTab = new URLSearchParams(window.location.search).get('tab');
      if (urlTab === 'itinerary') return 'hub';
      if (urlTab === 'stats') return 'settings';
      if (urlTab && ['map', 'screen', 'lines', 'alerts', 'hub', 'settings'].includes(urlTab)) {
        return urlTab as NavTab;
      }
      const saved = localStorage.getItem('irigo_active_tab');
      if (saved === 'stats') return 'settings';
      if (saved && ['map', 'screen', 'lines', 'alerts', 'hub', 'settings'].includes(saved)) {
        return saved as NavTab;
      }
    } catch {}
    return 'map';
  });

  useEffect(() => {
    try {
      localStorage.setItem('irigo_active_tab', currentTab);
    } catch {}
  }, [currentTab]);

  // Capture PWA beforeinstallprompt cleanly for install button in Hub
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<any>(null);
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstallPwa = useCallback(async () => {
    if (!deferredInstallPrompt) return;
    try {
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      setDeferredInstallPrompt(null);
    } catch {}
  }, [deferredInstallPrompt]);

  const [routes, setRoutes] = useState<RouteItem[]>([]);
  const [stops, setStops] = useState<StopItem[]>([]);
  const [networkStatus, setNetworkStatus] = useState<NetworkStatus | null>(null);
  const [isAlertsMinimized, setIsAlertsMinimized] = useState<boolean>(true);
  const [selectedLineIds, setSelectedLineIds] = useState<string[]>([]);
  const primarySelectedRouteId = selectedLineIds[0] ?? null;
  const [cameraCommand, setCameraCommand] = useState<{ pitch?: number; bearing?: number; nonce: number } | null>(null);
  const [selectedVehicle, setSelectedVehicle] = useState<RealtimeVehicle | null>(null);
  const [selectedStop, setSelectedStop] = useState<StopItem | null>(null);
  const [activeItinerary, setActiveItinerary] = useState<ItineraryResult | null>(null);
  const [traceOnlyMode, setTraceOnlyMode] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [cityLoadError, setCityLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const { themeMode, darkMode, setThemeMode, toggleDarkMode } = useThemePreference();
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantPrompt, setAssistantPrompt] = useState<string | null>(null);
  const [assistantAlertHeader, setAssistantAlertHeader] = useState<string | undefined>(undefined);
  const [showSplash, setShowSplash] = useState(true);
  const [splashSoundOn, setSplashSoundOn] = useState<boolean>(() => getSplashSoundEnabled());
  const [tftTheme, setTftTheme] = useState<TftTheme>(() => {
    try {
      const saved = localStorage.getItem(TFT_THEME_KEY);
      if (saved === 'night' || saved === 'contrast' || saved === 'led') return saved;
    } catch {}
    return 'night';
  });
  const [modeFilter, setModeFilter] = useState<MapModeFilter>(() => {
    try {
      const saved = localStorage.getItem(MODE_FILTER_KEY);
      if (saved === 'all' || saved === 'tram' || saved === 'bus') return saved;
    } catch {}
    return 'all';
  });

  const handleSplashFinish = useCallback(() => setShowSplash(false), []);
  const handleOpenAssistant = useCallback(() => setAssistantOpen(true), []);
  const handleCloseAssistant = useCallback(() => setAssistantOpen(false), []);
  const handleRetryCityLoad = useCallback(() => setReloadNonce((n) => n + 1), []);
  const handleToggleLineId = useCallback((rid: string) => {
    setTraceOnlyMode(false);
    setSelectedLineIds((prev) => {
      const exists = prev.includes(rid);
      return exists ? prev.filter((id) => id !== rid) : [...prev, rid];
    });
  }, []);
  const handleClearLineIds = useCallback(() => {
    setTraceOnlyMode(false);
    setSelectedLineIds([]);
  }, []);
  const handleSetSingleRouteId = useCallback((rid: string | null) => {
    setTraceOnlyMode(false);
    setSelectedLineIds(rid ? [rid] : []);
  }, []);
  const handleExitTraceOnly = useCallback(() => setTraceOnlyMode(false), []);

  const {
    user,
    isGuest,
    sessionExpired,
    shouldPromptAuth,
    profileReady,
    cloudFavorites,
    cloudPrefs,
    syncStatus,
    syncError,
    mergedCount,
    enterGuestMode,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    signOutUser,
    saveUserPrefsToCloud,
    saveFavoriteToCloud,
    removeFavoriteFromCloud,
  } = useAuth(cityId);

  // Restore saved cloud preferences non-destructively once per signed-in session
  const restoredPrefsUidRef = useRef<string | null>(null);
  useEffect(() => {
    if (!user || !profileReady || !cloudPrefs) return;
    if (restoredPrefsUidRef.current === user.uid) return;
    restoredPrefsUidRef.current = user.uid;

    const ui = cloudPrefs.uiPrefs;
    if (ui?.tftTheme) {
      setTftTheme(ui.tftTheme);
      try { localStorage.setItem(TFT_THEME_KEY, ui.tftTheme); } catch {}
    }
    if (typeof ui?.splashSoundEnabled === 'boolean') {
      setSplashSoundOn(ui.splashSoundEnabled);
      setSplashSoundEnabled(ui.splashSoundEnabled);
    }
    if (ui?.modeFilter) {
      setModeFilter(ui.modeFilter);
      try { localStorage.setItem(MODE_FILTER_KEY, ui.modeFilter); } catch {}
    }
    if (ui?.themeMode) {
      setThemeMode(ui.themeMode);
    }
    if (cloudPrefs.preferredCommune) {
      try { localStorage.setItem(PREFERRED_COMMUNE_KEY, cloudPrefs.preferredCommune); } catch {}
    }
    if (cloudPrefs.isPro === true) {
      try { localStorage.setItem(IS_PRO_LOCAL_KEY, 'true'); } catch {}
    }
    if (typeof ui?.is2D === 'boolean') {
      try { localStorage.setItem(MAP_IS2D_KEY, ui.is2D ? 'true' : 'false'); } catch {}
    }
    if (typeof ui?.pitch === 'number') {
      try { localStorage.setItem(MAP_PITCH_KEY, String(ui.pitch)); } catch {}
    }
    if (cloudPrefs.preferredCity && cloudPrefs.preferredCity !== cityId) {
      const hasLocalCity = (() => {
        try { return Boolean(localStorage.getItem(CITY_STORAGE_KEY)); } catch { return false; }
      })();
      if (!hasLocalCity) {
        setCityId(getCityNetworkById(cloudPrefs.preferredCity).id);
      }
    }
  }, [user, profileReady, cloudPrefs, cityId, setThemeMode]);

  useEffect(() => {
    if (!user) restoredPrefsUidRef.current = null;
  }, [user]);

  const handleToggleSplashSound = useCallback(
    (enabled: boolean) => {
      setSplashSoundOn(enabled);
      setSplashSoundEnabled(enabled);
      saveUserPrefsToCloud({ uiPrefs: { splashSoundEnabled: enabled } });
    },
    [saveUserPrefsToCloud]
  );

  const handleChangeTftTheme = useCallback(
    (theme: TftTheme) => {
      setTftTheme(theme);
      try { localStorage.setItem(TFT_THEME_KEY, theme); } catch {}
      saveUserPrefsToCloud({ uiPrefs: { tftTheme: theme } });
    },
    [saveUserPrefsToCloud]
  );

  const handleChangeModeFilter = useCallback(
    (mode: MapModeFilter) => {
      setModeFilter(mode);
      try { localStorage.setItem(MODE_FILTER_KEY, mode); } catch {}
      saveUserPrefsToCloud({ uiPrefs: { modeFilter: mode } });
    },
    [saveUserPrefsToCloud]
  );

  const handleSelectThemeModeSynced = useCallback(
    (mode: 'auto' | 'light' | 'dark') => {
      setThemeMode(mode);
      saveUserPrefsToCloud({ uiPrefs: { themeMode: mode } });
    },
    [setThemeMode, saveUserPrefsToCloud]
  );

  const handleChangeMapPrefs = useCallback(
    (prefs: { is2D?: boolean; pitch?: number }) => {
      try {
        if (typeof prefs.is2D === 'boolean') {
          localStorage.setItem(MAP_IS2D_KEY, prefs.is2D ? 'true' : 'false');
        }
        if (typeof prefs.pitch === 'number' && Number.isFinite(prefs.pitch)) {
          localStorage.setItem(MAP_PITCH_KEY, String(Math.round(prefs.pitch)));
        }
      } catch {}
      saveUserPrefsToCloud({ uiPrefs: prefs });
    },
    [saveUserPrefsToCloud]
  );

  const handleChangePreferredCommune = useCallback(
    (commune: string | null) => {
      try {
        if (commune) localStorage.setItem(PREFERRED_COMMUNE_KEY, commune);
        else localStorage.removeItem(PREFERRED_COMMUNE_KEY);
      } catch {}
      saveUserPrefsToCloud({ preferredCommune: commune || '' });
    },
    [saveUserPrefsToCloud]
  );

  const {
    vehiclesRef,
    vehicles,
    alerts,
    summary,
    isRefreshing,
    realtimeUnavailable,
    isTheoretical,
    lastUpdated,
    subscribeVehicles,
    refreshNow,
  } = useVehiculesTempsReel(cityId, true);

  const handleSelectCity = useCallback((city: CityNetwork) => {
    setCityId(city.id);
    try {
      localStorage.setItem(CITY_STORAGE_KEY, city.id);
    } catch {}
    setSelectedLineIds([]);
    setSelectedVehicle(null);
    setSelectedStop(null);
    setActiveItinerary(null);
    setTraceOnlyMode(false);
    setNetworkStatus(null);
    setIsAlertsMinimized(true);
    setCityLoadError(null);
  }, []);

  // Load static GTFS routes & stops for the selected city (warm-start from localStorage metadata cache)
  useEffect(() => {
    const controller = new AbortController();
    const cachedRoutes = readCachedCityRoutes(cityId);
    setInitialLoading(!cachedRoutes);
    setCityLoadError(null);
    setRoutes(cachedRoutes || []);
    setStops([]);

    async function loadCityStaticData() {
      try {
        const q = `city=${encodeURIComponent(cityId)}`;
        const [staticRes, stopsRes, statusRes] = await Promise.all([
          fetch(`/api/gtfs/static?${q}`, { signal: controller.signal }),
          fetch(`/api/gtfs/stops?${q}`, { signal: controller.signal }),
          fetch(`/api/gtfs/network-status?${q}`, { signal: controller.signal }),
        ]);

        if (!staticRes.ok || !stopsRes.ok) {
          const errBody = await staticRes.json().catch(() => ({}));
          throw new Error(
            errBody?.error || `Impossible de charger le réseau ${selectedCity.name} (${selectedCity.networkName}).`
          );
        }

        const staticData = await staticRes.json();
        const stopsData = await stopsRes.json();
        const loadedRoutes: RouteItem[] = staticData.routes || [];
        setRoutes(loadedRoutes);
        writeCachedCityRoutes(cityId, loadedRoutes);
        setStops(Array.isArray(stopsData) ? stopsData : []);

        if (statusRes.ok) {
          setNetworkStatus(await statusRes.json());
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const msg = err instanceof Error ? err.message : `Impossible de charger les données de ${selectedCity.name}.`;
        setCityLoadError(msg);
      } finally {
        setInitialLoading(false);
      }
    }

    loadCityStaticData();
    return () => controller.abort();
  }, [cityId, selectedCity.name, selectedCity.networkName, reloadNonce]);

  const handleSelectRouteOnMap = useCallback((routeId: string) => {
    setActiveItinerary(null);
    setSelectedStop(null);
    setSelectedVehicle(null);
    setSelectedLineIds((prev) => (prev.includes(routeId) ? prev : [...prev, routeId]));
    setTraceOnlyMode(false);
    setCurrentTab('map');
  }, []);

  const handleSelectStopOnMap = useCallback((stop: StopItem) => {
    setTraceOnlyMode(false);
    setSelectedStop(stop);
    setSelectedVehicle(null);
    setCurrentTab('map');
  }, []);

  const handleSelectVehicleOnMap = useCallback((vehicle: RealtimeVehicle) => {
    setTraceOnlyMode(false);
    setSelectedVehicle(vehicle);
    setSelectedStop(null);
    setCurrentTab('map');
  }, []);

  const handleShowItineraryOnMap = useCallback((itinerary: ItineraryResult) => {
    setSelectedLineIds([]);
    setSelectedStop(null);
    setSelectedVehicle(null);
    setTraceOnlyMode(true);
    setActiveItinerary(itinerary);
    setCurrentTab('map');
  }, []);

  const handleClearItinerary = useCallback(() => {
    setActiveItinerary(null);
    setTraceOnlyMode(false);
  }, []);

  const [localFavStopIds, setLocalFavStopIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(`mouv49_hub_favorites_${cityId}`);
      if (!raw) return [];
      const arr = JSON.parse(raw) as { type?: string; stopId?: string }[];
      return arr.filter((x) => x.type === 'stop' && x.stopId).map((x) => String(x.stopId));
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(`mouv49_hub_favorites_${cityId}`);
      if (!raw) {
        setLocalFavStopIds([]);
        return;
      }
      const arr = JSON.parse(raw) as { type?: string; stopId?: string }[];
      setLocalFavStopIds(arr.filter((x) => x.type === 'stop' && x.stopId).map((x) => String(x.stopId)));
    } catch {
      setLocalFavStopIds([]);
    }
  }, [cityId]);

  const favoriteStopIds = useMemo(() => {
    if (user) {
      return cloudFavorites.filter((f) => f.type === 'stop' && f.stopId).map((f) => String(f.stopId));
    }
    return localFavStopIds;
  }, [user, cloudFavorites, localFavStopIds]);

  const expressFavorites = useMemo(() => {
    if (user && cloudFavorites.length > 0) {
      return cloudFavorites.slice(0, 3).map((f) => ({
        id: f.id,
        type: f.type,
        title: f.title,
        routeId: f.routeId,
        stopId: f.stopId,
        color: f.color,
      }));
    }
    try {
      const raw = localStorage.getItem(`mouv49_hub_favorites_${cityId}`);
      if (!raw) return [];
      const arr = JSON.parse(raw) as any[];
      return arr.slice(0, 3).map((x) => ({
        id: String(x.id || x.stopId || x.routeId || x.title),
        type: (x.type === 'line' || x.type === 'stop' || x.type === 'trip' ? x.type : 'stop') as 'line' | 'stop' | 'trip',
        title: String(x.title || ''),
        routeId: x.routeId || x.data?.routeId,
        stopId: x.stopId || x.data?.stopId,
        color: x.color,
      }));
    } catch {
      return [];
    }
  }, [user, cloudFavorites, cityId, localFavStopIds]);

  const handleToggleStopFavorite = useCallback(
    (stop: StopItem) => {
      const favId = `stop_${cityId}_${stop.id}`;
      const lines = stop.routes.slice(0, 4).map((r) => r.shortName).join(' · ') || selectedCity.networkName;
      if (user) {
        const existing = cloudFavorites.find((f) => f.type === 'stop' && f.stopId === stop.id);
        if (existing) {
          void removeFavoriteFromCloud(existing.id).catch(() => {});
        } else {
          void saveFavoriteToCloud({
            id: favId,
            cityId,
            type: 'stop',
            title: stop.name,
            subtitle: `Arrêt · ${lines}`,
            stopId: stop.id,
            color: stop.routes[0]?.color || '#0D9488',
            textColor: stop.routes[0]?.textColor || '#FFFFFF',
          }).catch(() => {});
        }
        return;
      }

      try {
        const key = `mouv49_hub_favorites_${cityId}`;
        const raw = localStorage.getItem(key);
        const list = raw ? (JSON.parse(raw) as any[]) : [];
        const exists = list.some((x) => x.type === 'stop' && x.stopId === stop.id);
        const next = exists
          ? list.filter((x) => !(x.type === 'stop' && x.stopId === stop.id))
          : [
              ...list,
              {
                id: favId,
                type: 'stop',
                title: stop.name,
                subtitle: `Arrêt · ${lines}`,
                stopId: stop.id,
                color: stop.routes[0]?.color || '#0D9488',
                textColor: stop.routes[0]?.textColor || '#FFFFFF',
                data: { stopId: stop.id },
              },
            ];
        localStorage.setItem(key, JSON.stringify(next));
        setLocalFavStopIds(next.filter((x) => x.type === 'stop' && x.stopId).map((x) => String(x.stopId)));
      } catch {}
    },
    [cityId, selectedCity.networkName, user, cloudFavorites, saveFavoriteToCloud, removeFavoriteFromCloud]
  );

  const agentHandlers = useMemo<AgentActionHandlers>(() => {
    const tabMap: Record<AgentTabTarget, NavTab> = {
      carte: 'map',
      ecran: 'screen',
      lignes: 'lines',
      perturbations: 'alerts',
      trajets: 'hub',
    };
    return {
      routes,
      setTheme: (mode) => handleSelectThemeModeSynced(mode),
      selectCity: (nextId) => {
        const net = getCityNetworkById(nextId);
        if (!net || net.id !== nextId) return false;
        handleSelectCity(net);
        return true;
      },
      toggleLines: (lineIds, mode) => {
        if (mode === 'clear') {
          setSelectedLineIds([]);
          setTraceOnlyMode(false);
          return [];
        }
        const resolvedIds: string[] = [];
        const labels: string[] = [];
        for (const raw of lineIds) {
          const norm = raw.trim().toLowerCase();
          const match = routes.find(
            (r) => r.id.toLowerCase() === norm || r.shortName.toLowerCase() === norm
          );
          if (match) {
            if (!resolvedIds.includes(match.id)) {
              resolvedIds.push(match.id);
              labels.push(match.shortName);
            }
          }
        }
        if (resolvedIds.length === 0) return [];
        setTraceOnlyMode(false);
        setActiveItinerary(null);
        setSelectedLineIds((prev) =>
          mode === 'add' ? Array.from(new Set([...prev, ...resolvedIds])) : resolvedIds
        );
        return labels;
      },
      setCamera: ({ pitch, bearing }) => {
        setCameraCommand({ pitch, bearing, nonce: Date.now() });
      },
      navigateTab: (tab) => {
        setCurrentTab(tabMap[tab] || 'map');
      },
    };
  }, [routes, handleSelectThemeModeSynced, handleSelectCity]);

  return (
    <div
      className={`w-full max-w-full overflow-x-hidden bg-slate-50 dark:bg-[#090E1A] text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors ${
        currentTab === 'map' ? 'h-dvh overflow-hidden' : 'min-h-screen'
      }`}
    >
      {(initialLoading || isRefreshing) && (
        <div
          aria-hidden="true"
          className="fixed top-0 inset-x-0 h-[2px] z-[1200] overflow-hidden bg-cyan-500/15 pointer-events-none"
        >
          <div className="mouv-top-progress h-full w-1/2 bg-gradient-to-r from-transparent via-cyan-400 to-teal-500" />
        </div>
      )}

      {showSplash && (
        <SplashScreen
          onFinish={handleSplashFinish}
          soundEnabled={splashSoundOn}
          onToggleSound={handleToggleSplashSound}
        />
      )}

      {currentTab !== 'map' && (
        <Header
          currentTab={currentTab}
          setCurrentTab={setCurrentTab}
          networkStatus={networkStatus}
          networkName={selectedCity.networkName}
          vehicleCount={summary.total}
          tramCount={summary.tramCount}
          busCount={summary.busCount}
          alertsCount={alerts.length}
          onOpenAlerts={() => setCurrentTab('alerts')}
          isRefreshing={isRefreshing}
          onRefresh={refreshNow}
          onOpenFleetDrawer={() => setCurrentTab('map')}
          darkMode={darkMode}
          setDarkMode={toggleDarkMode}
          user={user}
          isGuest={isGuest}
          onOpenAuth={() => setAuthModalOpen(true)}
        />
      )}

      {currentTab === 'map' && !isAlertsMinimized && (
        <AlertBanner
          alerts={alerts}
          networkName={selectedCity.networkName}
          onSelectRouteId={handleSelectRouteOnMap}
          isMinimized={isAlertsMinimized}
          setIsMinimized={setIsAlertsMinimized}
        />
      )}

      <main
        className={`flex-1 flex flex-col w-full max-w-full overflow-x-hidden relative ${
          currentTab === 'map' ? 'h-dvh min-h-0 overflow-hidden' : 'pb-28 xl:pb-10'
        }`}
      >
        <div
          className={`transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            currentTab === 'map'
              ? 'relative flex-1 min-h-0 overflow-hidden opacity-100 pointer-events-auto z-10'
              : 'absolute inset-0 opacity-0 pointer-events-none invisible z-0'
          }`}
        >
          <Carte3D
            cityId={cityId}
            selectedCity={selectedCity}
            onSelectCity={handleSelectCity}
            routes={routes}
            stops={stops}
            vehicles={vehicles}
            alerts={alerts}
            vehiclesRef={vehiclesRef}
            subscribeVehicles={subscribeVehicles}
            realtimeUnavailable={realtimeUnavailable}
            isTheoretical={isTheoretical}
            cityLoadError={cityLoadError}
            onRetryCityLoad={handleRetryCityLoad}
            selectedLineIds={selectedLineIds}
            onToggleLineId={handleToggleLineId}
            onClearLineIds={handleClearLineIds}
            cameraCommand={cameraCommand}
            selectedVehicle={selectedVehicle}
            onSelectVehicle={setSelectedVehicle}
            selectedStop={selectedStop}
            onSelectStop={setSelectedStop}
            activeItinerary={activeItinerary}
            onClearItinerary={handleClearItinerary}
            traceOnlyMode={traceOnlyMode}
            onExitTraceOnly={handleExitTraceOnly}
            darkMode={darkMode}
            themeMode={themeMode}
            onSelectThemeMode={handleSelectThemeModeSynced}
            onToggleDarkMode={toggleDarkMode}
            onOpenAlerts={() => setCurrentTab('alerts')}
            user={user}
            onOpenAuth={() => setAuthModalOpen(true)}
            onOpenSettings={() => setCurrentTab('settings')}
            expressFavorites={expressFavorites}
            favoriteStopIds={favoriteStopIds}
            onToggleStopFavorite={handleToggleStopFavorite}
            isActiveTab={currentTab === 'map'}
            onOpenAssistant={handleOpenAssistant}
            initialIs2D={cloudPrefs?.uiPrefs?.is2D}
            initialPitch={cloudPrefs?.uiPrefs?.pitch}
            onChangeMapPrefs={handleChangeMapPrefs}
            modeFilter={modeFilter}
            onChangeModeFilter={handleChangeModeFilter}
            onChangePreferredCommune={handleChangePreferredCommune}
          />
        </div>

        {currentTab !== 'map' && cityLoadError ? (
          <div key="tab-error" className="mouv-tab-enter p-6 max-w-lg mx-auto my-12 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-2xl text-center">
            <AlertCircle className="w-8 h-8 mx-auto text-red-600 mb-2" />
            <h3 className="font-bold text-red-900 dark:text-red-200 text-sm">{cityLoadError}</h3>
            <button
              onClick={() => setReloadNonce((n) => n + 1)}
              className="mt-4 px-4 py-2 bg-red-600 text-white rounded-xl text-xs font-semibold hover:bg-red-700 transition-colors cursor-pointer"
            >
              Réessayer
            </button>
          </div>
        ) : currentTab !== 'map' && initialLoading ? (
          <div key="tab-loading" className="mouv-tab-enter flex-1 flex flex-col items-center justify-center p-8 text-center min-h-[50vh]">
            <div className="w-14 h-14 rounded-2xl bg-teal-600/10 flex items-center justify-center text-teal-600 mb-3 animate-bounce">
              <Radio className="w-7 h-7" />
            </div>
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              Chargement du réseau {selectedCity.networkName} ({selectedCity.name})...
            </p>
          </div>
        ) : currentTab !== 'map' ? (
          <div key={currentTab} className="mouv-tab-enter relative z-10 w-full">
          <Suspense fallback={<TabFallback />}>
            {currentTab === 'screen' && (
              <OnboardScreen
                cityId={cityId}
                networkName={selectedCity.networkName}
                routes={routes}
                stops={stops}
                vehicles={vehicles}
                selectedRouteId={primarySelectedRouteId}
                onSelectRouteId={handleSetSingleRouteId}
                onSelectStopOnMap={handleSelectStopOnMap}
                darkMode={darkMode}
                tftTheme={tftTheme}
                onChangeTftTheme={handleChangeTftTheme}
              />
            )}

            {currentTab === 'lines' && (
              <LinesExplorer
                cityId={cityId}
                networkName={selectedCity.networkName}
                routes={routes}
                stops={stops}
                vehicles={vehicles}
                alerts={alerts}
                selectedLineIds={selectedLineIds}
                onToggleLineOnMap={(routeId) => {
                  handleToggleLineId(routeId);
                }}
                onSelectRouteOnMap={handleSelectRouteOnMap}
                onSelectStopOnMap={handleSelectStopOnMap}
                onOpenScreenTab={(routeId) => {
                  handleSetSingleRouteId(routeId);
                  setCurrentTab('screen');
                }}
                darkMode={darkMode}
              />
            )}

            {currentTab === 'alerts' && (
              <PerturbationsInfosTab
                cityId={cityId}
                cityName={selectedCity.name}
                networkName={selectedCity.networkName}
                alerts={alerts}
                routes={routes}
                isTheoretical={isTheoretical}
                realtimeUnavailable={realtimeUnavailable}
                vehicleCount={summary.total}
                lastUpdatedAt={lastUpdated}
                isRefreshing={isRefreshing}
                onRefresh={refreshNow}
                onSelectRouteOnMap={handleSelectRouteOnMap}
                onAskAlternative={(alertHeader, routeShortName) => {
                  setAssistantAlertHeader(alertHeader);
                  setAssistantPrompt(
                    routeShortName
                      ? `La ligne ${routeShortName} est concernée par « ${alertHeader} ». Quelles lignes actives puis-je prendre en alternative aujourd’hui ?`
                      : `Concernant la perturbation « ${alertHeader} », quelles alternatives actives sont disponibles aujourd’hui ?`
                  );
                  setAssistantOpen(true);
                }}
              />
            )}

            {currentTab === 'settings' && (
              <ParametresTab
                cityId={cityId}
                networkName={selectedCity.networkName}
                darkMode={darkMode}
                themeMode={themeMode}
                onSelectThemeMode={handleSelectThemeModeSynced}
                tftTheme={tftTheme}
                onChangeTftTheme={handleChangeTftTheme}
                splashSoundEnabled={splashSoundOn}
                onToggleSplashSound={handleToggleSplashSound}
                defaultIs2D={Boolean(cloudPrefs?.uiPrefs?.is2D)}
                defaultPitch={typeof cloudPrefs?.uiPrefs?.pitch === 'number' ? cloudPrefs.uiPrefs.pitch : 55}
                onChangeMapPrefs={handleChangeMapPrefs}
                user={user}
                isGuest={isGuest}
                syncStatus={syncStatus}
                cloudFavoritesCount={cloudFavorites.length}
                onOpenAuth={() => setAuthModalOpen(true)}
              />
            )}

            {currentTab === 'hub' && (
              <div className="space-y-6">
                <ItineraryPlanner
                  cityId={cityId}
                  networkName={selectedCity.networkName}
                  stops={stops}
                  routes={routes}
                  vehicles={vehicles}
                  alerts={alerts}
                  onShowItineraryOnMap={handleShowItineraryOnMap}
                  onSelectVehicleOnMap={handleSelectVehicleOnMap}
                  onSelectRouteOnMap={handleSelectRouteOnMap}
                  onSelectStopOnMap={handleSelectStopOnMap}
                  onBackToMap={() => setCurrentTab('map')}
                  darkMode={darkMode}
                />
                <HubTab
                  cityId={cityId}
                  networkName={selectedCity.networkName}
                  routes={routes}
                  stops={stops}
                  alerts={alerts}
                  onSelectRouteOnMap={handleSelectRouteOnMap}
                  onSelectStopOnMap={handleSelectStopOnMap}
                  onPlanTripFromPlace={(name) => {
                    const match = stops.find((s) => s.name.toLowerCase().includes(name.toLowerCase()));
                    if (match) handleSelectStopOnMap(match);
                  }}
                  onOpenScreenTab={(routeId) => {
                    if (routeId) handleSetSingleRouteId(routeId);
                    setCurrentTab('screen');
                  }}
                  canInstallPwa={Boolean(deferredInstallPrompt)}
                  onInstallPwa={handleInstallPwa}
                  user={user}
                  isGuest={isGuest}
                  profileReady={profileReady}
                  cloudFavorites={cloudFavorites}
                  onOpenAuth={() => setAuthModalOpen(true)}
                  onSaveCloudFavorite={saveFavoriteToCloud}
                  onRemoveCloudFavorite={removeFavoriteFromCloud}
                  darkMode={darkMode}
                />
              </div>
            )}
          </Suspense>
          </div>
        ) : null}
      </main>

      {currentTab !== 'map' && (
        <button
          type="button"
          onClick={handleOpenAssistant}
          title="Assistant Mouv49"
          aria-label="Ouvrir Assistant Mouv49"
          className="fixed bottom-24 right-3 z-40 w-10 h-10 rounded-full bg-white/95 dark:bg-slate-900/95 text-teal-600 dark:text-teal-400 shadow-[0_2px_10px_rgba(15,23,42,0.18)] border border-slate-200/80 dark:border-white/10 backdrop-blur-md flex items-center justify-center hover:bg-white dark:hover:bg-slate-800 active:scale-95 transition-all cursor-pointer"
        >
          <MessageSquare className="w-[17px] h-[17px]" />
        </button>
      )}

      <FloatingNav
        currentTab={currentTab}
        setCurrentTab={setCurrentTab}
        alertsCount={alerts.length}
        hiddenOnDesktop={currentTab !== 'map'}
      />

      <ChatbotSheet
        open={assistantOpen}
        onClose={handleCloseAssistant}
        cityId={cityId}
        cityName={selectedCity.name}
        networkName={selectedCity.networkName}
        darkMode={darkMode}
        onShowItineraryOnMap={handleShowItineraryOnMap}
        onSelectRouteOnMap={handleSelectRouteOnMap}
        onSelectStopById={(stopId) => {
          const found = stops.find((s) => s.id === stopId);
          if (found) {
            setSelectedVehicle(null);
            setSelectedStop(found);
            setCurrentTab('map');
          }
        }}
        onOpenScreenTab={() => setCurrentTab('screen')}
        onOpenLinesTab={() => setCurrentTab('lines')}
        onOpenItineraryTab={() => setCurrentTab('hub')}
        screenContext={{
          activeTab: currentTab,
          networkStatus: 'live',
          selectedRouteShortName:
            selectedLineIds
              .map((id) => routes.find((r) => r.id === id || r.shortName === id)?.shortName)
              .filter(Boolean)
              .join(', ') || undefined,
          selectedStopName: selectedStop?.name || undefined,
          activeAlertsCount: alerts.length,
          lastTelemetryAt: lastUpdated || undefined,
          activeItinerarySummary:
            activeItinerary && activeItinerary.legs.length > 0
              ? `${activeItinerary.legs[0].fromStopName} → ${activeItinerary.legs[activeItinerary.legs.length - 1].toStopName} (${activeItinerary.totalDurationMinutes} min)`
              : undefined,
          selectedAlertHeader: assistantAlertHeader || alerts[0]?.header,
        }}
        agentHandlers={agentHandlers}
        initialPrompt={assistantPrompt}
        onConsumeInitialPrompt={() => setAssistantPrompt(null)}
      />

      <AuthModal
        open={authModalOpen || (!showSplash && shouldPromptAuth)}
        onClose={() => {
          setAuthModalOpen(false);
          if (!user && shouldPromptAuth) {
            enterGuestMode();
          }
        }}
        user={user}
        isGuest={isGuest}
        sessionExpired={sessionExpired}
        isPro={cloudPrefs?.isPro === true}
        mergedCount={mergedCount}
        cloudFavoritesCount={cloudFavorites.length}
        syncStatus={syncStatus}
        syncError={syncError}
        onEnterGuestMode={enterGuestMode}
        onSignInGoogle={signInWithGoogle}
        onSignInEmail={signInWithEmail}
        onSignUpEmail={signUpWithEmail}
        onSendPasswordReset={sendPasswordReset}
        onSignOut={signOutUser}
      />
    </div>
  );
}
