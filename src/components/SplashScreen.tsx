import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import {
  getSplashSoundEnabled,
  playSplashIntroSound,
  setSplashSoundEnabled,
} from '../utils/splashAudio';

interface SplashScreenProps {
  onFinish: () => void;
  soundEnabled?: boolean;
  onToggleSound?: (enabled: boolean) => void;
}

const SKIP_VISIBLE_MS = 1000;
const EXIT_START_MS = 3850;
const UNMOUNT_MS = 4320;
const REDUCED_MOTION_MS = 480;

const SEQUENTIAL_STOPS: Array<{ x: number; y: number; delay: string; r: number }> = [
  { x: 165, y: 690, delay: '380ms', r: 4.5 },
  { x: 280, y: 565, delay: '640ms', r: 4.2 },
  { x: 825, y: 205, delay: '520ms', r: 4.4 },
  { x: 695, y: 295, delay: '780ms', r: 4.2 },
  { x: 245, y: 175, delay: '620ms', r: 4 },
  { x: 365, y: 315, delay: '920ms', r: 4.2 },
  { x: 430, y: 495, delay: '1120ms', r: 3.6 },
  { x: 612, y: 590, delay: '1260ms', r: 3.6 },
];

export const SplashScreen: React.FC<SplashScreenProps> = ({
  onFinish,
  soundEnabled: propSoundEnabled,
  onToggleSound,
}) => {
  const [exiting, setExiting] = useState(false);
  const [canSkip, setCanSkip] = useState(false);
  const [localSoundOn, setLocalSoundOn] = useState<boolean>(() =>
    propSoundEnabled != null ? propSoundEnabled : getSplashSoundEnabled()
  );
  const finishedRef = useRef(false);
  const stopAudioRef = useRef<(() => void) | null>(null);

  const isSoundOn = propSoundEnabled != null ? propSoundEnabled : localSoundOn;

  const triggerExit = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    stopAudioRef.current?.();
    setExiting(true);
    window.setTimeout(() => {
      onFinish();
    }, 450);
  }, [onFinish]);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      const doneTimer = window.setTimeout(() => {
        if (!finishedRef.current) {
          finishedRef.current = true;
          onFinish();
        }
      }, REDUCED_MOTION_MS);
      return () => window.clearTimeout(doneTimer);
    }

    if (isSoundOn) {
      stopAudioRef.current = playSplashIntroSound(false);
    }

    const skipTimer = window.setTimeout(() => setCanSkip(true), SKIP_VISIBLE_MS);
    const exitTimer = window.setTimeout(() => setExiting(true), EXIT_START_MS);
    const unmountTimer = window.setTimeout(() => {
      if (!finishedRef.current) {
        finishedRef.current = true;
        onFinish();
      }
    }, UNMOUNT_MS);

    return () => {
      window.clearTimeout(skipTimer);
      window.clearTimeout(exitTimer);
      window.clearTimeout(unmountTimer);
      stopAudioRef.current?.();
    };
  }, [onFinish]);

  const handleToggleMute = () => {
    const next = !isSoundOn;
    setLocalSoundOn(next);
    setSplashSoundEnabled(next);
    onToggleSound?.(next);
    if (!next) {
      stopAudioRef.current?.();
      stopAudioRef.current = null;
    } else {
      stopAudioRef.current = playSplashIntroSound(false);
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Chargement de Mouv49"
      className={`mouv-splash-root fixed inset-0 z-[2000] w-full overflow-hidden flex flex-col items-center justify-center bg-[#090E1A] ${
        exiting ? 'mouv-splash-exit pointer-events-none' : 'pointer-events-auto'
      }`}
      style={{ height: '100dvh' }}
    >
      {/* Ambient radial vignette matching Tracé night palette */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(14, 165, 233, 0.16) 0%, rgba(34, 211, 238, 0.08) 26%, rgba(9, 14, 26, 0) 68%)',
        }}
      />

      {/* Full-viewport choreographed transit SVG */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1000 1000"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 w-full h-full pointer-events-none"
      >
        <defs>
          <linearGradient id="mouvArcGradA" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#22D3EE" stopOpacity="0.12" />
            <stop offset="55%" stopColor="#22D3EE" stopOpacity="0.96" />
            <stop offset="100%" stopColor="#0EA5E9" stopOpacity="1" />
          </linearGradient>
          <linearGradient id="mouvArcGradB" x1="100%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#0EA5E9" stopOpacity="0.12" />
            <stop offset="55%" stopColor="#38BDF8" stopOpacity="0.94" />
            <stop offset="100%" stopColor="#22D3EE" stopOpacity="1" />
          </linearGradient>
          <linearGradient id="mouvArcGradC" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#67E8F9" stopOpacity="0.12" />
            <stop offset="55%" stopColor="#0EA5E9" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#38BDF8" stopOpacity="1" />
          </linearGradient>
        </defs>

        {/* Subtle geometric radar rings radiating from hub */}
        <g transform="translate(500 415)" fill="none">
          <circle r="130" stroke="#22D3EE" strokeOpacity="0.09" strokeWidth="1" className="mouv-splash-radar-ring" style={{ animationDelay: '200ms' }} />
          <circle r="245" stroke="#0EA5E9" strokeOpacity="0.07" strokeWidth="1" className="mouv-splash-radar-ring" style={{ animationDelay: '480ms' }} />
          <circle r="365" stroke="#38BDF8" strokeOpacity="0.05" strokeWidth="1" strokeDasharray="4 10" className="mouv-splash-radar-ring" style={{ animationDelay: '780ms' }} />
        </g>

        {/* Background subtle curved transport network lines */}
        <g fill="none" stroke="#47618A" strokeLinecap="round" strokeLinejoin="round">
          <path d="M -60 220 C 160 240, 290 360, 500 415 C 690 465, 840 310, 1060 280" strokeWidth="1.35" strokeOpacity="0.22" pathLength="1" className="mouv-splash-grid-line" style={{ animationDelay: '0ms' }} />
          <path d="M -40 760 C 190 700, 310 580, 500 415 C 660 275, 760 150, 960 -20" strokeWidth="1.25" strokeOpacity="0.19" pathLength="1" className="mouv-splash-grid-line" style={{ animationDelay: '100ms' }} />
          <path d="M 110 -40 C 170 190, 260 310, 420 500 C 560 665, 760 720, 1050 790" strokeWidth="1.2" strokeOpacity="0.17" pathLength="1" className="mouv-splash-grid-line" style={{ animationDelay: '180ms' }} />
          <path d="M -30 510 C 150 515, 290 540, 455 595 C 660 665, 820 630, 1050 535" strokeWidth="1.15" strokeOpacity="0.16" pathLength="1" className="mouv-splash-grid-line" style={{ animationDelay: '260ms' }} />
          <path d="M 790 -30 C 760 200, 680 320, 585 480 C 495 630, 430 790, 415 1040" strokeWidth="1.15" strokeOpacity="0.15" pathLength="1" className="mouv-splash-grid-line" style={{ animationDelay: '340ms' }} />
          <path d="M 240 1040 C 260 800, 320 650, 440 480 C 540 340, 690 220, 1040 120" strokeWidth="1.05" strokeOpacity="0.13" pathLength="1" className="mouv-splash-grid-line" style={{ animationDelay: '220ms' }} />
        </g>

        {/* 3 Luminous correspondence arcs converging to the center hub */}
        <g fill="none" strokeLinecap="round">
          <path d="M -40 810 C 140 720, 290 505, 500 415" stroke="#22D3EE" strokeWidth="11" strokeOpacity="0.14" pathLength="1" className="mouv-splash-arc" style={{ animationDelay: '160ms' }} />
          <path d="M 1030 140 C 830 185, 675 290, 500 415" stroke="#0EA5E9" strokeWidth="11" strokeOpacity="0.14" pathLength="1" className="mouv-splash-arc" style={{ animationDelay: '340ms' }} />
          <path d="M 140 12 C 235 205, 345 345, 500 415" stroke="#38BDF8" strokeWidth="9" strokeOpacity="0.12" pathLength="1" className="mouv-splash-arc" style={{ animationDelay: '520ms' }} />

          <path d="M -40 810 C 140 720, 290 505, 500 415" stroke="url(#mouvArcGradA)" strokeWidth="2.9" pathLength="1" className="mouv-splash-arc" style={{ animationDelay: '160ms' }} />
          <path d="M 1030 140 C 830 185, 675 290, 500 415" stroke="url(#mouvArcGradB)" strokeWidth="2.7" pathLength="1" className="mouv-splash-arc" style={{ animationDelay: '340ms' }} />
          <path d="M 140 12 C 235 205, 345 345, 500 415" stroke="url(#mouvArcGradC)" strokeWidth="2.3" pathLength="1" className="mouv-splash-arc" style={{ animationDelay: '520ms' }} />
        </g>

        {/* Sequential lighting station dots */}
        <g>
          {SEQUENTIAL_STOPS.map((st, idx) => (
            <g key={idx} transform={`translate(${st.x} ${st.y})`}>
              <circle
                r={st.r * 2.4}
                fill="#22D3EE"
                fillOpacity="0.16"
                className="mouv-splash-stop-dot"
                style={{ animationDelay: st.delay }}
              />
              <circle
                r={st.r}
                fill="#090E1A"
                stroke="#38BDF8"
                strokeWidth="1.8"
                className="mouv-splash-stop-dot"
                style={{ animationDelay: st.delay }}
              />
            </g>
          ))}
        </g>

        {/* Pulsing station convergence hub */}
        <g transform="translate(500 415)">
          <circle r="13" fill="none" stroke="#22D3EE" strokeWidth="1.6" className="mouv-splash-pulse-ring" />
          <circle r="13" fill="none" stroke="#0EA5E9" strokeWidth="1.2" className="mouv-splash-pulse-ring mouv-splash-pulse-ring-delay" />
          <circle r="7.5" fill="#090E1A" stroke="#22D3EE" strokeWidth="2.5" className="mouv-splash-hub-dot" />
          <circle r="3" fill="#E0F2FE" className="mouv-splash-hub-dot" />
        </g>
      </svg>

      {/* Direct typography with diagonal cyan shimmer — no white card */}
      <div className="relative z-10 mt-14 flex flex-col items-center text-center select-none">
        <div
          aria-hidden="true"
          className="mouv-splash-halo absolute -inset-x-14 -inset-y-8 rounded-full pointer-events-none"
          style={{
            background:
              'radial-gradient(ellipse at center, rgba(34, 211, 238, 0.28) 0%, rgba(14, 165, 233, 0.12) 45%, rgba(9, 14, 26, 0) 75%)',
          }}
        />

        <div className="relative overflow-hidden px-3 py-1 flex flex-col items-center gap-3">
          <img
            src="/assets/icon-mouv49.svg"
            alt=""
            aria-hidden="true"
            className="mouv-splash-wordmark w-14 h-14 sm:w-16 sm:h-16 rounded-2xl shadow-[0_12px_36px_rgba(0,229,255,0.22)]"
          />
          <h1 className="mouv-splash-wordmark relative flex items-baseline gap-0.5 text-[50px] sm:text-[60px] font-extrabold leading-none tracking-[-0.045em]">
            <span className="text-slate-50">Mouv</span>
            <span
              className="bg-clip-text text-transparent font-black tracking-[-0.03em] tabular-nums"
              style={{
                backgroundImage: 'linear-gradient(135deg, #22D3EE 0%, #0EA5E9 100%)',
              }}
            >
              49
            </span>
          </h1>
          <div aria-hidden="true" className="mouv-splash-shimmer pointer-events-none absolute inset-0" />
        </div>

        <p className="mouv-splash-subtitle relative mt-3 text-[11.5px] sm:text-[12.5px] font-bold uppercase tracking-[0.34em] text-cyan-200/85">
          RÉSEAU &amp; DIRECT
        </p>

        {/* Subtle progress hairline synced with 4.3s intro */}
        <div className="mt-6 w-28 h-[2px] rounded-full bg-white/10 overflow-hidden">
          <div className="h-full rounded-full bg-gradient-to-r from-[#0EA5E9] to-[#22D3EE] mouv-splash-progress" />
        </div>
      </div>

      {/* Top-right sound mute toggle */}
      <button
        type="button"
        onClick={handleToggleMute}
        aria-label={isSoundOn ? 'Couper le son d’ouverture' : 'Activer le son d’ouverture'}
        title={isSoundOn ? 'Son activé' : 'Son coupé'}
        className="absolute right-4 z-20 w-10 h-10 rounded-full bg-white/5 hover:bg-white/10 border border-white/12 text-slate-300 hover:text-white backdrop-blur-md flex items-center justify-center transition-colors cursor-pointer"
        style={{ top: 'max(1rem, env(safe-area-inset-top))' }}
      >
        {isSoundOn ? <Volume2 className="w-4 h-4 text-cyan-300" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
      </button>

      {/* Discreet Skip button visible after 1s */}
      <button
        type="button"
        onClick={triggerExit}
        className={`absolute right-5 z-20 px-4 py-1.5 rounded-full bg-white/8 hover:bg-white/15 border border-white/15 text-[11px] font-semibold text-slate-200 backdrop-blur-md transition-all duration-300 cursor-pointer ${
          canSkip ? 'opacity-100 translate-y-0 pointer-events-auto' : 'opacity-0 translate-y-2 pointer-events-none'
        }`}
        style={{ bottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}
      >
        Passer
      </button>
    </div>
  );
};
