import React from 'react';
import { getLineSortGroup, LineSortGroup } from '../utils/cityCategories';
import { sanitizeHexColor } from './map3d/vehicleIcons';

export type LineBadgeSize = 'xs' | 'sm' | 'md' | 'lg';

interface LineBadgeProps {
  shortName: string;
  color?: string;
  textColor?: string;
  type?: number;
  category?: string;
  size?: LineBadgeSize;
  showGlyph?: boolean;
  className?: string;
}

const SIZE_STYLES: Record<LineBadgeSize, { pill: string; glyph: string }> = {
  xs: { pill: 'min-w-[26px] h-5 px-1.5 rounded-[5px] text-[10px] gap-1', glyph: 'w-2.5 h-2.5' },
  sm: { pill: 'min-w-[32px] h-6 px-2 rounded-md text-[11px] gap-1', glyph: 'w-3 h-3' },
  md: { pill: 'min-w-[40px] h-7 px-2.5 rounded-md text-xs gap-1.5', glyph: 'w-3.5 h-3.5' },
  lg: { pill: 'min-w-[48px] h-10 px-3 rounded-lg text-base gap-1.5', glyph: 'w-4 h-4' },
};

/**
 * Original thin-stroke geometric vector glyphs matching badge visual weight
 * (zero emojis, zero blurry shadows, zero double borders).
 */
const TransitGlyph: React.FC<{ group: LineSortGroup; type?: number; className: string }> = ({
  group,
  type,
  className,
}) => {
  if (group === 'tram' || type === 0 || type === 1) {
    return (
      <svg
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`${className} shrink-0 opacity-90`}
        aria-hidden="true"
      >
        <path d="M5.5 2.5h5M8 2.5v2" />
        <rect x="4" y="4.5" width="8" height="7" rx="1.6" />
        <path d="M4.3 8h7.4M6 13.5l1-2M10 13.5l-1-2" />
      </svg>
    );
  }
  if (group === 'express') {
    return (
      <svg
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`${className} shrink-0 opacity-90`}
        aria-hidden="true"
      >
        <path d="M9.2 2L4.2 8.8h4L6.8 14l5-6.8h-4L9.2 2z" />
      </svg>
    );
  }
  if (group === 'scolaire') {
    return (
      <svg
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`${className} shrink-0 opacity-90`}
        aria-hidden="true"
      >
        <path d="M2 6.8L8 4l6 2.8L8 9.6 2 6.8z" />
        <path d="M4.5 8.1V11c0 .8 1.6 1.5 3.5 1.5s3.5-.7 3.5-1.5V8.1" />
      </svg>
    );
  }
  // Default urban / suburban bus front silhouette
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`${className} shrink-0 opacity-90`}
      aria-hidden="true"
    >
      <rect x="3.5" y="3" width="9" height="9" rx="1.6" />
      <path d="M3.8 7.5h8.4M5.5 12v1.5M10.5 12v1.5M6 9.8h.01M10 9.8h.01" />
    </svg>
  );
};

export const LineBadge: React.FC<LineBadgeProps> = ({
  shortName,
  color,
  textColor,
  type,
  category,
  size = 'md',
  showGlyph = true,
  className = '',
}) => {
  const cleanLabel = (shortName || '—').trim();
  const bg = sanitizeHexColor(color, '#0F172A');
  const fg = sanitizeHexColor(textColor, '#FFFFFF');
  const group = getLineSortGroup({ shortName: cleanLabel, type: type ?? 3, category: category as any });
  const styles = SIZE_STYLES[size];

  return (
    <span
      className={`inline-flex items-center justify-center font-bold tracking-tight leading-none tabular-nums whitespace-nowrap shrink-0 select-none ${styles.pill} ${className}`}
      style={{ backgroundColor: bg, color: fg }}
    >
      {showGlyph && size !== 'xs' && (
        <TransitGlyph group={group} type={type} className={styles.glyph} />
      )}
      <span>{cleanLabel}</span>
    </span>
  );
};
