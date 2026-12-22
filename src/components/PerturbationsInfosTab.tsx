import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Info,
  Map as MapIcon,
  MessageSquare,
  Radio,
  RefreshCw,
} from 'lucide-react';
import { CityId, NetworkAlert, RouteItem } from '../types';
import { DEV_NETWORKS } from './map3d/SelecteurVille';
import { LineBadge } from './LineBadge';
import { getCleanLineLabel } from './map3d/vehicleIcons';
import { itemMatchesModeFilter } from '../utils/transportMode';

function resolveConciseAlertTag(alert: NetworkAlert): string {
  const hay = `${alert.effectLabel || ''} ${alert.causeLabel || ''} ${alert.header || ''}`.toLowerCase();
  if (/interrup|suspend|stopp|coupure|hors service|no_service/.test(hay)) return 'Interruption';
  if (/travaux|chantier|construction|maintenance/.test(hay)) return 'Travaux';
  if (/d[eé]viat|detour|contournement/.test(hay)) return 'Déviation';
  return alert.effectLabel || 'Info trafic';
}

type AlertFilterMode = 'all' | 'tram' | 'bus';

interface PerturbationsInfosTabProps {
  cityId: CityId;
  cityName: string;
  networkName: string;
  alerts: NetworkAlert[];
  routes: RouteItem[];
  isTheoretical: boolean;
  realtimeUnavailable: boolean;
  vehicleCount: number;
  lastUpdatedAt: number;
  isRefreshing: boolean;
  onRefresh: () => void;
  onSelectRouteOnMap: (routeId: string) => void;
  onAskAlternative: (alertHeader: string, routeShortName?: string) => void;
}

function formatFrenchTimestamp(epochSecOrMs?: number): string | null {
  if (!epochSecOrMs || !Number.isFinite(epochSecOrMs)) return null;
  const ms = epochSecOrMs < 1e12 ? epochSecOrMs * 1000 : epochSecOrMs;
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return null;
  }
}

function severityMeta(severity: NetworkAlert['severity']) {
  if (severity === 'critical') {
    return {
      label: 'Perturbation majeure',
      barClass: 'bg-rose-600',
      badgeClass: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/30',
    };
  }
  if (severity === 'warning') {
    return {
      label: 'Déviation / Avis',
      barClass: 'bg-amber-500',
      badgeClass: 'bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/30',
    };
  }
  return {
    label: 'Information trafic',
    barClass: 'bg-sky-600',
    badgeClass: 'bg-sky-500/12 text-sky-800 dark:text-sky-300 border-sky-500/30',
  };
}

export const PerturbationsInfosTab: React.FC<PerturbationsInfosTabProps> = ({
  cityId,
  cityName,
  networkName,
  alerts,
  routes,
  isTheoretical,
  realtimeUnavailable,
  vehicleCount,
  lastUpdatedAt,
  isRefreshing,
  onRefresh,
  onSelectRouteOnMap,
  onAskAlternative,
}) => {
  const [filterMode, setFilterMode] = useState<AlertFilterMode>('all');

  const favoriteRouteKeys = useMemo(() => {
    const keys = new Set<string>();
    try {
      const raw = localStorage.getItem(`mouv49_hub_favorites_${cityId}`);
      if (raw) {
        const arr = JSON.parse(raw) as Array<{ type?: string; routeId?: string; title?: string }>;
        for (const f of arr) {
          if (f.routeId) keys.add(String(f.routeId).toUpperCase());
          if (f.type === 'line' && f.title) keys.add(String(f.title).toUpperCase());
        }
      }
    } catch {}
    return keys;
  }, [cityId]);

  const filteredAlerts = useMemo(() => {
    const base =
      filterMode === 'all'
        ? alerts
        : alerts.filter((alert) => {
            if (!alert.routes || alert.routes.length === 0) return false;
            return alert.routes.some((r) =>
              itemMatchesModeFilter(
                { type: r.type, routeType: r.type, shortName: r.shortName },
                filterMode,
                cityId
              )
            );
          });

    // Prioritize alerts touching favorite lines first
    return [...base].sort((a, b) => {
      const aFav = (a.routes || []).some(
        (r) =>
          favoriteRouteKeys.has(String(r.id || '').toUpperCase()) ||
          favoriteRouteKeys.has(String(r.shortName || '').toUpperCase())
      );
      const bFav = (b.routes || []).some(
        (r) =>
          favoriteRouteKeys.has(String(r.id || '').toUpperCase()) ||
          favoriteRouteKeys.has(String(r.shortName || '').toUpperCase())
      );
      if (aFav !== bFav) return aFav ? -1 : 1;
      return 0;
    });
  }, [alerts, filterMode, cityId, favoriteRouteKeys]);

  const feedStatus = useMemo(() => {
    if (realtimeUnavailable) {
      return {
        label: 'Flux temps réel indisponible',
        detail: 'Les horaires officiels restent consultables sans données inventées.',
        tone: 'text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/25',
      };
    }
    if (isTheoretical) {
      return {
        label: 'Horaires théoriques',
        detail: 'Aucun flux GPS direct actif sur ce réseau actuellement.',
        tone: 'text-amber-800 dark:text-amber-300 bg-amber-500/10 border-amber-500/25',
      };
    }
    return {
      label: 'Temps réel actif',
      detail: `${vehicleCount} véhicule${vehicleCount > 1 ? 's' : ''} suivi${vehicleCount > 1 ? 's' : ''} en direct.`,
      tone: 'text-emerald-800 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/25',
    };
  }, [realtimeUnavailable, isTheoretical, vehicleCount]);

  const formattedLastUpdate = formatFrenchTimestamp(lastUpdatedAt);
  const impactedRouteIds = useMemo(() => {
    const set = new Set<string>();
    for (const a of alerts) {
      for (const r of a.routes || []) set.add(r.id || r.shortName);
    }
    return set.size;
  }, [alerts]);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Editorial Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-white/10 pb-5">
        <div className="space-y-1">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">
            État du réseau · {cityName}
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Perturbations &amp; infos trafic
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            Source officielle {networkName}. Aucune alerte ni perturbation simulée n’est affichée.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          className="self-start sm:self-auto inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-950 text-xs font-bold transition-colors cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          <span>Actualiser</span>
        </button>
      </header>

      {/* Editorial KPI Row */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-xl bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-white/10 p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>Incidents officiels</span>
            <AlertTriangle className="w-4 h-4 text-slate-400" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
              {alerts.length}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {impactedRouteIds} ligne{impactedRouteIds > 1 ? 's' : ''} touchée{impactedRouteIds > 1 ? 's' : ''}
            </span>
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-white/10 p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>Statut du flux</span>
            <Radio className="w-4 h-4 text-slate-400" />
          </div>
          <div>
            <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold border ${feedStatus.tone}`}>
              {feedStatus.label}
            </span>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">{feedStatus.detail}</p>
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-white/10 p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>Dernière vérification</span>
            <Clock className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-lg font-extrabold tabular-nums text-slate-900 dark:text-white">
            {formattedLastUpdate || 'À l’instant'}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {routes.length} lignes chargées · {DEV_NETWORKS.length} réseaux en dev
          </p>
        </div>
      </section>

      {/* Mode Filter Segmented Control */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Filtrer les perturbations par mode"
          className="inline-flex items-center p-1 rounded-lg bg-slate-200/70 dark:bg-[#0F1623] border border-slate-300/60 dark:border-white/10"
        >
          {(
            [
              { id: 'all', label: 'Tous' },
              { id: 'tram', label: 'Tram' },
              { id: 'bus', label: 'Bus' },
            ] as const
          ).map((tab) => {
            const active = filterMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilterMode(tab.id)}
                className={`px-3.5 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
          {filteredAlerts.length} résultat{filteredAlerts.length > 1 ? 's' : ''}
        </span>
      </div>

      {/* Alert List */}
      {filteredAlerts.length === 0 ? (
        <div className="rounded-xl bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-white/10 p-8 text-center space-y-2">
          <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-600 dark:text-emerald-400" strokeWidth={1.75} />
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {alerts.length === 0
              ? `Aucune perturbation officielle signalée sur ${networkName}`
              : 'Aucune perturbation pour ce mode de transport'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {alerts.length === 0
              ? 'Le flux officiel GTFS-RT / SIRI ne retourne actuellement aucun incident actif. Référence : Angers / Irigo · 6 réseaux en cours de développement (Mulhouse, Laval, Saint-Nazaire, Les Sables-d’Olonne, Brest, Vannes).'
              : 'Modifiez le filtre Tous / Tram / Bus pour consulter l’ensemble des avis officiels.'}
          </p>
          {filterMode !== 'all' && (
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className="mt-2 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-medium cursor-pointer"
            >
              Effacer les filtres
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredAlerts.map((alert) => {
            const meta = severityMeta(alert.severity);
            const startLabel = formatFrenchTimestamp(alert.start);
            const endLabel = formatFrenchTimestamp(alert.end);
            const primaryRoute = alert.routes?.[0];
            return (
              <article
                key={alert.id}
                className="relative rounded-xl bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-white/10 overflow-hidden"
              >
                <div className={`absolute inset-y-0 left-0 w-1 ${meta.barClass}`} aria-hidden="true" />
                <div className="p-4 sm:p-5 pl-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10.5px] font-bold border ${meta.badgeClass}`}>
                          {resolveConciseAlertTag(alert)}
                        </span>
                        {(alert.routes || []).some(
                          (r) =>
                            favoriteRouteKeys.has(String(r.id || '').toUpperCase()) ||
                            favoriteRouteKeys.has(String(r.shortName || '').toUpperCase())
                        ) && (
                          <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                            Ligne favorite
                          </span>
                        )}
                        {alert.causeLabel && (
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            {alert.causeLabel}
                          </span>
                        )}
                      </div>
                      <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-snug">
                        {alert.header}
                      </h2>
                    </div>

                    {(startLabel || endLabel) && (
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums shrink-0 text-right">
                        {startLabel && <div>Début {startLabel}</div>}
                        {endLabel && <div>Fin prévue {endLabel}</div>}
                      </div>
                    )}
                  </div>

                  {alert.description && (
                    <p className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                      {alert.description}
                    </p>
                  )}

                  {alert.routes && alert.routes.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {alert.routes.map((r) => {
                        const label = getCleanLineLabel(r.shortName) || r.shortName;
                        return (
                          <button
                            key={`${alert.id}-${r.id}-${label}`}
                            type="button"
                            onClick={() => onSelectRouteOnMap(r.id || r.shortName)}
                            title={`Voir la ligne ${label} sur la carte`}
                            className="cursor-pointer hover:opacity-90 transition-opacity"
                          >
                            <LineBadge
                              shortName={label}
                              color={r.color}
                              textColor={r.textColor}
                              type={r.type}
                              size="sm"
                            />
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-white/[0.06]">
                    {primaryRoute && (
                      <button
                        type="button"
                        onClick={() => onSelectRouteOnMap(primaryRoute.id || primaryRoute.shortName)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[11.5px] font-semibold bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-950 cursor-pointer transition-colors"
                      >
                        <MapIcon className="w-3.5 h-3.5" />
                        <span>Voir sur la carte</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onAskAlternative(alert.header, primaryRoute?.shortName)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[11.5px] font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/12 text-slate-800 dark:text-slate-200 cursor-pointer transition-colors"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Demander une alternative</span>
                    </button>
                    {alert.url && (
                      <a
                        href={alert.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[11.5px] font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors ml-auto"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Source officielle</span>
                      </a>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Editorial Footer Note */}
      <footer className="flex items-start gap-2.5 rounded-xl bg-slate-100/80 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 p-3.5 text-[11.5px] text-slate-600 dark:text-slate-400">
        <Info className="w-4 h-4 shrink-0 mt-0.5 text-slate-500" />
        <p>
          Les incidents ci-dessus proviennent directement du flux officiel GTFS-RT / SIRI de {networkName}. Les réseaux classés{' '}
          <strong className="text-slate-800 dark:text-slate-200">En cours de développement</strong> n’émettent aucune fausse alerte.
        </p>
      </footer>
    </div>
  );
};
