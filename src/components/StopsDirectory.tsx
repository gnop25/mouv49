import React, { useState, useMemo } from 'react';
import {
  Search,
  MapPin,
  Accessibility,
  ArrowRight,
  Clock,
  Compass,
  X,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import { StopItem, RouteItem } from '../types';

interface StopsDirectoryProps {
  stops: StopItem[];
  routes: RouteItem[];
  onSelectStopOnMap: (stop: StopItem) => void;
  onOpenLiveDepartures: (stop: StopItem) => void;
  darkMode: boolean;
}

export const StopsDirectory: React.FC<StopsDirectoryProps> = ({
  stops,
  routes,
  onSelectStopOnMap,
  onOpenLiveDepartures,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRouteFilter, setSelectedRouteFilter] = useState<string>('all');
  const [onlyAccessible, setOnlyAccessible] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 24;

  // Filter stops
  const filteredStops = useMemo(() => {
    return stops.filter(stop => {
      if (onlyAccessible && stop.wheelchair !== 1) {
        return false;
      }
      if (selectedRouteFilter !== 'all') {
        if (!stop.routes.some(r => r.id === selectedRouteFilter || r.shortName === selectedRouteFilter)) {
          return false;
        }
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchName = stop.name.toLowerCase().includes(q);
        const matchCode = stop.code.includes(q);
        return matchName || matchCode;
      }
      return true;
    });
  }, [stops, onlyAccessible, selectedRouteFilter, searchQuery]);

  // Pagination
  const totalPages = Math.ceil(filteredStops.length / itemsPerPage);
  const paginatedStops = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredStops.slice(start, start + itemsPerPage);
  }, [filteredStops, currentPage]);

  const handlePageChange = (page: number) => {
    setCurrentPage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 overflow-x-hidden box-border">
      
      {/* Header and Search Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            Annuaire de tous les Arrêts ({stops.length})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Tous les points d’arrêt d’Angers et communes d’Angers Loire Métropole avec correspondances en temps réel.
          </p>
        </div>

        {/* Search input with rounded-full pill styling */}
        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Rechercher par nom d'arrêt ou code..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            className="w-full pl-9 pr-8 py-2.5 text-xs bg-white/90 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/[0.08] rounded-full focus:ring-2 focus:ring-teal-500 text-slate-900 dark:text-white placeholder-slate-400 shadow-xs backdrop-blur-md"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Filter Bar: Select Line & PMR toggle */}
      <div className="flex flex-wrap items-center gap-3 p-4 bg-white/90 dark:bg-white/[0.03] rounded-[22px] border border-slate-200/80 dark:border-white/[0.08] backdrop-blur-xl mb-6 shadow-xs">
        
        {/* Line selector */}
        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-500 dark:text-slate-400 font-medium whitespace-nowrap">Filtrer par ligne:</span>
          <select
            value={selectedRouteFilter}
            onChange={(e) => {
              setSelectedRouteFilter(e.target.value);
              setCurrentPage(1);
            }}
            className="px-3.5 py-1.5 bg-slate-100 dark:bg-white/[0.06] border border-slate-200/60 dark:border-white/[0.08] rounded-full text-xs font-semibold text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-500 cursor-pointer"
          >
            <option value="all">Toutes les lignes ({routes.length})</option>
            <optgroup label="🚊 Tramways (A, B, C)">
              {routes.filter(r => r.category === 'tram').map(r => (
                <option key={r.id} value={r.id}>
                  Ligne {r.shortName} - {r.longName}
                </option>
              ))}
            </optgroup>
            <optgroup label="🚌 Lignes Majeures (1-4)">
              {routes.filter(r => r.category === 'majeure').map(r => (
                <option key={r.id} value={r.id}>
                  Ligne {r.shortName} - {r.longName}
                </option>
              ))}
            </optgroup>
            <optgroup label="🔄 Ligne Circulaire (5)">
              {routes.filter(r => r.category === 'circulaire').map(r => (
                <option key={r.id} value={r.id}>
                  Ligne {r.shortName} - {r.longName}
                </option>
              ))}
            </optgroup>
            <optgroup label="📍 Lignes de Proximité (6-12)">
              {routes.filter(r => r.category === 'proximite').map(r => (
                <option key={r.id} value={r.id}>
                  Ligne {r.shortName} - {r.longName}
                </option>
              ))}
            </optgroup>
            <optgroup label="⚡ Lignes Express (E20-E25)">
              {routes.filter(r => r.category === 'express').map(r => (
                <option key={r.id} value={r.id}>
                  Ligne {r.shortName} - {r.longName}
                </option>
              ))}
            </optgroup>
            <optgroup label="🏘️ Lignes Suburbaines (30-42)">
              {routes.filter(r => r.category === 'suburbaine').map(r => (
                <option key={r.id} value={r.id}>
                  Ligne {r.shortName} - {r.longName}
                </option>
              ))}
            </optgroup>
            <optgroup label="🌙 Navettes & Irigo Flex">
              {routes.filter(r => r.category === 'flex_navette').map(r => (
                <option key={r.id} value={r.id}>
                  Ligne {r.shortName} - {r.longName}
                </option>
              ))}
            </optgroup>
            <optgroup label="🏫 Ligne SCO">
              {routes.filter(r => r.category === 'sco').map(r => (
                <option key={r.id} value={r.id}>
                  Ligne {r.shortName} - {r.longName}
                </option>
              ))}
            </optgroup>
            <optgroup label="🎒 Circuits Scolaires (101-356)">
              {routes.filter(r => r.category === 'scolaire').map(r => (
                <option key={r.id} value={r.id}>
                  Ligne {r.shortName} - {r.longName}
                </option>
              ))}
            </optgroup>
          </select>
        </div>

        {/* Accessibility PMR toggle as rounded-full pill */}
        <button
          onClick={() => {
            setOnlyAccessible(!onlyAccessible);
            setCurrentPage(1);
          }}
          className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
            onlyAccessible
              ? 'bg-blue-500/10 dark:bg-blue-500/20 border-blue-500 text-blue-700 dark:text-blue-300 shadow-xs'
              : 'border-slate-200/80 dark:border-white/[0.08] text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.05]'
          }`}
        >
          <Accessibility className="w-3.5 h-3.5" />
          <span>Accessible PMR uniquement</span>
        </button>

        {/* Results count */}
        <div className="ml-auto text-xs text-slate-500 dark:text-slate-400">
          <span>{filteredStops.length} arrêt{filteredStops.length > 1 ? 's' : ''} trouvé{filteredStops.length > 1 ? 's' : ''}</span>
        </div>

      </div>

      {/* Stops Grid with rounded-[22px] cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 mb-6">
        {paginatedStops.map(stop => (
          <div
            key={stop.id}
            className="bg-white/90 dark:bg-white/[0.03] rounded-[22px] border border-slate-200/80 dark:border-white/[0.08] hover:border-teal-500/50 dark:hover:border-teal-500/50 p-4 sm:p-5 shadow-xs hover:shadow-md backdrop-blur-xl transition-all flex flex-col justify-between"
          >
            <div>
              <div className="flex items-start justify-between gap-2 mb-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-[12px] bg-teal-500/10 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0 border border-teal-500/20">
                    <MapPin className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-xs text-slate-900 dark:text-white line-clamp-1">
                      {stop.name}
                    </h3>
                    <div className="flex items-center gap-2 text-[11px] text-slate-400 font-mono">
                      <span>Code: {stop.code || stop.id}</span>
                      {stop.wheelchair === 1 && (
                        <span className="text-blue-500 flex items-center gap-0.5" title="Accessible PMR">
                          <Accessibility className="w-3 h-3" /> PMR
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Badges of all lines stopping here */}
              <div className="my-2.5">
                <span className="text-[10px] text-slate-400 block mb-1">
                  Lignes desservies ({stop.routes.length})
                </span>
                <div className="flex flex-wrap gap-1 max-h-16 overflow-y-auto scrollbar-none">
                  {stop.routes.map(r => (
                    <span
                      key={r.id}
                      className="px-2 py-0.5 rounded-full text-[10px] font-black text-white shadow-xs"
                      style={{ backgroundColor: r.color }}
                    >
                      {r.shortName}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* Actions: Voir sur carte & Prochains passages as refined pills */}
            <div className="flex items-center gap-2 pt-3 border-t border-slate-100 dark:border-white/[0.06]">
              <button
                onClick={() => onOpenLiveDepartures(stop)}
                className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-full transition-colors shadow-xs cursor-pointer"
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Horaires Direct</span>
              </button>

              <button
                onClick={() => onSelectStopOnMap(stop)}
                className="p-2 bg-slate-100 dark:bg-white/[0.05] hover:bg-slate-200 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 rounded-full transition-colors cursor-pointer"
                title="Localiser sur la carte"
              >
                <Compass className="w-4 h-4" />
              </button>
            </div>

          </div>
        ))}
      </div>

      {/* Pagination Controls */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 py-4">
          <button
            onClick={() => handlePageChange(Math.max(1, currentPage - 1))}
            disabled={currentPage === 1}
            className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <span className="text-xs font-semibold text-slate-600 dark:text-slate-400 px-3">
            Page {currentPage} sur {totalPages}
          </span>

          <button
            onClick={() => handlePageChange(Math.min(totalPages, currentPage + 1))}
            disabled={currentPage === totalPages}
            className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

    </div>
  );
};
