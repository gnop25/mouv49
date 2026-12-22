import React, { useMemo } from 'react';
import { Users, AlertCircle } from 'lucide-react';

export interface BadgeAffluenceProps {
  /** Identifier used to generate consistent, realistic simulated load */
  seedId?: string;
  /** Explicit percentage override (0-100) if available */
  percentage?: number;
  /** Visual display size */
  size?: 'xs' | 'sm' | 'md';
  /** Show text label alongside gauge */
  showLabel?: boolean;
  /** Show numeric percentage */
  showPercentage?: boolean;
  className?: string;
}

export const BadgeAffluence: React.FC<BadgeAffluenceProps> = ({
  seedId = 'default',
  percentage: explicitPercentage,
  size = 'sm',
  showLabel = true,
  showPercentage = true,
  className = '',
}) => {
  // Deterministic simulation based on string hash + time of day
  const computedData = useMemo(() => {
    if (explicitPercentage !== undefined) {
      const p = Math.max(5, Math.min(98, explicitPercentage));
      return getLoadTier(p);
    }

    // Hash the seedId
    let hash = 0;
    for (let i = 0; i < seedId.length; i++) {
      hash = (hash << 5) - hash + seedId.charCodeAt(i);
      hash |= 0;
    }
    const absHash = Math.abs(hash);

    // Realistic time-of-day peak weighting (8h-9h and 17h-19h are rush hours)
    const hour = new Date().getHours();
    const isPeakHour = (hour >= 7 && hour <= 9) || (hour >= 17 && hour <= 19);
    
    let base = (absHash % 60) + 15; // 15% to 75%
    if (isPeakHour) {
      base = Math.min(95, base + 22);
    } else if (hour >= 21 || hour < 6) {
      base = Math.max(10, base - 25);
    }

    return getLoadTier(base);
  }, [seedId, explicitPercentage]);

  const { percent, level, label, colorBg, colorText, colorBorder, barColor, segmentsFilled } = computedData;

  // Segmented bar gauge (3 segments: Low, Medium, High)
  return (
    <div
      aria-label={`Affluence estimée : ${label} (${percent}%)`}
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border transition-all duration-500 ease-in-out select-none backdrop-blur-md ${colorBg} ${colorBorder} ${colorText} ${className}`}
    >
      {/* Mini 3-bar gauge */}
      <div className="flex items-center gap-0.5 shrink-0" title={`Charge : ${percent}%`}>
        {[1, 2, 3].map((segIndex) => {
          const isFilled = segIndex <= segmentsFilled;
          return (
            <span
              key={segIndex}
              className={`rounded-full transition-all duration-500 ease-in-out ${
                size === 'xs' ? 'w-1 h-2' : size === 'sm' ? 'w-1.5 h-2.5' : 'w-2 h-3.5'
              } ${
                isFilled
                  ? `${barColor} shadow-xs`
                  : 'bg-slate-300 dark:bg-white/10 opacity-40'
              }`}
            />
          );
        })}
      </div>

      {/* Percentage value */}
      {showPercentage && (
        <span className="font-mono font-bold text-[10px] sm:text-[11px] tabular-nums tracking-tight">
          {percent}%
        </span>
      )}

      {/* Descriptive Label */}
      {showLabel && (
        <span className="text-[10px] sm:text-[11px] font-semibold whitespace-nowrap hidden xs:inline">
          {label}
        </span>
      )}
    </div>
  );
};

function getLoadTier(percent: number) {
  if (percent < 40) {
    return {
      percent,
      level: 'low' as const,
      label: 'Fluide',
      colorBg: 'bg-emerald-500/10 dark:bg-emerald-950/40',
      colorText: 'text-emerald-700 dark:text-emerald-300',
      colorBorder: 'border-emerald-300/60 dark:border-emerald-700/50',
      barColor: 'bg-emerald-500',
      segmentsFilled: 1,
    };
  } else if (percent <= 75) {
    return {
      percent,
      level: 'medium' as const,
      label: 'Modéré',
      colorBg: 'bg-amber-500/10 dark:bg-amber-950/40',
      colorText: 'text-amber-800 dark:text-amber-300',
      colorBorder: 'border-amber-300/60 dark:border-amber-700/50',
      barColor: 'bg-amber-500',
      segmentsFilled: 2,
    };
  } else {
    return {
      percent,
      level: 'high' as const,
      label: 'Forte affluence',
      colorBg: 'bg-rose-500/10 dark:bg-rose-950/40',
      colorText: 'text-rose-700 dark:text-rose-300',
      colorBorder: 'border-rose-300/60 dark:border-rose-700/50',
      barColor: 'bg-rose-500',
      segmentsFilled: 3,
    };
  }
}
