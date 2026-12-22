import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Footprints,
  Globe,
  List,
  Loader2,
  Map as MapIcon,
  MessageSquare,
  Monitor,
  RotateCcw,
  Route as RouteIcon,
  Send,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import { CityId, ItineraryResult } from '../types';
import { LineBadge } from './LineBadge';
import {
  ChatResponseMeta,
  findCachedAiAnswer,
  writeAiOfflineEntry,
} from '../utils/aiCache';
import {
  resolveSafeDataSourceLabel,
  sanitizeRealtimeClaims,
  stripRepetitiveAssistantPrefix,
} from '../utils/aiGrounding';
import { readCachedCityRoutes } from '../utils/networkMetaCache';
import {
  AgentActionHandlers,
  executeAgentActions,
  extractAgentActionsBlock,
  inferAgentActionsFromPrompt,
} from '../agent/agentActions';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  itinerary?: ItineraryResult;
  meta?: ChatResponseMeta;
  errorDetail?: string;
}

export interface AssistantScreenContext {
  activeTab?: string;
  networkStatus?: 'live' | 'dev';
  selectedRouteShortName?: string;
  selectedStopName?: string;
  activeAlertsCount?: number;
  lastTelemetryAt?: number;
  activeItinerarySummary?: string;
  selectedAlertHeader?: string;
}

interface ChatbotSheetProps {
  open: boolean;
  onClose: () => void;
  cityId: CityId;
  cityName: string;
  networkName: string;
  darkMode: boolean;
  onShowItineraryOnMap?: (itinerary: ItineraryResult) => void;
  onSelectRouteOnMap?: (routeId: string) => void;
  onSelectStopById?: (stopId: string) => void;
  onOpenScreenTab?: () => void;
  onOpenLinesTab?: () => void;
  onOpenItineraryTab?: () => void;
  screenContext?: AssistantScreenContext;
  agentHandlers?: AgentActionHandlers;
  initialPrompt?: string | null;
  onConsumeInitialPrompt?: () => void;
}

const QUICK_PROMPTS_BY_CITY: Record<CityId, string[]> = {
  angers: [
    'Aller du château d’Angers à la mairie des Ponts-de-Cé',
    'Correspondances et prochains départs à Foch-Maison Bleue ?',
    'Est-ce que la ligne 10 circule aujourd’hui ?',
    'Statut officiel du réseau Irigo et open data ?',
  ],
  saumur: [
    'Combien de bus Ogalo circulent actuellement ?',
    'Y a-t-il des perturbations officielles sur le réseau ?',
    'Quels sont les prochains départs à Saumur ?',
  ],
  cholet: [
    'Combien de bus Choletbus sont en service ?',
    'Y a-t-il des perturbations officielles sur le réseau ?',
    'Quels arrêts principaux sont desservis ?',
  ],
  nantes: [
    'Y a-t-il des perturbations sur le réseau Naolib ?',
    'Correspondances et passages à Commerce ?',
    'Combien de véhicules sont en circulation ?',
  ],
  lemans: [
    'Combien de bus et tramways SETRAM circulent ?',
    'Y a-t-il des perturbations au Mans ?',
    'Prochains passages à République ?',
  ],
  rennes: [
    'Combien de bus et métros STAR sont en circulation ?',
    'Y a-t-il des perturbations sur le réseau STAR ?',
    'Prochains départs à République ?',
  ],
  laroche: [
    'Y a-t-il des perturbations sur le réseau Impulsyon ?',
    'Quelles lignes desservent La Roche-sur-Yon ?',
    'Prochains départs à Napoléon ?',
  ],
  montpellier: [
    'Perturbations actives sur le réseau TaM ?',
    'Prochains départs à Comédie ?',
    'Combien de tramways et bus circulent ?',
  ],
  paris: [
    'État du trafic IDFM / RATP en ce moment ?',
    'Y a-t-il des perturbations actives ?',
    'Combien de véhicules sont suivis ?',
  ],
  aleop: [
    'Combien de cars Aléop sont localisés en temps réel ?',
    'Y a-t-il des perturbations sur Aléop Pays de la Loire ?',
    'Quelles lignes Aléop circulent aujourd’hui ?',
  ],
};

const CONTEXTUAL_QUICK_PROMPTS = [
  'Perturbations sur ma ligne',
  'Alternative si tram coupé',
  'Vérifier source officielle',
];

const CHAT_HISTORY_PREFIX = 'mouv49_chat_history_';
const MAX_PERSISTED_MESSAGES = 36;
const CHAT_TIMEOUT_MS = 25_000;

function readChatHistory(cityId: CityId): ChatMessage[] | null {
  try {
    const raw = localStorage.getItem(`${CHAT_HISTORY_PREFIX}${cityId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    return parsed.filter(
      (m): m is ChatMessage =>
        m && typeof m.id === 'string' && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string'
    );
  } catch {
    return null;
  }
}

function writeChatHistory(cityId: CityId, messages: ChatMessage[]): void {
  try {
    const cleaned = messages
      .filter((m) => m.text.trim().length > 0 && !m.errorDetail)
      .slice(-MAX_PERSISTED_MESSAGES);
    localStorage.setItem(`${CHAT_HISTORY_PREFIX}${cityId}`, JSON.stringify(cleaned));
  } catch {
    // storage full or restricted
  }
}

function clearChatHistory(cityId: CityId): void {
  try {
    localStorage.removeItem(`${CHAT_HISTORY_PREFIX}${cityId}`);
  } catch {
    // ignore
  }
}

function renderInlineBold(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-bold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part.replace(/\*/g, '')}</React.Fragment>;
  });
}

function renderFormattedMessage(text: string): React.ReactNode {
  const lines = text.split('\n');
  return (
    <div className="space-y-1">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;
        if (/^[-•*]\s+/.test(trimmed)) {
          return (
            <div key={i} className="flex items-start gap-1.5 pl-0.5">
              <span className="mt-[7px] w-1.5 h-1.5 rounded-full bg-teal-500 shrink-0" />
              <span>{renderInlineBold(trimmed.replace(/^[-•*]\s+/, ''))}</span>
            </div>
          );
        }
        return <p key={i}>{renderInlineBold(line)}</p>;
      })}
    </div>
  );
}

function formatMetaTimestamp(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('fr-FR', {
    timeZone: 'Europe/Paris',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatMetaDateTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('fr-FR', {
    timeZone: 'Europe/Paris',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const ChatbotSheet: React.FC<ChatbotSheetProps> = ({
  open,
  onClose,
  cityId,
  cityName,
  networkName,
  onShowItineraryOnMap,
  onSelectRouteOnMap,
  onSelectStopById,
  onOpenScreenTab,
  onOpenLinesTab,
  onOpenItineraryTab,
  screenContext,
  agentHandlers,
  initialPrompt,
  onConsumeInitialPrompt,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [allowWebSearch, setAllowWebSearch] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const hydratedCityRef = useRef<string | null>(null);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const buildWelcomeMessage = (): ChatMessage => ({
    id: `welcome-${cityId}-${Date.now()}`,
    role: 'assistant',
    text: `Données vérifiées pour **${cityName} (${networkName})**. Demandez un itinéraire, la liste ordonnée des arrêts d’une ligne, les correspondances ou l’état officiel du réseau.`,
  });

  const resetConversation = () => {
    abortRef.current?.abort();
    setStreaming(false);
    setInput('');
    clearChatHistory(cityId);
    setMessages([buildWelcomeMessage()]);
  };

  useEffect(() => {
    abortRef.current?.abort();
    setStreaming(false);
    const saved = readChatHistory(cityId);
    if (saved && saved.length > 0) {
      setMessages(saved);
    } else {
      setMessages([buildWelcomeMessage()]);
    }
    hydratedCityRef.current = cityId;
  }, [cityId, cityName, networkName]);

  useEffect(() => {
    if (hydratedCityRef.current !== cityId) return;
    if (messages.length > 0) {
      writeChatHistory(cityId, messages);
    }
  }, [cityId, messages]);

  useEffect(() => {
    if (open) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages, open]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  useEffect(() => {
    if (open && initialPrompt && !streaming) {
      const promptToSend = initialPrompt;
      onConsumeInitialPrompt?.();
      window.setTimeout(() => {
        void sendMessage(promptToSend);
      }, 60);
    }
  }, [open, initialPrompt]);

  const handleCopyReply = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
    } catch {
      // clipboard blocked in restricted iframe
    }
  };

  if (!open) return null;

  const buildOfflineFallback = (question: string): { text: string; meta: ChatResponseMeta } => {
    const cachedHit = findCachedAiAnswer(cityId, question);
    if (cachedHit) {
      return {
        text: cachedHit.answer,
        meta: {
          ...cachedHit.meta,
          dataSourceLabel: 'Cache local',
          offline: true,
        },
      };
    }

    const cachedRoutes = readCachedCityRoutes(cityId);
    const nowIso = new Date().toISOString();
    const linesCount = cachedRoutes ? cachedRoutes.length : 0;
    const sample = cachedRoutes
      ? cachedRoutes
          .slice(0, 8)
          .map((r) => r.shortName)
          .filter(Boolean)
          .join(', ')
      : '';

    const text = cachedRoutes && linesCount > 0
      ? `Mode hors ligne actif : impossible de joindre le flux temps réel de ${networkName} (${cityName}). Depuis le cache local, **${linesCount} lignes** sont connues (ex. ${sample}). Aucun horaire ni alerte travaux n’a été inventé.`
      : `Mode hors ligne actif : aucune réponse enregistrée localement pour cette question sur ${networkName} (${cityName}). Reconnectez-vous pour obtenir les horaires GPS et vérifier les sources officielles.`;

    return {
      text,
      meta: {
        dataSourceLabel: 'Cache local',
        verifiedSources: [],
        webSearchUsed: false,
        offline: true,
        generatedAt: nowIso,
      },
    };
  };

  const sendMessage = async (rawText: string) => {
    const question = rawText.trim();
    if (!question || streaming) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: question,
    };
    const assistantMsgId = `a-${Date.now() + 1}`;
    const historySnapshot = messages.slice(-6).map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: assistantMsgId, role: 'assistant', text: '' },
    ]);
    setInput('');

    // Execute direct multi-step UI commands immediately (theme, city, lines, camera, tab)
    let localActionSummary = '';
    let localActionsExecuted = false;
    if (agentHandlers) {
      const inferred = inferAgentActionsFromPrompt(question);
      if (inferred.length > 0) {
        const res = executeAgentActions(inferred, agentHandlers);
        if (res.executed.length > 0) {
          localActionsExecuted = true;
          localActionSummary = res.summary;
        }
      }
    }

    // Clean immediate offline fallback
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const offline = buildOfflineFallback(question);
      const text = localActionSummary ? `${localActionSummary}\n\n${offline.text}` : offline.text;
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantMsgId ? { ...m, text, meta: offline.meta } : m))
      );
      return;
    }

    setStreaming(true);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, CHAT_TIMEOUT_MS);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          city: cityId,
          message: question,
          history: historySnapshot,
          allowWebSearch,
          context: screenContext,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        let serverDetail = '';
        try {
          const rawBody = await res.text();
          if (rawBody) {
            try {
              const parsedErr = JSON.parse(rawBody);
              serverDetail = parsedErr.error || parsedErr.message || rawBody.slice(0, 240);
            } catch {
              serverDetail = rawBody.slice(0, 240);
            }
          }
        } catch {
          // ignore body read error
        }
        throw new Error(
          `POST /api/chat -> HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}${serverDetail ? ` : ${serverDetail}` : ''}`
        );
      }

      if (!res.body) {
        throw new Error('POST /api/chat -> Corps de réponse SSE vide (res.body null)');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulated = '';
      let receivedItinerary: ItineraryResult | undefined;
      let receivedMeta: ChatResponseMeta | undefined;
      let streamErrorDetail: string | undefined;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const jsonStr = trimmed.slice(5).trim();
          if (!jsonStr) continue;
          try {
            const payload = JSON.parse(jsonStr);
            if (payload.itinerary && Array.isArray(payload.itinerary.legs)) {
              receivedItinerary = payload.itinerary as ItineraryResult;
            }
            if (payload.meta && typeof payload.meta === 'object') {
              receivedMeta = payload.meta as ChatResponseMeta;
            }
            if (payload.error) {
              streamErrorDetail = String(payload.error);
              accumulated = String(payload.error);
            } else if (typeof payload.text === 'string' && payload.text.length > 0) {
              accumulated += payload.text;
            }
            if (accumulated || receivedItinerary || receivedMeta) {
              const displayAccumulated = accumulated
                .replace(/<mouv_actions>[\s\S]*?(?:<\/mouv_actions>|$)/gi, '')
                .trim();
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        text: displayAccumulated || (localActionSummary ? localActionSummary : ''),
                        ...(streamErrorDetail ? { errorDetail: streamErrorDetail } : {}),
                        ...(receivedItinerary ? { itinerary: receivedItinerary } : {}),
                        ...(receivedMeta ? { meta: receivedMeta } : {}),
                      }
                    : m
                )
              );
            }
          } catch {
            // ignore malformed partial frame
          }
        }
      }

      const parsedBlock = extractAgentActionsBlock(accumulated);
      let finalCleanText = parsedBlock.cleanText;
      let modelActionSummary = '';

      if (agentHandlers && parsedBlock.actions.length > 0 && !localActionsExecuted) {
        const res = executeAgentActions(parsedBlock.actions, agentHandlers);
        if (res.summary) modelActionSummary = res.summary;
      }

      const combinedSummary = modelActionSummary || localActionSummary;
      if (combinedSummary) {
        if (!finalCleanText) {
          finalCleanText = combinedSummary;
        } else if (!finalCleanText.toLowerCase().includes("c'est fait")) {
          finalCleanText = `${combinedSummary}\n\n${finalCleanText}`;
        }
      }

      if (finalCleanText) {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantMsgId ? { ...m, text: finalCleanText } : m))
        );
      }

      if (
        finalCleanText &&
        !streamErrorDetail &&
        receivedMeta &&
        receivedMeta.dataSourceLabel !== 'Flux temps réel absent'
      ) {
        writeAiOfflineEntry(cityId, question, finalCleanText, receivedMeta);
      }

      if (!finalCleanText) {
        const emptyErr = 'Réponse vide reçue depuis POST /api/chat (aucun bloc SSE data.text).';
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? { ...m, text: emptyErr, errorDetail: emptyErr }
              : m
          )
        );
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError' && !timedOut) return;
      const technicalMessage = timedOut
        ? `Délai dépassé après ${CHAT_TIMEOUT_MS / 1000} s sur POST /api/chat.`
        : err instanceof Error
        ? err.message
        : String(err);

      // Show real technical error when online; use local cache fallback only when offline.
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const offline = buildOfflineFallback(question);
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantMsgId ? { ...m, text: offline.text, meta: offline.meta } : m))
        );
      } else {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  text: `Erreur technique de l’assistant : ${technicalMessage}`,
                  errorDetail: technicalMessage,
                }
              : m
          )
        );
      }
    } finally {
      window.clearTimeout(timeoutId);
      setStreaming(false);
    }
  };

  const baseSuggestions = QUICK_PROMPTS_BY_CITY[cityId] || QUICK_PROMPTS_BY_CITY.angers;
  const suggestions = [
    ...CONTEXTUAL_QUICK_PROMPTS,
    ...baseSuggestions.filter((q) => !CONTEXTUAL_QUICK_PROMPTS.includes(q)),
  ].slice(0, 6);

  const detectMessageRouteRef = (msg: ChatMessage): string | null => {
    if (msg.itinerary) {
      const transitLeg = msg.itinerary.legs.find((l) => l.type === 'transit' && (l.routeId || l.routeShortName));
      if (transitLeg) return transitLeg.routeId || transitLeg.routeShortName || null;
    }
    const lineMatch = msg.text.match(/\b(?:ligne|tram|bus)\s+([ABC]|[1-9]\d?|E\d{2}|\d{3})\b/i);
    if (lineMatch) return lineMatch[1].toUpperCase();
    return screenContext?.selectedRouteShortName || null;
  };

  return (
    <div className="fixed inset-0 z-[1080] flex items-end justify-center pointer-events-auto">
      <div
        onClick={onClose}
        className="mouv-backdrop-in absolute inset-0 bg-slate-900/35 backdrop-blur-[2px]"
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Assistant Mouv49"
        className="mouv-sheet-in relative w-full md:max-w-lg max-h-[80vh] bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl rounded-t-[24px] shadow-[0_-12px_40px_rgba(15,23,42,0.2)] border-t border-x border-slate-200/80 dark:border-white/10 flex flex-col overflow-hidden"
      >
        {/* Drag handle */}
        <div className="w-full pt-2.5 pb-1 flex justify-center shrink-0">
          <div className="w-9 h-1 rounded-full bg-slate-300 dark:bg-slate-600" />
        </div>

        {/* Header */}
        <div className="px-4 pb-3 pt-1 border-b border-slate-200/70 dark:border-white/10 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-teal-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <MessageSquare className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white leading-tight">
                  Assistant Mouv49
                </h3>
                <Sparkles className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight truncate">
                {cityName} · {networkName} · {isOnline ? 'Sources officielles' : 'Hors ligne (cache)'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setAllowWebSearch((v) => !v)}
              title={
                allowWebSearch
                  ? 'Vérification web officielle activée (open data / opérateurs)'
                  : 'Vérification web officielle désactivée'
              }
              aria-pressed={allowWebSearch}
              className={`h-8 px-2.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                allowWebSearch
                  ? 'bg-teal-600/15 text-teal-700 dark:text-teal-300'
                  : 'bg-slate-100 dark:bg-white/5 text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-white/10'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Web officiel</span>
            </button>
            <button
              type="button"
              onClick={resetConversation}
              title="Nouveau fil"
              aria-label="Nouveau fil"
              className="h-8 px-2.5 rounded-full flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-300 hover:text-teal-600 dark:hover:text-teal-300 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Nouveau fil</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer l’assistant"
              className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Offline notice */}
        {!isOnline && (
          <div className="px-4 py-2 bg-amber-50/90 dark:bg-amber-950/35 border-b border-amber-200/60 dark:border-amber-800/40 flex items-center gap-2 text-[11px] text-amber-800 dark:text-amber-200 shrink-0">
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>Hors ligne : utilisation du cache local sans flux temps réel.</span>
          </div>
        )}

        {/* Suggestions */}
        {messages.length <= 1 && (
          <div className="px-4 pt-3 pb-1 flex flex-wrap gap-1.5 shrink-0">
            {suggestions.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void sendMessage(q)}
                className="px-3 py-1.5 rounded-2xl bg-slate-100/90 dark:bg-white/[0.06] hover:bg-teal-50 dark:hover:bg-teal-950/60 border border-slate-200/70 dark:border-white/10 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition-colors text-left cursor-pointer"
              >
                {q}
              </button>
            ))}
          </div>
        )}

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          {messages.map((m) => {
            const isWelcome = m.id.startsWith('welcome-');
            const routeRef = m.role === 'assistant' && !isWelcome && !m.errorDetail ? detectMessageRouteRef(m) : null;
            const showActionBar =
              m.role === 'assistant' &&
              !isWelcome &&
              Boolean(m.text) &&
              !m.errorDetail &&
              !streaming;
            const lowerText = m.text.toLowerCase();
            const mentionsLinesOrAlerts =
              lowerText.includes('ligne') ||
              lowerText.includes('perturbation') ||
              lowerText.includes('tram') ||
              lowerText.includes('bus') ||
              lowerText.includes('alternative');
            const mentionsSiv =
              Boolean(routeRef) || lowerText.includes('siv') || lowerText.includes('écran') || lowerText.includes('départ');
            const mentionsItinerary =
              Boolean(m.itinerary) || lowerText.includes('itinéraire') || lowerText.includes('trajet') || lowerText.includes('correspondance');

            return (
              <div
                key={m.id}
                className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'} gap-1.5`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap break-words ${
                    m.role === 'user'
                      ? 'bg-teal-600 text-white rounded-br-md shadow-xs'
                      : m.errorDetail
                      ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 rounded-bl-md border border-rose-200 dark:border-rose-800/60'
                      : 'bg-slate-100 dark:bg-white/[0.07] text-slate-800 dark:text-slate-100 rounded-bl-md border border-slate-200/60 dark:border-white/10'
                  }`}
                >
                  {m.text ? (
                    m.role === 'assistant' ? (
                      m.errorDetail ? (
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                          <span className="font-mono text-[12px] leading-snug break-words">{m.text}</span>
                        </div>
                      ) : (
                        renderFormattedMessage(
                          m.meta
                            ? sanitizeRealtimeClaims(
                                stripRepetitiveAssistantPrefix(m.text),
                                Boolean(m.meta.verifiedRealtime && m.meta.realtimeTimestamp)
                              )
                            : stripRepetitiveAssistantPrefix(m.text)
                        )
                      )
                    ) : (
                      m.text
                    )
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-slate-400">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Consultation du réseau {networkName}...</span>
                    </span>
                  )}
                </div>

                {/* Clickable disambiguated stop candidates (when exact stop match refused approximation) */}
                {m.role === 'assistant' && m.meta?.stopSuggestions && m.meta.stopSuggestions.length > 0 && (
                  <div className="max-w-[88%] flex flex-wrap gap-1.5 px-0.5">
                    {m.meta.stopSuggestions.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          if (onSelectStopById) {
                            onSelectStopById(s.id);
                            onClose();
                          } else {
                            void sendMessage(`Prochains départs à l'arrêt ${s.name}`);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/50 hover:bg-teal-100 dark:hover:bg-teal-900/60 border border-teal-200/80 dark:border-teal-700/60 text-[11px] font-semibold text-teal-800 dark:text-teal-200 transition-colors cursor-pointer"
                      >
                        <MapIcon className="w-3 h-3 shrink-0" />
                        <span>{s.name}</span>
                        {s.commune && (
                          <span className="text-[10px] opacity-75">({s.commune})</span>
                        )}
                      </button>
                    ))}
                  </div>
                )}

                {/* Source & timestamp metadata + one-click copy */}
                {m.role === 'assistant' && m.text && (
                  <div className="max-w-[88%] px-1 space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      {m.meta && (() => {
                        const safeLabel = resolveSafeDataSourceLabel(m.meta);
                        return (
                        <>
                          <span
                            className={
                              safeLabel === 'GPS en direct'
                                ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                : safeLabel === 'Cache local' || safeLabel === 'Flux temps réel absent'
                                ? 'text-amber-600 dark:text-amber-400 font-semibold'
                                : 'text-slate-600 dark:text-slate-300 font-semibold'
                            }
                          >
                            {safeLabel}
                          </span>
                          {m.meta.webStatusLabel && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className={m.meta.webStatusLabel === 'Web officiel' ? 'text-teal-700 dark:text-teal-400' : 'text-slate-400'}>
                                {m.meta.webStatusLabel}
                              </span>
                            </>
                          )}
                          {m.meta.generatedAt && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">{formatMetaTimestamp(m.meta.generatedAt)}</span>
                            </>
                          )}
                          {m.meta.webSearchUsed && m.meta.webSearchNoOfficialSource && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Aucune source externe officielle vérifiée</span>
                            </>
                          )}
                        </>
                        );
                      })()}
                      {!isWelcome && (
                        <button
                          type="button"
                          onClick={() => void handleCopyReply(m.id, m.text)}
                          className="inline-flex items-center gap-1 text-slate-400 hover:text-teal-600 dark:hover:text-teal-300 transition-colors cursor-pointer"
                          title="Copier la réponse"
                        >
                          {copiedId === m.id ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-500" />
                              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Copié</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copier</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    {m.meta?.verifiedSources && m.meta.verifiedSources.length > 0 && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        {m.meta.verifiedSources.map((src) => (
                          <a
                            key={src.url}
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 hover:underline max-w-full"
                          >
                            <ExternalLink className="w-3 h-3 shrink-0" />
                            <span className="truncate max-w-[200px]">
                              {src.domain}
                            </span>
                            <span className="text-slate-400 tabular-nums shrink-0">
                              {formatMetaDateTime(src.fetchedAt)}
                              {src.cached ? ' (cache)' : ''}
                            </span>
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Direct contextual action buttons */}
                {showActionBar && (
                  <div className="max-w-[88%] flex flex-wrap gap-1.5 px-0.5">
                    {routeRef && onSelectRouteOnMap && (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectRouteOnMap(routeRef);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-white/[0.06] hover:bg-teal-50 dark:hover:bg-teal-950/60 border border-slate-200/70 dark:border-white/10 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                      >
                        <MapIcon className="w-3 h-3 text-teal-600 dark:text-teal-400" />
                        <span>Centrer sur la carte</span>
                      </button>
                    )}
                    {mentionsSiv && onOpenScreenTab && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenScreenTab();
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-white/[0.06] hover:bg-teal-50 dark:hover:bg-teal-950/60 border border-slate-200/70 dark:border-white/10 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                      >
                        <Monitor className="w-3 h-3 text-teal-600 dark:text-teal-400" />
                        <span>Ouvrir l’écran SIV</span>
                      </button>
                    )}
                    {mentionsLinesOrAlerts && onOpenLinesTab && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenLinesTab();
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-white/[0.06] hover:bg-teal-50 dark:hover:bg-teal-950/60 border border-slate-200/70 dark:border-white/10 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                      >
                        <List className="w-3 h-3 text-teal-600 dark:text-teal-400" />
                        <span>Filtrer l’onglet Lignes</span>
                      </button>
                    )}
                    {mentionsItinerary && onOpenItineraryTab && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenItineraryTab();
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-white/[0.06] hover:bg-teal-50 dark:hover:bg-teal-950/60 border border-slate-200/70 dark:border-white/10 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                      >
                        <RouteIcon className="w-3 h-3 text-teal-600 dark:text-teal-400" />
                        <span>Charger dans Mes Trajets</span>
                      </button>
                    )}
                  </div>
                )}

                {m.role === 'assistant' && m.itinerary && (
                  <div className="mouv-sheet-in max-w-[88%] w-full sm:w-80 rounded-2xl bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-white/10 shadow-sm p-3 flex flex-col gap-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center flex-wrap gap-1.5 min-w-0">
                        {m.itinerary.legs.map((leg, idx) => (
                          <React.Fragment key={`${leg.type}-${leg.routeId || idx}`}>
                            {idx > 0 && <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />}
                            {leg.type === 'walk' ? (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-white/10 text-[10px] font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                                <Footprints className="w-3 h-3" />
                                {leg.durationMinutes} min
                              </span>
                            ) : (
                              <LineBadge
                                shortName={leg.routeShortName || '—'}
                                color={leg.routeColor}
                                textColor={leg.routeTextColor}
                                type={leg.mode === 'tram' ? 0 : 3}
                                size="sm"
                              />
                            )}
                          </React.Fragment>
                        ))}
                      </div>
                      <div className="flex items-center gap-1 text-[11px] font-extrabold text-slate-900 dark:text-white shrink-0 tabular-nums">
                        <Clock className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                        <span>{m.itinerary.totalDurationMinutes} min</span>
                      </div>
                    </div>

                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {m.itinerary.legs[0]?.fromStopName} → {m.itinerary.legs[m.itinerary.legs.length - 1]?.toStopName}
                      {' · '}
                      {m.itinerary.transfersCount === 0
                        ? 'Direct'
                        : `${m.itinerary.transfersCount} corresp.`}
                    </div>

                    {onShowItineraryOnMap && (
                      <button
                        type="button"
                        onClick={() => {
                          onShowItineraryOnMap(m.itinerary!);
                          onClose();
                        }}
                        className="w-full py-2 px-3 rounded-xl bg-teal-600 hover:bg-teal-500 active:scale-[0.98] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-xs"
                      >
                        <MapIcon className="w-3.5 h-3.5" />
                        <span>Voir sur la carte</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          <div ref={scrollEndRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(input);
          }}
          className="px-3 py-2.5 border-t border-slate-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 flex items-center gap-2 shrink-0"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Question sur ${cityName} (${networkName})...`}
            disabled={streaming}
            className="flex-1 px-3.5 py-2.5 text-sm rounded-full bg-slate-100 dark:bg-white/[0.06] text-slate-900 dark:text-white placeholder-slate-400 border border-slate-200/60 dark:border-white/10 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
          <button
            type="submit"
            disabled={streaming || !input.trim()}
            aria-label="Envoyer"
            className="w-10 h-10 rounded-full bg-teal-600 hover:bg-teal-500 disabled:opacity-40 text-white flex items-center justify-center shrink-0 transition-colors shadow-xs cursor-pointer"
          >
            {streaming ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </form>
      </div>
    </div>
  );
};
