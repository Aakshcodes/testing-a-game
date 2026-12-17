import { Howler } from 'howler';
import { GameSettings, WeatherModeId } from '../config/GameConfig';
import { VehicleTelemetry } from '../vehicle/Vehicle';

export class AudioManager {
  private ctx: AudioContext | null = null;
  private initialized = false;
  private muted = false;

  private masterGain!: GainNode;
  private engineGain!: GainNode;
  private ambienceGain!: GainNode;
  private musicGain!: GainNode;

  // Engine oscillator layers (idle, low, mid, high)
  private oscLow!: OscillatorNode;
  private oscMid!: OscillatorNode;
  private oscHigh!: OscillatorNode;
  private gainLow!: GainNode;
  private gainMid!: GainNode;
  private gainHigh!: GainNode;
  private engineFilter!: BiquadFilterNode;

  // Tyre skid, wind, road, rain noise nodes
  private skidGain!: GainNode;
  private skidFilter!: BiquadFilterNode;
  private windGain!: GainNode;
  private roadGain!: GainNode;
  private rainGain!: GainNode;
  private noiseBuffer: AudioBuffer | null = null;

  private lastGear = '1';
  private settings: GameSettings;

  private readonly onFirstGesture = (): void => {
    this.unlock();
  };

  constructor(settings: GameSettings) {
    this.settings = settings;
    window.addEventListener('pointerdown', this.onFirstGesture, { passive: true });
    window.addEventListener('keydown', this.onFirstGesture, { passive: true });
  }

  unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended' && !this.muted) {
        void this.ctx.resume();
      }
      return;
    }

    try {
      // Reuse Howler's shared AudioContext when available
      const ctx: AudioContext =
        (Howler.ctx as AudioContext | undefined) ??
        new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      this.ctx = ctx;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }

      this.setupGraph(ctx);
      this.initialized = true;
      this.applySettings(this.settings);
    } catch {
      // Browser audio blocked or unsupported
    }
  }

  private setupGraph(ctx: AudioContext): void {
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0;
    this.masterGain.connect(ctx.destination);

    this.engineGain = ctx.createGain();
    this.engineGain.connect(this.masterGain);

    this.ambienceGain = ctx.createGain();
    this.ambienceGain.connect(this.masterGain);

    this.musicGain = ctx.createGain();
    this.musicGain.connect(this.masterGain);

    // Engine filter + 3 crossfaded RPM oscillators
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 420;
    this.engineFilter.Q.value = 2.4;
    this.engineFilter.connect(this.engineGain);

    this.oscLow = ctx.createOscillator();
    this.oscLow.type = 'sawtooth';
    this.oscLow.frequency.value = 45;
    this.gainLow = ctx.createGain();
    this.gainLow.gain.value = 0.25;
    this.oscLow.connect(this.gainLow).connect(this.engineFilter);
    this.oscLow.start();

    this.oscMid = ctx.createOscillator();
    this.oscMid.type = 'triangle';
    this.oscMid.frequency.value = 90;
    this.gainMid = ctx.createGain();
    this.gainMid.gain.value = 0.14;
    this.oscMid.connect(this.gainMid).connect(this.engineFilter);
    this.oscMid.start();

    this.oscHigh = ctx.createOscillator();
    this.oscHigh.type = 'sawtooth';
    this.oscHigh.frequency.value = 180;
    this.gainHigh = ctx.createGain();
    this.gainHigh.gain.value = 0.04;
    this.oscHigh.connect(this.gainHigh).connect(this.engineFilter);
    this.oscHigh.start();

    // Shared white noise buffer for skid, road, wind, rain
    const bufferSize = ctx.sampleRate * 2;
    this.noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    // Tyre skid loop
    const skidSrc = ctx.createBufferSource();
    skidSrc.buffer = this.noiseBuffer;
    skidSrc.loop = true;
    this.skidFilter = ctx.createBiquadFilter();
    this.skidFilter.type = 'bandpass';
    this.skidFilter.frequency.value = 1150;
    this.skidFilter.Q.value = 6.5;
    this.skidGain = ctx.createGain();
    this.skidGain.gain.value = 0;
    skidSrc.connect(this.skidFilter).connect(this.skidGain).connect(this.engineGain);
    skidSrc.start();

    // Wind noise loop
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 460;
    windFilter.Q.value = 0.9;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    windSrc.connect(windFilter).connect(this.windGain).connect(this.ambienceGain);
    windSrc.start();

    // Road rolling noise loop
    const roadSrc = ctx.createBufferSource();
    roadSrc.buffer = this.noiseBuffer;
    roadSrc.loop = true;
    const roadFilter = ctx.createBiquadFilter();
    roadFilter.type = 'lowpass';
    roadFilter.frequency.value = 240;
    this.roadGain = ctx.createGain();
    this.roadGain.gain.value = 0;
    roadSrc.connect(roadFilter).connect(this.roadGain).connect(this.engineGain);
    roadSrc.start();

    // Rain ambience loop
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = this.noiseBuffer;
    rainSrc.loop = true;
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'highpass';
    rainFilter.frequency.value = 1800;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    rainSrc.connect(rainFilter).connect(this.rainGain).connect(this.ambienceGain);
    rainSrc.start();

    // Subtle atmospheric driving chord pad
    const padFreqs = [110, 164.81, 220];
    for (const f of padFreqs) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = 0.028;
      osc.connect(g).connect(this.musicGain);
      osc.start();
    }
  }

  applySettings(settings: GameSettings): void {
    this.settings = settings;
    if (!this.initialized || !this.ctx) return;
    const t = this.ctx.currentTime;
    const effectiveMaster = this.muted || settings.muted ? 0 : settings.masterVolume;
    this.masterGain.gain.setTargetAtTime(effectiveMaster, t, 0.05);
    this.engineGain.gain.setTargetAtTime(settings.engineVolume, t, 0.05);
    this.ambienceGain.gain.setTargetAtTime(settings.ambienceVolume, t, 0.05);
    this.musicGain.gain.setTargetAtTime(0.25, t, 0.05);
  }

  setPaused(paused: boolean): void {
    this.muted = paused;
    if (!this.initialized || !this.ctx) return;
    const t = this.ctx.currentTime;
    const effectiveMaster = paused || this.settings.muted ? 0 : this.settings.masterVolume;
    this.masterGain.gain.setTargetAtTime(effectiveMaster, t, 0.04);
    if (paused && this.ctx.state === 'running') {
      void this.ctx.suspend();
    } else if (!paused && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  update(telemetry: VehicleTelemetry, weather: WeatherModeId, isPlaying: boolean): void {
    if (!this.initialized || !this.ctx) return;
    const t = this.ctx.currentTime;

    if (!isPlaying) {
      this.gainLow.gain.setTargetAtTime(0.06, t, 0.08);
      this.gainMid.gain.setTargetAtTime(0.02, t, 0.08);
      this.gainHigh.gain.setTargetAtTime(0.0, t, 0.08);
      this.skidGain.gain.setTargetAtTime(0, t, 0.06);
      this.windGain.gain.setTargetAtTime(0.02, t, 0.1);
      this.roadGain.gain.setTargetAtTime(0, t, 0.08);
      const idleRain = weather === 'storm' ? 0.1 : weather === 'rain' ? 0.07 : 0;
      const idleWind = weather === 'storm' ? 0.05 : weather === 'snow' ? 0.025 : 0.015;
      this.windGain.gain.setTargetAtTime(idleWind, t, 0.2);
      this.rainGain.gain.setTargetAtTime(idleRain, t, 0.2);
      return;
    }

    const rpmNorm = Math.max(0, Math.min(1, (telemetry.rpm - 800) / 6600));
    const baseFreq = 34 + rpmNorm * 135;

    this.oscLow.frequency.setTargetAtTime(baseFreq, t, 0.03);
    this.oscMid.frequency.setTargetAtTime(baseFreq * 2.0, t, 0.03);
    this.oscHigh.frequency.setTargetAtTime(baseFreq * 3.01, t, 0.03);

    // Crossfade RPM layers
    const lowAmp = Math.max(0.06, 0.24 * (1 - rpmNorm * 0.55));
    const midAmp = 0.08 + Math.sin(rpmNorm * Math.PI) * 0.16;
    const highAmp = Math.max(0, (rpmNorm - 0.35) * 0.18);

    this.gainLow.gain.setTargetAtTime(lowAmp, t, 0.04);
    this.gainMid.gain.setTargetAtTime(midAmp, t, 0.04);
    this.gainHigh.gain.setTargetAtTime(highAmp, t, 0.04);

    // Throttle opens intake/exhaust filter
    const filterFreq = 260 + rpmNorm * 1100 + telemetry.throttle * 650;
    this.engineFilter.frequency.setTargetAtTime(filterFreq, t, 0.04);

    // Gear shift chirp
    if (telemetry.gear !== this.lastGear) {
      this.lastGear = telemetry.gear;
      this.triggerShiftThump();
    }

    // Tyre skid based on slip & ground contact
    const skidLevel =
      telemetry.wheelsInContact > 0 && telemetry.speedKmh > 16
        ? Math.max(0, telemetry.slipRatio - 0.22) * 0.38
        : 0;
    this.skidGain.gain.setTargetAtTime(Math.min(0.24, skidLevel), t, 0.04);
    const skidFreq =
      weather === 'rain' || weather === 'storm' ? 780 : weather === 'snow' ? 620 : 1220;
    this.skidFilter.frequency.setTargetAtTime(skidFreq, t, 0.05);

    // Wind & Road noise
    const speedNorm = Math.min(1, telemetry.speedKmh / 220);
    const weatherWindBias = weather === 'storm' ? 0.045 : weather === 'snow' ? 0.02 : 0;
    this.windGain.gain.setTargetAtTime(0.015 + weatherWindBias + speedNorm * speedNorm * 0.16, t, 0.08);
    this.roadGain.gain.setTargetAtTime(
      telemetry.wheelsInContact > 0 ? speedNorm * 0.14 : 0,
      t,
      0.06,
    );

    // Rain / storm ambience
    const rainLevel = weather === 'storm' ? 0.16 : weather === 'rain' ? 0.11 : 0;
    this.rainGain.gain.setTargetAtTime(rainLevel, t, 0.2);
  }

  triggerThunder(): void {
    if (!this.initialized || !this.ctx || !this.noiseBuffer || this.muted) return;
    if (this.ctx.state !== 'running') return;

    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(160, t);
    filter.frequency.exponentialRampToValueAtTime(42, t + 1.45);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, t);
    g.gain.linearRampToValueAtTime(0.42, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.65);

    src.connect(filter).connect(g).connect(this.ambienceGain);
    src.start(t);
    src.stop(t + 1.7);
  }

  triggerCollision(impactSpeed: number): void {
    if (!this.initialized || !this.ctx || !this.noiseBuffer || this.muted) return;
    const strength = Math.min(1, impactSpeed / 22);
    if (strength < 0.08) return;

    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(320 + strength * 350, t);
    filter.frequency.exponentialRampToValueAtTime(75, t + 0.24);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(strength * 0.45, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);

    src.connect(filter).connect(g).connect(this.engineGain);
    src.start(t);
    src.stop(t + 0.28);
  }

  private triggerShiftThump(): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.09);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);

    osc.connect(g).connect(this.engineGain);
    osc.start(t);
    osc.stop(t + 0.11);
  }

  dispose(): void {
    window.removeEventListener('pointerdown', this.onFirstGesture);
    window.removeEventListener('keydown', this.onFirstGesture);
    if (this.ctx && this.ctx !== Howler.ctx) {
      void this.ctx.close();
    }
  }
}
