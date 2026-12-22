const SOUND_PREF_KEY = 'mouv49_splash_sound_enabled';

export function getSplashSoundEnabled(): boolean {
  try {
    const raw = localStorage.getItem(SOUND_PREF_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function setSplashSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_PREF_KEY, enabled ? 'true' : 'false');
  } catch {}
}

/**
 * Pure Web Audio API cinematic transit intro sound (zero external MP3/assets):
 *  - Soft atmospheric chord + filtered air whoosh (0.0s -> 1.8s)
 *  - Two-tone crystalline station chime (0.7s -> 2.1s)
 *  - Warm resolving harmonic pad (1.6s -> 3.6s)
 * Gracefully silent if autoplay is blocked — zero console errors.
 */
export function playSplashIntroSound(muted = false): () => void {
  if (muted || typeof window === 'undefined') return () => {};
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return () => {};

  let ctx: AudioContext | null = null;
  let closed = false;

  const cleanup = () => {
    if (closed) return;
    closed = true;
    try {
      if (ctx && ctx.state !== 'closed') {
        void ctx.close().catch(() => {});
      }
    } catch {}
  };

  try {
    ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {
        cleanup();
      });
    }

    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.exponentialRampToValueAtTime(0.18, now + 0.35);
    master.gain.setValueAtTime(0.18, now + 2.6);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 3.9);
    master.connect(ctx.destination);

    // 1. Filtered noise whoosh (subtle air sweep)
    const bufferSize = Math.floor(ctx.sampleRate * 1.4);
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.4;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(220, now);
    filter.frequency.exponentialRampToValueAtTime(1600, now + 0.85);
    filter.frequency.exponentialRampToValueAtTime(420, now + 1.35);
    filter.Q.setValueAtTime(1.8, now);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.001, now);
    noiseGain.gain.linearRampToValueAtTime(0.14, now + 0.45);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.38);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(master);
    noise.start(now);
    noise.stop(now + 1.4);

    // 2. Soft low harmonic chord pad (D3 + A3 + F#4)
    const padFreqs = [146.83, 220.0, 293.66];
    padFreqs.forEach((freq, idx) => {
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, now + 0.05);
      gain.gain.setValueAtTime(0.0001, now + 0.05);
      gain.gain.linearRampToValueAtTime(idx === 0 ? 0.16 : 0.07, now + 0.8);
      gain.gain.setValueAtTime(idx === 0 ? 0.14 : 0.06, now + 2.2);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 3.85);
      osc.connect(gain);
      gain.connect(master);
      osc.start(now + 0.05);
      osc.stop(now + 3.9);
    });

    // 3. Crystalline transit chime (A5 -> E5 -> F#5)
    const chimes = [
      { freq: 880.0, start: 0.72, dur: 1.15, vol: 0.22 },
      { freq: 659.25, start: 1.02, dur: 1.25, vol: 0.18 },
      { freq: 1174.66, start: 1.42, dur: 1.65, vol: 0.14 },
    ];
    chimes.forEach((note) => {
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.start);
      gain.gain.setValueAtTime(0.0001, now + note.start);
      gain.gain.linearRampToValueAtTime(note.vol, now + note.start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.dur);
      osc.connect(gain);
      gain.connect(master);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.dur + 0.05);
    });

    const autoClose = window.setTimeout(cleanup, 4100);
    return () => {
      window.clearTimeout(autoClose);
      cleanup();
    };
  } catch {
    cleanup();
    return () => {};
  }
}
