import React from 'react';
import {
  AlertTriangle,
  Compass,
  ListOrdered,
  Monitor,
  Route as RouteIcon,
} from 'lucide-react';

export type NavTab = 'map' | 'screen' | 'lines' | 'alerts' | 'hub' | 'settings';

interface FloatingNavProps {
  currentTab: NavTab;
  setCurrentTab: (tab: NavTab) => void;
  alertsCount?: number;
  hiddenOnDesktop?: boolean;
}

export const FloatingNav: React.FC<FloatingNavProps> = ({
  currentTab,
  setCurrentTab,
  alertsCount = 0,
  hiddenOnDesktop = false,
}) => {
  const tabs: { id: NavTab; label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }>; badge?: number }[] = [
    { id: 'map', label: 'Carte', shortLabel: 'Carte', icon: Compass },
    { id: 'screen', label: 'Écran à bord', shortLabel: 'SIV', icon: Monitor },
    { id: 'lines', label: 'Lignes', shortLabel: 'Lignes', icon: ListOrdered },
    { id: 'alerts', label: 'Perturbations', shortLabel: 'Infos', icon: AlertTriangle, badge: alertsCount > 0 ? alertsCount : undefined },
    { id: 'hub', label: 'Mes Trajets', shortLabel: 'Trajets', icon: RouteIcon },
  ];

  const isMap = currentTab === 'map';

  return (
    <nav
      aria-label="Navigation principale"
      className={`fixed left-1/2 -translate-x-1/2 z-[1000] max-w-[calc(100vw-1rem)] sm:max-w-fit px-1.5 py-1.5 rounded-full backdrop-blur-xl border shadow-[0_14px_38px_rgba(2,6,23,0.48)] ${
        isMap
          ? 'bg-[#0D1118]/85 border-white/[0.08]'
          : 'bg-white/95 dark:bg-[#0D1118]/85 border-slate-200 dark:border-white/[0.08]'
      } ${hiddenOnDesktop ? 'flex xl:hidden' : 'flex'} items-center justify-center gap-1 transition-all duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] pointer-events-auto`}
      style={{ bottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
    >
      {tabs.map((tab) => {
        const isActive = currentTab === tab.id;
        const Icon = tab.icon as React.ComponentType<{ className?: string; strokeWidth?: number }>;

        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => setCurrentTab(tab.id)}
            className={`min-h-[42px] min-w-[42px] px-3 sm:px-3.5 py-1.5 rounded-full text-xs flex items-center justify-center gap-1.5 transition-all duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer select-none relative active:scale-[0.96] ${
              isActive
                ? isMap
                  ? 'bg-white text-slate-950 font-extrabold shadow-sm'
                  : 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 font-extrabold shadow-sm'
                : isMap
                ? 'text-slate-300 hover:text-white hover:bg-white/[0.08] font-semibold'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.08] font-semibold'
            }`}
            title={tab.label}
          >
            <Icon className="w-4 h-4 shrink-0" strokeWidth={1.75} />

            <span className="whitespace-nowrap tracking-tight sm:hidden text-[11px]">
              {isActive ? tab.shortLabel : ''}
            </span>
            <span className="whitespace-nowrap tracking-tight hidden sm:inline-block">
              {tab.label}
            </span>

            {tab.badge != null && (
              <span className="min-w-[16px] h-4 px-1 rounded-full text-[9.5px] font-black tabular-nums flex items-center justify-center bg-amber-500 text-slate-950">
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
};
