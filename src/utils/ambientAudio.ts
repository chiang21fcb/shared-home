/**
 * Pure local Web Audio ambient sound synthesizer (wind / rain / cat purr).
 * - Zero network requests, zero bundled audio files.
 * - Muted by default until the user explicitly enables sound.
 * - Automatically pauses on document `visibilitychange` (hidden) and stops cleanly on dispose().
 */

export interface AmbientAudioParams {
  playing: boolean;
  muted: boolean;
  /** 0..1 */
  wind: number;
  /** 0..1 */
  rain: number;
  /** 0..1 */
  purr: number;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function createNoiseBuffer(ctx: AudioContext, seconds: number, mode: 'brown' | 'white'): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);

  if (mode === 'white') {
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  // Warm brown noise for gentle breeze
  let lastOut = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    lastOut = (lastOut + 0.025 * white) / 1.025;
    data[i] = lastOut * 3.1;
  }
  return buffer;
}

export class AmbientAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private purrGain: GainNode | null = null;
  private sources: Array<AudioScheduledSourceNode> = [];
  private disposed = false;
  private state: AmbientAudioParams = {
    playing: false,
    muted: true,
    wind: 0.35,
    rain: 0.35,
    purr: 0.25,
  };

  private readonly onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      this.suspendContext();
    } else if (this.state.playing && !this.state.muted) {
      this.resumeContextAndApply();
    }
  };

  constructor() {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
  }

  private isAudioSupported(): boolean {
    if (typeof window === 'undefined') return false;
    return Boolean(window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
  }

  private ensureGraph(): boolean {
    if (this.disposed || !this.isAudioSupported()) return false;
    if (this.ctx) return true;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);

    // 1. Wind: brown noise -> slow breathing bandpass filter
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = createNoiseBuffer(ctx, 4, 'brown');
    windSrc.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 280;
    windFilter.Q.value = 0.7;

    const windLfo = ctx.createOscillator();
    windLfo.type = 'sine';
    windLfo.frequency.value = 0.14;
    const windLfoGain = ctx.createGain();
    windLfoGain.gain.value = 110;
    windLfo.connect(windLfoGain);
    windLfoGain.connect(windFilter.frequency);

    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(master);

    // 2. Rain: soft white noise -> warm shelf/bandpass hiss
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = createNoiseBuffer(ctx, 3, 'white');
    rainSrc.loop = true;

    const rainHighpass = ctx.createBiquadFilter();
    rainHighpass.type = 'highpass';
    rainHighpass.frequency.value = 650;

    const rainLowpass = ctx.createBiquadFilter();
    rainLowpass.type = 'lowpass';
    rainLowpass.frequency.value = 2900;

    const rainGain = ctx.createGain();
    rainGain.gain.value = 0;
    rainSrc.connect(rainHighpass);
    rainHighpass.connect(rainLowpass);
    rainLowpass.connect(rainGain);
    rainGain.connect(master);

    // 3. Cat purr: gentle low 26Hz sine/triangle modulated at ~0.42Hz breathing rhythm
    const purrOsc = ctx.createOscillator();
    purrOsc.type = 'triangle';
    purrOsc.frequency.value = 26;

    const purrHarmonic = ctx.createOscillator();
    purrHarmonic.type = 'sine';
    purrHarmonic.frequency.value = 52;

    const purrFilter = ctx.createBiquadFilter();
    purrFilter.type = 'lowpass';
    purrFilter.frequency.value = 120;

    const purrBreathGain = ctx.createGain();
    purrBreathGain.gain.value = 0.55;
    const purrLfo = ctx.createOscillator();
    purrLfo.type = 'sine';
    purrLfo.frequency.value = 0.42;
    const purrLfoDepth = ctx.createGain();
    purrLfoDepth.gain.value = 0.35;
    purrLfo.connect(purrLfoDepth);
    purrLfoDepth.connect(purrBreathGain.gain);

    const purrGain = ctx.createGain();
    purrGain.gain.value = 0;

    purrOsc.connect(purrFilter);
    purrHarmonic.connect(purrFilter);
    purrFilter.connect(purrBreathGain);
    purrBreathGain.connect(purrGain);
    purrGain.connect(master);

    windSrc.start();
    windLfo.start();
    rainSrc.start();
    purrOsc.start();
    purrHarmonic.start();
    purrLfo.start();

    this.ctx = ctx;
    this.masterGain = master;
    this.windGain = windGain;
    this.rainGain = rainGain;
    this.purrGain = purrGain;
    this.sources = [windSrc, windLfo, rainSrc, purrOsc, purrHarmonic, purrLfo];
    return true;
  }

  private applyGains(): void {
    const ctx = this.ctx;
    if (!ctx || !this.masterGain || !this.windGain || !this.rainGain || !this.purrGain) return;
    const now = ctx.currentTime;
    const shouldPlay =
      this.state.playing &&
      !this.state.muted &&
      typeof document !== 'undefined' &&
      document.visibilityState !== 'hidden';

    this.masterGain.gain.setTargetAtTime(shouldPlay ? 0.42 : 0, now, 0.14);
    this.windGain.gain.setTargetAtTime(clamp01(this.state.wind) * 0.45, now, 0.12);
    this.rainGain.gain.setTargetAtTime(clamp01(this.state.rain) * 0.16, now, 0.12);
    this.purrGain.gain.setTargetAtTime(clamp01(this.state.purr) * 0.55, now, 0.12);
  }

  private resumeContextAndApply(): void {
    if (!this.ensureGraph() || !this.ctx) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    this.applyGains();
  }

  private suspendContext(): void {
    if (!this.ctx) return;
    this.applyGains();
    if (this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {});
    }
  }

  setState(next: AmbientAudioParams): void {
    this.state = {
      playing: Boolean(next.playing),
      muted: Boolean(next.muted),
      wind: clamp01(next.wind),
      rain: clamp01(next.rain),
      purr: clamp01(next.purr),
    };

    if (!this.state.playing || this.state.muted) {
      if (this.ctx) {
        this.suspendContext();
      }
      return;
    }

    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return;
    }
    this.resumeContextAndApply();
  }

  stop(): void {
    this.state = { ...this.state, playing: false, muted: true };
    if (this.ctx) {
      this.suspendContext();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
    for (const src of this.sources) {
      try {
        src.stop();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.sources = [];
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.windGain = null;
    this.rainGain = null;
    this.purrGain = null;
  }
}

export function createAmbientAudioEngine(): AmbientAudioEngine {
  return new AmbientAudioEngine();
}
