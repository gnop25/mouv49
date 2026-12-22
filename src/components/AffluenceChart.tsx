import React, { useMemo, useState } from 'react';
import { BarChart3, Clock, Info } from 'lucide-react';
import { StopItem } from '../types';

interface HourlyCrowdSlot {
  hour: number;
  label: string;
  pct: number;
  level: 'fluide' | 'moderee' | 'forte';
  levelLabel: string;
}

interface AffluenceChartProps {
  stop: StopItem;
  /** Visual surface context: dark sheet (FicheArret) or auto light/dark drawer */
  variant?: 'dark' | 'auto';
  /** Compact mode trims vertical padding when the bottom sheet is collapsed */
  compact?: boolean;
}

const WEEKDAY_BASE: Record<number, number> = {
  6: 22,
  7: 58,
  8: 84,
  9: 64,
  10: 36,
  11: 38,
  12: 62,
  13: 56,
  14: 34,
  15: 40,
  16: 66,
  17: 88,
  18: 80,
  19: 52,
  20: 32,
  21: 22,
  22: 16,
  23: 11,
};

const WEEKEND_BASE: Record<number, number> = {
  6: 10,
  7: 16,
  8: 26,
  9: 38,
  10: 48,
  11: 58,
  12: 52,
  13: 46,
  14: 58,
  15: 66,
  16: 68,
  17: 62,
  18: 50,
  19: 40,
  20: 30,
  21: 22,
  22: 15,
  23: 10,
};

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

function classifyCrowd(pct: number): { level: HourlyCrowdSlot['level']; levelLabel: string } {
  if (pct >= 68) return { level: 'forte', levelLabel: 'Forte' };
  if (pct >= 42) return { level: 'moderee', levelLabel: 'Modérée' };
  return { level: 'fluide', levelLabel: 'Fluide' };
}

function computeHourlyProfile(stop: StopItem): HourlyCrowdSlot[] {
  const now = new Date();
  const day = now.getDay();
  const isWeekend = day === 0 || day === 6;
  const baseTable = isWeekend ? WEEKEND_BASE : WEEKDAY_BASE;

  const routeCount = Math.max(1, stop.routes?.length || 1);
  const hasTram = (stop.routes || []).some(
    (r) => r.type === 0 || r.type === 1 || /^[abc]$/i.test(String(r.shortName || '').trim())
  );
  // Major transfer stops (e.g. Foch-Haras, Ralliement, Lorraine) experience higher peak pressure
  const hubBoost = routeCount >= 6 ? 1.12 : routeCount >= 3 ? 1.05 : routeCount === 2 ? 0.98 : 0.9;
  const modeBoost = hasTram ? 1.06 : 0.96;
  const weekendFactor = day === 0 ? 0.8 : 1.0;
  const seed = hashSeed(`${stop.id}:${stop.name}`);

  const slots: HourlyCrowdSlot[] = [];
  for (let hour = 6; hour <= 23; hour++) {
    const base = baseTable[hour] ?? 20;
    const jitter = (((seed + hour * 37) % 13) - 6) * 0.9;
    const raw = base * hubBoost * modeBoost * weekendFactor + jitter;
    const pct = Math.max(8, Math.min(96, Math.round(raw)));
    const { level, levelLabel } = classifyCrowd(pct);
    slots.push({
      hour,
      label: `${String(hour).padStart(2, '0')}h`,
      pct,
      level,
      levelLabel,
    });
  }
  return slots;
}

export const AffluenceChart: React.FC<AffluenceChartProps> = ({
  stop,
  variant = 'auto',
  compact = false,
}) => {
  const currentHour = new Date().getHours();
  const slots = useMemo(() => computeHourlyProfile(stop), [stop.id, stop.name, stop.routes]);
  const [selectedHour, setSelectedHour] = useState<number | null>(null);

  const activeSlot = useMemo(() => {
    if (selectedHour != null) {
      return slots.find((s) => s.hour === selectedHour) || slots[0];
    }
    return slots.find((s) => s.hour === currentHour) || slots.reduce((best, s) => (s.pct > best.pct ? s : best), slots[0]);
  }, [slots, selectedHour, currentHour]);

  const peakSlot = useMemo(
    () => slots.reduce((best, s) => (s.pct > best.pct ? s : best), slots[0]),
    [slots]
  );

  const isDarkSurface = variant === 'dark';

  const barColorClass = (level: HourlyCrowdSlot['level'], isActive: boolean) => {
    if (level === 'forte') {
      return isActive
        ? 'bg-rose-400 shadow-[0_0_10px_rgba(251,113,133,0.55)]'
        : isDarkSurface
          ? 'bg-rose-500/80 hover:bg-rose-400'
          : 'bg-rose-500/85 dark:bg-rose-500/80 hover:bg-rose-400';
    }
    if (level === 'moderee') {
      return isActive
        ? 'bg-amber-300 shadow-[0_0_10px_rgba(251,191,36,0.5)]'
        : isDarkSurface
          ? 'bg-amber-400/75 hover:bg-amber-300'
          : 'bg-amber-400 dark:bg-amber-400/75 hover:bg-amber-300';
    }
    return isActive
      ? 'bg-cyan-300 shadow-[0_0_10px_rgba(34,211,238,0.55)]'
      : isDarkSurface
        ? 'bg-cyan-400/65 hover:bg-cyan-300'
        : 'bg-teal-500/80 dark:bg-cyan-400/65 hover:bg-cyan-300';
  };

  const levelBadgeClass = (level: HourlyCrowdSlot['level']) => {
    if (level === 'forte') {
      return isDarkSurface
        ? 'bg-rose-500/20 text-rose-200 border-rose-400/35'
        : 'bg-rose-50 dark:bg-rose-500/20 text-rose-700 dark:text-rose-200 border-rose-200 dark:border-rose-400/35';
    }
    if (level === 'moderee') {
      return isDarkSurface
        ? 'bg-amber-500/20 text-amber-200 border-amber-400/35'
        : 'bg-amber-50 dark:bg-amber-500/20 text-amber-700 dark:text-amber-200 border-amber-200 dark:border-amber-400/35';
    }
    return isDarkSurface
      ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/35'
      : 'bg-teal-50 dark:bg-cyan-500/20 text-teal-700 dark:text-cyan-200 border-teal-200 dark:border-cyan-400/35';
  };

  return (
    <div
      className={`rounded-2xl border ${
        isDarkSurface
          ? 'bg-white/[0.04] border-white/10 text-slate-100'
          : 'bg-slate-50/90 dark:bg-white/[0.03] border-slate-200/80 dark:border-white/[0.08] text-slate-800 dark:text-slate-100'
      } ${compact ? 'p-2.5 mt-2' : 'p-3 mt-3'}`}
    >
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <BarChart3 className={`w-3.5 h-3.5 shrink-0 ${isDarkSurface ? 'text-cyan-300' : 'text-teal-600 dark:text-cyan-300'}`} />
          <span className="text-[11px] font-bold tracking-tight truncate">
            Affluence prévisionnelle
          </span>
          <span
            className={`px-1.5 py-0.5 rounded-full text-[9px] font-semibold uppercase tracking-wide border shrink-0 ${
              isDarkSurface
                ? 'bg-white/5 text-slate-300 border-white/15'
                : 'bg-white dark:bg-white/5 text-slate-500 dark:text-slate-300 border-slate-200 dark:border-white/15'
            }`}
            title="Profil horaire estimé selon le nombre de lignes et les heures de pointe habituelles"
          >
            Estimation
          </span>
        </div>

        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border tabular-nums shrink-0 ${levelBadgeClass(
            activeSlot.level
          )}`}
        >
          {activeSlot.label} · {activeSlot.levelLabel} ({activeSlot.pct}%)
        </span>
      </div>

      {/* Hourly bars (06h -> 23h) */}
      <div
        className={`flex items-end gap-[3px] ${compact ? 'h-12' : 'h-16'} pt-1.5 px-0.5`}
        role="img"
        aria-label={`Graphique d'affluence prévisionnelle de 6h à 23h pour ${stop.name}. Pointe estimée vers ${peakSlot.label} (${peakSlot.pct}%).`}
      >
        {slots.map((slot) => {
          const isNow = slot.hour === currentHour;
          const isActive = slot.hour === activeSlot.hour;
          const barHeightPct = Math.max(14, slot.pct);
          return (
            <button
              key={slot.hour}
              type="button"
              onMouseEnter={() => setSelectedHour(slot.hour)}
              onFocus={() => setSelectedHour(slot.hour)}
              onClick={() => setSelectedHour(slot.hour === selectedHour ? null : slot.hour)}
              title={`${slot.label} — Affluence ${slot.levelLabel.toLowerCase()} (~${slot.pct}%)`}
              aria-label={`${slot.label} : ${slot.levelLabel} (${slot.pct}%)`}
              className="group flex-1 h-full flex flex-col justify-end items-center focus:outline-none cursor-pointer"
            >
              <div
                style={{ height: `${barHeightPct}%` }}
                className={`w-full rounded-t-[3px] transition-all duration-150 ${barColorClass(
                  slot.level,
                  isActive
                )} ${
                  isNow
                    ? isDarkSurface
                      ? 'ring-1 ring-white ring-offset-1 ring-offset-[#0F141D]'
                      : 'ring-1 ring-slate-900 dark:ring-white ring-offset-1 ring-offset-slate-50 dark:ring-offset-[#0B0F19]'
                    : ''
                }`}
              />
            </button>
          );
        })}
      </div>

      {/* Time axis */}
      <div
        className={`flex items-center justify-between text-[9px] font-mono mt-1 tabular-nums ${
          isDarkSurface ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'
        }`}
      >
        <span>06h</span>
        <span>09h</span>
        <span>12h</span>
        <span>15h</span>
        <span>18h</span>
        <span>21h</span>
        <span>23h</span>
      </div>

      {/* Peak summary + honest disclaimer */}
      <div
        className={`flex items-center justify-between gap-2 mt-1.5 pt-1.5 border-t text-[10px] ${
          isDarkSurface
            ? 'border-white/10 text-slate-300'
            : 'border-slate-200/80 dark:border-white/[0.06] text-slate-600 dark:text-slate-300'
        }`}
      >
        <span className="inline-flex items-center gap-1 tabular-nums">
          <Clock className="w-3 h-3 text-rose-400 shrink-0" />
          Pointe estimée : <strong className="font-bold">{peakSlot.label}</strong> ({peakSlot.pct}%)
        </span>
        <span
          className={`inline-flex items-center gap-1 text-[9.5px] ${
            isDarkSurface ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'
          }`}
          title="Basé sur la fréquentation habituelle et la desserte de l'arrêt (aucun capteur d'affluence en temps réel)."
        >
          <Info className="w-2.5 h-2.5 shrink-0" />
          Profil type
        </span>
      </div>
    </div>
  );
};
