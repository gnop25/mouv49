export interface StopSuggestionItem {
  id: string;
  name: string;
  commune?: string;
}

export interface RouteStopItem {
  id: string;
  name: string;
  commune?: string;
}

export interface StopCandidateInput {
  id: string;
  name: string;
  commune?: string;
  routes?: Array<{ shortName?: string }>;
}

/**
 * Normalizes French transit names (diacritics, punctuation, case) for strict token comparisons.
 */
export function normalizeTransitText(s: string): string {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Removes repetitive robotic self-introductions like "Bonjour. Je suis l’Assistant Mouv49..."
 * so every reply gets straight to the verified transit answer.
 */
export function stripRepetitiveAssistantPrefix(text: string): string {
  const raw = String(text || '');
  const cleaned = raw.replace(
    /^\s*(?:bonjour|bonsoir|salut)?[.,!\s]*(?:je\s+suis|ici)\s+l['’]?\s*assistant\s+mouv49[^.!?\n]*[.!?]?\s*/i,
    ''
  );
  return cleaned.length > 0 ? cleaned : raw.trim();
}

/**
 * Strict GPS badge gate: NEVER allow "GPS en direct" unless backed by a verified
 * GTFS-RT/SIRI feed with an explicit timestamp.
 */
export function resolveSafeDataSourceLabel(meta?: {
  dataSourceLabel?: string;
  verifiedRealtime?: boolean;
  realtimeTimestamp?: string;
}): 'GPS en direct' | 'Estimé' | 'Théorique' | 'Flux temps réel absent' | 'Cache local' {
  const raw = meta?.dataSourceLabel;
  if (raw === 'GPS en direct') {
    if (meta?.verifiedRealtime === true && Boolean(meta?.realtimeTimestamp)) {
      return 'GPS en direct';
    }
    return 'Théorique';
  }
  if (raw === 'Estimé' || raw === 'Théorique' || raw === 'Flux temps réel absent' || raw === 'Cache local') {
    return raw;
  }
  return 'Théorique';
}

/**
 * Sanitizes prose so the assistant never claims "GPS en direct" without a verified timestamped feed.
 */
export function sanitizeRealtimeClaims(text: string, hasVerifiedRealtime: boolean): string {
  if (hasVerifiedRealtime) return text;
  return String(text || '').replace(/\bGPS\s+en\s+direct\b/gi, 'Horaires théoriques');
}

/**
 * Detects explicit requests for a line's complete ordered stop list
 * (e.g. "liste des arrêts ligne 7", "arrêts du bus 3", "tous les arrêts de la ligne A").
 */
export function matchStopListIntent(rawMessage: string): string | null {
  const q = normalizeTransitText(rawMessage);
  if (!/\b(?:liste|tous|detail|parcours|schema|arrets?|stations?)\b/.test(q)) {
    return null;
  }
  const hasListCue =
    /\b(?:liste\s+(?:des\s+)?arrets?|tous\s+les\s+arrets?|arrets?\s+(?:de\s+la\s+|du\s+|sur\s+la\s+)?(?:ligne|bus|tram|tramway|metro)|(?:ligne|bus|tram|tramway|metro)\s+[a-z0-9]+\s+arrets?)\b/.test(
      q
    );
  if (!hasListCue) return null;
  const lineMatch = q.match(/\b(?:ligne|bus|tram|tramway|metro)\s+([a-z0-9]{1,5})\b/);
  return lineMatch ? lineMatch[1].toUpperCase() : null;
}

/**
 * Scores local stops against user query tokens and separates exact matches from
 * ambiguous/unmatched queries (e.g. "Patureaux" vs "Bahonneau" / "Trélazé") so we NEVER guess.
 */
export function evaluateStopMatch(
  rawQuery: string,
  stops: StopCandidateInput[],
  stopWords: Set<string>
): {
  exactStops: StopCandidateInput[];
  suggestions: StopSuggestionItem[];
  unmatchedTerm: string | null;
} {
  const qNorm = normalizeTransitText(rawQuery);
  const qTokens = qNorm.split(' ').filter((t) => t.length >= 3 && !stopWords.has(t));
  if (qTokens.length === 0) {
    return { exactStops: [], suggestions: [], unmatchedTerm: null };
  }

  // Check if any stop name contains full multi-token match or exact normalized substring
  const scored: Array<{ stop: StopCandidateInput; score: number; fullMatch: boolean }> = [];
  for (const s of stops) {
    const sn = normalizeTransitText(s.name);
    const cn = normalizeTransitText(s.commune || '');
    if (!sn) continue;

    let score = 0;
    let matchedTokens = 0;
    let fullMatch = false;

    if (sn.length >= 4 && qNorm.includes(sn)) {
      score += 150;
      fullMatch = true;
    }

    const sTokens = sn.split(' ').filter((t) => t.length >= 2);
    for (const qt of qTokens) {
      if (sTokens.includes(qt)) {
        score += 45;
        matchedTokens += 1;
      } else if (sn.includes(qt)) {
        score += 22;
        matchedTokens += 1;
      } else if (qt.length >= 4 && sTokens.some((st) => st.length >= 4 && (st.startsWith(qt.slice(0, 4)) || qt.startsWith(st.slice(0, 4))))) {
        score += 12;
      } else if (cn && cn.includes(qt)) {
        score += 8;
      }
    }

    if (score >= 12) {
      scored.push({ stop: s, score, fullMatch: fullMatch || (matchedTokens === qTokens.length && matchedTokens > 0) });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  const exact = scored.filter((x) => x.fullMatch || x.score >= 90);
  if (exact.length > 0) {
    return {
      exactStops: exact.slice(0, 3).map((x) => x.stop),
      suggestions: [],
      unmatchedTerm: null,
    };
  }

  // Deduplicate fuzzy suggestions by name+commune
  const seen = new Set<string>();
  const suggestions: StopSuggestionItem[] = [];
  for (const item of scored) {
    const key = `${normalizeTransitText(item.stop.name)}:${normalizeTransitText(item.stop.commune || '')}`;
    if (seen.has(key)) continue;
    seen.add(key);
    suggestions.push({
      id: item.stop.id,
      name: item.stop.name,
      commune: item.stop.commune,
    });
    if (suggestions.length >= 5) break;
  }

  const mentionsStopKeyword = /\b(?:arret|station|passage|passages|horaire|horaires|depart|departs|prochain|prochains)\b/.test(qNorm);
  return {
    exactStops: [],
    suggestions,
    unmatchedTerm: mentionsStopKeyword ? qTokens.join(' ') : null,
  };
}
