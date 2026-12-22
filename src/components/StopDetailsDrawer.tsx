import React, { useEffect, useState } from 'react';
import {
  X,
  Clock,
  MapPin,
  Accessibility,
  RefreshCw,
  AlertCircle,
  Radio,
  ArrowRight
} from 'lucide-react';
import { StopItem, StopDeparture } from '../types';
import { AffluenceChart } from './AffluenceChart';

interface StopDetailsDrawerProps {
  stop: StopItem | null;
  onClose: () => void;
  onSelectRouteOnMap: (routeId: string) => void;
}

export const StopDetailsDrawer: React.FC<StopDetailsDrawerProps> = ({
  stop,
  onClose,
  onSelectRouteOnMap,
}) => {
  const [departures, setDepartures] = useState<StopDeparture[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());

  const fetchDepartures = async (stopId: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/gtfs/stop-departures/${encodeURIComponent(stopId)}`);
      if (!res.ok) throw new Error('Erreur lors du chargement des passages');
      const data = await res.json();
      setDepartures(data.departures || []);
      setLastUpdated(new Date());
    } catch (err: any) {
      setError(err.message || 'Impossible de charger les horaires');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (stop) {
      fetchDepartures(stop.id);
      // Auto-refresh every 12 seconds while drawer is open
      const interval = setInterval(() => {
        fetchDepartures(stop.id);
      }, 12000);
      return () => clearInterval(interval);
    } else {
      setDepartures([]);
    }
  }, [stop]);

  if (!stop) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-md flex items-center justify-end">
      <div className="bg-white dark:bg-[#0B0F19] w-full max-w-md h-full shadow-2xl border-l border-slate-200/80 dark:border-white/[0.08] flex flex-col animate-in slide-in-from-right duration-200">
        
        {/* Drawer Header */}
        <div className="p-5 border-b border-slate-100 dark:border-white/[0.08] flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-[18px] bg-teal-500/10 dark:bg-teal-500/20 flex items-center justify-center text-teal-600 dark:text-teal-400 shrink-0 shadow-xs border border-teal-500/20">
              <MapPin className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-slate-900 dark:text-white leading-tight">
                {stop.name}
              </h3>
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                <span>Code {stop.code || stop.id}</span>
                {stop.wheelchair === 1 && (
                  <span className="text-blue-500 flex items-center gap-0.5" title="Arrêt accessible PMR">
                    <Accessibility className="w-3.5 h-3.5" /> PMR
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-white/[0.08] text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Lines serving this stop */}
        <div className="px-5 py-3 bg-slate-50/80 dark:bg-white/[0.02] border-b border-slate-100 dark:border-white/[0.06] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
            <span className="text-[11px] font-semibold text-slate-400 shrink-0">Lignes:</span>
            {stop.routes.map(r => (
              <button
                key={r.id}
                onClick={() => {
                  onSelectRouteOnMap(r.id);
                  onClose();
                }}
                className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold text-white shadow-xs hover:scale-105 transition-transform shrink-0 cursor-pointer"
                style={{ backgroundColor: r.color }}
                title={`Voir la ligne ${r.shortName}`}
              >
                {r.shortName}
              </button>
            ))}
          </div>

          <button
            onClick={() => fetchDepartures(stop.id)}
            disabled={loading}
            className="p-1.5 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
            title="Rafraîchir"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-teal-600' : ''}`} />
          </button>
        </div>

        {/* Live Departures Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          <div className="flex items-center justify-between mb-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>Prochains Passages en Temps Réel</span>
            </h4>
            <span className="text-[11px] text-slate-400 font-mono">
              {lastUpdated.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </span>
          </div>

          {loading && departures.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center text-slate-400 text-xs">
              <RefreshCw className="w-6 h-6 animate-spin text-teal-600 mb-2" />
              <span>Récupération des temps d'attente...</span>
            </div>
          ) : error ? (
            <div className="p-4 rounded-[20px] bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
              <span>{error}</span>
            </div>
          ) : departures.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-xs bg-slate-50 dark:bg-white/[0.02] rounded-[20px] border border-dashed border-slate-200 dark:border-white/[0.08] p-6">
              <Clock className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600 mb-2" />
              <p className="font-semibold text-slate-700 dark:text-slate-300">Aucun passage immédiat détecté</p>
              <p className="text-[11px] text-slate-400 mt-1">
                Les véhicules en circulation n'ont pas encore programmé cet arrêt pour les prochaines minutes.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {departures.map((dep, index) => {
                const isVerySoon = dep.waitMinutes <= 2;
                const timeString = new Date(dep.expectedTime * 1000).toLocaleTimeString('fr-FR', {
                  hour: '2-digit',
                  minute: '2-digit'
                });

                return (
                  <div
                    key={`${dep.tripId}-${index}`}
                    className="p-3.5 rounded-[20px] border border-slate-200/80 dark:border-white/[0.08] bg-white dark:bg-white/[0.03] shadow-xs hover:border-teal-500/40 transition-all flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className="w-10 h-10 rounded-[14px] flex items-center justify-center font-black text-sm shadow-xs shrink-0"
                        style={{ backgroundColor: dep.routeColor, color: dep.routeTextColor }}
                      >
                        {dep.routeShortName}
                      </span>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-xs text-slate-900 dark:text-white line-clamp-1">
                            {dep.headsign || dep.routeLongName}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                          <span>Passage prévu: {timeString}</span>
                          {dep.delayMinutes !== 0 && (
                            <span className={dep.delayMinutes > 0 ? 'text-red-500 font-semibold' : 'text-emerald-500 font-semibold'}>
                              ({dep.delayMinutes > 0 ? `+${dep.delayMinutes} min` : `${dep.delayMinutes} min`})
                            </span>
                          )}
                          {dep.vehicleId && /^\d{1,4}$/.test(dep.vehicleId) && (
                            <span className="text-slate-400 font-mono">
                              (Bus #{dep.vehicleId})
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Wait Minutes Countdown Pill */}
                    <div className="text-right shrink-0">
                      <span className={`inline-block px-2.5 py-1 rounded-xl text-xs font-extrabold ${
                        isVerySoon
                          ? 'bg-emerald-500 text-white animate-pulse shadow-md shadow-emerald-500/20'
                          : 'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800'
                      }`}>
                        {dep.waitMinutes === 0 ? 'À l’approche' : `${dep.waitMinutes} min`}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Hourly crowding forecast chart */}
          <AffluenceChart stop={stop} variant="auto" />
        </div>

        {/* Drawer Footer */}
        <div className="p-4 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-100 dark:border-slate-800 text-center text-xs text-slate-400">
          Données en direct et horaires GTFS alimentés par Mouv49
        </div>

      </div>
    </div>
  );
};
