import React, { useState } from 'react';
import {
  BarChart2,
  Clock,
  Cloud,
  Compass,
  Monitor,
  Moon,
  Sun,
  Trash2,
  User as UserIcon,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { CityId, ThemeMode } from '../types';
import { TftTheme } from './OnboardScreen';
import { TrafficDashboardD3 } from './TrafficDashboardD3';

interface ParametresTabProps {
  cityId: CityId;
  networkName: string;
  darkMode: boolean;
  themeMode: ThemeMode;
  onSelectThemeMode: (mode: ThemeMode) => void;
  tftTheme: TftTheme;
  onChangeTftTheme: (theme: TftTheme) => void;
  splashSoundEnabled: boolean;
  onToggleSplashSound: (enabled: boolean) => void;
  defaultIs2D: boolean;
  defaultPitch: number;
  onChangeMapPrefs: (prefs: { is2D?: boolean; pitch?: number }) => void;
  user: User | null;
  isGuest: boolean;
  syncStatus: string;
  cloudFavoritesCount: number;
  onOpenAuth: () => void;
}

const CACHE_PREFIXES = ['mouv49_network_meta_', 'mouv49_ai_cache_', 'mouv49_search_history_'];

function countLocalCacheEntries(): number {
  let count = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && CACHE_PREFIXES.some((p) => k.startsWith(p))) count++;
    }
  } catch {}
  return count;
}

export const ParametresTab: React.FC<ParametresTabProps> = ({
  cityId,
  networkName,
  darkMode,
  themeMode,
  onSelectThemeMode,
  tftTheme,
  onChangeTftTheme,
  splashSoundEnabled,
  onToggleSplashSound,
  defaultIs2D,
  defaultPitch,
  onChangeMapPrefs,
  user,
  isGuest,
  syncStatus,
  cloudFavoritesCount,
  onOpenAuth,
}) => {
  const [cacheCount, setCacheCount] = useState<number>(() => countLocalCacheEntries());
  const [cacheCleared, setCacheCleared] = useState(false);

  const handleClearCache = () => {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && CACHE_PREFIXES.some((p) => k.startsWith(p))) keysToRemove.push(k);
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    } catch {}
    setCacheCount(countLocalCacheEntries());
    setCacheCleared(true);
    window.setTimeout(() => setCacheCleared(false), 2600);
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-8">
      {/* Editorial Header */}
      <header className="border-b border-slate-200 dark:border-white/10 pb-5 space-y-1">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">
          Application &amp; Analyse · Mouv49
        </p>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
          Paramètres &amp; Statistiques
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
          Préférences d’affichage, comportement 3D, cache hors ligne, compte et indicateurs de trafic {networkName}.
        </p>
      </header>

      {/* Settings Grid */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Appearance */}
        <div className="rounded-xl bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-white/10 p-5 space-y-4">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <Sun className="w-4 h-4" />
            <span>Apparence</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/10">
            {(
              [
                { id: 'auto', label: 'Auto', Icon: Clock },
                { id: 'light', label: 'Jour', Icon: Sun },
                { id: 'dark', label: 'Nuit', Icon: Moon },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = themeMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectThemeMode(id)}
                  className={`flex items-center justify-center gap-1.5 py-2 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
          <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
            Mode actif : <strong className="text-slate-800 dark:text-slate-200">{darkMode ? 'Nuit' : 'Jour'}</strong>. Le thème Auto suit la luminosité de l’appareil.
          </p>
        </div>

        {/* 3D Map Defaults */}
        <div className="rounded-xl bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-white/10 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <Compass className="w-4 h-4" />
              <span>Carte 3D par défaut</span>
            </span>
            <span className="text-xs font-mono font-bold text-slate-700 dark:text-slate-300 tabular-nums">
              {defaultIs2D ? '2D (0°)' : `3D (${Math.round(defaultPitch)}°)`}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/10">
            <button
              type="button"
              onClick={() => onChangeMapPrefs({ is2D: false, pitch: defaultPitch > 10 ? defaultPitch : 55 })}
              className={`py-2 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                !defaultIs2D ? 'bg-white dark:bg-white text-slate-950 shadow-xs' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Relief 3D
            </button>
            <button
              type="button"
              onClick={() => onChangeMapPrefs({ is2D: true, pitch: 0 })}
              className={`py-2 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                defaultIs2D ? 'bg-white dark:bg-white text-slate-950 shadow-xs' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Plan 2D
            </button>
          </div>

          {!defaultIs2D && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>Inclinaison préférée</span>
                <span className="font-mono tabular-nums">{Math.round(defaultPitch)}°</span>
              </div>
              <input
                type="range"
                min={20}
                max={68}
                step={1}
                value={Math.round(defaultPitch)}
                onChange={(e) => onChangeMapPrefs({ is2D: false, pitch: Number(e.target.value) })}
                aria-label="Inclinaison 3D par défaut"
                className="w-full accent-slate-900 dark:accent-white cursor-pointer"
              />
            </div>
          )}
        </div>

        {/* Onboard Screen Theme & Audio */}
        <div className="rounded-xl bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-white/10 p-5 space-y-4">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <Monitor className="w-4 h-4" />
            <span>Écran à bord &amp; Audio</span>
          </div>

          <div className="space-y-1.5">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Thème TFT / SIV</span>
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/10">
              {(
                [
                  { id: 'night', label: 'Nuit' },
                  { id: 'contrast', label: 'Contraste' },
                  { id: 'led', label: 'LED' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeTftTheme(opt.id)}
                  className={`py-1.5 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                    tftTheme === opt.id
                      ? 'bg-white dark:bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-white/[0.06]">
            <div className="flex items-center gap-2.5">
              {splashSoundEnabled ? (
                <Volume2 className="w-4 h-4 text-slate-700 dark:text-slate-200" />
              ) : (
                <VolumeX className="w-4 h-4 text-slate-400" />
              )}
              <div>
                <div className="text-xs font-bold text-slate-900 dark:text-white">Son d’ouverture</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Synthèse audio du splash</div>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={splashSoundEnabled}
              onClick={() => onToggleSplashSound(!splashSoundEnabled)}
              className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer ${
                splashSoundEnabled ? 'bg-slate-900 dark:bg-white' : 'bg-slate-300 dark:bg-white/15'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full transition-transform ${
                  splashSoundEnabled
                    ? 'translate-x-5 bg-white dark:bg-slate-950'
                    : 'translate-x-0 bg-white'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Account & Local Cache */}
        <div className="rounded-xl bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-white/10 p-5 space-y-4">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <Cloud className="w-4 h-4" />
            <span>Compte &amp; Stockage local</span>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-slate-100 dark:bg-white/10 flex items-center justify-center shrink-0">
                <UserIcon className="w-4 h-4 text-slate-600 dark:text-slate-300" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  {user ? user.displayName || user.email || 'Compte connecté' : isGuest ? 'Mode invité' : 'Non connecté'}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {user
                    ? `Synchro ${syncStatus === 'syncing' ? 'en cours' : 'active'} · ${cloudFavoritesCount} favoris cloud`
                    : 'Données conservées localement'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-950 shrink-0 cursor-pointer transition-colors"
            >
              {user ? 'Gérer' : 'Connexion'}
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-white/[0.06]">
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-white">Cache local hors ligne</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {cacheCleared
                  ? 'Cache temporaire vidé'
                  : `${cacheCount} entrée${cacheCount > 1 ? 's' : ''} (métadonnées, IA, historique)`}
              </div>
            </div>
            <button
              type="button"
              onClick={handleClearCache}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-white/15 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 shrink-0 cursor-pointer transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Purger</span>
            </button>
          </div>
        </div>
      </section>

      {/* Embedded Full Traffic Statistics Dashboard (previously Stats tab) */}
      <section className="space-y-4 pt-2 border-t border-slate-200 dark:border-white/10">
        <div className="flex items-center gap-2">
          <BarChart2 className="w-5 h-5 text-slate-700 dark:text-slate-200" />
          <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Statistiques du trafic · {networkName}
          </h2>
        </div>
        <TrafficDashboardD3 cityId={cityId} networkName={networkName} darkMode={darkMode} />
      </section>
    </div>
  );
};
