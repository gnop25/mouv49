import React from 'react';
import {
  AlertTriangle,
  Compass,
  ListOrdered,
  Monitor,
  Moon,
  RefreshCw,
  Route as RouteIcon,
  Settings,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { NavTab } from './FloatingNav';
import { NetworkStatus } from '../types';

interface HeaderProps {
  currentTab: NavTab;
  setCurrentTab: (tab: NavTab) => void;
  networkStatus: NetworkStatus | null;
  vehicleCount: number;
  tramCount: number;
  busCount: number;
  alertsCount?: number;
  onOpenAlerts?: () => void;
  isRefreshing: boolean;
  onRefresh: () => void;
  onOpenFleetDrawer?: () => void;
  darkMode: boolean;
  setDarkMode: (val: boolean) => void;
  networkName?: string;
  user?: User | null;
  isGuest?: boolean;
  onOpenAuth?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentTab,
  setCurrentTab,
  vehicleCount,
  tramCount,
  busCount,
  alertsCount = 0,
  onOpenAlerts,
  isRefreshing,
  onRefresh,
  onOpenFleetDrawer,
  darkMode,
  setDarkMode,
  networkName,
  user,
  isGuest,
  onOpenAuth,
}) => {
  const navItems: { id: NavTab; label: string; Icon: React.ComponentType<{ className?: string }>; badge?: number }[] = [
    { id: 'map', label: 'Carte', Icon: Compass },
    { id: 'screen', label: 'Écran à bord', Icon: Monitor },
    { id: 'lines', label: 'Lignes', Icon: ListOrdered },
    { id: 'alerts', label: 'Perturbations', Icon: AlertTriangle, badge: alertsCount > 0 ? alertsCount : undefined },
    { id: 'hub', label: 'Mes Trajets', Icon: RouteIcon },
  ];

  return (
    <header className="sticky top-0 z-40 w-full bg-white/95 dark:bg-[#0B111C]/95 backdrop-blur-xl border-b border-slate-200 dark:border-white/[0.08] transition-colors">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-14 sm:h-16 gap-3">
          {/* Brand Logo & Live Summary */}
          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <img
              src="/assets/icon-mouv49.svg"
              alt="Mouv49"
              className="w-9 h-9 rounded-xl shrink-0"
            />
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-extrabold text-slate-900 dark:text-white text-sm sm:text-base tracking-tight whitespace-nowrap">
                  Mouv49
                </span>
                <span className="text-xs text-slate-300 dark:text-slate-600">·</span>
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 whitespace-nowrap">
                  Source {networkName || 'Irigo'}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={onOpenFleetDrawer}
                  className="flex items-center gap-1.5 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors text-left cursor-pointer"
                  title="Voir les véhicules en direct"
                >
                  <span className="font-mono font-semibold tabular-nums">{vehicleCount} véhicules</span>
                  <span className="text-[11px] text-slate-400 hidden sm:inline tabular-nums">
                    ({tramCount} tram, {busCount} bus)
                  </span>
                </button>

                {alertsCount > 0 && currentTab !== 'alerts' && (
                  <button
                    onClick={onOpenAlerts || (() => setCurrentTab('alerts'))}
                    className="flex items-center gap-1 text-[10px] font-bold text-amber-800 dark:text-amber-200 bg-amber-100 dark:bg-amber-950/90 hover:bg-amber-200 dark:hover:bg-amber-900 px-2 py-0.5 rounded transition-colors cursor-pointer tabular-nums"
                    title="Consulter les perturbations signalées"
                  >
                    <span>{alertsCount} incident{alertsCount > 1 ? 's' : ''}</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Desktop Navigation Tabs (xl+) - Single Nav Bar per viewport */}
          <nav className="hidden xl:flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#0D1118]/85 backdrop-blur-xl rounded-full border border-slate-200/80 dark:border-white/[0.08]">
            {navItems.map(({ id, label, Icon, badge }) => {
              const active = currentTab === id;
              const TypedIcon = Icon as React.ComponentType<{ className?: string; strokeWidth?: number }>;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setCurrentTab(id)}
                  className={`flex items-center gap-1.5 px-3.5 py-1.5 text-xs rounded-full transition-all duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] whitespace-nowrap cursor-pointer active:scale-[0.96] ${
                    active
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 font-bold shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-white/60 dark:hover:bg-white/[0.06] font-semibold'
                  }`}
                >
                  <TypedIcon className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>{label}</span>
                  {badge != null && (
                    <span className="min-w-[16px] h-4 px-1 rounded-full text-[9.5px] font-black tabular-nums bg-amber-500 text-slate-950 flex items-center justify-center">
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Controls: Refresh, Theme, Profile & Discrete Settings */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={onRefresh}
              disabled={isRefreshing}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.05] dark:hover:bg-white/10 border border-slate-200/80 dark:border-white/[0.08] rounded-lg transition-colors whitespace-nowrap min-h-[38px] cursor-pointer"
              title="Actualiser les positions des véhicules"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : 'text-slate-500 dark:text-slate-400'}`} />
              <span className="hidden sm:inline">Actualiser</span>
            </button>

            <button
              onClick={() => setDarkMode(!darkMode)}
              className="p-2 rounded-lg text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.05] dark:hover:bg-white/10 border border-slate-200/80 dark:border-white/[0.08] transition-colors min-h-[38px] min-w-[38px] flex items-center justify-center cursor-pointer"
              aria-label="Basculer le mode nuit"
            >
              {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
            </button>

            {onOpenAuth && (
              <button
                type="button"
                onClick={onOpenAuth}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.05] dark:hover:bg-white/10 border border-slate-200/80 dark:border-white/[0.08] rounded-lg transition-colors min-h-[38px] cursor-pointer"
                title={user ? `Compte : ${user.displayName || user.email || user.phoneNumber}` : 'Se connecter / Mode invité'}
              >
                {user?.photoURL ? (
                  <img src={user.photoURL} alt="" className="w-5 h-5 rounded-full object-cover" />
                ) : user ? (
                  <span className="w-5 h-5 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-[10px] font-black flex items-center justify-center">
                    {(user.displayName || user.email || user.phoneNumber || 'M').charAt(0).toUpperCase()}
                  </span>
                ) : (
                  <UserIcon className="w-4 h-4 text-slate-500 dark:text-slate-300" />
                )}
                <span className="hidden md:inline max-w-[96px] truncate">
                  {user
                    ? user.displayName || user.email?.split('@')[0] || 'Profil'
                    : isGuest
                    ? 'Invité'
                    : 'Connexion'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setCurrentTab('settings')}
              aria-label="Paramètres et statistiques"
              title="Paramètres & Statistiques"
              className={`p-2 rounded-lg border transition-colors min-h-[38px] min-w-[38px] flex items-center justify-center cursor-pointer ${
                currentTab === 'settings'
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 border-slate-900 dark:border-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.05] dark:hover:bg-white/10 border-slate-200/80 dark:border-white/[0.08]'
              }`}
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
