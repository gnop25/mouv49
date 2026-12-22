import React from 'react';
import { Radio, History } from 'lucide-react';

interface GpsConfidenceBadgeProps {
  isLiveGps?: boolean;
  dataSource?: 'live_gps' | 'historical_trend' | string;
  timestamp?: number;
  showLabel?: boolean;
}

export const GpsConfidenceBadge: React.FC<GpsConfidenceBadgeProps> = ({
  isLiveGps = true,
  dataSource,
  timestamp,
  showLabel = false,
}) => {
  const isLive = isLiveGps && dataSource !== 'historical_trend';
  const titleText = timestamp
    ? `${isLive ? 'GPS Direct' : 'Tendance historique'} (${new Date(timestamp * 1000).toLocaleTimeString('fr-FR')})`
    : isLive
      ? 'Position GPS en direct'
      : 'Position estimée (tendance historique)';

  return (
    <span
      title={titleText}
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
        isLive
          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
      }`}
    >
      {isLive ? <Radio className="w-3 h-3" /> : <History className="w-3 h-3" />}
      {showLabel && <span>{isLive ? 'GPS Direct' : 'Tendance'}</span>}
    </span>
  );
};
