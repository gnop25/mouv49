import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Cloud,
  Eye,
  EyeOff,
  Laptop,
  Loader2,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
  User as UserIcon,
  WifiOff,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { SyncStatus } from '../hooks/useAuth';

type AuthView = 'signin' | 'signup' | 'reset';

const DODGE_PREF_KEY = 'mouv49_auth_dodge_v1';
const VIEW_ORDER: Record<AuthView, number> = { signin: 0, signup: 1, reset: 2 };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  isGuest: boolean;
  sessionExpired?: boolean;
  allowDismiss?: boolean;
  isPro?: boolean;
  mergedCount?: number;
  cloudFavoritesCount: number;
  syncStatus?: SyncStatus;
  syncError?: string | null;
  onEnterGuestMode: () => void;
  onSignInGoogle: () => Promise<void>;
  onSignInEmail: (email: string, password: string) => Promise<void>;
  onSignUpEmail: (email: string, password: string, displayName?: string) => Promise<void>;
  onSendPasswordReset: (email: string) => Promise<void>;
  onSignOut: () => Promise<void>;
}

const SYNC_LABEL_MAP: Record<SyncStatus, { label: string; cls: string }> = {
  idle: { label: 'En attente', cls: 'text-slate-400' },
  syncing: { label: 'Synchronisation...', cls: 'text-cyan-300' },
  synced: { label: 'Synchronisé', cls: 'text-emerald-300' },
  offline: { label: 'Hors ligne', cls: 'text-amber-300' },
  error: { label: 'Erreur sync', cls: 'text-rose-300' },
};

const DODGE_PATTERNS: ReadonlyArray<{ x: number; y: number; rot: number }> = [
  { x: 76, y: -14, rot: 4 },
  { x: -78, y: 12, rot: -4.5 },
  { x: 64, y: 16, rot: 3.5 },
  { x: -68, y: -15, rot: -3.5 },
  { x: 84, y: 2, rot: 5 },
  { x: -82, y: -2, rot: -5 },
];

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  onClose,
  user,
  isGuest,
  sessionExpired = false,
  allowDismiss = true,
  isPro = false,
  mergedCount = 0,
  cloudFavoritesCount,
  syncStatus = 'idle',
  syncError = null,
  onEnterGuestMode,
  onSignInGoogle,
  onSignInEmail,
  onSignUpEmail,
  onSendPasswordReset,
  onSignOut,
}) => {
  const [view, setView] = useState<AuthView>('signin');
  const [slideDir, setSlideDir] = useState<'next' | 'prev'>('next');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  // Runaway submit button inspired by Ref 2 (bounded 2D dodge, persisted toggle, touch-safe cap)
  const [dodgeEnabled, setDodgeEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(DODGE_PREF_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [dodgePos, setDodgePos] = useState<{ x: number; y: number; rot: number }>({ x: 0, y: 0, rot: 0 });
  const [dodgeCount, setDodgeCount] = useState(0);

  const switchView = (next: AuthView) => {
    if (next === view) return;
    setSlideDir(VIEW_ORDER[next] >= VIEW_ORDER[view] ? 'next' : 'prev');
    setView(next);
    setDodgePos({ x: 0, y: 0, rot: 0 });
    setDodgeCount(0);
    setError(null);
    setInfoMsg(null);
  };

  const toggleDodge = () => {
    setDodgeEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(DODGE_PREF_KEY, next ? 'true' : 'false');
      } catch {}
      setDodgePos({ x: 0, y: 0, rot: 0 });
      setDodgeCount(0);
      return next;
    });
  };

  // Live validation state (powers pill checkmarks + progress gauge + runaway stop condition)
  const isNameValid = displayName.trim().length >= 2;
  const isEmailValid = EMAIL_RE.test(email.trim());
  const isPasswordValid =
    view === 'signup' ? password.length >= 6 && password === confirmPassword : password.length >= 6;
  const isPasswordPresent = view === 'signin' ? password.length > 0 : isPasswordValid;
  const requiredTotal = view === 'reset' ? 1 : 2;
  const requiredDone =
    view === 'reset'
      ? isEmailValid
        ? 1
        : 0
      : (isEmailValid ? 1 : 0) + (isPasswordPresent ? 1 : 0);
  const formComplete = requiredDone === requiredTotal;

  useEffect(() => {
    if (formComplete) {
      setDodgePos({ x: 0, y: 0, rot: 0 });
      setDodgeCount(0);
    }
  }, [formComplete]);

  const triggerDodge = (pointerType?: string) => {
    if (!dodgeEnabled || formComplete || busy) return;
    const isTouch =
      pointerType === 'touch' ||
      (typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches);
    if (isTouch && dodgeCount >= 3) {
      setDodgePos({ x: 0, y: 0, rot: 0 });
      return;
    }
    const pattern = DODGE_PATTERNS[dodgeCount % DODGE_PATTERNS.length];
    const scale = isTouch ? 0.56 : 1;
    setDodgePos({
      x: Math.round(pattern.x * scale),
      y: Math.round(pattern.y * scale),
      rot: pattern.rot * scale,
    });
    setDodgeCount((c) => c + 1);
  };

  useEffect(() => {
    if (open) {
      setError(null);
      setInfoMsg(null);
      setDodgePos({ x: 0, y: 0, rot: 0 });
      setDodgeCount(0);
    }
  }, [open, view]);

  if (!open) return null;

  const badge = SYNC_LABEL_MAP[syncStatus];
  const staggerCls = slideDir === 'next' ? 'mouv-auth-stagger-next' : 'mouv-auth-stagger-prev';
  const isSignup = view === 'signup';
  const isReset = view === 'reset';

  const progressCopy = formComplete
    ? 'Prêt ! Il ne bouge plus.'
    : requiredDone === 1
    ? 'Il commence à fatiguer…'
    : 'Ce bouton est timide…';

  const handleGoogleLogin = async () => {
    setBusy(true);
    setError(null);
    setInfoMsg(null);
    try {
      await onSignInGoogle();
      onClose();
    } catch (err) {
      setError((err as Error).message || 'Erreur lors de la connexion Google.');
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    const cleanEmail = email.trim();
    if (!cleanEmail || !EMAIL_RE.test(cleanEmail)) {
      setError('Veuillez saisir une adresse e-mail valide.');
      return;
    }
    if (!password) {
      setError('Veuillez saisir votre mot de passe.');
      return;
    }
    setBusy(true);
    try {
      await onSignInEmail(cleanEmail, password);
      setPassword('');
      onClose();
    } catch (err) {
      setError((err as Error).message || 'Impossible de vous connecter.');
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    const cleanEmail = email.trim();
    if (!cleanEmail || !EMAIL_RE.test(cleanEmail)) {
      setError('Veuillez saisir une adresse e-mail valide.');
      return;
    }
    if (password.length < 6) {
      setError('Le mot de passe doit contenir au moins 6 caractères.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Les mots de passe ne correspondent pas.');
      return;
    }
    setBusy(true);
    try {
      await onSignUpEmail(cleanEmail, password, displayName);
      setPassword('');
      setConfirmPassword('');
      onClose();
    } catch (err) {
      setError((err as Error).message || 'Impossible de créer le compte.');
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    const cleanEmail = email.trim();
    if (!cleanEmail || !EMAIL_RE.test(cleanEmail)) {
      setError('Veuillez saisir votre adresse e-mail pour recevoir le lien.');
      return;
    }
    setBusy(true);
    try {
      await onSendPasswordReset(cleanEmail);
      setInfoMsg(
        `Un e-mail de réinitialisation a été envoyé à ${cleanEmail}. Vérifiez également vos courriers indésirables.`
      );
    } catch (err) {
      setError((err as Error).message || 'Impossible d’envoyer l’e-mail de réinitialisation.');
    } finally {
      setBusy(false);
    }
  };

  const handleGuestContinue = () => {
    onEnterGuestMode();
    onClose();
  };

  const renderRunawaySubmit = (label: string, icon?: React.ReactNode) => (
    <div className="space-y-2.5 pt-1">
      {/* Dedicated bounded playground so the runaway button never overlaps fields or clips */}
      <div className="relative h-[68px] flex items-center justify-center">
        <button
          type="submit"
          disabled={busy}
          onMouseEnter={(e) => triggerDodge((e.nativeEvent as PointerEvent)?.pointerType)}
          onPointerEnter={(e) => triggerDodge(e.pointerType)}
          style={{
            transform:
              formComplete || !dodgeEnabled
                ? 'translate3d(0,0,0) rotate(0deg)'
                : `translate3d(${dodgePos.x}px, ${dodgePos.y}px, 0) rotate(${dodgePos.rot}deg)`,
            transition: 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), width 240ms ease, background-color 200ms ease, box-shadow 220ms ease',
          }}
          className={`min-h-[44px] py-2.5 px-6 rounded-full text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer select-none ${
            formComplete
              ? 'w-full bg-gradient-to-r from-[#2563EB] via-[#0EA5E9] to-[#22D3EE] text-white shadow-[0_10px_30px_rgba(37,99,235,0.48)] hover:brightness-110'
              : 'w-auto bg-[#0C1D4B]/90 border border-blue-400/45 text-blue-50 shadow-[0_8px_22px_rgba(15,23,42,0.55)] hover:border-cyan-300/70'
          }`}
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : icon}
          <span>{label}</span>
        </button>
      </div>

      {/* Ref 2 live completion bar right under the runaway button */}
      <div className="flex items-center gap-2.5 px-0.5">
        <div className="flex-1 h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              formComplete
                ? 'bg-gradient-to-r from-cyan-400 to-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.65)]'
                : 'bg-gradient-to-r from-blue-500 to-cyan-400'
            }`}
            style={{ width: `${(requiredDone / requiredTotal) * 100}%` }}
          />
        </div>
        <span className="text-[11px] text-slate-300 tabular-nums whitespace-nowrap shrink-0">
          <strong className="font-bold text-white">{requiredDone}/{requiredTotal}</strong>
          <span className="text-slate-400"> · {progressCopy}</span>
        </span>
      </div>
    </div>
  );

  // Logged-in account management view (unchanged capabilities, matching cobalt glow card)
  if (user) {
    return (
      <div
        className="fixed inset-0 z-[1120] flex items-center justify-center bg-[#030816]/72 backdrop-blur-md p-4 overflow-y-auto"
        onClick={() => {
          if (allowDismiss) onClose();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mon compte Mouv49"
          className="mouv-sheet-in relative w-full max-w-md my-auto rounded-[28px] bg-gradient-to-b from-[#091538]/95 via-[#071029]/96 to-[#040919]/98 border border-blue-400/25 shadow-[0_28px_90px_rgba(2,6,23,0.85),0_0_60px_rgba(37,99,235,0.2)] text-slate-100 overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-6 pt-5 pb-4 flex items-center justify-between gap-3 border-b border-white/[0.08]">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#22D3EE] text-white font-black text-xs flex items-center justify-center shadow-[0_4px_16px_rgba(37,99,235,0.5)] shrink-0">
                M49
              </div>
              <div className="min-w-0">
                <h2 className="text-[15px] font-bold text-white leading-tight truncate">
                  Mon compte Mouv49
                </h2>
                <p className="text-xs text-slate-400 truncate mt-0.5">
                  Synchronisation multi-appareil active
                </p>
              </div>
            </div>

            {allowDismiss && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Fermer"
                className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-slate-300 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="p-6 space-y-5">
            <div className="flex items-center gap-3.5 p-4 rounded-2xl bg-white/[0.04] border border-blue-400/18">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-full object-cover shrink-0 ring-2 ring-cyan-400/40"
                />
              ) : (
                <div className="w-12 h-12 rounded-full bg-gradient-to-br from-blue-500 to-cyan-400 text-slate-950 font-black text-base flex items-center justify-center shrink-0">
                  {(user.displayName || user.email || 'M').charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-white truncate">
                  {user.displayName || 'Voyageur Mouv49'}
                </p>
                <p className="text-xs text-slate-400 truncate">
                  {user.email || 'Compte connecté'}
                </p>
                {isPro && (
                  <p className="text-[11px] font-semibold text-cyan-300 mt-0.5">
                    Accès Mouv49 Pro actif
                  </p>
                )}
              </div>
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            </div>

            <div className="divide-y divide-white/[0.08] border-y border-white/[0.08] text-xs">
              <div className="flex items-center justify-between py-3">
                <span className="flex items-center gap-2 text-slate-300">
                  <Cloud className="w-4 h-4 text-cyan-400" />
                  <span>Favoris synchronisés (réseau actif)</span>
                </span>
                <span className="font-bold text-cyan-300 tabular-nums">{cloudFavoritesCount}</span>
              </div>
              {mergedCount > 0 && (
                <div className="flex items-center justify-between py-3">
                  <span className="text-slate-300">Éléments locaux fusionnés</span>
                  <span className="font-bold text-emerald-300 tabular-nums">+{mergedCount}</span>
                </div>
              )}
              <div className="flex items-center justify-between py-3">
                <span className="text-slate-300">Statut de sauvegarde</span>
                <span className={`flex items-center gap-1.5 font-semibold ${badge.cls}`}>
                  {syncStatus === 'syncing' && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  {syncStatus === 'offline' && <WifiOff className="w-3.5 h-3.5" />}
                  {syncStatus === 'error' && <AlertCircle className="w-3.5 h-3.5" />}
                  {syncStatus === 'synced' && <CheckCircle2 className="w-3.5 h-3.5" />}
                  {badge.label}
                </span>
              </div>
            </div>

            {syncError && (
              <div className="px-3.5 py-2.5 rounded-xl bg-amber-500/12 border border-amber-400/25 text-xs text-amber-200">
                {syncError}
              </div>
            )}

            <p className="text-xs text-slate-400 leading-relaxed">
              Réseau et commune par défaut, favoris express, Mes Trajets, réglages carte 2D/3D, filtre Tram/Bus, thème TFT et son d’intro restent synchronisés automatiquement.
            </p>

            <button
              type="button"
              onClick={() => void onSignOut().then(onClose)}
              className="w-full min-h-[44px] py-2.5 rounded-full border border-rose-400/30 bg-rose-500/12 text-rose-200 text-xs font-semibold flex items-center justify-center gap-2 hover:bg-rose-500/20 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Se déconnecter (passer en invité)</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[1120] flex items-center justify-center bg-[#020612]/78 backdrop-blur-lg p-3 sm:p-5 overflow-y-auto"
      onClick={() => {
        if (allowDismiss) onClose();
      }}
    >
      {/* Ambient cobalt radial glow pools (Ref 2 atmosphere) */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="mouv-auth-glow absolute -top-24 -left-20 w-[420px] h-[420px] rounded-full bg-[#1D4ED8]/35 blur-[110px]" />
        <div className="mouv-auth-glow absolute -bottom-24 -right-20 w-[460px] h-[460px] rounded-full bg-[#0284C7]/28 blur-[120px]" />
      </div>

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Connexion Mouv49"
        onClick={(e) => e.stopPropagation()}
        className="mouv-sheet-in relative w-full max-w-[440px] md:max-w-[780px] my-auto rounded-[28px] bg-gradient-to-b from-[#0A1840]/92 via-[#060F2A]/96 to-[#04091B]/98 border border-blue-400/28 shadow-[0_32px_100px_rgba(2,6,23,0.9),0_0_55px_rgba(37,99,235,0.28)] text-slate-100 overflow-hidden"
      >
        {/* Top glowing edge line (Ref 2 cobalt rim highlight) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-cyan-300/70 to-transparent"
        />

        {/* Desktop split container with Ref 1 sliding diagonal cobalt panel */}
        <div className="relative grid grid-cols-1 md:grid-cols-12 min-h-[540px]">
          {/* Sliding diagonal cobalt welcome panel (Desktop md+, adapts side smoothly on Signin <-> Signup) */}
          <div
            aria-hidden="true"
            className={`hidden md:flex md:col-span-5 relative flex-col justify-between p-8 overflow-hidden transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              isSignup ? 'md:order-1' : 'md:order-2'
            }`}
          >
            {/* Diagonal cobalt wedge background (Ref 1 geometry transposed strictly to Mouv49 cobalt) */}
            <div
              className="absolute inset-0 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{
                background:
                  'linear-gradient(155deg, rgba(37,99,235,0.92) 0%, rgba(14,116,144,0.82) 52%, rgba(7,20,56,0.96) 100%)',
                clipPath: isSignup
                  ? 'polygon(0 0, 100% 0, 78% 100%, 0 100%)'
                  : 'polygon(22% 0, 100% 0, 100% 100%, 0 100%)',
              }}
            />
            <div className="absolute -bottom-16 -right-12 w-52 h-52 rounded-full bg-cyan-300/25 blur-3xl pointer-events-none" />

            <div className={`relative z-10 flex items-center gap-2.5 ${isSignup ? 'justify-start' : 'justify-end'}`}>
              <img
                src="/assets/logo-mouv49.svg"
                alt="Mouv49"
                className="h-7 w-auto drop-shadow-[0_2px_10px_rgba(2,6,23,0.45)]"
              />
            </div>

            <div key={`panel-${view}`} className={`relative z-10 space-y-3 ${isSignup ? 'text-left pr-6' : 'text-right pl-6'} ${staggerCls}`} style={{ ['--li' as string]: 1 }}>
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-cyan-200">
                Angers · Irigo & 9 réseaux
              </p>
              <h3 className="text-3xl font-black tracking-tight text-white leading-[1.08]">
                {isSignup ? 'BIENVENUE !' : isReset ? 'ON GÈRE.' : 'BON RETOUR !'}
              </h3>
              <p className="text-xs text-blue-100/85 leading-relaxed">
                {isSignup
                  ? 'Créez votre compte pour synchroniser favoris, arrêts, communes et préférences 3D sur tous vos appareils.'
                  : isReset
                  ? 'Un lien sécurisé vous sera envoyé immédiatement pour reprendre la route sur Mouv49.'
                  : 'Retrouvez vos lignes favorites, vos trajets enregistrés et votre vue 3D exactement comme vous l’avez laissée.'}
              </p>
            </div>

            <div className={`relative z-10 text-[11px] text-blue-100/75 flex items-center gap-1.5 ${isSignup ? 'justify-start' : 'justify-end'}`}>
              <ShieldCheck className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
              <span>Local-first · Cloud chiffré</span>
            </div>
          </div>

          {/* Primary interactive Auth Form column (Ref 2 hero cobalt card) */}
          <div
            className={`md:col-span-7 relative p-6 sm:p-7 flex flex-col justify-between ${
              isSignup ? 'md:order-2' : 'md:order-1'
            }`}
          >
            {/* Header row: compact eyebrow + Dodge toggle + Close */}
            <div className="flex items-center justify-between gap-2 mb-5">
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-gradient-to-br from-[#3B82F6] to-[#22D3EE] text-[10px] font-black text-slate-950 shadow-[0_0_16px_rgba(59,130,246,0.65)] shrink-0">
                  M
                </span>
                <span className="text-[11px] font-bold uppercase tracking-[0.22em] text-blue-200/85 truncate">
                  Mouv49
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  role="switch"
                  aria-checked={dodgeEnabled}
                  onClick={toggleDodge}
                  title="Activer ou désactiver le bouton fuyant quand le formulaire est incomplet"
                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-[10.5px] font-semibold text-slate-300 hover:text-white cursor-pointer transition-colors"
                >
                  <span>Esquive</span>
                  <span
                    className={`w-6 h-3.5 rounded-full p-0.5 transition-colors flex items-center ${
                      dodgeEnabled ? 'bg-blue-500 justify-end' : 'bg-white/20 justify-start'
                    }`}
                  >
                    <span className="w-2.5 h-2.5 rounded-full bg-white" />
                  </span>
                </button>

                {allowDismiss && (
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Fermer"
                    className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.14] flex items-center justify-center text-slate-300 hover:text-white transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Main animated view content */}
            <div className="flex-1 flex flex-col justify-center space-y-4">
              {/* Heading & witty Ref 2 subtitle */}
              <div key={`head-${view}`} className={staggerCls} style={{ ['--li' as string]: 0 }}>
                {isReset && (
                  <button
                    type="button"
                    onClick={() => switchView('signin')}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300 hover:text-cyan-200 mb-2 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Retour à la connexion</span>
                  </button>
                )}
                <h2 className="text-[22px] sm:text-[25px] font-black tracking-tight text-white leading-tight">
                  {isSignup ? 'Créer un compte' : isReset ? 'Mot de passe oublié' : 'Bon retour'}
                </h2>
                <p className="text-xs text-blue-100/65 mt-1 leading-relaxed">
                  {formComplete
                    ? 'Formulaire complet — le bouton ne bouge plus.'
                    : isSignup
                    ? 'Complétez vos identifiants pour apprivoiser le bouton d’inscription.'
                    : isReset
                    ? 'Saisissez votre adresse e-mail pour recevoir un lien sécurisé.'
                    : 'Ce bouton est timide. Remplissez le formulaire et il arrêtera de fuir.'}
                </p>
              </div>

              {sessionExpired && (
                <div className="px-3.5 py-2.5 rounded-2xl bg-amber-500/12 border border-amber-400/30 text-xs text-amber-100 leading-relaxed">
                  Votre session a expiré. Reconnectez-vous pour la synchronisation cloud, ou continuez en mode invité sans perdre vos favoris locaux.
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-3 rounded-2xl bg-rose-500/14 border border-rose-400/35 text-xs text-rose-100"
                >
                  <AlertCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {infoMsg && (
                <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-emerald-500/14 border border-emerald-400/35 text-xs text-emerald-100">
                  <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                  <span>{infoMsg}</span>
                </div>
              )}

              {/* Forms with Ref 2 glowing pill inputs + right check circles + Ref 1 staggered blur-slide */}
              {view === 'signin' && (
                <form key="form-signin" onSubmit={handleEmailSignIn} className="space-y-3" noValidate>
                  <div className={`space-y-1.5 ${staggerCls}`} style={{ ['--li' as string]: 1 }}>
                    <label htmlFor="auth-email" className="block text-[11.5px] font-medium text-blue-100/75 px-1">
                      Adresse e-mail
                    </label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-blue-300/65" />
                      <input
                        id="auth-email"
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="prenom@exemple.fr"
                        className={`w-full min-h-[44px] pl-10 pr-10 rounded-full bg-[#091538]/85 border text-sm text-white placeholder-slate-500 focus:outline-none transition-all ${
                          isEmailValid
                            ? 'border-blue-400/75 shadow-[0_0_0_3px_rgba(59,130,246,0.16)]'
                            : 'border-white/12 focus:border-blue-400/75 focus:shadow-[0_0_0_3px_rgba(59,130,246,0.18)]'
                        }`}
                      />
                      {isEmailValid && (
                        <span
                          aria-hidden="true"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-gradient-to-br from-blue-400 to-cyan-300 text-slate-950 flex items-center justify-center shadow-[0_0_12px_rgba(56,189,248,0.55)]"
                        >
                          <Check className="w-3.5 h-3.5" strokeWidth={3} />
                        </span>
                      )}
                    </div>
                  </div>

                  <div className={`space-y-1.5 ${staggerCls}`} style={{ ['--li' as string]: 2 }}>
                    <div className="flex items-center justify-between px-1">
                      <label htmlFor="auth-password" className="text-[11.5px] font-medium text-blue-100/75">
                        Mot de passe
                      </label>
                      <button
                        type="button"
                        onClick={() => switchView('reset')}
                        className="text-[11px] font-semibold text-blue-300 hover:text-cyan-200 cursor-pointer"
                      >
                        Oublié ?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-blue-300/65" />
                      <input
                        id="auth-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Votre mot de passe"
                        className={`w-full min-h-[44px] pl-10 pr-11 rounded-full bg-[#091538]/85 border text-sm text-white placeholder-slate-500 focus:outline-none transition-all ${
                          isPasswordPresent
                            ? 'border-blue-400/75 shadow-[0_0_0_3px_rgba(59,130,246,0.16)]'
                            : 'border-white/12 focus:border-blue-400/75 focus:shadow-[0_0_0_3px_rgba(59,130,246,0.18)]'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Masquer' : 'Afficher'}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className={staggerCls} style={{ ['--li' as string]: 3 }}>
                    {renderRunawaySubmit('Se connecter')}
                  </div>
                </form>
              )}

              {view === 'signup' && (
                <form key="form-signup" onSubmit={handleEmailSignUp} className="space-y-2.5" noValidate>
                  <div className={`space-y-1 ${staggerCls}`} style={{ ['--li' as string]: 1 }}>
                    <label htmlFor="signup-name" className="block text-[11px] font-medium text-blue-100/75 px-1">
                      Prénom ou pseudo (optionnel)
                    </label>
                    <div className="relative">
                      <UserIcon className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-blue-300/65" />
                      <input
                        id="signup-name"
                        type="text"
                        autoComplete="name"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Ex. Camille"
                        className="w-full min-h-[42px] pl-10 pr-10 rounded-full bg-[#091538]/85 border border-white/12 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-400/75 focus:shadow-[0_0_0_3px_rgba(59,130,246,0.18)] transition-all"
                      />
                      {isNameValid && (
                        <span
                          aria-hidden="true"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-gradient-to-br from-blue-400 to-cyan-300 text-slate-950 flex items-center justify-center"
                        >
                          <Check className="w-3 h-3" strokeWidth={3} />
                        </span>
                      )}
                    </div>
                  </div>

                  <div className={`space-y-1 ${staggerCls}`} style={{ ['--li' as string]: 2 }}>
                    <label htmlFor="signup-email" className="block text-[11px] font-medium text-blue-100/75 px-1">
                      Adresse e-mail
                    </label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-blue-300/65" />
                      <input
                        id="signup-email"
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="prenom@exemple.fr"
                        className={`w-full min-h-[42px] pl-10 pr-10 rounded-full bg-[#091538]/85 border text-sm text-white placeholder-slate-500 focus:outline-none transition-all ${
                          isEmailValid
                            ? 'border-blue-400/75 shadow-[0_0_0_3px_rgba(59,130,246,0.16)]'
                            : 'border-white/12 focus:border-blue-400/75 focus:shadow-[0_0_0_3px_rgba(59,130,246,0.18)]'
                        }`}
                      />
                      {isEmailValid && (
                        <span
                          aria-hidden="true"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-gradient-to-br from-blue-400 to-cyan-300 text-slate-950 flex items-center justify-center"
                        >
                          <Check className="w-3 h-3" strokeWidth={3} />
                        </span>
                      )}
                    </div>
                  </div>

                  <div className={`grid grid-cols-1 sm:grid-cols-2 gap-2.5 ${staggerCls}`} style={{ ['--li' as string]: 3 }}>
                    <div className="space-y-1">
                      <label htmlFor="signup-password" className="block text-[11px] font-medium text-blue-100/75 px-1">
                        Mot de passe (6+ car.)
                      </label>
                      <div className="relative">
                        <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-blue-300/65" />
                        <input
                          id="signup-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="6+ caractères"
                          className="w-full min-h-[42px] pl-9 pr-9 rounded-full bg-[#091538]/85 border border-white/12 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-400/75 transition-all"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? 'Masquer' : 'Afficher'}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="signup-confirm" className="block text-[11px] font-medium text-blue-100/75 px-1">
                        Confirmation
                      </label>
                      <div className="relative">
                        <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-blue-300/65" />
                        <input
                          id="signup-confirm"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Confirmer"
                          className={`w-full min-h-[42px] pl-9 pr-9 rounded-full bg-[#091538]/85 border text-xs text-white placeholder-slate-500 focus:outline-none transition-all ${
                            isPasswordValid
                              ? 'border-blue-400/75 shadow-[0_0_0_3px_rgba(59,130,246,0.16)]'
                              : 'border-white/12 focus:border-blue-400/75'
                          }`}
                        />
                        {isPasswordValid && (
                          <span
                            aria-hidden="true"
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-gradient-to-br from-blue-400 to-cyan-300 text-slate-950 flex items-center justify-center"
                          >
                            <Check className="w-3 h-3" strokeWidth={3} />
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className={staggerCls} style={{ ['--li' as string]: 4 }}>
                    {renderRunawaySubmit('Créer mon compte')}
                  </div>
                </form>
              )}

              {view === 'reset' && (
                <form key="form-reset" onSubmit={handlePasswordReset} className="space-y-3" noValidate>
                  <div className={`space-y-1.5 ${staggerCls}`} style={{ ['--li' as string]: 1 }}>
                    <label htmlFor="reset-email" className="block text-[11.5px] font-medium text-blue-100/75 px-1">
                      Adresse e-mail
                    </label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-blue-300/65" />
                      <input
                        id="reset-email"
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="prenom@exemple.fr"
                        className={`w-full min-h-[44px] pl-10 pr-10 rounded-full bg-[#091538]/85 border text-sm text-white placeholder-slate-500 focus:outline-none transition-all ${
                          isEmailValid
                            ? 'border-blue-400/75 shadow-[0_0_0_3px_rgba(59,130,246,0.16)]'
                            : 'border-white/12 focus:border-blue-400/75 focus:shadow-[0_0_0_3px_rgba(59,130,246,0.18)]'
                        }`}
                      />
                      {isEmailValid && (
                        <span
                          aria-hidden="true"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-gradient-to-br from-blue-400 to-cyan-300 text-slate-950 flex items-center justify-center"
                        >
                          <Check className="w-3.5 h-3.5" strokeWidth={3} />
                        </span>
                      )}
                    </div>
                  </div>
                  <div className={staggerCls} style={{ ['--li' as string]: 2 }}>
                    {renderRunawaySubmit('Envoyer le lien')}
                  </div>
                </form>
              )}

              {/* Google OAuth + Guest quick actions */}
              {!isReset && (
                <div className="space-y-2.5 pt-1">
                  <div className="flex items-center gap-3 text-[10.5px] text-slate-400">
                    <span className="h-px flex-1 bg-white/[0.08]" />
                    <span>ou continuer avec</span>
                    <span className="h-px flex-1 bg-white/[0.08]" />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleGoogleLogin()}
                      className="min-h-[42px] py-2 px-3.5 rounded-full bg-white text-slate-900 hover:bg-slate-100 text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                        <path fill="#4285F4" d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97z" />
                        <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z" />
                        <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z" />
                        <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z" />
                      </svg>
                      <span>Google</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleGuestContinue}
                      className="min-h-[42px] py-2 px-3.5 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/12 text-slate-200 text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <Laptop className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                      <span>{isGuest ? 'Mode invité' : 'Invité local'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Bottom mode switch link (Ref 1 + Ref 2 clean centered footer) */}
            {!isReset && (
              <div className="pt-4 mt-4 border-t border-white/[0.08] flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-400">
                  {isSignup ? 'Déjà inscrit ?' : 'Nouveau ici ?'}
                  {' '}
                  <button
                    type="button"
                    onClick={() => switchView(isSignup ? 'signin' : 'signup')}
                    className="font-bold text-blue-300 hover:text-cyan-200 underline underline-offset-4 cursor-pointer"
                  >
                    {isSignup ? 'Se connecter' : 'Créer un compte'}
                  </button>
                </span>

                <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-slate-500">
                  <ShieldCheck className="w-3.5 h-3.5 text-cyan-400/80" />
                  <span>Session persistante</span>
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
