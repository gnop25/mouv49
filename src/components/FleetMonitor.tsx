import React, { useState, useMemo } from 'react';
import {
  Search,
  Train,
  Bus,
  Gauge,
  Clock,
  MapPin,
  Compass,
  ArrowUpRight,
  Radio,
  Filter,
  CheckCircle2,
  AlertTriangle,
  X
} from 'lucide-react';
import { RealtimeVehicle, RouteCategory } from '../types';

interface FleetMonitorProps {
  vehicles: RealtimeVehicle[];
  onSelectVehicleOnMap: (vehicle: RealtimeVehicle) => void;
  onSelectRouteOnMap: (routeId: string) => void;
  darkMode: boolean;
}

export const FleetMonitor: React.FC<FleetMonitorProps> = ({
  vehicles,
  onSelectVehicleOnMap,
  onSelectRouteOnMap,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<RouteCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'on_time' | 'delayed'>('all');
  const [sortBy, setSortBy] = useState<'line' | 'delay' | 'speed'>('line');

  // Summary Metrics
  const tramVehicles = useMemo(() => vehicles.filter(v => v.routeType === 0), [vehicles]);
  const busVehicles = useMemo(() => vehicles.filter(v => v.routeType !== 0), [vehicles]);
  const onTimeCount = useMemo(() => vehicles.filter(v => v.delayStatus === 'on_time').length, [vehicles]);
  const delayedCount = useMemo(() => vehicles.filter(v => v.delayStatus === 'delayed').length, [vehicles]);
  const onTimePercentage = vehicles.length > 0 ? Math.round((onTimeCount / vehicles.length) * 100) : 100;

  // Filtered vehicles
  const filteredVehicles = useMemo(() => {
    return vehicles
      .filter(v => {
        if (selectedCategory !== 'all' && v.category !== selectedCategory) {
          return false;
        }
        if (statusFilter !== 'all' && v.delayStatus !== statusFilter) {
          return false;
        }
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase().trim();
          const matchLine = v.routeShortName.toLowerCase().includes(q);
          const matchDest = v.headsign.toLowerCase().includes(q);
          const matchId = v.vehicleId.toLowerCase().includes(q);
          const matchStop = v.nextStopName.toLowerCase().includes(q) || v.currentStopName.toLowerCase().includes(q);
          return matchLine || matchDest || matchId || matchStop;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'delay') {
          return b.delaySeconds - a.delaySeconds;
        }
        if (sortBy === 'speed') {
          return (b.speed || 0) - (a.speed || 0);
        }
        // By line
        if (a.routeType !== b.routeType) return a.routeType - b.routeType;
        return a.routeShortName.localeCompare(b.routeShortName, undefined, { numeric: true });
      });
  }, [vehicles, selectedCategory, statusFilter, searchQuery, sortBy]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      
      {/* Header and Intro */}
      <div className="mb-6">
        <h2 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
          <span>Supervision Flotte en Temps Réel</span>
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Suivi télématique direct : vitesse, direction, avance/retard et prochain arrêt de chaque rame de tram et bus.
        </p>
      </div>

      {/* KPI Summary Cards Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        
        {/* Total Active Vehicles */}
        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950 flex items-center justify-center text-teal-600 shrink-0">
            <Radio className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <span className="text-[11px] text-slate-500 font-medium block">Véhicules en direct</span>
            <span className="text-xl font-extrabold text-slate-900 dark:text-white font-mono tabular-nums">
              {vehicles.length}
            </span>
          </div>
        </div>

        {/* Trams Online */}
        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-red-50 dark:bg-red-950 flex items-center justify-center text-red-600 shrink-0">
            <Train className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[11px] text-slate-500 font-medium block">Rames Tramway</span>
            <span className="text-xl font-extrabold text-slate-900 dark:text-white font-mono tabular-nums">
              {tramVehicles.length}
            </span>
          </div>
        </div>

        {/* Buses Online */}
        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950 flex items-center justify-center text-indigo-600 shrink-0">
            <Bus className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[11px] text-slate-500 font-medium block">Bus en service</span>
            <span className="text-xl font-extrabold text-slate-900 dark:text-white font-mono tabular-nums">
              {busVehicles.length}
            </span>
          </div>
        </div>

        {/* Punctuality Rate */}
        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950 flex items-center justify-center text-emerald-600 shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[11px] text-slate-500 font-medium block">Ponctualité globale</span>
            <span className="text-xl font-extrabold text-slate-900 dark:text-white font-mono tabular-nums">
              {onTimePercentage}%
            </span>
          </div>
        </div>

      </div>

      {/* Filter and Controls Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 mb-6 shadow-sm">
        
        {/* Search Input */}
        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Filtrer bus #, ligne, destination..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-8 pr-4 py-1.5 text-xs bg-slate-100 dark:bg-slate-800 border-0 rounded-xl focus:ring-2 focus:ring-teal-500 text-slate-900 dark:text-white placeholder-slate-400"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Filters Group */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          
          {/* Category Filter */}
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value as RouteCategory)}
            className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 border-0 rounded-xl font-semibold text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-500"
          >
            <option value="all">Toutes classifications</option>
            <option value="tram">🚊 Tramway (A, B, C)</option>
            <option value="majeure">🚌 Lignes Majeures (1-4)</option>
            <option value="circulaire">🔄 Ligne Circulaire (5)</option>
            <option value="proximite">📍 Lignes de Proximité (6-12)</option>
            <option value="express">⚡ Lignes Express (E20-E25)</option>
            <option value="suburbaine">🏘️ Lignes Suburbaines (30-42)</option>
            <option value="flex_navette">🌙 Navettes & Irigo Flex</option>
            <option value="sco">🏫 Ligne SCO</option>
            <option value="scolaire">🎒 Circuits Scolaires (101-356)</option>
          </select>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 border-0 rounded-xl font-semibold text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-500"
          >
            <option value="all">Tous les statuts</option>
            <option value="on_time">🟢 À l'heure ({onTimeCount})</option>
            <option value="delayed">🔴 En retard ({delayedCount})</option>
          </select>

          {/* Sort By */}
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 border-0 rounded-xl font-semibold text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-500"
          >
            <option value="line">Trier par Ligne</option>
            <option value="delay">Trier par Retard</option>
            <option value="speed">Trier par Vitesse</option>
          </select>

        </div>

        <div className="text-xs text-slate-500 font-mono">
          {filteredVehicles.length} véhicule{filteredVehicles.length > 1 ? 's' : ''}
        </div>

      </div>

      {/* Fleet Table / Grid */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-500 font-semibold uppercase tracking-wider text-[10px]">
                <th className="py-3 px-4">Ligne</th>
                <th className="py-3 px-4">Véhicule</th>
                <th className="py-3 px-4">Destination & Cap</th>
                <th className="py-3 px-4">Prochain Arrêt</th>
                <th className="py-3 px-4">Vitesse</th>
                <th className="py-3 px-4">Ponctualité</th>
                <th className="py-3 px-4 text-right">Carte</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredVehicles.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    Aucun véhicule ne correspond aux filtres sélectionnés.
                  </td>
                </tr>
              ) : (
                filteredVehicles.map(vehicle => {
                  const isTram = vehicle.routeType === 0;

                  return (
                    <tr
                      key={vehicle.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      {/* Line Badge */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        <button
                          onClick={() => onSelectRouteOnMap(vehicle.routeId)}
                          className="flex items-center gap-2 group"
                          title="Filtrer cette ligne sur la carte"
                        >
                          <span
                            className="w-8 h-8 rounded-lg flex items-center justify-center font-black text-xs shadow-xs transition-transform group-hover:scale-105"
                            style={{ backgroundColor: vehicle.routeColor, color: vehicle.routeTextColor }}
                          >
                            {vehicle.routeShortName}
                          </span>
                          <span className="font-semibold text-slate-700 dark:text-slate-300 group-hover:text-teal-600">
                            {isTram ? 'Tram' : 'Bus'}
                          </span>
                        </button>
                      </td>

                      {/* Vehicle ID */}
                      <td className="py-3 px-4 font-mono font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        #{vehicle.vehicleId}
                      </td>

                      {/* Destination & Bearing */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5 font-medium text-slate-900 dark:text-white line-clamp-1">
                          <span>{vehicle.headsign || vehicle.routeLongName}</span>
                          {vehicle.bearing > 0 && (
                            <span className="text-[10px] text-slate-400 font-mono">
                              ({vehicle.bearing}°)
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Next Stop */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1 text-teal-700 dark:text-teal-400 font-medium line-clamp-1">
                          <MapPin className="w-3 h-3 shrink-0" />
                          <span>{vehicle.nextStopName || vehicle.currentStopName || 'En route'}</span>
                        </div>
                      </td>

                      {/* Speed */}
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {vehicle.speed != null ? `${vehicle.speed} km/h` : 'En arrêt'}
                      </td>

                      {/* Punctuality Status */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold text-[11px] ${
                          vehicle.delayStatus === 'delayed'
                            ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800'
                            : vehicle.delayStatus === 'early'
                            ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800'
                            : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
                        }`}>
                          {vehicle.delayStatus === 'delayed' ? (
                            <>
                              <AlertTriangle className="w-3 h-3" />
                              <span>+{vehicle.delayMinutes} min</span>
                            </>
                          ) : vehicle.delayStatus === 'early' ? (
                            <span>{vehicle.delayMinutes} min</span>
                          ) : (
                            <>
                              <CheckCircle2 className="w-3 h-3" />
                              <span>À l'heure</span>
                            </>
                          )}
                        </span>
                      </td>

                      {/* Map Action */}
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          onClick={() => onSelectVehicleOnMap(vehicle)}
                          className="p-1.5 bg-slate-100 hover:bg-teal-50 dark:bg-slate-800 dark:hover:bg-teal-950 text-slate-600 hover:text-teal-600 dark:text-slate-300 dark:hover:text-teal-300 rounded-lg transition-colors"
                          title="Localiser ce véhicule sur la carte"
                        >
                          <Compass className="w-4 h-4" />
                        </button>
                      </td>

                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  );
};
