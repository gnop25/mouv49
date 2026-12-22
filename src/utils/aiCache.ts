import { CityId } from '../types';

export interface VerifiedSource {
  url: string;
  title: string;
  domain: string;
  fetchedAt: string;
  cached?: boolean;
}

export interface ChatResponseMeta {
  dataSourceLabel: 'GPS en direct' | 'Estimé' | 'Théorique' | 'Flux temps réel absent' | 'Cache local';
  verifiedRealtime?: boolean;
  realtimeTimestamp?: string;
  verifiedSources: VerifiedSource[];
  webSearchUsed: boolean;
  webSearchNoOfficialSource?: boolean;
  webStatusLabel?: 'Web officiel' | 'Statique / hors-ligne';
  networkStatusLabel?: string;
  stopSuggestions?: Array<{ id: string; name: string; commune?: string }>;
  routeStopsIncomplete?: boolean;
  generatedAt: string;
  offline?: boolean;
}

export interface CachedAiEntry {
  questionKey: string;
  question: string;
  answer: string;
  meta: ChatResponseMeta;
  savedAt: number;
}

const CACHE_PREFIX = 'mouv49_ai_cache_v1_';
const MAX_ENTRIES = 12;
const CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 3; // 3 days offline retention

export function normalizeAiQuestion(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function readAiOfflineEntries(cityId: CityId): CachedAiEntry[] {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${cityId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    return parsed.filter(
      (e): e is CachedAiEntry =>
        Boolean(e) &&
        typeof e.questionKey === 'string' &&
        typeof e.answer === 'string' &&
        typeof e.savedAt === 'number' &&
        now - e.savedAt < CACHE_TTL_MS
    );
  } catch {
    return [];
  }
}

export function findCachedAiAnswer(cityId: CityId, question: string): CachedAiEntry | null {
  const key = normalizeAiQuestion(question);
  if (!key) return null;
  const entries = readAiOfflineEntries(cityId);
  const exact = entries.find((e) => e.questionKey === key);
  if (exact) return exact;

  // Token overlap fallback for slight phrasing variations offline
  const qTokens = key.split(' ').filter((t) => t.length >= 3);
  if (qTokens.length === 0) return null;
  let best: { entry: CachedAiEntry; score: number } | null = null;
  for (const entry of entries) {
    const eTokens = new Set(entry.questionKey.split(' ').filter((t) => t.length >= 3));
    if (eTokens.size === 0) continue;
    let overlap = 0;
    for (const t of qTokens) {
      if (eTokens.has(t)) overlap += 1;
    }
    const ratio = overlap / Math.max(qTokens.length, eTokens.size);
    if (ratio >= 0.6 && (!best || ratio > best.score)) {
      best = { entry, score: ratio };
    }
  }
  return best ? best.entry : null;
}

export function writeAiOfflineEntry(
  cityId: CityId,
  question: string,
  answer: string,
  meta: ChatResponseMeta
): void {
  try {
    const trimmed = answer.trim();
    if (!trimmed) return;
    const questionKey = normalizeAiQuestion(question);
    if (!questionKey) return;
    const current = readAiOfflineEntries(cityId).filter((e) => e.questionKey !== questionKey);
    const next: CachedAiEntry[] = [
      { questionKey, question: question.trim().slice(0, 240), answer: trimmed.slice(0, 2000), meta, savedAt: Date.now() },
      ...current,
    ].slice(0, MAX_ENTRIES);
    localStorage.setItem(`${CACHE_PREFIX}${cityId}`, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors cleanly
  }
}
