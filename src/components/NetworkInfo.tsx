import React from 'react';
import {
  ExternalLink,
  Radio,
  FileCode,
  Map,
  Train,
  Bus,
  CheckCircle2,
  Database,
  Layers,
  ShieldCheck,
  Zap
} from 'lucide-react';
import { NetworkStatus } from '../types';

interface NetworkInfoProps {
  networkStatus: NetworkStatus | null;
  routesCount: number;
  stopsCount: number;
  vehiclesCount: number;
  darkMode: boolean;
}

export const NetworkInfo: React.FC<NetworkInfoProps> = ({
  networkStatus,
  routesCount,
  stopsCount,
  vehiclesCount,
}) => {
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      
      {/* Title */}
      <div>
        <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          Informations Réseau & Données Open Data
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Architecture technique et intégration des flux GTFS statiques et GTFS-RT temps réel du réseau Irigo d'Angers.
        </p>
      </div>

      {/* Network Status Overview Card */}
      <div className="p-6 rounded-3xl bg-gradient-to-br from-teal-900 to-slate-900 text-white shadow-xl relative overflow-hidden">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-xs font-bold uppercase tracking-wider text-teal-300">
                Service Opérationnel en Direct
              </span>
            </div>
            <h3 className="text-2xl font-extrabold tracking-tight">
              Réseau de Transport Irigo · Angers Loire Métropole
            </h3>
            <p className="text-sm text-teal-100/80 mt-1 max-w-xl">
              Flotte connectée par GPS haute fréquence (ara-api EnRoute / RATP Dev Angers). Lignes de tramway A, B, C et réseau de bus urbain & périurbain.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <a
              href="https://www.irigo.fr/cartagene-itinerary"
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-2 px-5 py-2.5 bg-white text-slate-900 hover:bg-teal-50 font-bold text-xs rounded-xl shadow-lg transition-colors whitespace-nowrap"
            >
              <span>Accéder à Cartagène Irigo</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        {/* Live Counters */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-6 pt-6 border-t border-teal-700/50">
          <div>
            <span className="text-[11px] uppercase tracking-wider text-teal-300 block">Lignes classifiées</span>
            <span className="text-2xl font-black font-mono">{routesCount}</span>
          </div>
          <div>
            <span className="text-[11px] uppercase tracking-wider text-teal-300 block">Arrêts répertoriés</span>
            <span className="text-2xl font-black font-mono">{stopsCount}</span>
          </div>
          <div>
            <span className="text-[11px] uppercase tracking-wider text-teal-300 block">Véhicules en direct</span>
            <span className="text-2xl font-black font-mono text-emerald-400">{vehiclesCount}</span>
          </div>
          <div>
            <span className="text-[11px] uppercase tracking-wider text-teal-300 block">Desserte</span>
            <span className="text-2xl font-black font-mono">29 communes</span>
          </div>
        </div>
      </div>

      {/* Classification Scheme Section (Conforme à la demande exacte) */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm">
        <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-4 flex items-center gap-2">
          <Layers className="w-5 h-5 text-teal-600" />
          <span>Classification Officielle du Réseau Irigo</span>
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-lg">🚊</span>
              <h4 className="font-bold text-sm text-slate-900 dark:text-white">Tramway (Lignes A, B, C)</h4>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Réseau ferré structurant 100% accessible reliant Avrillé, le CHU, le centre-ville (Ralliement, Foch), la gare Saint-Laud, la Roseraie, Belle-Beille et Monplaisir.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-lg">🚌</span>
              <h4 className="font-bold text-sm text-slate-900 dark:text-white">Lignes Majeures (Lignes 1 à 4)</h4>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Lignes de bus urbaines structurantes à haute fréquence (passage toutes les 10 min) traversant la métropole d'Angers (Trélazé, Beaucouzé, Mûrs-Érigné, etc.).
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-lg">🔄</span>
              <h4 className="font-bold text-sm text-slate-900 dark:text-white">Ligne Circulaire (Ligne 5)</h4>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Boucle urbaine reliant les quartiers périphériques d'Angers (AquaVita sens A et sens B) sans repasser systématiquement par l'hypercentre.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-lg">📍</span>
              <h4 className="font-bold text-sm text-slate-900 dark:text-white">Lignes de Proximité (Lignes 6 à 12)</h4>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Lignes de desserte locale reliant les quartiers résidentiels et la première couronne (Bouchemaine, Montreuil-Juigné, Les Ponts-de-Cé, Écouflant, Sainte-Gemmes).
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-lg">⚡</span>
              <h4 className="font-bold text-sm text-slate-900 dark:text-white">Lignes Express (E20 à E25)</h4>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Liaisons directes à temps de parcours réduit entre les communes périurbaines et les pôles d'échange (Gares Papin, Hôtel de Ville, Beaucouzé L'Atoll).
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-lg">🏘️</span>
              <h4 className="font-bold text-sm text-slate-900 dark:text-white">Lignes Suburbaines (30 à 42)</h4>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Dessertes de liaison entre toutes les communes d'Angers Loire Métropole (Briollay, Feneu, Béhuard, Soucelles, Saint-Mathurin) et le cœur d'agglomération.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-lg">🌙</span>
              <h4 className="font-bold text-sm text-slate-900 dark:text-white">Navettes & Irigo Flex (N1, N2, NavM)</h4>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Services nocturnes pour les retours de soirée, navette de marché hebdomadaire et services à la demande Irigo Flex pour les zones peu denses.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-lg">🏫</span>
              <h4 className="font-bold text-sm text-slate-900 dark:text-white">Ligne SCO</h4>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Liaison spécifique reliant les secteurs clés et les établissements d'enseignement de la métropole.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-lg">🎒</span>
              <h4 className="font-bold text-sm text-slate-900 dark:text-white">Circuits Scolaires (101 à 356)</h4>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Plus de 60 circuits directs dédiés aux collégiens et lycéens (Jeanne d'Arc, Venaiserie, Mounier, Chevrollier, Debussy, Jean Zay, St-Aubin La Salle).
            </p>
          </div>

        </div>
      </div>

      {/* Endpoints Documentation */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Database className="w-5 h-5 text-teal-600" />
          <span>Flux de Données & APIs Utilisées</span>
        </h3>

        <div className="space-y-3 text-xs">
          
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-900 dark:text-white">GTFS-RT Vehicle Positions</span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  HTTP 200 Protobuf
                </span>
              </div>
              <p className="font-mono text-slate-500 mt-0.5 break-all">
                https://ara-api.enroute.mobi/irigo/gtfs/vehicle-positions
              </p>
            </div>
            <span className="text-slate-400 whitespace-nowrap">Positions GPS exactes, vitesse, cap</span>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-900 dark:text-white">GTFS-RT Trip Updates</span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  HTTP 200 Protobuf
                </span>
              </div>
              <p className="font-mono text-slate-500 mt-0.5 break-all">
                https://ara-api.enroute.mobi/irigo/gtfs/trip-updates
              </p>
            </div>
            <span className="text-slate-400 whitespace-nowrap">Temps de passage & retards</span>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-900 dark:text-white">Irigo Cartagène Itinéraire</span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                  Web & Calculateur
                </span>
              </div>
              <p className="font-mono text-slate-500 mt-0.5 break-all">
                https://www.irigo.fr/cartagene-itinerary
              </p>
            </div>
            <span className="text-slate-400 whitespace-nowrap">Portail officiel d'itinéraires</span>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-900 dark:text-white">Archive GTFS Statique Irigo</span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300">
                  GTFS Zip / TXT
                </span>
              </div>
              <p className="font-mono text-slate-500 mt-0.5 break-all">
                public/assets/aistudio/gtfs_f8f7be4e.zip (stops, routes, shapes, calendar)
              </p>
            </div>
            <span className="text-slate-400 whitespace-nowrap">104 lignes, 1 770 arrêts</span>
          </div>

        </div>
      </div>

    </div>
  );
};
