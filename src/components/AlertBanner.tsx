import React, { useState, useEffect } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  X,
  Info,
  Calendar,
  Layers,
  ChevronDown,
  ChevronUp,
  AlertCircle
} from 'lucide-react';
import { NetworkAlert } from '../types';
import { cleanAlertText } from '../utils/cleanText';

interface AlertBannerProps {
  alerts: NetworkAlert[];
  networkName?: string;
  onSelectRouteId?: (routeId: string) => void;
  isMinimized: boolean;
  setIsMinimized: (val: boolean) => void;
}

export const AlertBanner: React.FC<AlertBannerProps> = ({
  alerts,
  networkName = 'Irigo',
  onSelectRouteId,
  isMinimized,
  setIsMinimized
}) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [showModal, setShowModal] = useState(false);
  const [selectedAlertForDetails, setSelectedAlertForDetails] = useState<NetworkAlert | null>(null);

  // Auto rotate ticker every 8 seconds if not minimized
  useEffect(() => {
    if (alerts.length <= 1 || isMinimized || showModal) return;
    const timer = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % alerts.length);
    }, 8000);
    return () => clearInterval(timer);
  }, [alerts.length, isMinimized, showModal]);

  if (!alerts || alerts.length === 0) {
    return null;
  }

  const currentAlert = alerts[currentIndex] || alerts[0];
  const hasCritical = alerts.some((a) => a.severity === 'critical');

  const handlePrev = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentIndex((prev) => (prev === 0 ? alerts.length - 1 : prev - 1));
  };

  const handleNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentIndex((prev) => (prev + 1) % alerts.length);
  };

  const openDetailsModal = (alertItem?: NetworkAlert) => {
    setSelectedAlertForDetails(alertItem || currentAlert);
    setShowModal(true);
  };

  // If user minimized the banner, render a compact floating pill or strip
  if (isMinimized) {
    return (
      <>
        <div className="w-full bg-amber-500/10 dark:bg-amber-950/30 border-b border-amber-300/40 dark:border-amber-700/40 py-1 px-4 transition-all">
          <div className="max-w-7xl mx-auto flex items-center justify-between text-xs">
            <button
              onClick={() => setIsMinimized(false)}
              className="flex items-center gap-2 text-amber-800 dark:text-amber-200 hover:text-amber-900 dark:hover:text-amber-100 font-semibold group"
            >
              <span className="flex h-2 w-2 relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
              </span>
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>
                {alerts.length} perturbation{alerts.length > 1 ? 's' : ''} signalée{alerts.length > 1 ? 's' : ''} sur le réseau {networkName}
              </span>
              <span className="text-[11px] underline ml-1 text-amber-700 dark:text-amber-300">
                (Afficher le détail)
              </span>
            </button>
            <button
              onClick={() => openDetailsModal()}
              className="px-2.5 py-0.5 rounded-lg bg-amber-200/60 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 text-[11px] font-bold hover:bg-amber-300/80 transition-colors"
            >
              Consulter
            </button>
          </div>
        </div>

        {/* Modal when user clicks in minimized state */}
        {showModal && renderModal()}
      </>
    );
  }

  function renderModal() {
    return (
      <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-in fade-in">
        <div className="bg-white dark:bg-[#0B0F19] rounded-[24px] max-w-2xl w-full max-h-[85vh] flex flex-col shadow-2xl border border-slate-200/80 dark:border-white/[0.08] overflow-hidden">
          
          {/* Modal Header */}
          <div className="p-5 border-b border-slate-100 dark:border-white/[0.08] flex items-center justify-between bg-gradient-to-r from-amber-500/10 via-transparent to-amber-500/5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-[18px] bg-amber-100 dark:bg-amber-950/80 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
                <AlertTriangle className="w-5 h-5 animate-pulse" />
              </div>
              <div>
                <h3 className="font-extrabold text-base text-slate-900 dark:text-white flex items-center gap-2">
                  <span>Perturbations en direct</span>
                  <span className="px-2.5 py-0.5 text-xs rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                    {alerts.length} alerte{alerts.length > 1 ? 's' : ''}
                  </span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Flux officiel perturbations réseau {networkName}
                </p>
              </div>
            </div>

            <button
              onClick={() => setShowModal(false)}
              className="p-2 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
              title="Fermer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Modal Content / Disruption List */}
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {alerts.map((alertItem, idx) => {
              const isSelected = selectedAlertForDetails?.id === alertItem.id;
              const isCritical = alertItem.severity === 'critical';

              return (
                <div
                  key={alertItem.id || idx}
                  className={`rounded-[20px] p-4.5 border transition-all ${
                    isCritical
                      ? 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-900/60'
                      : 'bg-amber-50/60 dark:bg-white/[0.03] border-amber-200/80 dark:border-white/[0.08]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1.5 flex-1">
                      {/* Badges for Cause & Effect */}
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider rounded-md border ${
                            isCritical
                              ? 'bg-red-100 dark:bg-red-900/60 text-red-800 dark:text-red-300 border-red-300 dark:border-red-700'
                              : 'bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                          }`}
                        >
                          {alertItem.effectLabel || alertItem.effect}
                        </span>

                        {alertItem.causeLabel && (
                          <span className="px-2 py-0.5 text-[10px] font-semibold rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                            {alertItem.causeLabel}
                          </span>
                        )}

                        {alertItem.routes && alertItem.routes.length > 0 && (
                          <div className="flex items-center gap-1 flex-wrap">
                            <span className="text-[11px] text-slate-500 font-medium">Lignes :</span>
                            {alertItem.routes.map((r) => (
                              <button
                                key={r.shortName}
                                onClick={() => {
                                  if (onSelectRouteId) {
                                    onSelectRouteId(r.id || r.shortName);
                                    setShowModal(false);
                                  }
                                }}
                                className="px-1.5 py-0.2 rounded font-black text-[11px] shadow-xs cursor-pointer hover:scale-105 transition-transform"
                                style={{ backgroundColor: r.color, color: r.textColor }}
                                title={`Voir la ligne ${r.shortName} sur la carte`}
                              >
                                {r.shortName}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Header */}
                      <h4 className="font-extrabold text-sm text-slate-900 dark:text-white leading-snug">
                        {cleanAlertText(alertItem.header)}
                      </h4>

                      {/* Description with formatting */}
                      <div className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line pt-1">
                        {cleanAlertText(alertItem.description)}
                      </div>

                      {/* Action PDF Link if available */}
                      {alertItem.url && (
                        <div className="pt-2">
                          <a
                            href={alertItem.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-bold transition-colors shadow-xs"
                          >
                            <span>Consulter le plan de déviation (PDF)</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Modal Footer */}
          <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400">
              Mis à jour en temps réel à chaque actualisation
            </span>
            <button
              onClick={() => setShowModal(false)}
              className="px-4 py-2 bg-slate-800 dark:bg-slate-700 hover:bg-slate-900 text-white rounded-xl font-bold transition-colors"
            >
              Fermer
            </button>
          </div>

        </div>
      </div>
    );
  }

  return (
    <>
      <aside
        aria-label="Perturbations réseau"
        className={`w-full relative z-30 transition-all border-b shadow-xs backdrop-blur-md ${
          hasCritical
            ? 'bg-red-500/10 dark:bg-red-950/40 border-red-300 dark:border-red-900/60 text-red-950 dark:text-red-100'
            : 'bg-amber-500/10 dark:bg-white/[0.03] border-amber-300/60 dark:border-white/[0.08] text-amber-950 dark:text-amber-100'
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            
            {/* Left: Disruption Icon + Carousel info + Title */}
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <div
                className={`w-8 h-8 rounded-[14px] flex items-center justify-center shrink-0 shadow-xs ${
                  hasCritical
                    ? 'bg-red-600 text-white animate-pulse'
                    : 'bg-amber-500 text-white'
                }`}
              >
                <AlertTriangle className="w-4 h-4" />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                      hasCritical
                        ? 'bg-red-600 text-white'
                        : 'bg-amber-600 text-white'
                    }`}
                  >
                    {currentAlert.effectLabel || 'Perturbation'}
                  </span>

                  {/* Affected lines pills */}
                  {currentAlert.routes && currentAlert.routes.length > 0 && (
                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Ligne:</span>
                      {currentAlert.routes.slice(0, 5).map((r) => (
                        <button
                          key={r.shortName}
                          onClick={() => onSelectRouteId && onSelectRouteId(r.id || r.shortName)}
                          className="px-2 py-0.5 rounded-full font-black text-[11px] shadow-xs hover:scale-105 transition-transform cursor-pointer"
                          style={{ backgroundColor: r.color, color: r.textColor }}
                          title={`Voir la ligne ${r.shortName} sur la carte`}
                        >
                          {r.shortName}
                        </button>
                      ))}
                      {currentAlert.routes.length > 5 && (
                        <span className="text-[10px] text-slate-500 font-bold">
                          +{currentAlert.routes.length - 5}
                        </span>
                      )}
                    </div>
                  )}

                  {alerts.length > 1 && (
                    <span className="text-[11px] text-slate-400 dark:text-slate-500 font-mono">
                      ({currentIndex + 1}/{alerts.length})
                    </span>
                  )}
                </div>

                {/* Disruption text headline */}
                <p className="text-xs font-bold truncate mt-0.5 text-slate-900 dark:text-slate-100">
                  {cleanAlertText(currentAlert.header)}
                </p>
              </div>
            </div>

            {/* Right: Controls & Actions */}
            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
              {/* Carousel navigation */}
              {alerts.length > 1 && (
                <div className="flex items-center bg-white/80 dark:bg-white/[0.05] rounded-full border border-slate-200/80 dark:border-white/[0.08] p-0.5 shadow-xs">
                  <button
                    onClick={handlePrev}
                    className="p-1 hover:bg-slate-100 dark:hover:bg-white/10 rounded-full text-slate-600 dark:text-slate-300 cursor-pointer"
                    title="Perturbation précédente"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={handleNext}
                    className="p-1 hover:bg-slate-100 dark:hover:bg-white/10 rounded-full text-slate-600 dark:text-slate-300 cursor-pointer"
                    title="Perturbation suivante"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* View all details CTA */}
              <button
                onClick={() => openDetailsModal()}
                className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-full text-xs font-bold shadow-xs transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <span>Détails ({alerts.length})</span>
              </button>

              {/* Minimize / Dismiss banner button */}
              <button
                onClick={() => setIsMinimized(true)}
                className="p-1.5 rounded-full hover:bg-slate-200/60 dark:hover:bg-white/10 text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
                title="Réduire le bandeau"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

          </div>
        </div>
      </aside>

      {/* Details Modal */}
      {showModal && renderModal()}
    </>
  );
};
