import { CityId, RouteItem, ThemeMode } from '../types';

export type AgentTabTarget = 'carte' | 'ecran' | 'lignes' | 'perturbations' | 'trajets';

export type AgentAction =
  | { type: 'set_theme'; theme: ThemeMode }
  | { type: 'select_city'; cityId: string }
  | { type: 'toggle_lines'; lineIds: string[]; mode: 'add' | 'replace' | 'clear' }
  | { type: 'set_camera'; pitch?: number; bearing?: number }
  | { type: 'navigate_tab'; tab: AgentTabTarget };

export interface AgentActionHandlers {
  setTheme: (theme: ThemeMode) => void;
  selectCity: (cityId: CityId) => boolean;
  toggleLines: (lineIds: string[], mode: 'add' | 'replace' | 'clear') => string[];
  setCamera: (camera: { pitch?: number; bearing?: number }) => void;
  navigateTab: (tab: AgentTabTarget) => void;
  routes?: RouteItem[];
}

export interface AgentExecutionResult {
  executed: AgentAction[];
  ignored: number;
  summary: string;
}

/**
 * Gemini-compatible function declarations exposed to the Mouv agent.
 */
export const AGENT_TOOL_DECLARATIONS = [
  {
    name: 'set_theme',
    description: 'Change le thème visuel de Mouv49.',
    parameters: {
      type: 'OBJECT',
      properties: {
        theme: { type: 'STRING', enum: ['dark', 'light', 'auto'] },
      },
      required: ['theme'],
    },
  },
  {
    name: 'select_city',
    description: 'Change le réseau / la ville active dans Mouv49.',
    parameters: {
      type: 'OBJECT',
      properties: {
        cityId: { type: 'STRING' },
      },
      required: ['cityId'],
    },
  },
  {
    name: 'toggle_lines',
    description: 'Ajoute, remplace ou efface les lignes affichées sur la carte 3D (multi-sélection).',
    parameters: {
      type: 'OBJECT',
      properties: {
        lineIds: { type: 'ARRAY', items: { type: 'STRING' } },
        mode: { type: 'STRING', enum: ['add', 'replace', 'clear'] },
      },
      required: ['lineIds', 'mode'],
    },
  },
  {
    name: 'set_camera',
    description: 'Règle l’inclinaison (pitch 0–85°) et/ou l’orientation (bearing 0–360°) de la carte 3D.',
    parameters: {
      type: 'OBJECT',
      properties: {
        pitch: { type: 'NUMBER' },
        bearing: { type: 'NUMBER' },
      },
    },
  },
  {
    name: 'navigate_tab',
    description: 'Ouvre un onglet principal de Mouv49.',
    parameters: {
      type: 'OBJECT',
      properties: {
        tab: { type: 'STRING', enum: ['carte', 'ecran', 'lignes', 'perturbations', 'trajets'] },
      },
      required: ['tab'],
    },
  },
] as const;

const VALID_TABS = new Set<AgentTabTarget>(['carte', 'ecran', 'lignes', 'perturbations', 'trajets']);
const VALID_THEMES = new Set<ThemeMode>(['dark', 'light', 'auto']);
const VALID_LINE_MODES = new Set<'add' | 'replace' | 'clear'>(['add', 'replace', 'clear']);

export function validateAgentAction(raw: unknown): AgentAction | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const type = typeof obj.type === 'string' ? obj.type : typeof obj.name === 'string' ? obj.name : '';
  const payload = obj.args && typeof obj.args === 'object' ? (obj.args as Record<string, unknown>) : obj;

  switch (type) {
    case 'set_theme': {
      const theme = String(payload.theme || '').toLowerCase() as ThemeMode;
      if (!VALID_THEMES.has(theme)) return null;
      return { type: 'set_theme', theme };
    }
    case 'select_city': {
      const cityId = String(payload.cityId || '').trim().toLowerCase();
      if (!cityId) return null;
      return { type: 'select_city', cityId };
    }
    case 'toggle_lines': {
      const mode = String(payload.mode || 'replace').toLowerCase() as 'add' | 'replace' | 'clear';
      if (!VALID_LINE_MODES.has(mode)) return null;
      const lineIds = Array.isArray(payload.lineIds)
        ? payload.lineIds.map((id) => String(id).trim()).filter(Boolean)
        : [];
      if (mode !== 'clear' && lineIds.length === 0) return null;
      return { type: 'toggle_lines', lineIds, mode };
    }
    case 'set_camera': {
      const pitch =
        typeof payload.pitch === 'number' && Number.isFinite(payload.pitch)
          ? Math.max(0, Math.min(85, Math.round(payload.pitch)))
          : undefined;
      const bearing =
        typeof payload.bearing === 'number' && Number.isFinite(payload.bearing)
          ? ((Math.round(payload.bearing) % 360) + 360) % 360
          : undefined;
      if (pitch == null && bearing == null) return null;
      return { type: 'set_camera', pitch, bearing };
    }
    case 'navigate_tab': {
      const tab = String(payload.tab || '').toLowerCase() as AgentTabTarget;
      if (!VALID_TABS.has(tab)) return null;
      return { type: 'navigate_tab', tab };
    }
    default:
      return null;
  }
}

export function extractAgentActionsBlock(text: string): { cleanText: string; actions: AgentAction[] } {
  const regex = /<mouv_actions>([\s\S]*?)<\/mouv_actions>/gi;
  const actions: AgentAction[] = [];
  let cleanText = text;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim());
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of list) {
        const valid = validateAgentAction(item);
        if (valid) actions.push(valid);
      }
    } catch {
      // Ignore malformed JSON action blocks gracefully
    }
  }

  cleanText = cleanText.replace(regex, '').trim();
  return { cleanText, actions };
}

const TAB_LABELS: Record<AgentTabTarget, string> = {
  carte: 'Carte',
  ecran: 'Écran à bord',
  lignes: 'Lignes',
  perturbations: 'Perturbations',
  trajets: 'Mes Trajets',
};

const THEME_LABELS: Record<ThemeMode, string> = {
  dark: 'sombre',
  light: 'clair',
  auto: 'automatique',
};

export function executeAgentAction(
  action: AgentAction,
  handlers: AgentActionHandlers
): { ok: boolean; label: string } {
  try {
    switch (action.type) {
      case 'set_theme': {
        handlers.setTheme(action.theme);
        try {
          localStorage.setItem('mouv49_theme_mode', action.theme);
        } catch {}
        return { ok: true, label: `thème passé en mode ${THEME_LABELS[action.theme]}` };
      }
      case 'select_city': {
        const ok = handlers.selectCity(action.cityId as CityId);
        return ok
          ? { ok: true, label: `réseau basculé vers ${action.cityId}` }
          : { ok: false, label: '' };
      }
      case 'toggle_lines': {
        if (action.mode === 'clear') {
          handlers.toggleLines([], 'clear');
          return { ok: true, label: 'toutes les lignes affichées' };
        }
        const applied = handlers.toggleLines(action.lineIds, action.mode);
        if (applied.length === 0) return { ok: false, label: '' };
        const joined = applied.join(', ');
        return {
          ok: true,
          label:
            action.mode === 'add'
              ? `ligne${applied.length > 1 ? 's' : ''} ${joined} ajoutée${applied.length > 1 ? 's' : ''}`
              : `ligne${applied.length > 1 ? 's' : ''} ${joined} affichée${applied.length > 1 ? 's' : ''}`,
        };
      }
      case 'set_camera': {
        handlers.setCamera({ pitch: action.pitch, bearing: action.bearing });
        const parts: string[] = [];
        if (action.pitch != null) {
          parts.push(action.pitch === 0 ? 'vue 2D (0°)' : `inclinaison ${action.pitch}°`);
        }
        if (action.bearing != null) {
          parts.push(action.bearing === 0 ? 'cap Nord (0°)' : `orientation ${action.bearing}°`);
        }
        return { ok: true, label: `caméra réglée (${parts.join(', ')})` };
      }
      case 'navigate_tab': {
        handlers.navigateTab(action.tab);
        return { ok: true, label: `onglet ${TAB_LABELS[action.tab]} ouvert` };
      }
      default:
        return { ok: false, label: '' };
    }
  } catch {
    return { ok: false, label: '' };
  }
}

export function executeAgentActions(
  actions: AgentAction[],
  handlers: AgentActionHandlers
): AgentExecutionResult {
  const executed: AgentAction[] = [];
  const labels: string[] = [];
  let ignored = 0;

  for (const raw of actions) {
    const valid = validateAgentAction(raw);
    if (!valid) {
      ignored += 1;
      continue;
    }
    const res = executeAgentAction(valid, handlers);
    if (res.ok && res.label) {
      executed.push(valid);
      labels.push(res.label);
    } else {
      ignored += 1;
    }
  }

  const summary =
    labels.length === 0
      ? ''
      : labels.length === 1
        ? `C'est fait, ${labels[0]}.`
        : `C'est fait : ${labels.join(' · ')}.`;

  return { executed, ignored, summary };
}

/**
 * Deterministic parser for direct Mouv49 UI commands so multi-step requests
 * execute immediately without waiting for an external model round-trip.
 */
export function inferAgentActionsFromPrompt(rawPrompt: string): AgentAction[] {
  const q = rawPrompt
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  if (!q) return [];
  const actions: AgentAction[] = [];

  // Theme
  if (/\b(mode\s+clair|theme\s+clair|passe\s+en\s+clair|mets\s+en\s+clair)\b/.test(q)) {
    actions.push({ type: 'set_theme', theme: 'light' });
  } else if (/\b(mode\s+sombre|mode\s+nuit|theme\s+sombre|passe\s+en\s+sombre|mets\s+en\s+sombre|dark)\b/.test(q)) {
    actions.push({ type: 'set_theme', theme: 'dark' });
  } else if (/\b(mode\s+auto|theme\s+auto|theme\s+systeme)\b/.test(q)) {
    actions.push({ type: 'set_theme', theme: 'auto' });
  }

  // Camera pitch & bearing
  if (/\b(vue\s*2d|en\s*2d|a\s*plat|carte\s+en\s*2d)\b/.test(q)) {
    actions.push({ type: 'set_camera', pitch: 0 });
  } else if (/\b(vue\s*3d|en\s*3d|carte\s+en\s*3d)\b/.test(q)) {
    actions.push({ type: 'set_camera', pitch: 65 });
  } else {
    const pitchMatch = q.match(/(?:inclinaison|pitch|angle)\s*(?:a\s*)?(\d{1,2})\s*(?:°|deg)?/);
    if (pitchMatch) {
      actions.push({ type: 'set_camera', pitch: Math.max(0, Math.min(85, Number(pitchMatch[1]))) });
    }
  }
  if (/\b(remet[s]?\s+au\s+nord|cap\s+nord|plein\s+nord|oriente\s+au\s+nord)\b/.test(q)) {
    actions.push({ type: 'set_camera', bearing: 0 });
  }

  // Lines multi-selection
  if (/\b(efface\s+les\s+lignes|affiche\s+tout\s+le\s+reseau|toutes\s+les\s+lignes|retire\s+les\s+lignes)\b/.test(q)) {
    actions.push({ type: 'toggle_lines', lineIds: [], mode: 'clear' });
  } else if (/\b(affiche|montre|ajoute|isole|selectionne|voir)\b.*\blignes?\b/.test(q)) {
    const isAdd = /\bajoute\b/.test(q);
    const afterLine = q.split(/\blignes?\b/).slice(1).join(' ');
    const tokens = afterLine.match(/\b(?:e\d{2}|n\d|\d{1,3}|[abc])\b/gi) || [];
    const unique = Array.from(new Set(tokens.map((t) => t.toUpperCase())));
    if (unique.length > 0) {
      actions.push({ type: 'toggle_lines', lineIds: unique, mode: isAdd ? 'add' : 'replace' });
      actions.push({ type: 'navigate_tab', tab: 'carte' });
    }
  }

  // Tab navigation
  if (/\b(va\s+sur|ouvre|affiche|montre|onglet)\b/.test(q)) {
    if (/\bperturbations?|alertes?|travaux\b/.test(q)) {
      actions.push({ type: 'navigate_tab', tab: 'perturbations' });
    } else if (/\becran\b|\bsiv\b|\bbord\b/.test(q)) {
      actions.push({ type: 'navigate_tab', tab: 'ecran' });
    } else if (/\btrajets?|favoris?|itineraire\b/.test(q)) {
      actions.push({ type: 'navigate_tab', tab: 'trajets' });
    } else if (/\blistes?\s+des\s+lignes|onglet\s+lignes|va\s+sur\s+les?\s+lignes\b/.test(q)) {
      actions.push({ type: 'navigate_tab', tab: 'lignes' });
    } else if (/\bcarte\b/.test(q) && !actions.some((a) => a.type === 'navigate_tab')) {
      actions.push({ type: 'navigate_tab', tab: 'carte' });
    }
  }

  // Deduplicate navigate_tab keeping last one
  const deduped: AgentAction[] = [];
  let lastNav: AgentAction | null = null;
  for (const a of actions) {
    if (a.type === 'navigate_tab') lastNav = a;
    else deduped.push(a);
  }
  if (lastNav) deduped.push(lastNav);
  return deduped;
}
