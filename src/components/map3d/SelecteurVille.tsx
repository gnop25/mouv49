import React, { useMemo, useState } from 'react';
import { Check, MapPin, Radio, Clock, Search, X, Bus, Compass, Star, Wrench, ArrowLeft, Bell, KeyRound, ChevronDown, ChevronUp } from 'lucide-react';
import { CityId } from '../../types';
import { CITY_FEED_ID_ALIASES, CityFeedAuth, CityFeedStatusLabel, FEEDS_LIST } from '../../config/feedsByCity';

export type TransitMode = 'Bus' | 'Tram' | 'Métro' | 'Car';
export type NetworkGroup = 'urban' | 'regional';
export type NetworkStatusKind = 'live' | 'dev';

export interface CityNetwork {
  id: CityId;
  name: string;
  networkName: string;
  region: string;
  country: string;
  center: [number, number];
  defaultZoom?: number;
  modes: TransitMode[];
  realtimeLabel: 'Temps réel' | 'Théorique';
  statusLabel: CityFeedStatusLabel;
  enabled: boolean;
  hasRealtime: boolean;
  auth: CityFeedAuth;
  requestorRef: string | null;
  notes: string;
  connected: boolean;
  status: NetworkStatusKind;
  group: NetworkGroup;
}

export interface PlannedNetwork {
  id: string;
  name: string;
  networkName: string;
  region: string;
  country: string;
  tier: 'free' | 'pro';
  enabled: boolean;
  hasRealtime: boolean;
  auth: CityFeedAuth;
  requestorRef: string | null;
  statusLabel: CityFeedStatusLabel;
  notes: string;
  center?: [number, number];
  modes: TransitMode[];
  status: 'dev';
  group: NetworkGroup;
  officialSources?: string[];
  sourcePage?: string | null;
}

const PINNED_NETWORKS_KEY = 'mouv49_pinned_networks_v1';

const LIVE_PROVIDER_ORDER: CityId[] = [
  'angers',
  'montpellier',
  'nantes',
  'lemans',
  'rennes',
  'cholet',
  'saumur',
  'laroche',
  'paris',
  'aleop',
];

function toFeedId(cityId: CityId): string {
  return CITY_FEED_ID_ALIASES[cityId] || cityId;
}

export const CITY_NETWORKS: CityNetwork[] = LIVE_PROVIDER_ORDER.map((cid) => {
  const feed = FEEDS_LIST.find((f) => f.id === toFeedId(cid));
  const isRegional = cid === 'aleop';
  return {
    id: cid,
    name: feed?.cityName || cid,
    networkName: feed?.networkName || '',
    region: isRegional ? 'Pays de la Loire (44, 49, 53, 72, 85)' : (feed?.displayRegion || 'France'),
    country: feed?.country || 'FR',
    center: feed?.center || [-0.5526, 47.4716],
    ...(isRegional ? { defaultZoom: 8.2 } : {}),
    modes: (feed?.modes || ['Bus']) as TransitMode[],
    realtimeLabel: feed?.hasRealtime ? 'Temps réel' : 'Théorique',
    statusLabel: feed?.statusLabel || 'Horaires statiques',
    enabled: feed?.enabled ?? true,
    hasRealtime: feed?.hasRealtime ?? false,
    auth: feed?.auth || 'none',
    requestorRef: feed?.requestorRef ?? null,
    notes: feed?.notes || '',
    connected: true,
    status: 'live',
    group: isRegional ? 'regional' : 'urban',
  };
});

export const DEV_NETWORKS: PlannedNetwork[] = FEEDS_LIST.filter((f) => !f.hasLocalProvider).map((f) => {
  const officialSources = [
    f.gtfsStaticUrl,
    f.gtfsRtVehiclesUrl,
    f.gtfsRtTripsUrl,
    f.gtfsRtAlertsUrl,
    f.siriUrl,
  ].filter((u): u is string => Boolean(u));
  return {
    id: f.id,
    name: f.cityName,
    networkName: f.networkName,
    region: f.displayRegion,
    country: f.country,
    tier: f.tier,
    enabled: f.enabled,
    hasRealtime: f.hasRealtime,
    auth: f.auth,
    requestorRef: f.requestorRef,
    statusLabel: f.statusLabel,
    notes: f.notes,
    center: f.center,
    modes: f.modes as TransitMode[],
    status: 'dev',
    group: 'urban',
    officialSources,
    sourcePage: f.sourcePage,
  };
});

export const TOTAL_CATALOG_COUNT = CITY_NETWORKS.length + DEV_NETWORKS.length;

export function getCityNetworkById(id?: string | null): CityNetwork {
  return CITY_NETWORKS.find((c) => c.id === id) || CITY_NETWORKS[0];
}

function loadPinnedIds(): string[] {
  try {
    const raw = localStorage.getItem(PINNED_NETWORKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

const MODE_STYLE: Record<TransitMode, string> = {
  Tram: 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
  Bus: 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
  Métro: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
  Car: 'bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300',
};

function statusBadgeStyle(label: CityFeedStatusLabel): string {
  if (label === 'Temps réel') {
    return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300';
  }
  if (label === 'Clé API requise') {
    return 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300';
  }
  return 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300';
}

interface SelecteurVilleProps {
  open: boolean;
  selectedCityId: CityId;
  onSelectCity: (city: CityNetwork) => void;
  onClose: () => void;
}

export const SelecteurVille: React.FC<SelecteurVilleProps> = ({
  open,
  selectedCityId,
  onSelectCity,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [showAllCatalog, setShowAllCatalog] = useState(false);
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => loadPinnedIds());
  const [selectedDev, setSelectedDev] = useState<PlannedNetwork | null>(null);

  const togglePin = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setPinnedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem(PINNED_NETWORKS_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const isSearching = query.trim().length > 0;

  const { urbanNetworks, regionalNetworks, devNetworks } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchQ = (item: { id: string; name: string; networkName: string; region: string; country: string }) =>
      !q ||
      item.id.toLowerCase().includes(q) ||
      item.name.toLowerCase().includes(q) ||
      item.networkName.toLowerCase().includes(q) ||
      item.region.toLowerCase().includes(q) ||
      item.country.toLowerCase().includes(q);

    const sortLive = (a: CityNetwork, b: CityNetwork) => {
      if (a.id === 'angers') return -1;
      if (b.id === 'angers') return 1;
      const aPin = pinnedIds.includes(a.id) ? 0 : 1;
      const bPin = pinnedIds.includes(b.id) ? 0 : 1;
      if (aPin !== bPin) return aPin - bPin;
      return 0;
    };

    // By default (empty query & collapsed catalog), show only active city + pinned favorites (never dump all 42 at once)
    const liveBase = isSearching || showAllCatalog
      ? CITY_NETWORKS.filter(matchQ)
      : CITY_NETWORKS.filter((c) => c.id === selectedCityId || c.id === 'angers' || pinnedIds.includes(c.id));

    const devBase = isSearching || showAllCatalog
      ? DEV_NETWORKS.filter(matchQ)
      : DEV_NETWORKS.filter((d) => pinnedIds.includes(d.id) || pinnedIds.includes(CITY_FEED_ID_ALIASES[d.id] || ''));

    const devSorted = [...devBase].sort((a, b) => {
      const aPin = pinnedIds.includes(a.id) ? 0 : 1;
      const bPin = pinnedIds.includes(b.id) ? 0 : 1;
      if (aPin !== bPin) return aPin - bPin;
      return a.name.localeCompare(b.name, 'fr');
    });

    return {
      urbanNetworks: liveBase.filter((c) => c.group === 'urban').sort(sortLive),
      regionalNetworks: liveBase.filter((c) => c.group === 'regional'),
      devNetworks: devSorted,
    };
  }, [query, isSearching, showAllCatalog, pinnedIds, selectedCityId]);

  if (!open) return null;

  const renderLiveRow = (city: CityNetwork, isRegional: boolean) => {
    const isSelected = city.id === selectedCityId;
    const isPinned = pinnedIds.includes(city.id);
    return (
      <div
        key={city.id}
        role="button"
        tabIndex={0}
        onClick={() => {
          onSelectCity(city);
          onClose();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectCity(city);
            onClose();
          }
        }}
        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            {isRegional ? (
              <Bus className={`w-4 h-4 shrink-0 ${isSelected ? 'text-violet-600' : 'text-violet-500'}`} />
            ) : (
              <MapPin className={`w-4 h-4 shrink-0 ${isSelected ? 'text-cyan-500' : 'text-slate-400'}`} />
            )}
            <span className="font-bold text-sm text-slate-900 dark:text-white break-words">
              {city.name}
            </span>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 break-words">
              {city.networkName} · {city.region}
            </span>
            {city.id === 'angers' && (
              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-cyan-500/15 text-cyan-700 dark:text-cyan-300">
                Référence
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 mt-1.5 pl-6">
            {city.modes.map((mode) => (
              <span
                key={mode}
                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${MODE_STYLE[mode]}`}
              >
                {mode}
              </span>
            ))}
            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${statusBadgeStyle(city.statusLabel)}`}>
              {city.statusLabel === 'Temps réel' ? (
                <Radio className="w-3 h-3" />
              ) : city.statusLabel === 'Clé API requise' ? (
                <KeyRound className="w-3 h-3" />
              ) : (
                <Clock className="w-3 h-3" />
              )}
              {city.statusLabel}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={(e) => togglePin(city.id, e)}
            aria-label={isPinned ? `Retirer ${city.name} des favoris` : `Épingler ${city.name}`}
            className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            <Star
              className={`w-4 h-4 ${
                isPinned ? 'fill-amber-400 text-amber-400' : 'text-slate-400'
              }`}
            />
          </button>
          {isSelected && (
            <Check className={`w-4 h-4 shrink-0 ${isRegional ? 'text-violet-600' : 'text-cyan-500'}`} />
          )}
        </div>
      </div>
    );
  };

  const renderDevRow = (net: PlannedNetwork) => {
    const isPinned = pinnedIds.includes(net.id);
    return (
      <div
        key={net.id}
        role="button"
        tabIndex={0}
        onClick={() => setSelectedDev(net)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setSelectedDev(net);
          }
        }}
        className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-white dark:hover:bg-white/[0.05] transition-colors cursor-pointer"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Wrench className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="font-semibold text-sm text-slate-800 dark:text-slate-200">
              {net.name}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {net.networkName} · {net.region}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 mt-1 pl-5">
            {net.modes.map((mode) => (
              <span
                key={mode}
                className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-200/70 dark:bg-white/10 text-slate-600 dark:text-slate-300"
              >
                {mode}
              </span>
            ))}
            <span className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold ${statusBadgeStyle(net.statusLabel)}`}>
              {net.statusLabel}
            </span>
            <span className="px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/20">
              En cours de développement
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={(e) => togglePin(net.id, e)}
          aria-label={isPinned ? `Ne plus suivre ${net.name}` : `Suivre ${net.name}`}
          className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
        >
          <Star
            className={`w-4 h-4 ${
              isPinned ? 'fill-amber-400 text-amber-400' : 'text-slate-400'
            }`}
          />
        </button>
      </div>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Sélecteur de réseau"
      className="fixed inset-0 z-[1100] bg-white dark:bg-[#090E1A] flex flex-col animate-in fade-in duration-200"
    >
      <div className="max-w-2xl w-full mx-auto px-4 pt-5 pb-3 flex items-center justify-between gap-3 border-b border-slate-100 dark:border-white/10">
        <div className="flex items-center gap-2">
          {selectedDev && (
            <button
              type="button"
              onClick={() => setSelectedDev(null)}
              aria-label="Retour à la liste"
              className="w-9 h-9 rounded-full bg-slate-100 dark:bg-white/10 flex items-center justify-center text-slate-600 dark:text-slate-200 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            {selectedDev ? `${selectedDev.name} · ${selectedDev.networkName}` : 'Choisir un réseau'}
          </h2>
        </div>
        <button
          type="button"
          onClick={() => {
            setSelectedDev(null);
            onClose();
          }}
          aria-label="Fermer"
          className="w-10 h-10 rounded-full bg-slate-100 dark:bg-white/10 flex items-center justify-center text-slate-600 dark:text-slate-200 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {selectedDev ? (
        <div className="flex-1 overflow-y-auto px-4 py-8 max-w-lg w-full mx-auto flex flex-col items-center text-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-500">
            <Wrench className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold ${statusBadgeStyle(selectedDev.statusLabel)}`}>
                {selectedDev.statusLabel}
              </span>
              <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25">
                En cours de développement
              </span>
            </div>
            <h3 className="text-xl font-extrabold text-slate-900 dark:text-white pt-1">
              {selectedDev.name} — {selectedDev.networkName}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {selectedDev.region} ({selectedDev.country}) · Auth : {selectedDev.auth}
              {selectedDev.requestorRef ? ` (${selectedDev.requestorRef})` : ''}
            </p>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-md">
            L’intégration complète sur le standard canonique d’<strong>Angers / Irigo</strong> est en cours de développement. Aucune donnée simulée n’est chargée.
          </p>
          {selectedDev.notes && (
            <div className="w-full max-w-md rounded-2xl bg-sky-500/10 border border-sky-500/20 p-3 text-left text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
              {selectedDev.notes}
            </div>
          )}
          {selectedDev.officialSources && selectedDev.officialSources.length > 0 && (
            <div className="w-full max-w-md rounded-2xl bg-slate-100/80 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 p-3 text-left space-y-1.5">
              <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Sources officielles référencées
              </p>
              <ul className="space-y-1">
                {selectedDev.officialSources.map((url) => (
                  <li key={url} className="text-[11px] font-mono text-slate-600 dark:text-slate-300 break-all">
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-cyan-600 dark:hover:text-cyan-400 underline decoration-slate-300 dark:decoration-white/20"
                    >
                      {url}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-col sm:flex-row items-center gap-2.5 pt-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => togglePin(selectedDev.id)}
              className={`w-full sm:w-auto px-5 py-2.5 rounded-2xl text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                pinnedIds.includes(selectedDev.id)
                  ? 'bg-amber-500 text-slate-950 shadow-lg'
                  : 'bg-gradient-to-r from-[#0EA5E9] to-[#22D3EE] text-slate-950 shadow-lg'
              }`}
            >
              {pinnedIds.includes(selectedDev.id) ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>Réseau suivi / épinglé</span>
                </>
              ) : (
                <>
                  <Bell className="w-4 h-4" />
                  <span>Épingler / suivre ce réseau</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setSelectedDev(null)}
              className="w-full sm:w-auto px-5 py-2.5 rounded-2xl text-xs font-bold bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-white/15 transition-colors cursor-pointer"
            >
              Retour aux réseaux
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="max-w-2xl w-full mx-auto px-4 py-3 space-y-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Rechercher par ville, id, réseau ou pays (ex: Angers, bordeaux, FR)..."
                className="w-full pl-10 pr-9 py-2.5 text-sm rounded-2xl bg-slate-100 dark:bg-white/[0.06] text-slate-900 dark:text-white placeholder-slate-400 border-0 focus:ring-2 focus:ring-cyan-500"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {!isSearching && (
              <div className="flex items-center justify-between gap-2 px-1">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {showAllCatalog
                    ? `Catalogue complet (${TOTAL_CATALOG_COUNT} réseaux)`
                    : 'Ville active et favoris épinglés'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowAllCatalog((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
                >
                  {showAllCatalog ? (
                    <>
                      <ChevronUp className="w-3.5 h-3.5" />
                      <span>Réduire</span>
                    </>
                  ) : (
                    <>
                      <ChevronDown className="w-3.5 h-3.5" />
                      <span>Voir les {TOTAL_CATALOG_COUNT} réseaux</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto px-4 pb-8 max-w-2xl w-full mx-auto space-y-5">
            {urbanNetworks.length > 0 && (
              <section className="space-y-2">
                <div className="px-1 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <Compass className="w-3.5 h-3.5 text-cyan-500" />
                  <span>Réseaux urbains actifs ({urbanNetworks.length})</span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-white/10 rounded-2xl bg-slate-50/80 dark:bg-white/[0.04] border border-slate-200/70 dark:border-white/10 overflow-hidden">
                  {urbanNetworks.map((city) => renderLiveRow(city, false))}
                </div>
              </section>
            )}

            {regionalNetworks.length > 0 && (
              <section className="space-y-2">
                <div className="px-1 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-violet-700 dark:text-violet-300">
                  <Bus className="w-3.5 h-3.5" />
                  <span>Cars régionaux · Aléop</span>
                </div>
                <div className="divide-y divide-violet-200/60 dark:divide-violet-500/20 rounded-2xl bg-violet-50/60 dark:bg-violet-950/20 border border-violet-200/80 dark:border-violet-500/30 overflow-hidden">
                  {regionalNetworks.map((city) => renderLiveRow(city, true))}
                </div>
              </section>
            )}

            {devNetworks.length > 0 && (
              <section className="space-y-2">
                <div className="px-1 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                  <Wrench className="w-3.5 h-3.5" />
                  <span>Catalogue en développement ({devNetworks.length})</span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-white/10 rounded-2xl bg-slate-50/60 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/10 overflow-hidden">
                  {devNetworks.map((net) => renderDevRow(net))}
                </div>
              </section>
            )}

            {urbanNetworks.length === 0 && regionalNetworks.length === 0 && devNetworks.length === 0 && (
              <p className="text-center text-sm text-slate-400 py-8">Aucun réseau trouvé.</p>
            )}
          </div>
        </>
      )}
    </div>
  );
};

