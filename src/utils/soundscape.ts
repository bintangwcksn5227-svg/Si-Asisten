export type SoundscapeMode = 'silent' | 'rain' | 'drone';

const SAFE_MASTER_MAX_GAIN = 0.42;

class FocusSoundscapeEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeNodes: Array<{ stop?: () => void; disconnect: () => void }> = [];
  private activeMode: SoundscapeMode = 'silent';
  private volume = 0.55;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Ignore resume rejection if triggered outside user gesture
      });
    }
    return this.ctx;
  }

  private clearActiveNodes(): void {
    const nodes = this.activeNodes;
    this.activeNodes = [];
    for (const node of nodes) {
      try {
        node.stop?.();
      } catch {
        // Ignore already stopped nodes
      }
      try {
        node.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    }
  }

  private startRain(ctx: AudioContext, destination: GainNode): void {
    const sampleRate = ctx.sampleRate;
    const durationSec = 3;
    const bufferSize = sampleRate * durationSec;
    const buffer = ctx.createBuffer(1, bufferSize, sampleRate);
    const data = buffer.getChannelData(0);

    // Paul Kellet pink-noise approximation for warm, non-harsh gentle rain
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
      b6 = white * 0.115926;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 130;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 1150;
    lowpass.Q.value = 0.55;

    // Gentle LFO modulation so rain sounds natural & alive
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.value = 0.11;
    lfoGain.gain.value = 260;
    lfo.connect(lfoGain);
    lfoGain.connect(lowpass.frequency);

    const rainGain = ctx.createGain();
    rainGain.gain.value = 0.9;

    noise.connect(highpass);
    highpass.connect(lowpass);
    lowpass.connect(rainGain);
    rainGain.connect(destination);

    noise.start();
    lfo.start();

    this.activeNodes.push(noise, highpass, lowpass, lfo, lfoGain, rainGain);
  }

  private startSoftDrone(ctx: AudioContext, destination: GainNode): void {
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 500;
    lowpass.Q.value = 0.9;

    // Slow ambient breath on filter cutoff
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.value = 0.06;
    lfoGain.gain.value = 120;
    lfo.connect(lfoGain);
    lfoGain.connect(lowpass.frequency);

    const droneBus = ctx.createGain();
    droneBus.gain.value = 0.65;
    lowpass.connect(droneBus);
    droneBus.connect(destination);

    // Warm D-sus/fifth harmonic drone (D3, A3, D4 with soft detuned shimmer)
    const voices: Array<{ freq: number; type: OscillatorType; gain: number }> = [
      { freq: 146.83, type: 'sine', gain: 0.34 },
      { freq: 147.6, type: 'triangle', gain: 0.11 },
      { freq: 220.0, type: 'sine', gain: 0.22 },
      { freq: 219.1, type: 'sine', gain: 0.09 },
      { freq: 293.66, type: 'sine', gain: 0.12 },
    ];

    this.activeNodes.push(lowpass, lfo, lfoGain, droneBus);

    for (const v of voices) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = v.type;
      osc.frequency.value = v.freq;
      g.gain.value = v.gain;
      osc.connect(g);
      g.connect(lowpass);
      osc.start();
      this.activeNodes.push(osc, g);
    }

    lfo.start();
  }

  public setMode(mode: SoundscapeMode, volume?: number): void {
    if (typeof volume === 'number') {
      this.volume = Math.max(0, Math.min(1, volume));
    }

    if (mode === 'silent') {
      this.stop();
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    // Fade down slightly before switching
    const now = ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(0, now, 0.04);

    if (this.activeMode !== mode || this.activeNodes.length === 0) {
      this.clearActiveNodes();
      if (mode === 'rain') {
        this.startRain(ctx, this.masterGain);
      } else if (mode === 'drone') {
        this.startSoftDrone(ctx, this.masterGain);
      }
      this.activeMode = mode;
    }

    const targetGain = this.volume * SAFE_MASTER_MAX_GAIN;
    this.masterGain.gain.setTargetAtTime(targetGain, now + 0.03, 0.18);
  }

  public setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (!this.ctx || !this.masterGain || this.activeMode === 'silent') return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(this.volume * SAFE_MASTER_MAX_GAIN, now, 0.06);
  }

  public stop(): void {
    this.activeMode = 'silent';
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(0, now, 0.06);
    }
    this.clearActiveNodes();
  }
}

const soundscapeEngine = new FocusSoundscapeEngine();

export function setSoundscapeMode(mode: SoundscapeMode, volume: number): void {
  soundscapeEngine.setMode(mode, volume);
}

export function setSoundscapeVolume(volume: number): void {
  soundscapeEngine.setVolume(volume);
}

export function stopSoundscape(): void {
  soundscapeEngine.stop();
}
