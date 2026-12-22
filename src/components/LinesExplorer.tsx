import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Search,
  ArrowRight,
  X,
  Radio,
  Compass,
  Monitor,
  FileDown,
  ExternalLink,
  Loader2,
  Map as MapIcon,
  Bus,
  Accessibility,
  ChevronRight,
} from 'lucide-react';
import { CityId, NetworkAlert, RouteItem, StopItem, RealtimeVehicle, RouteCategory } from '../types';
import { BadgeAffluence } from './BadgeAffluence';
import { LineBadge } from './LineBadge';
import {
  compareLines,
  getLineSortGroup,
  LINE_SORT_GROUP_LABELS,
  LineSortGroup,
  resolveAngersCategory,
} from '../utils/cityCategories';
import { splitStopCommuneAndName } from '../utils/formatStopLabel';

function highlightMatch(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-cyan-400/30 dark:bg-cyan-400/25 text-inherit rounded-[2px] px-0.5">
        {text.slice(idx, idx + q.length)}
      </mark>
      {text.slice(idx + q.length)}
    </>
  );
}

const NETWORK_PLAN_PORTALS: Record<CityId, { label: string; city: string; portalUrl: string }> = {
  angers: {
    label: 'Irigo',
    city: 'Angers',
    portalUrl: 'https://www.irigo.fr/plans-et-horaires/plans-du-reseau',
  },
  saumur: {
    label: 'Ogalo',
    city: 'Saumur',
    portalUrl: 'https://ogalo-saumurvaldeloire.fr/ogalo-bus/plan/',
  },
  cholet: {
    label: 'Choletbus',
    city: 'Cholet',
    portalUrl: 'https://www.choletbus.fr/se-deplacer/plans/',
  },
  paris: {
    label: 'IDFM / RATP',
    city: 'Paris · Île-de-France',
    portalUrl: 'https://www.iledefrance-mobilites.fr/plans',
  },
  nantes: {
    label: 'Naolib',
    city: 'Nantes',
    portalUrl: 'https://naolib.fr/fr/transports-en-commun/tram-bus-navibus',
  },
  lemans: {
    label: 'SETRAM',
    city: 'Le Mans',
    portalUrl: 'https://www.setram.fr/se-deplacer/plans/',
  },
  rennes: {
    label: 'STAR',
    city: 'Rennes',
    portalUrl: 'https://www.star.fr/se-deplacer/plans-du-reseau',
  },
  laroche: {
    label: 'Impulsyon',
    city: 'La Roche-sur-Yon',
    portalUrl: 'https://www.impulsyon.fr/se-deplacer/plans-du-reseau',
  },
  montpellier: {
    label: 'TaM',
    city: 'Montpellier',
    portalUrl: 'https://www.tam-voyages.com/',
  },
  aleop: {
    label: 'Aléop',
    city: 'Pays de la Loire',
    portalUrl: 'https://aleop.paysdelaloire.fr/se-deplacer/plans-des-lignes',
  },
};

const ANGERS_CATEGORIES: { id: RouteCategory; label: string }[] = [
  { id: 'all', label: 'Toutes' },
  { id: 'tram', label: 'Tramway' },
  { id: 'majeure', label: 'Majeures' },
  { id: 'circulaire', label: 'Circulaire' },
  { id: 'proximite', label: 'Proximité' },
  { id: 'express', label: 'Express' },
  { id: 'suburbaine', label: 'Suburbaines' },
  { id: 'flex_navette', label: 'Navettes' },
  { id: 'sco', label: 'SCO' },
  { id: 'scolaire', label: 'Scolaires' },
];

interface LinesExplorerProps {
  cityId?: CityId;
  networkName?: string;
  routes: RouteItem[];
  stops: StopItem[];
  vehicles: RealtimeVehicle[];
  alerts?: NetworkAlert[];
  selectedLineIds?: string[];
  onToggleLineOnMap?: (routeId: string) => void;
  onSelectRouteOnMap: (routeId: string) => void;
  onSelectStopOnMap: (stop: StopItem) => void;
  onOpenScreenTab?: (routeId: string) => void;
  darkMode: boolean;
}

export const LinesExplorer: React.FC<LinesExplorerProps> = ({
  cityId = 'angers',
  networkName,
  routes,
  stops,
  vehicles,
  alerts = [],
  selectedLineIds = [],
  onToggleLineOnMap,
  onSelectRouteOnMap,
  onSelectStopOnMap,
  onOpenScreenTab,
}) => {
  const isAngers = cityId === 'angers';
  const [selectedCategory, setSelectedCategory] = useState<RouteCategory>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [onlyInService, setOnlyInService] = useState<boolean>(false);
  const [inspectingRoute, setInspectingRoute] = useState<RouteItem | null>(null);
  const [expandedLineId, setExpandedLineId] = useState<string | null>(null);
  const [activeDirectionId, setActiveDirectionId] = useState<number>(0);
  const [diagramMode, setDiagramMode] = useState<'schematic' | 'list'>('schematic');
  const [downloadingPdf, setDownloadingPdf] = useState<boolean>(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setSelectedCategory('all');
    setSearchQuery('');
    setOnlyInService(false);
    setInspectingRoute(null);
  }, [cityId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const planMeta = NETWORK_PLAN_PORTALS[cityId] || NETWORK_PLAN_PORTALS.angers;

  const handleDownloadPdf = async () => {
    if (downloadingPdf) return;
    setDownloadingPdf(true);
    setPdfError(null);
    try {
      const res = await fetch(`/api/gtfs/network-map-pdf?city=${encodeURIComponent(cityId)}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Plan PDF indisponible');
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `plan-reseau-${cityId}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
    } catch (e: any) {
      setPdfError(e?.message || 'Erreur lors du téléchargement du plan PDF.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const vehiclesByRoute = useMemo(() => {
    const map = new Map<string, RealtimeVehicle[]>();
    for (const v of vehicles) {
      const list = map.get(v.routeId) || [];
      list.push(v);
      map.set(v.routeId, list);
    }
    return map;
  }, [vehicles]);

  const stopsById = useMemo(() => {
    const map = new Map<string, StopItem>();
    for (const s of stops) {
      map.set(s.id, s);
    }
    return map;
  }, [stops]);

  const angersCategoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: routes.length };
    for (const r of routes) {
      const cat = resolveAngersCategory(r);
      counts[cat] = (counts[cat] || 0) + 1;
    }
    return counts;
  }, [routes]);

  const effectiveCategory = isAngers ? selectedCategory : 'all';
  const filteredRoutes = useMemo(() => {
    const base = routes.filter((r) => {
      if (effectiveCategory !== 'all' && resolveAngersCategory(r) !== effectiveCategory) {
        return false;
      }
      if (onlyInService && (vehiclesByRoute.get(r.id)?.length || 0) === 0) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        return r.shortName.toLowerCase().includes(q) || r.longName.toLowerCase().includes(q);
      }
      return true;
    });

    return [...base].sort(compareLines);
  }, [routes, effectiveCategory, onlyInService, vehiclesByRoute, searchQuery]);

  const groupedRoutes = useMemo(() => {
    const groups: { group: LineSortGroup; label: string; items: RouteItem[] }[] = [];
    for (const r of filteredRoutes) {
      const g = getLineSortGroup(r);
      const last = groups[groups.length - 1];
      if (last && last.group === g) {
        last.items.push(r);
      } else {
        groups.push({ group: g, label: LINE_SORT_GROUP_LABELS[g], items: [r] });
      }
    }
    return groups;
  }, [filteredRoutes]);

  const disruptedRouteIds = useMemo(() => {
    const set = new Set<string>();
    for (const a of alerts) {
      if (Array.isArray(a.routes)) {
        for (const r of a.routes) {
          if (r.id) set.add(r.id);
          if (r.shortName) set.add(r.shortName.toUpperCase());
        }
      }
    }
    return set;
  }, [alerts]);

  // All routes grouped (used to dim non-matching pills smoothly during search while keeping Bento grid structure)
  const searchLower = searchQuery.toLowerCase().trim();
  const baseGroupedRoutes = useMemo(() => {
    const base = routes.filter((r) => {
      if (effectiveCategory !== 'all' && resolveAngersCategory(r) !== effectiveCategory) {
        return false;
      }
      if (onlyInService && (vehiclesByRoute.get(r.id)?.length || 0) === 0) {
        return false;
      }
      return true;
    });
    const sorted = [...base].sort(compareLines);
    const groups: { group: LineSortGroup; label: string; items: RouteItem[] }[] = [];
    for (const r of sorted) {
      const g = getLineSortGroup(r);
      const last = groups[groups.length - 1];
      if (last && last.group === g) {
        last.items.push(r);
      } else {
        groups.push({ group: g, label: LINE_SORT_GROUP_LABELS[g], items: [r] });
      }
    }
    return groups;
  }, [routes, effectiveCategory, onlyInService, vehiclesByRoute]);

  const renderRouteMatchingSearch = (r: RouteItem) => {
    if (!searchLower) return true;
    return (
      r.shortName.toLowerCase().includes(searchLower) ||
      (r.longName || '').toLowerCase().includes(searchLower)
    );
  };

  const inspectedDirectionStops = useMemo(() => {
    if (!inspectingRoute) return [];
    const ids = inspectingRoute.directions?.[activeDirectionId]?.stopIds || [];
    return ids.map((id) => stopsById.get(id)).filter((s): s is StopItem => Boolean(s));
  }, [inspectingRoute, activeDirectionId, stopsById]);

  const communeSpans = useMemo(() => {
    if (inspectedDirectionStops.length === 0) return [];
    if (!inspectedDirectionStops.some((s) => Boolean(s.commune))) return [];

    const resolvedNames = inspectedDirectionStops.map((s) => s.commune || '');
    for (let i = 0; i < resolvedNames.length; i++) {
      if (!resolvedNames[i] && i > 0) resolvedNames[i] = resolvedNames[i - 1];
    }
    for (let i = resolvedNames.length - 1; i >= 0; i--) {
      if (!resolvedNames[i] && i < resolvedNames.length - 1) resolvedNames[i] = resolvedNames[i + 1];
    }

    const spans: { commune: string; count: number; startIndex: number }[] = [];
    for (let i = 0; i < resolvedNames.length; i++) {
      const name = resolvedNames[i];
      if (!name) continue;
      const last = spans[spans.length - 1];
      if (last && last.commune === name) {
        last.count += 1;
      } else {
        spans.push({ commune: name, count: 1, startIndex: i });
      }
    }
    return spans;
  }, [inspectedDirectionStops]);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-28 xl:pb-12 overflow-x-hidden box-border">
      {/* Editorial minimalist header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-50 tracking-tight">
            Lignes · {networkName || 'Irigo'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {filteredRoutes.length} ligne{filteredRoutes.length > 1 ? 's' : ''}
          </p>
        </div>

        <div className="flex items-center gap-2.5 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setOnlyInService((v) => !v)}
            aria-pressed={onlyInService}
            className={`px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors border cursor-pointer shrink-0 ${
              onlyInService
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 border-slate-900 dark:border-white'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-400'
            }`}
          >
            En service
          </button>

          <div className="relative flex-1 sm:w-72">
            <Search
              className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              strokeWidth={1.5}
            />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Filtrer par numéro ou terminus..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-9 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:border-slate-400 dark:focus:border-slate-600 text-slate-900 dark:text-slate-100 placeholder-slate-400"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Effacer le filtre"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            ) : (
              <kbd
                aria-hidden="true"
                className="hidden sm:inline-flex items-center justify-center absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded border border-slate-200 dark:border-slate-700 text-[10px] font-mono text-slate-400 pointer-events-none"
              >
                /
              </kbd>
            )}
          </div>
        </div>
      </div>

      {/* Flat horizontal category underline bar (Angers only, zero emojis/shadows/gradients) */}
      {isAngers && (
        <div
          role="tablist"
          aria-label="Catégories de lignes"
          className="flex items-center gap-5 overflow-x-auto scrollbar-none border-b border-slate-200 dark:border-slate-800 mb-5"
        >
          {ANGERS_CATEGORIES.map((cat) => {
            const count = angersCategoryCounts[cat.id] || 0;
            const active = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setSelectedCategory(cat.id)}
                className={`relative pb-2.5 text-xs whitespace-nowrap transition-colors cursor-pointer shrink-0 flex items-center gap-1.5 ${
                  active
                    ? 'font-semibold text-slate-900 dark:text-white'
                    : 'font-normal text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <span>{cat.label}</span>
                <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                  {count}
                </span>
                {active && (
                  <span className="absolute bottom-0 inset-x-0 h-[1.5px] bg-slate-900 dark:bg-white" />
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Tram & Nuit top block preserved untouched; subsequent categories use sleek dark Bento pill grids + inline drawer */}
      <div className="space-y-5">
        {(searchLower ? baseGroupedRoutes : groupedRoutes).map((section, gIdx) => {
          const isTramSection = section.group === 'tram';
          if (isTramSection) {
            const tramItems = searchLower
              ? section.items.filter(renderRouteMatchingSearch)
              : section.items;
            if (tramItems.length === 0) return null;
            return (
              <section key={section.group}>
                <div className={`flex items-center gap-3 mb-2 ${gIdx > 0 ? 'pt-1' : ''}`}>
                  <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500 tracking-wide shrink-0">
                    {section.label}
                  </span>
                  <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-[#0D1320]">
                  {tramItems.map((route) => (
                    <button
                      key={route.id}
                      type="button"
                      onClick={() => {
                        setInspectingRoute(route);
                        setActiveDirectionId(0);
                        setDiagramMode('schematic');
                      }}
                      className="w-full text-left px-4 py-3 flex items-center gap-3.5 border-b border-slate-100 dark:border-slate-800/70 md:odd:border-r hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors cursor-pointer group"
                    >
                      <LineBadge
                        shortName={route.shortName}
                        color={route.color}
                        textColor={route.textColor}
                        type={route.type}
                        category={route.category}
                        size="md"
                      />
                      <span className="text-[13px] font-medium text-slate-800 dark:text-slate-100 truncate flex-1">
                        {highlightMatch(route.longName || `Ligne ${route.shortName}`, searchQuery)}
                      </span>
                      <ChevronRight
                        className="w-4 h-4 text-slate-300 dark:text-slate-600 group-hover:text-slate-500 dark:group-hover:text-slate-300 shrink-0 transition-colors"
                        strokeWidth={1.5}
                      />
                    </button>
                  ))}
                </div>
              </section>
            );
          }

          // Night lines (N1/N2) stay intact in a classic row if present inside another section
          const nightItems = section.items.filter((r) => /^N\d/i.test((r.shortName || '').trim()));
          const bentoItems = section.items.filter((r) => !/^N\d/i.test((r.shortName || '').trim()));
          const expandedInThisSection = bentoItems.find((r) => r.id === expandedLineId) || null;

          return (
            <section key={section.group} className="space-y-3">
              {nightItems.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-[#0D1320]">
                  {nightItems.map((route) => (
                    <button
                      key={route.id}
                      type="button"
                      onClick={() => {
                        setInspectingRoute(route);
                        setActiveDirectionId(0);
                        setDiagramMode('schematic');
                      }}
                      className={`w-full text-left px-4 py-3 flex items-center gap-3.5 border-b border-slate-100 dark:border-slate-800/70 md:odd:border-r hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors cursor-pointer group ${
                        searchLower && !renderRouteMatchingSearch(route) ? 'opacity-30' : ''
                      }`}
                    >
                      <LineBadge
                        shortName={route.shortName}
                        color={route.color}
                        textColor={route.textColor}
                        type={route.type}
                        category={route.category}
                        size="md"
                      />
                      <span className="text-[13px] font-medium text-slate-800 dark:text-slate-100 truncate flex-1">
                        {highlightMatch(route.longName || `Ligne ${route.shortName}`, searchQuery)}
                      </span>
                      <ChevronRight
                        className="w-4 h-4 text-slate-300 dark:text-slate-600 shrink-0"
                        strokeWidth={1.5}
                      />
                    </button>
                  ))}
                </div>
              )}

              {bentoItems.length > 0 && (
                <div className="bg-white dark:bg-[#11151C] rounded-2xl border border-slate-200 dark:border-white/[0.06] p-4 shadow-sm">
                  <div className="flex items-center justify-between gap-3 mb-3">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {section.label}
                    </span>
                    <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500 tabular-nums">
                      {bentoItems.length} ligne{bentoItems.length > 1 ? 's' : ''}
                    </span>
                  </div>

                  <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2.5">
                    {bentoItems.map((route) => {
                      const matchesSearch = renderRouteMatchingSearch(route);
                      const isOnMap =
                        selectedLineIds.includes(route.id) ||
                        selectedLineIds.includes(route.shortName);
                      const isExpanded = expandedLineId === route.id;
                      const isDisrupted =
                        disruptedRouteIds.has(route.id) ||
                        disruptedRouteIds.has((route.shortName || '').toUpperCase());

                      return (
                        <button
                          key={route.id}
                          type="button"
                          onClick={() =>
                            setExpandedLineId((prev) => (prev === route.id ? null : route.id))
                          }
                          title={`${route.shortName} · ${route.longName || ''}`}
                          className={`relative h-10 px-1.5 rounded-xl font-extrabold text-xs tracking-tight flex items-center justify-center transition-all duration-150 cursor-pointer active:scale-[0.95] ${
                            isOnMap || isExpanded
                              ? 'ring-2 ring-slate-900 dark:ring-white/90 shadow-md scale-[1.03]'
                              : 'hover:brightness-110'
                          } ${searchLower && !matchesSearch ? 'opacity-30' : 'opacity-100'}`}
                          style={{
                            backgroundColor: route.color || '#0EA5E9',
                            color: route.textColor || '#FFFFFF',
                          }}
                        >
                          <span className="truncate">{route.shortName}</span>
                          {isDisrupted && (
                            <span
                              aria-label="Perturbation en cours"
                              className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-400 border-2 border-white dark:border-[#11151C]"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {expandedInThisSection && (() => {
                    const liveCount = vehiclesByRoute.get(expandedInThisSection.id)?.length || 0;
                    const isSelectedOnMap =
                      selectedLineIds.includes(expandedInThisSection.id) ||
                      selectedLineIds.includes(expandedInThisSection.shortName);
                    const hasAlert =
                      disruptedRouteIds.has(expandedInThisSection.id) ||
                      disruptedRouteIds.has((expandedInThisSection.shortName || '').toUpperCase());
                    const terminusDisplay = (expandedInThisSection.longName || `Ligne ${expandedInThisSection.shortName}`).replace(
                      /\s*-\s*/g,
                      ' ↔ '
                    );

                    return (
                      <div className="mouv-siv-swap mt-3.5 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-white/[0.08] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <LineBadge
                            shortName={expandedInThisSection.shortName}
                            color={expandedInThisSection.color}
                            textColor={expandedInThisSection.textColor}
                            type={expandedInThisSection.type}
                            category={expandedInThisSection.category}
                            size="md"
                          />
                          <div className="min-w-0 space-y-1">
                            <p className="text-xs sm:text-[13px] font-bold text-slate-900 dark:text-slate-100 leading-snug">
                              {terminusDisplay}
                            </p>
                            <div className="flex items-center gap-2 flex-wrap text-[11px] tabular-nums">
                              <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    liveCount > 0 ? 'bg-emerald-400' : 'bg-slate-400'
                                  }`}
                                />
                                {liveCount > 0
                                  ? `${liveCount} véhicule${liveCount > 1 ? 's' : ''} en direct`
                                  : 'Aucun véhicule actif'}
                              </span>
                              {hasAlert && (
                                <span className="text-amber-500 font-semibold">
                                  · Perturbation signalée
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              if (onToggleLineOnMap) {
                                onToggleLineOnMap(expandedInThisSection.id);
                              } else {
                                onSelectRouteOnMap(expandedInThisSection.id);
                              }
                            }}
                            className={`px-3 py-1.5 rounded-lg text-[11.5px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                              isSelectedOnMap
                                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/35 hover:bg-rose-500/25'
                                : 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 hover:opacity-90'
                            }`}
                          >
                            <Compass className="w-3.5 h-3.5" strokeWidth={1.75} />
                            <span>
                              {isSelectedOnMap ? 'Retirer de la carte' : 'Afficher sur la carte'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setInspectingRoute(expandedInThisSection);
                              setActiveDirectionId(0);
                              setDiagramMode('schematic');
                            }}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/12 text-[11.5px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer whitespace-nowrap"
                          >
                            Voir les arrêts / horaires
                          </button>

                          <button
                            type="button"
                            onClick={() => setExpandedLineId(null)}
                            aria-label="Fermer les détails de la ligne"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/10 cursor-pointer"
                          >
                            <X className="w-4 h-4" strokeWidth={1.75} />
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}
            </section>
          );
        })}

        {filteredRoutes.length === 0 && (
          <div className="py-12 px-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1320] text-center space-y-3">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Aucune ligne ne correspond à vos filtres actuels sur {networkName || 'Irigo'}.
            </p>
            <p className="text-[11px] text-slate-400">
              Modèle canonique : Angers / Irigo · 6 réseaux en développement (Mulhouse, Laval, Saint-Nazaire, Les Sables-d’Olonne, Brest, Vannes).
            </p>
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('all');
                setSearchQuery('');
                setOnlyInService(false);
              }}
              className="px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-medium cursor-pointer"
            >
              Effacer les filtres
            </button>
          </div>
        )}
      </div>

      {/* Quiet editorial offline PDF plan footer */}
      <div className="mt-8 rounded-xl bg-slate-900 dark:bg-[#0D1320] border border-slate-800 p-5 text-white">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <MapIcon className="w-5 h-5 text-slate-300 mt-0.5 shrink-0" strokeWidth={1.5} />
            <div>
              <h3 className="text-sm font-semibold text-white">
                Plan réseau {planMeta.label} · {planMeta.city} (PDF)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Consultation hors ligne des lignes tramway, métro et bus.
              </p>
              {pdfError && <p className="text-xs text-rose-300 mt-1.5">{pdfError}</p>}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={downloadingPdf}
              className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-white text-slate-950 hover:bg-slate-100 disabled:opacity-60 font-medium text-xs transition-colors cursor-pointer"
            >
              {downloadingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
              ) : (
                <FileDown className="w-3.5 h-3.5" strokeWidth={1.5} />
              )}
              <span>{downloadingPdf ? 'Préparation...' : 'Télécharger le PDF'}</span>
            </button>

            <a
              href={planMeta.portalUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 hover:border-slate-500 text-slate-200 font-medium text-xs transition-colors"
            >
              <span>Site {planMeta.label}</span>
              <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.5} />
            </a>
          </div>
        </div>
      </div>

      {/* Line Detail Modal (Actions, live count, affluence, schematic & stop list moved here) */}
      {inspectingRoute && (
        <div
          className="fixed inset-0 z-[1100] bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
          onClick={() => setInspectingRoute(null)}
        >
          <div
            className="bg-white dark:bg-[#0D1320] rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full min-w-[min(94vw,640px)] max-w-4xl min-h-[min(68vh,500px)] max-h-[88vh] flex flex-col overflow-hidden"
            style={{ ['--line-color' as string]: inspectingRoute.color }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <LineBadge
                  shortName={inspectingRoute.shortName}
                  color={inspectingRoute.color}
                  textColor={inspectingRoute.textColor}
                  type={inspectingRoute.type}
                  category={inspectingRoute.category}
                  size="lg"
                />
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white truncate">
                    {inspectingRoute.longName || `Ligne ${inspectingRoute.shortName}`}
                  </h3>
                  <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                    <span>
                      {inspectingRoute.type === 0
                        ? 'Tramway'
                        : inspectingRoute.type === 1
                          ? 'Métro'
                          : 'Bus'}
                    </span>
                    <span>·</span>
                    <span>
                      {vehiclesByRoute.get(inspectingRoute.id)?.length || 0} en direct
                    </span>
                    <BadgeAffluence seedId={inspectingRoute.id} size="sm" />
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setInspectingRoute(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                aria-label="Fermer"
              >
                <X className="w-5 h-5" strokeWidth={1.5} />
              </button>
            </div>

            {/* Action Bar (Tracé & Carte, Écran SIV, Schéma / Liste switch) */}
            <div className="px-5 py-3 bg-slate-50 dark:bg-slate-900/60 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onSelectRouteOnMap(inspectingRoute.id);
                    setInspectingRoute(null);
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-medium hover:opacity-90 transition-opacity cursor-pointer"
                >
                  <Compass className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>Voir sur la carte</span>
                </button>

                {onOpenScreenTab && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenScreenTab(inspectingRoute.id);
                      setInspectingRoute(null);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium transition-colors cursor-pointer"
                  >
                    <Monitor className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>Écran SIV</span>
                  </button>
                )}
              </div>

              <div className="flex items-center bg-slate-200/70 dark:bg-slate-800 p-0.5 rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => setDiagramMode('schematic')}
                  className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                    diagramMode === 'schematic'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white font-medium'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Schéma
                </button>
                <button
                  type="button"
                  onClick={() => setDiagramMode('list')}
                  className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                    diagramMode === 'list'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white font-medium'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Arrêts
                </button>
              </div>
            </div>

            {/* Sens A / Sens B Switcher */}
            <div className="flex items-center gap-2 px-5 py-2.5 border-b border-slate-100 dark:border-slate-800 text-xs overflow-x-auto scrollbar-none">
              <span className="text-slate-400 shrink-0">Sens</span>
              {[0, 1].map((dirId) => {
                const dirInfo = inspectingRoute.directions?.[dirId];
                if (!dirInfo) return null;
                const isSelected = activeDirectionId === dirId;
                return (
                  <button
                    key={dirId}
                    type="button"
                    onClick={() => setActiveDirectionId(dirId)}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md transition-colors shrink-0 cursor-pointer ${
                      isSelected
                        ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950 font-medium'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="font-semibold">{dirId === 0 ? 'Sens A' : 'Sens B'}</span>
                    <ArrowRight className="w-3 h-3 opacity-70" strokeWidth={1.5} />
                    <span>{dirInfo.headsign || `Terminus ${dirId + 1}`}</span>
                  </button>
                );
              })}
            </div>

            {/* Schematic Diagram or Stop List */}
            <div className="flex-1 overflow-y-auto p-5">
              {diagramMode === 'schematic' ? (
                <div>
                  <div className="flex items-center justify-between mb-3 text-xs text-slate-500 dark:text-slate-400">
                    <span>Schéma thermomètre · {networkName || 'Irigo'}</span>
                    <span className="tabular-nums">{inspectedDirectionStops.length} arrêts</span>
                  </div>

                  <div className="overflow-x-auto pb-6 pt-5 px-4 bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-200 dark:border-slate-800">
                    <div
                      className="inline-flex flex-col min-w-full"
                      style={{ paddingLeft: '12px', paddingRight: '24px' }}
                    >
                      <div className="relative inline-flex items-start min-w-full">
                        <div
                          className="absolute left-12 right-12 h-2 rounded-full"
                          style={{ backgroundColor: 'var(--line-color)', top: '76px' }}
                        />

                        {inspectedDirectionStops.map((stop, idx) => {
                          const activeVehiclesHere = (
                            vehiclesByRoute.get(inspectingRoute.id) || []
                          ).filter((v) => v.currentStopId === stop.id || v.nextStopId === stop.id);
                          const labelParts = splitStopCommuneAndName(stop.name);
                          const displayCommune = (stop.commune || labelParts.communePrefix || '').trim();

                          return (
                            <div
                              key={`${stop.id}-${idx}`}
                              className="relative flex flex-col items-center shrink-0 cursor-pointer group px-1"
                              style={{ width: '116px' }}
                              onClick={() => {
                                onSelectStopOnMap(stop);
                                setInspectingRoute(null);
                              }}
                            >
                              <div className="h-[64px] flex flex-col items-center justify-end mb-2 w-full">
                                {displayCommune && (
                                  <span
                                    title={displayCommune}
                                    className="leading-none truncate max-w-full whitespace-nowrap mb-1"
                                    style={{
                                      color: 'var(--line-color)',
                                      fontSize: 'clamp(0.56rem, 0.7vw, 0.65rem)',
                                      fontWeight: 600,
                                      letterSpacing: '0.04em',
                                      textTransform: 'uppercase',
                                      opacity: 0.92,
                                    }}
                                  >
                                    {displayCommune}
                                  </span>
                                )}
                                <span
                                  lang="fr"
                                  title={stop.name}
                                  className="text-[11px] font-medium text-slate-800 dark:text-slate-100 group-hover:underline text-center leading-[1.2] line-clamp-2 break-words [hyphens:auto] max-w-full inline-flex items-center gap-0.5 justify-center"
                                >
                                  <span>{labelParts.mainName}</span>
                                  {stop.wheelchair === 1 && (
                                    <Accessibility
                                      className="w-3 h-3 text-slate-400 shrink-0"
                                      strokeWidth={1.5}
                                    />
                                  )}
                                </span>
                              </div>

                              <div
                                className="relative z-10 w-5 h-5 rounded-full bg-white dark:bg-slate-900 border-[3px] flex items-center justify-center transition-transform group-hover:scale-125 -mt-[2px]"
                                style={{ borderColor: 'var(--line-color)' }}
                              >
                                <div
                                  className="w-1.5 h-1.5 rounded-full"
                                  style={{ backgroundColor: inspectingRoute.color }}
                                />
                              </div>

                              {activeVehiclesHere.length > 0 && (
                                <div className="mt-1.5 px-1.5 py-0.5 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-mono text-[9px] font-semibold rounded inline-flex items-center gap-1 whitespace-nowrap">
                                  <Bus className="w-2.5 h-2.5" strokeWidth={1.5} />
                                  <span>
                                    {/^\d{1,4}$/.test(activeVehiclesHere[0].vehicleId)
                                      ? `#${activeVehiclesHere[0].vehicleId}`
                                      : 'Direct'}
                                  </span>
                                </div>
                              )}

                              <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1 min-h-[20px]">
                                {stop.routes
                                  .filter((r) => r.shortName !== inspectingRoute.shortName)
                                  .slice(0, 3)
                                  .map((cr) => (
                                    <LineBadge
                                      key={cr.id}
                                      shortName={cr.shortName}
                                      color={cr.color}
                                      textColor="#FFFFFF"
                                      type={cr.type}
                                      size="xs"
                                      showGlyph={false}
                                    />
                                  ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {communeSpans.length > 0 && (
                        <div
                          className="inline-flex items-center mt-4 pt-1 select-none"
                          aria-label="Communes desservies"
                        >
                          {communeSpans.map((span, sIdx) => (
                            <div
                              key={`${span.commune}-${span.startIndex}`}
                              style={{ width: `${span.count * 116}px` }}
                              className="shrink-0 flex items-center gap-1 px-0.5 relative"
                            >
                              {sIdx > 0 && (
                                <span
                                  aria-hidden="true"
                                  className="w-px h-3 bg-slate-300 dark:bg-slate-700 shrink-0 mr-0.5"
                                />
                              )}
                              <span
                                className="text-[10px] leading-none shrink-0 font-bold"
                                style={{ color: inspectingRoute.color }}
                              >
                                ‹
                              </span>
                              <span
                                className="flex-1 h-[1.5px] opacity-75"
                                style={{ backgroundColor: inspectingRoute.color }}
                              />
                              <span
                                className="px-1.5 text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap"
                                style={{ color: 'var(--line-color)' }}
                              >
                                {span.commune}
                              </span>
                              <span
                                className="flex-1 h-[1.5px] opacity-75"
                                style={{ backgroundColor: inspectingRoute.color }}
                              />
                              <span
                                className="text-[10px] leading-none shrink-0 font-bold"
                                style={{ color: inspectingRoute.color }}
                              >
                                ›
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="relative pl-6 space-y-4 before:absolute before:left-2 before:top-2 before:bottom-2 before:w-px before:bg-slate-200 dark:before:bg-slate-800">
                  {inspectedDirectionStops.map((stop, idx) => {
                    const prevCommune =
                      idx > 0 ? inspectedDirectionStops[idx - 1]?.commune : undefined;
                    const showCommuneHeader = Boolean(stop.commune && stop.commune !== prevCommune);
                    const activeVehiclesHere = (
                      vehiclesByRoute.get(inspectingRoute.id) || []
                    ).filter((v) => v.currentStopId === stop.id || v.nextStopId === stop.id);

                    return (
                      <div key={`${stop.id}-${idx}`} className="relative">
                        {showCommuneHeader && (
                          <div className="mb-2 -ml-1">
                            <span
                              className="uppercase whitespace-nowrap"
                              style={{
                                color: 'var(--line-color)',
                                fontSize: 'clamp(0.56rem, 0.7vw, 0.65rem)',
                                fontWeight: 600,
                                letterSpacing: '0.04em',
                                opacity: 0.92,
                              }}
                            >
                              {stop.commune}
                            </span>
                          </div>
                        )}
                        <div className="relative">
                          <div
                            className="absolute -left-6 top-1 w-3.5 h-3.5 rounded-full bg-white dark:bg-[#0D1320] border-2"
                            style={{ borderColor: inspectingRoute.color }}
                          />

                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectStopOnMap(stop);
                                  setInspectingRoute(null);
                                }}
                                className="font-medium text-xs text-slate-900 dark:text-slate-100 hover:underline text-left cursor-pointer"
                              >
                                {stop.name}
                              </button>
                              <div className="flex items-center gap-1 mt-1">
                                {stop.routes
                                  .filter((r) => r.shortName !== inspectingRoute.shortName)
                                  .slice(0, 5)
                                  .map((cr) => (
                                    <LineBadge
                                      key={cr.id}
                                      shortName={cr.shortName}
                                      color={cr.color}
                                      textColor="#FFFFFF"
                                      type={cr.type}
                                      size="xs"
                                      showGlyph={false}
                                    />
                                  ))}
                              </div>
                            </div>

                            {activeVehiclesHere.length > 0 && (
                              <div className="flex items-center gap-1.5 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                                <Radio className="w-3 h-3" strokeWidth={1.5} />
                                <span className="text-[10.5px] font-medium tabular-nums">
                                  {/^\d{1,4}$/.test(activeVehiclesHere[0].vehicleId)
                                    ? `#${activeVehiclesHere[0].vehicleId}`
                                    : 'Direct'}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
