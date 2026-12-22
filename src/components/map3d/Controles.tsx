import React, { useEffect, useRef, useState } from 'react';
import {
  Layers,
  Bus,
  MapPin,
  Route as RouteIcon,
  Moon,
  Sun,
  Clock,
  Crosshair,
  Map as MapIcon,
  MessageSquare,
  Radar,
  Search,
  LocateFixed,
  Store,
} from 'lucide-react';
import { ThemeMode } from '../../types';
import { MAP_MAX_PITCH, MAP_MAX_ZOOM, MAP_MIN_ZOOM } from './mapEngine';
import { ServiceDayMode } from './vehicleBodyRules';
import { FleetBodyStats } from './VehiculeLayer';

interface ControlesProps {
  is2D: boolean;
  onToggle2D: () => void;
  mapBearing: number;
  onZoomSliderChange: (zoom: number) => void;
  registerZoomSync: (cb: ((zoom: number) => void) | null) => void;
  initialZoom?: number;
  onPitchSliderChange?: (pitch: number) => void;
  onSelectPitchPreset: (pitch: number) => void;
  registerPitchSync: (cb: ((pitch: number) => void) | null) => void;
  initialPitch?: number;
  onBearingChange: (bearing: number) => void;
  onResetNorth: () => void;
  registerBearingSync: (cb: ((bearing: number) => void) | null) => void;
  onRecenterCompass: () => void;
  onLocateMe: () => void;
  onOpenRadar?: () => void;
  locating: boolean;
  hasSelectedVehicle: boolean;
  followingVehicle: boolean;
  onToggleFollowVehicle: () => void;
  showVehicles: boolean;
  onToggleVehicles: () => void;
  showStops: boolean;
  onToggleStops: () => void;
  showRouteTrace: boolean;
  onToggleRouteTrace: () => void;
  showCommunes: boolean;
  onToggleCommunes: () => void;
  showPois?: boolean;
  onTogglePois?: () => void;
  onOpenAssistant?: () => void;
  darkMode: boolean;
  themeMode: ThemeMode;
  onSelectThemeMode: (mode: ThemeMode) => void;
  serviceDayMode?: ServiceDayMode;
  onSelectServiceDayMode?: (mode: ServiceDayMode) => void;
  fleetBodyStats?: FleetBodyStats | null;
}

const PILL_GLASS =
  'pointer-events-auto w-[46px] rounded-full bg-[#3B6EE8]/42 backdrop-blur-2xl border border-white/28 shadow-[0_14px_34px_rgba(3,10,36,0.52)] flex flex-col items-center select-none';

/**
 * Red/white north-up compass needle matching the Tracé reference pill.
 */
const CompassNeedle: React.FC<{ bearing: number }> = ({ bearing }) => (
  <svg
    viewBox="0 0 24 24"
    className="w-[18px] h-[18px] transition-transform duration-150"
    style={{ transform: `rotate(${-bearing}deg)` }}
    aria-hidden="true"
  >
    <polygon points="12,2.5 15.8,12 8.2,12" fill="#EF4444" />
    <polygon points="12,21.5 15.8,12 8.2,12" fill="#F8FAFC" fillOpacity="0.92" />
    <circle cx="12" cy="12" r="1.4" fill="#0F172A" />
  </svg>
);

export const Controles: React.FC<ControlesProps> = ({
  is2D,
  onToggle2D,
  mapBearing,
  onZoomSliderChange,
  registerZoomSync,
  initialZoom = 16.2,
  onPitchSliderChange,
  onSelectPitchPreset,
  registerPitchSync,
  initialPitch = 56,
  onBearingChange,
  onResetNorth,
  registerBearingSync,
  onRecenterCompass,
  onLocateMe,
  onOpenRadar,
  locating,
  hasSelectedVehicle,
  followingVehicle,
  onToggleFollowVehicle,
  showVehicles,
  onToggleVehicles,
  showStops,
  onToggleStops,
  showRouteTrace,
  onToggleRouteTrace,
  showCommunes,
  onToggleCommunes,
  showPois = true,
  onTogglePois,
  onOpenAssistant,
  darkMode,
  themeMode,
  onSelectThemeMode,
  serviceDayMode = 'auto',
  onSelectServiceDayMode,
  fleetBodyStats,
}) => {
  const [layersOpen, setLayersOpen] = useState(false);

  // Imperative refs keep continuous vertical zoom & tilt sliders at 60 FPS with ZERO React setState per tick
  const trackRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const currentZoomRef = useRef(initialZoom);

  const pitchLabelRef = useRef<HTMLSpanElement | null>(null);
  const pitchTrackRef = useRef<HTMLDivElement | null>(null);
  const pitchThumbRef = useRef<HTMLDivElement | null>(null);
  const pitchFillRef = useRef<HTMLDivElement | null>(null);
  const pitchDraggingRef = useRef(false);
  const pitchPresetBtnRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const currentPitchRef = useRef(initialPitch);

  const dialRef = useRef<HTMLDivElement | null>(null);
  const dialRingRef = useRef<HTMLDivElement | null>(null);
  const bearingLabelRef = useRef<HTMLSpanElement | null>(null);
  const dialDraggingRef = useRef(false);
  const dialStartAngleRef = useRef(0);
  const dialStartBearingRef = useRef(0);
  const dialMovedRef = useRef(false);
  const lastDialTapRef = useRef(0);
  const currentBearingRef = useRef(mapBearing);

  const PITCH_MAX_SLIDER = Math.min(85, MAP_MAX_PITCH);
  const PITCH_PRESETS = [
    { pitch: 0, label: '2D' },
    { pitch: 45, label: '45°' },
    { pitch: 65, label: '3D' },
    { pitch: 80, label: '80°' },
  ] as const;

  const applyThumbPosition = (zoom: number) => {
    currentZoomRef.current = zoom;
    const thumb = thumbRef.current;
    if (!thumb) return;
    const norm = Math.max(0, Math.min(1, (zoom - MAP_MIN_ZOOM) / (MAP_MAX_ZOOM - MAP_MIN_ZOOM)));
    // norm=1 (maxZoom) sits at top (0%), norm=0 (minZoom) sits at bottom (100%)
    const pct = (1 - norm) * 100;
    thumb.style.top = `${pct.toFixed(2)}%`;
  };

  const applyPitchUi = (pitch: number) => {
    const clamped = Math.max(0, Math.min(PITCH_MAX_SLIDER, pitch));
    currentPitchRef.current = clamped;
    const pct = (clamped / PITCH_MAX_SLIDER) * 100;
    if (pitchLabelRef.current) {
      pitchLabelRef.current.textContent = `${Math.round(clamped)}°`;
    }
    if (pitchThumbRef.current) {
      pitchThumbRef.current.style.left = `${pct.toFixed(1)}%`;
    }
    if (pitchFillRef.current) {
      pitchFillRef.current.style.width = `${pct.toFixed(1)}%`;
    }
    const nearest = PITCH_PRESETS.reduce((best, cur) =>
      Math.abs(cur.pitch - clamped) < Math.abs(best.pitch - clamped) ? cur : best
    );
    for (const preset of PITCH_PRESETS) {
      const btn = pitchPresetBtnRefs.current[preset.pitch];
      if (!btn) continue;
      const active = preset.pitch === nearest.pitch;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      if (active) {
        btn.className =
          'py-1 rounded-md text-[9.5px] font-extrabold tracking-tight bg-cyan-300 text-slate-950 shadow-[0_0_10px_rgba(34,211,238,0.45)] transition-all duration-150 active:scale-[0.96] cursor-pointer';
      } else {
        btn.className =
          'py-1 rounded-md text-[9.5px] font-bold tracking-tight bg-white/10 text-white/85 hover:bg-white/20 transition-all duration-150 active:scale-[0.96] cursor-pointer';
      }
    }
  };

  const applyBearingUi = (bearing: number) => {
    const norm = ((bearing % 360) + 360) % 360;
    currentBearingRef.current = norm;
    if (dialRingRef.current) {
      dialRingRef.current.style.transform = `rotate(${(-norm).toFixed(1)}deg)`;
    }
    if (bearingLabelRef.current) {
      const rounded = Math.round(norm) % 360;
      bearingLabelRef.current.textContent = `${rounded}°`;
    }
  };

  useEffect(() => {
    applyThumbPosition(currentZoomRef.current);
    registerZoomSync((z: number) => {
      if (!draggingRef.current) {
        applyThumbPosition(z);
      }
    });
    return () => registerZoomSync(null);
  }, [registerZoomSync]);

  useEffect(() => {
    applyPitchUi(currentPitchRef.current);
    registerPitchSync((p: number) => {
      if (!pitchDraggingRef.current) {
        applyPitchUi(p);
      }
    });
    return () => registerPitchSync(null);
  }, [registerPitchSync]);

  useEffect(() => {
    applyBearingUi(currentBearingRef.current);
    registerBearingSync((b: number) => {
      if (!dialDraggingRef.current) {
        applyBearingUi(b);
      }
    });
    return () => registerBearingSync(null);
  }, [registerBearingSync]);

  const computeZoomFromPointer = (clientY: number): number | null => {
    const track = trackRef.current;
    if (!track) return null;
    const rect = track.getBoundingClientRect();
    if (rect.height <= 0) return null;
    const rel = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const norm = 1 - rel;
    return MAP_MIN_ZOOM + norm * (MAP_MAX_ZOOM - MAP_MIN_ZOOM);
  };

  const handleSliderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    draggingRef.current = true;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    const z = computeZoomFromPointer(e.clientY);
    if (z != null) {
      applyThumbPosition(z);
      onZoomSliderChange(z);
    }
  };

  const handleSliderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    e.stopPropagation();
    const z = computeZoomFromPointer(e.clientY);
    if (z != null) {
      applyThumbPosition(z);
      onZoomSliderChange(z);
    }
  };

  const handleSliderPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
  };

  const handleLoupeStep = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const next = currentZoomRef.current >= MAP_MAX_ZOOM - 0.8
      ? Math.max(MAP_MIN_ZOOM, 14.5)
      : Math.min(MAP_MAX_ZOOM, currentZoomRef.current + 1.0);
    applyThumbPosition(next);
    onZoomSliderChange(next);
  };

  const computeDialAngleDeg = (clientX: number, clientY: number): number | null => {
    const el = dialRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI;
  };

  const handleDialPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const angle = computeDialAngleDeg(e.clientX, e.clientY);
    if (angle == null) return;
    dialDraggingRef.current = true;
    dialMovedRef.current = false;
    dialStartAngleRef.current = angle;
    dialStartBearingRef.current = currentBearingRef.current;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handleDialPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dialDraggingRef.current) return;
    e.stopPropagation();
    const angle = computeDialAngleDeg(e.clientX, e.clientY);
    if (angle == null) return;
    let delta = angle - dialStartAngleRef.current;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    if (Math.abs(delta) > 2.5) dialMovedRef.current = true;
    const nextBearing = ((dialStartBearingRef.current - delta) % 360 + 360) % 360;
    applyBearingUi(nextBearing);
    onBearingChange(nextBearing);
  };

  const handleDialPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dialDraggingRef.current) return;
    dialDraggingRef.current = false;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    if (!dialMovedRef.current) {
      const now = Date.now();
      if (now - lastDialTapRef.current < 320) {
        lastDialTapRef.current = 0;
        applyBearingUi(0);
        onResetNorth();
      } else {
        lastDialTapRef.current = now;
      }
    }
  };

  return (
    <>
      {/* Two vertical cobalt glass pills on the right edge + compact 360° dial & 2D/45°/3D preset block beside Pill 1 */}
      <div
        className="fixed right-2.5 z-20 flex flex-col items-end gap-2.5 pointer-events-none"
        style={{ bottom: 'max(5.2rem, calc(env(safe-area-inset-bottom) + 4.65rem))' }}
      >
        <div className="flex items-end gap-1.5 pointer-events-none">
          {/* Compact 360° touch rotation dial + 2D (0°) / 45° / 3D (65°) / 80° presets */}
          <div
            role="group"
            aria-label="Orientation 360° et inclinaison 3D"
            className="pointer-events-auto w-[116px] p-1.5 rounded-2xl bg-[#1E3A8A]/58 backdrop-blur-2xl border border-white/25 shadow-[0_14px_32px_rgba(3,10,36,0.52)] flex flex-col items-center gap-1 select-none"
          >
            <div className="w-full flex items-center justify-between px-0.5 text-[9px] font-bold leading-none">
              <span className="text-white/75 uppercase tracking-wider">Boussole</span>
              <span ref={pitchLabelRef} className="text-cyan-200 tabular-nums">
                {Math.round(initialPitch)}°
              </span>
            </div>

            <div
              ref={dialRef}
              onPointerDown={handleDialPointerDown}
              onPointerMove={handleDialPointerMove}
              onPointerUp={handleDialPointerUp}
              onPointerCancel={handleDialPointerUp}
              title="Glisser pour tourner la carte à 360° · Double-tap pour remettre au Nord"
              aria-label="Molette tactile de rotation 360 degrés"
              className="relative w-[58px] h-[58px] rounded-full bg-slate-950/65 border border-white/22 shadow-inner flex items-center justify-center cursor-grab active:cursor-grabbing touch-none"
            >
              {/* Rotating cardinal compass ring */}
              <div
                ref={dialRingRef}
                className="pointer-events-none absolute inset-0 rounded-full"
              >
                <span className="absolute top-0.5 left-1/2 -translate-x-1/2 text-[8px] font-black text-rose-400 leading-none">
                  N
                </span>
                <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 text-[7.5px] font-bold text-white/45 leading-none">
                  S
                </span>
                <span className="absolute right-1 top-1/2 -translate-y-1/2 text-[7.5px] font-bold text-white/45 leading-none">
                  E
                </span>
                <span className="absolute left-1 top-1/2 -translate-y-1/2 text-[7.5px] font-bold text-white/45 leading-none">
                  O
                </span>
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-0.5 w-1.5 h-1.5 rounded-full bg-rose-400 shadow-[0_0_8px_rgba(244,63,94,0.8)]"
                />
              </div>

              {/* Center live bearing readout */}
              <div className="pointer-events-none w-7 h-7 rounded-full bg-[#1E3A8A]/75 border border-white/20 flex items-center justify-center">
                <span
                  ref={bearingLabelRef}
                  className="text-[9px] font-extrabold text-white tabular-nums leading-none"
                >
                  {Math.round(((mapBearing % 360) + 360) % 360)}°
                </span>
              </div>
            </div>

            {/* Mini 3D tilt slider (0° to 85°) with live degree readout */}
            <div className="w-full px-0.5">
              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  const track = pitchTrackRef.current;
                  if (!track) return;
                  pitchDraggingRef.current = true;
                  try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
                  const rect = track.getBoundingClientRect();
                  const norm = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                  const p = Math.round(norm * PITCH_MAX_SLIDER);
                  applyPitchUi(p);
                  (onPitchSliderChange || onSelectPitchPreset)(p);
                }}
                onPointerMove={(e) => {
                  if (!pitchDraggingRef.current) return;
                  e.stopPropagation();
                  const track = pitchTrackRef.current;
                  if (!track) return;
                  const rect = track.getBoundingClientRect();
                  const norm = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                  const p = Math.round(norm * PITCH_MAX_SLIDER);
                  applyPitchUi(p);
                  (onPitchSliderChange || onSelectPitchPreset)(p);
                }}
                onPointerUp={(e) => {
                  if (!pitchDraggingRef.current) return;
                  pitchDraggingRef.current = false;
                  e.stopPropagation();
                  try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
                }}
                onPointerCancel={(e) => {
                  pitchDraggingRef.current = false;
                  try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
                }}
                role="slider"
                aria-label="Inclinaison 3D de 0 à 85 degrés"
                aria-valuemin={0}
                aria-valuemax={PITCH_MAX_SLIDER}
                aria-valuenow={Math.round(currentPitchRef.current)}
                className="relative h-5 flex items-center cursor-ew-resize touch-none"
              >
                <div
                  ref={pitchTrackRef}
                  className="relative w-full h-1.5 rounded-full bg-slate-950/80 border border-white/15 overflow-visible"
                >
                  <div
                    ref={pitchFillRef}
                    className="h-full rounded-full bg-cyan-300"
                    style={{ width: `${(Math.min(PITCH_MAX_SLIDER, initialPitch) / PITCH_MAX_SLIDER) * 100}%` }}
                  />
                  <div
                    ref={pitchThumbRef}
                    className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white border-2 border-cyan-300 shadow-[0_0_8px_rgba(34,211,238,0.65)]"
                    style={{ left: `${(Math.min(PITCH_MAX_SLIDER, initialPitch) / PITCH_MAX_SLIDER) * 100}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="w-full grid grid-cols-4 gap-1">
              {PITCH_PRESETS.map((preset) => (
                <button
                  key={preset.pitch}
                  ref={(el) => {
                    pitchPresetBtnRefs.current[preset.pitch] = el;
                  }}
                  type="button"
                  onClick={() => {
                    applyPitchUi(preset.pitch);
                    onSelectPitchPreset(preset.pitch);
                  }}
                  title={`Inclinaison ${preset.pitch}°`}
                  aria-label={`Inclinaison ${preset.label} (${preset.pitch} degrés)`}
                  className="py-1 rounded-md text-[9.5px] font-bold tracking-tight bg-white/10 text-white/85 hover:bg-white/20 transition-all duration-150 active:scale-[0.96] cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Pill 1 (top): 2D/3D, Radar/Locate, Crosshair Follow/Recenter, North Compass */}
          <div role="group" aria-label="Contrôles de vue 3D" className={`${PILL_GLASS} py-1.5 gap-0.5`}>
          <button
            type="button"
            onClick={onToggle2D}
            title={is2D ? 'Passer en vue 3D' : 'Basculer la carte à plat (2D)'}
            aria-label={is2D ? 'Passer en vue 3D' : 'Passer en vue 2D'}
            className="w-9 h-9 rounded-full flex items-center justify-center text-[11.5px] font-extrabold tracking-tight text-white hover:bg-white/15 active:scale-90 transition-all cursor-pointer"
          >
            {is2D ? '3D' : '2D'}
          </button>

          <button
            type="button"
            onClick={onOpenRadar || onLocateMe}
            disabled={locating}
            title={onOpenRadar ? 'Radar prochains passages' : 'Ma position'}
            aria-label={onOpenRadar ? 'Radar prochains passages' : 'Ma position'}
            className="w-9 h-9 rounded-full flex items-center justify-center text-white/95 hover:bg-white/15 active:scale-90 transition-all cursor-pointer disabled:opacity-60"
          >
            {onOpenRadar ? (
              <Radar className={`w-[17px] h-[17px] ${locating ? 'animate-spin' : ''}`} strokeWidth={1.75} />
            ) : (
              <LocateFixed className={`w-[17px] h-[17px] ${locating ? 'animate-spin' : ''}`} strokeWidth={1.75} />
            )}
          </button>

          <button
            type="button"
            onClick={hasSelectedVehicle ? onToggleFollowVehicle : onLocateMe}
            title={
              hasSelectedVehicle
                ? followingVehicle
                  ? 'Libérer le suivi caméra'
                  : 'Verrouiller le suivi du véhicule'
                : 'Centrer sur ma position'
            }
            aria-label={hasSelectedVehicle ? 'Suivre ce véhicule' : 'Centrer sur ma position'}
            className={`w-9 h-9 rounded-full flex items-center justify-center active:scale-90 transition-all cursor-pointer ${
              followingVehicle
                ? 'bg-white text-[#1E3A8A] shadow-md'
                : 'text-white/95 hover:bg-white/15'
            }`}
          >
            <Crosshair className="w-[17px] h-[17px]" strokeWidth={1.85} />
          </button>

          <button
            type="button"
            onClick={onRecenterCompass}
            title="Boussole : orienter au nord et recentrer"
            aria-label="Orienter au nord et recentrer"
            className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-white/15 active:scale-90 transition-all cursor-pointer"
          >
            <CompassNeedle bearing={mapBearing} />
          </button>
        </div>
        </div>

        {/* Pill 2 (bottom): Continuous vertical zoom slider with dark rail, chunky white thumb & bottom loupe */}
        <div
          role="group"
          aria-label="Curseur de zoom continu"
          className={`${PILL_GLASS} pt-4 pb-2.5 gap-2.5`}
        >
          <div
            onPointerDown={handleSliderPointerDown}
            onPointerMove={handleSliderPointerMove}
            onPointerUp={handleSliderPointerUp}
            onPointerCancel={handleSliderPointerUp}
            className="relative w-10 h-32 flex items-center justify-center cursor-ns-resize touch-none"
            title="Glisser pour zoomer / dézoomer"
            aria-label="Niveau de zoom"
          >
            {/* Sleek dark inner rail track */}
            <div
              ref={trackRef}
              className="relative w-[5px] h-full rounded-full bg-slate-950/88 shadow-inner"
            >
              {/* Chunky white draggable pill thumb */}
              <div
                ref={thumbRef}
                className="pointer-events-none absolute left-1/2 -translate-x-1/2 -translate-y-1/2 w-[18px] h-[26px] rounded-full bg-white shadow-[0_2px_10px_rgba(2,6,23,0.65)] ring-1 ring-white/80"
                style={{ top: '30%' }}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={handleLoupeStep}
            title="Zoom rapide"
            aria-label="Zoom rapide"
            className="w-7 h-7 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/15 active:scale-90 transition-all cursor-pointer"
          >
            <Search className="w-[15px] h-[15px]" strokeWidth={2} />
          </button>
        </div>
      </div>

      {/* Discreet tucked utility buttons on bottom-left above dock (Layers + AI Assistant, non-intrusive) */}
      <div
        className="fixed left-3 z-20 flex flex-col items-start gap-2 pointer-events-none"
        style={{ bottom: 'max(5.5rem, calc(env(safe-area-inset-bottom) + 4.75rem))' }}
      >
        <div className="relative pointer-events-auto">
          <button
            type="button"
            onClick={() => setLayersOpen((v) => !v)}
            title="Calques et apparence"
            aria-label="Calques et apparence"
            className={`w-10 h-10 rounded-full backdrop-blur-2xl border shadow-[0_10px_28px_rgba(3,10,36,0.48)] flex items-center justify-center active:scale-95 transition-all cursor-pointer ${
              layersOpen
                ? 'bg-white text-[#1E3A8A] border-white/60'
                : 'bg-[#1E3A8A]/45 hover:bg-[#1E3A8A]/65 text-white border-white/22'
            }`}
          >
            <Layers className="w-[17px] h-[17px]" strokeWidth={1.65} />
          </button>

          {layersOpen && (
            <div className="mouv-sheet-in absolute left-12 bottom-0 w-52 bg-slate-950/92 backdrop-blur-2xl rounded-2xl shadow-2xl border border-white/14 p-2 space-y-1 text-xs text-slate-100">
              <button
                type="button"
                onClick={onToggleVehicles}
                className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl font-medium transition-colors cursor-pointer ${
                  showVehicles ? 'bg-blue-500/22 text-blue-200' : 'text-slate-400 hover:bg-white/8'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Bus className="w-3.5 h-3.5" strokeWidth={1.6} />
                  Véhicules
                </span>
                <span className="text-[10px] font-bold">{showVehicles ? 'Oui' : 'Non'}</span>
              </button>

              <button
                type="button"
                onClick={onToggleStops}
                className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl font-medium transition-colors cursor-pointer ${
                  showStops ? 'bg-blue-500/22 text-blue-200' : 'text-slate-400 hover:bg-white/8'
                }`}
              >
                <span className="flex items-center gap-2">
                  <MapPin className="w-3.5 h-3.5" strokeWidth={1.6} />
                  Arrêts
                </span>
                <span className="text-[10px] font-bold">{showStops ? 'Oui' : 'Non'}</span>
              </button>

              <button
                type="button"
                onClick={onToggleRouteTrace}
                className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl font-medium transition-colors cursor-pointer ${
                  showRouteTrace ? 'bg-blue-500/22 text-blue-200' : 'text-slate-400 hover:bg-white/8'
                }`}
              >
                <span className="flex items-center gap-2">
                  <RouteIcon className="w-3.5 h-3.5" strokeWidth={1.6} />
                  Tracé de ligne
                </span>
                <span className="text-[10px] font-bold">{showRouteTrace ? 'Oui' : 'Non'}</span>
              </button>

              <button
                type="button"
                onClick={onToggleCommunes}
                className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl font-medium transition-colors cursor-pointer ${
                  showCommunes ? 'bg-blue-500/22 text-blue-200' : 'text-slate-400 hover:bg-white/8'
                }`}
              >
                <span className="flex items-center gap-2">
                  <MapIcon className="w-3.5 h-3.5" strokeWidth={1.6} />
                  Communes
                </span>
                <span className="text-[10px] font-bold">{showCommunes ? 'Oui' : 'Non'}</span>
              </button>

              {onTogglePois && (
                <button
                  type="button"
                  onClick={onTogglePois}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl font-medium transition-colors cursor-pointer ${
                    showPois ? 'bg-blue-500/22 text-blue-200' : 'text-slate-400 hover:bg-white/8'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Store className="w-3.5 h-3.5" strokeWidth={1.6} />
                    Repères / POI
                  </span>
                  <span className="text-[10px] font-bold">{showPois ? 'Oui' : 'Non'}</span>
                </button>
              )}

              <div className="border-t border-white/10 my-1" />

              <div className="px-1 pt-0.5">
                <div className="flex items-center justify-between text-[10px] font-semibold text-slate-400 mb-1 px-1">
                  <span>Ambiance</span>
                  <span>{themeMode === 'auto' ? (darkMode ? 'Auto · Nuit' : 'Auto · Jour') : ''}</span>
                </div>
                <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xl bg-white/6">
                  {(
                    [
                      { id: 'auto', label: 'Auto', Icon: Clock },
                      { id: 'light', label: 'Jour', Icon: Sun },
                      { id: 'dark', label: 'Nuit', Icon: Moon },
                    ] as const
                  ).map(({ id, label, Icon }) => {
                    const active = themeMode === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => onSelectThemeMode(id)}
                        className={`flex items-center justify-center gap-1 py-1.5 rounded-lg text-[10.5px] font-bold transition-colors cursor-pointer ${
                          active
                            ? 'bg-white text-[#1E3A8A] shadow-xs'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        <Icon className="w-3 h-3" strokeWidth={1.65} />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {onSelectServiceDayMode && (
                <>
                  <div className="border-t border-white/10 my-1" />
                  <div className="px-1 pt-0.5">
                    <div className="flex items-center justify-between text-[10px] font-semibold text-slate-400 mb-1 px-1">
                      <span>Service bus (debug)</span>
                      <span className="tabular-nums text-slate-300">
                        {serviceDayMode === 'sunday' || (serviceDayMode === 'auto' && fleetBodyStats?.effectiveDayOfWeek === 0)
                          ? 'Dim.'
                          : 'Sem.'}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xl bg-white/6">
                      {(
                        [
                          { id: 'auto', label: 'Auto' },
                          { id: 'weekday', label: 'Sem.' },
                          { id: 'sunday', label: 'Dim.' },
                        ] as const
                      ).map(({ id, label }) => {
                        const active = serviceDayMode === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => onSelectServiceDayMode(id)}
                            className={`py-1.5 rounded-lg text-[10.5px] font-bold transition-colors cursor-pointer ${
                              active
                                ? 'bg-white text-[#1E3A8A] shadow-xs'
                                : 'text-slate-300 hover:text-white'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                    {fleetBodyStats && (
                      <div className="flex items-center justify-between text-[9.5px] text-slate-400 mt-1.5 px-1 tabular-nums">
                        <span>Art. {fleetBodyStats.articulated} · Std. {fleetBodyStats.standard}</span>
                        <span>Clamps {fleetBodyStats.totalClamps}</span>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {onOpenAssistant && (
          <button
            type="button"
            onClick={onOpenAssistant}
            title="Assistant Mouv49"
            aria-label="Ouvrir Assistant Mouv49"
            className="pointer-events-auto w-10 h-10 rounded-full bg-[#1E3A8A]/45 hover:bg-[#1E3A8A]/65 text-white backdrop-blur-2xl border border-white/22 shadow-[0_10px_28px_rgba(3,10,36,0.48)] flex items-center justify-center active:scale-95 transition-all cursor-pointer"
          >
            <MessageSquare className="w-[16px] h-[16px]" strokeWidth={1.65} />
          </button>
        )}
      </div>
    </>
  );
};
