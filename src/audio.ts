import { clamp01, damp } from './core/math';
import type { WeaponId } from './game/guns';
import type { Police } from './game/police';
import type { Sim } from './game/sim';
import type { Sfx, Sound } from './game/sound';
import type { Story } from './game/story';
import type { Vehicle } from './game/vehicle';
import type { Sky } from './world/sky';

interface Shot {
  /** Loudness, brightness of the crack, tone and length of the body, pitch and length of the thump, length of the echo. */
  gain: number;
  crack: number;
  body: number;
  decay: number;
  thump: number;
  thumpDecay: number;
  tail: number;
}

const SHOTS: Partial<Record<WeaponId, Shot>> = {
  kestrel: { gain: 0.5, crack: 3600, body: 1500, decay: 0.09, thump: 170, thumpDecay: 0.08, tail: 0.3 },
  magistrate: { gain: 0.85, crack: 2600, body: 900, decay: 0.17, thump: 105, thumpDecay: 0.2, tail: 0.75 },
  hornet: { gain: 0.42, crack: 4400, body: 1900, decay: 0.06, thump: 200, thumpDecay: 0.05, tail: 0.2 },
  dockhand: { gain: 0.95, crack: 2100, body: 700, decay: 0.22, thump: 82, thumpDecay: 0.26, tail: 0.8 },
  warden: { gain: 0.62, crack: 3200, body: 1200, decay: 0.11, thump: 135, thumpDecay: 0.1, tail: 0.45 },
  longlight: { gain: 1, crack: 3000, body: 780, decay: 0.26, thump: 72, thumpDecay: 0.32, tail: 1.2 },
  breaker: { gain: 0.7, crack: 900, body: 420, decay: 0.16, thump: 120, thumpDecay: 0.24, tail: 0.4 },
};

export const STATIONS = [
  { name: 'Night Desk 88.1', by: 'June Abara' },
  { name: 'Kiln FM 101.4', by: 'Furnace hours' },
  { name: 'Saltwater 96.2', by: 'Low tide dub' },
  { name: 'Radio off', by: '' },
];

const midi = (n: number): number => 440 * Math.pow(2, (n - 69) / 12);
const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

/** Every sound in the game, synthesised on the spot: nothing is sampled or downloaded. */
export class Audio implements Sound {
  ctx: AudioContext | null = null;
  station = 0;
  volume = { master: 0.8, music: 0.7 };
  private out!: GainNode;
  private sfx!: GainNode;
  private music!: GainNode;
  private echo!: GainNode;
  private noise!: AudioBuffer;
  private brown!: AudioBuffer;
  private x = 0;
  private y = 0;
  private z = 0;
  private rx = 1;
  private rz = 0;
  private live = 0;
  private engine: { a: OscillatorNode; b: OscillatorNode; f: BiquadFilterNode; g: GainNode }[] = [];
  private loops: Record<string, { g: GainNode; f?: BiquadFilterNode }> = {};
  private siren: { o: OscillatorNode; g: GainNode }[] = [];
  private beatAt = 0;
  private step = 0;
  private bar = 0;
  private chords: number[][] = [];
  private playing = -1;
  private heat = 0;
  private typed = 0;

  /** Must be called from a key press or click, which browsers require before any sound. */
  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    try {
      this.build(new AudioContext());
    } catch {
      this.ctx = null;
    }
  }

  /** Builds the mixer on any context, including an offline one used to render sound for recordings. */
  build(ctx: BaseAudioContext): void {
    this.ctx = ctx as AudioContext;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 5;
    comp.attack.value = 0.003;
    comp.release.value = 0.16;
    comp.connect(ctx.destination);
    this.out = ctx.createGain();
    this.out.connect(comp);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.out);
    this.music = ctx.createGain();
    this.music.connect(this.out);
    const n = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, n, ctx.sampleRate);
    this.brown = ctx.createBuffer(1, n, ctx.sampleRate);
    const w = this.noise.getChannelData(0);
    const b = this.brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) {
      w[i] = Math.random() * 2 - 1;
      last = (last + 0.02 * w[i]) / 1.02;
      b[i] = last * 3.4;
    }
    // Street echo: a second of decaying noise used as an impulse.
    const ir = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 1.5), ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3.2) * (i < 900 ? i / 900 : 1);
    }
    const conv = ctx.createConvolver();
    conv.buffer = ir;
    this.echo = ctx.createGain();
    this.echo.gain.value = 0.5;
    this.echo.connect(conv);
    conv.connect(this.sfx);
    for (let i = 0; i < 3; i++) {
      const a = ctx.createOscillator();
      const o = ctx.createOscillator();
      a.type = 'sawtooth';
      o.type = 'square';
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 300;
      const g = ctx.createGain();
      g.gain.value = 0;
      a.connect(f);
      o.connect(f);
      f.connect(g).connect(this.sfx);
      a.start();
      o.start();
      this.engine.push({ a, b: o, f, g });
    }
    this.loop('road', this.brown, 'lowpass', 500);
    this.loop('wind', this.noise, 'bandpass', 700);
    this.loop('skid', this.noise, 'bandpass', 1500, 5);
    this.loop('rain', this.noise, 'highpass', 1900);
    this.loop('city', this.brown, 'lowpass', 240);
    this.loop('heli', this.brown, 'lowpass', 420);
    const chop = ctx.createOscillator();
    const depth = ctx.createGain();
    chop.type = 'square';
    chop.frequency.value = 12.5;
    depth.gain.value = 0;
    chop.connect(depth);
    depth.connect(this.loops.heli.g.gain);
    chop.start();
    this.loops.chop = { g: depth };
    for (let i = 0; i < 2; i++) {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      const g = ctx.createGain();
      g.gain.value = 0;
      o.connect(g).connect(this.sfx);
      o.start();
      this.siren.push({ o, g });
    }
  }

  private loop(id: string, buf: AudioBuffer, type: BiquadFilterType, freq: number, q = 0.7): void {
    const c = this.ctx;
    if (!c) return;
    const s = c.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.value = 0;
    s.connect(f).connect(g).connect(this.sfx);
    s.start();
    this.loops[id] = { g, f };
  }

  private burst(dest: AudioNode, t: number, buf: AudioBuffer, type: BiquadFilterType, freq: number, gain: number, decay: number, q = 0.8, to = 0, attack = 0.001): void {
    const c = this.ctx;
    if (!c || gain < 0.002) return;
    const s = c.createBufferSource();
    s.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (to > 0) f.frequency.exponentialRampToValueAtTime(to, t + decay);
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    s.connect(f).connect(g).connect(dest);
    s.start(t, Math.random() * 1.4, decay + attack + 0.05);
    this.count(s);
  }

  private tone(dest: AudioNode, t: number, type: OscillatorType, from: number, to: number, gain: number, decay: number, attack = 0.002): void {
    const c = this.ctx;
    if (!c || gain < 0.002) return;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    if (to !== from) o.frequency.exponentialRampToValueAtTime(Math.max(12, to), t + decay);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + attack + decay + 0.03);
    this.count(o);
  }

  private count(n: AudioScheduledSourceNode): void {
    this.live++;
    n.onended = () => {
      this.live--;
      n.disconnect();
    };
  }

  at(id: Sfx, x: number, y: number, z: number, gain = 1, rate = 1): void {
    const c = this.ctx;
    if (!c) return;
    const dx = x - this.x;
    const dz = z - this.z;
    const d = Math.hypot(dx, y - this.y, dz);
    const loud = id in SHOTS || id === 'blast' || id === 'arclance' || id === 'thunder';
    const ref = id === 'blast' ? 34 : loud ? 17 : 6;
    const k = gain / (1 + (d / ref) ** 1.7);
    if (k < 0.012 || (this.live > 90 && k < 0.3)) return;
    const pan = c.createStereoPanner();
    pan.pan.value = d > 0.6 ? Math.max(-0.85, Math.min(0.85, (dx * this.rx + dz * this.rz) / d)) : 0;
    const far = c.createBiquadFilter();
    far.type = 'lowpass';
    far.frequency.value = Math.max(700, 19000 / (1 + d * (loud ? 0.045 : 0.07)));
    const g = c.createGain();
    g.gain.value = k;
    g.connect(far).connect(pan).connect(this.sfx);
    if (loud) pan.connect(this.echo);
    this.voice(id, g, c.currentTime + Math.min(0.5, d / 343), rate);
    window.setTimeout(() => {
      pan.disconnect();
      far.disconnect();
      g.disconnect();
    }, 3500);
  }

  flat(id: Sfx, gain = 1, rate = 1): void {
    const c = this.ctx;
    if (!c) return;
    const g = c.createGain();
    g.gain.value = gain;
    g.connect(this.sfx);
    this.voice(id, g, c.currentTime, rate);
    window.setTimeout(() => g.disconnect(), 3500);
  }

  private voice(id: Sfx, o: AudioNode, t: number, r: number): void {
    const { noise: n, brown: b } = this;
    const v = 0.94 + Math.random() * 0.12;
    const s = SHOTS[id as WeaponId];
    if (s) {
      this.burst(o, t, n, 'highpass', s.crack * v, s.gain * 0.75, 0.018, 0.6);
      this.burst(o, t, n, 'lowpass', s.body * 3.2 * v, s.gain * 1.1, s.decay, 0.9, s.body * 0.35);
      this.tone(o, t, 'sine', s.thump * 2.3 * v, s.thump * 0.45, s.gain * 1.25, s.thumpDecay);
      this.burst(o, t + 0.012, b, 'lowpass', s.body * 0.9, s.gain * 0.9, s.tail, 0.5, 160, 0.012);
      return;
    }
    switchSound(id, {
      arclance: () => {
        this.tone(o, t, 'sawtooth', 1900 * v, 90, 0.3, 0.2);
        this.tone(o, t, 'square', 120, 55, 0.3, 0.26);
        for (let i = 0; i < 6; i++) this.burst(o, t + i * 0.022 * v, n, 'bandpass', 3000 + Math.random() * 4000, 0.5, 0.025, 3);
      },
      zap: () => {
        for (let i = 0; i < 9; i++) this.burst(o, t + i * 0.025 + Math.random() * 0.01, n, 'bandpass', 2500 + Math.random() * 5000, 0.4, 0.02, 4);
        this.tone(o, t, 'sawtooth', 110, 100, 0.16, 0.24);
      },
      swing: () => this.burst(o, t, n, 'bandpass', 500, 0.32, 0.17, 1.4, 1500, 0.05),
      thud: () => {
        this.tone(o, t, 'sine', 150 * v, 48, 0.8, 0.12);
        this.burst(o, t, n, 'lowpass', 900, 0.45, 0.07);
      },
      clang: () => {
        for (const f of [420, 1130, 1790, 2650]) this.tone(o, t, 'triangle', f * v, f * v * 0.995, 0.16, 0.35);
        this.burst(o, t, n, 'highpass', 2500, 0.4, 0.03);
      },
      dry: () => this.burst(o, t, n, 'bandpass', 3200, 0.3, 0.018, 3),
      reloadOut: () => {
        this.burst(o, t, n, 'bandpass', 2100, 0.34, 0.03, 3);
        this.burst(o, t + 0.09, n, 'bandpass', 900, 0.24, 0.07, 1.5);
      },
      reloadIn: () => {
        this.burst(o, t, n, 'bandpass', 1300, 0.42, 0.04, 2);
        this.tone(o, t, 'square', 190, 90, 0.1, 0.04);
      },
      rack: () => {
        this.burst(o, t, n, 'bandpass', 2400, 0.34, 0.035, 2.4);
        this.burst(o, t + 0.085, n, 'bandpass', 3300, 0.42, 0.03, 2.4);
      },
      shell: () => {
        this.burst(o, t + 0.2, n, 'bandpass', 1700, 0.3, 0.035, 2.4);
        this.tone(o, t + 0.2, 'triangle', 720, 560, 0.07, 0.05);
      },
      swap: () => this.burst(o, t, n, 'bandpass', 1500, 0.22, 0.09, 1.2, 2600, 0.02),
      hitStone: () => {
        this.burst(o, t, n, 'bandpass', 2300 * v, 0.45, 0.05, 1.2);
        this.burst(o, t, b, 'lowpass', 700, 0.4, 0.09);
      },
      hitMetal: () => {
        this.tone(o, t, 'triangle', 2300 * v, 2200 * v, 0.2, 0.16);
        this.tone(o, t, 'triangle', 3650 * v, 3500 * v, 0.1, 0.11);
        this.burst(o, t, n, 'highpass', 3000, 0.36, 0.025);
      },
      hitWood: () => {
        this.tone(o, t, 'triangle', 340 * v, 180, 0.4, 0.06);
        this.burst(o, t, n, 'bandpass', 1200, 0.36, 0.045, 1.5);
      },
      hitGlass: () => {
        for (let i = 0; i < 6; i++) this.tone(o, t + i * 0.014, 'sine', 2600 + Math.random() * 4200, 2400, 0.09, 0.12);
        this.burst(o, t, n, 'highpass', 4500, 0.34, 0.09);
      },
      hitDirt: () => this.burst(o, t, b, 'lowpass', 900, 0.6, 0.08),
      hitFlesh: () => {
        this.burst(o, t, n, 'lowpass', 620, 0.6, 0.055);
        this.tone(o, t, 'sine', 170, 80, 0.3, 0.06);
      },
      hitWater: () => this.burst(o, t, n, 'bandpass', 900, 0.42, 0.16, 0.8, 2400),
      whiz: () => this.burst(o, t, n, 'bandpass', 4200, 0.4, 0.12, 6, 1500, 0.02),
      blast: () => {
        this.burst(o, t, n, 'lowpass', 4200, 1.3, 0.16, 0.6, 260);
        this.burst(o, t, b, 'lowpass', 900, 1.7, 1.3, 0.5, 70, 0.006);
        this.tone(o, t, 'sine', 120, 24, 1.5, 0.7);
        for (let i = 0; i < 7; i++) this.burst(o, t + 0.12 + Math.random() * 0.7, n, 'bandpass', 700 + Math.random() * 2400, 0.16, 0.05, 2);
      },
      crash: () => {
        this.burst(o, t, n, 'lowpass', 2600 * r, 0.8, 0.14, 0.7, 500);
        this.tone(o, t, 'sine', 120 * r, 42, 0.7, 0.16);
        for (const f of [310, 770, 1240]) this.tone(o, t + 0.01, 'square', f * v * r, f * 0.9, 0.05, 0.18);
        for (let i = 0; i < 4; i++) this.burst(o, t + 0.05 + Math.random() * 0.2, n, 'highpass', 3600, 0.14, 0.04);
      },
      snap: () => {
        this.burst(o, t, n, 'bandpass', 1500, 0.6, 0.06, 1.2);
        this.tone(o, t, 'square', 230, 70, 0.22, 0.14);
      },
      burst: () => {
        this.burst(o, t, n, 'lowpass', 2200, 0.8, 0.05);
        this.burst(o, t + 0.03, n, 'highpass', 2600, 0.2, 0.45);
      },
      step: () => this.burst(o, t, b, 'lowpass', 520 * r, 0.75, 0.055),
      splash: () => this.burst(o, t, n, 'bandpass', 650, 0.5, 0.3, 0.7, 1900, 0.02),
      horn: () => {
        for (const f of [311, 392]) this.tone(o, t, 'sawtooth', f * r, f * r, 0.13, 0.34, 0.02);
      },
      door: () => {
        this.tone(o, t, 'sine', 110 * r, 52, 0.6, 0.09);
        this.burst(o, t, n, 'bandpass', 1300, 0.34, 0.05, 1.4);
      },
      pickup: () => {
        this.tone(o, t, 'triangle', 520, 520, 0.2, 0.07);
        this.tone(o, t + 0.07, 'triangle', 780, 780, 0.2, 0.11);
      },
      cash: () => {
        this.tone(o, t, 'triangle', 1180, 1180, 0.16, 0.06);
        this.tone(o, t + 0.06, 'triangle', 1570, 1570, 0.18, 0.2);
      },
      heatUp: () => {
        this.tone(o, t, 'sawtooth', 220 * r, 330 * r, 0.16, 0.24);
        this.tone(o, t + 0.12, 'square', 330 * r, 495 * r, 0.09, 0.3);
      },
      heatDown: () => {
        this.tone(o, t, 'triangle', 660, 440, 0.2, 0.2);
        this.tone(o, t + 0.17, 'triangle', 440, 330, 0.2, 0.4);
      },
      mark: () => this.tone(o, t, 'square', 1700, 1500, 0.07, 0.025),
      markHead: () => {
        this.tone(o, t, 'square', 2300, 2200, 0.09, 0.03);
        this.tone(o, t + 0.035, 'triangle', 3100, 3000, 0.11, 0.07);
      },
      markKill: () => {
        this.tone(o, t, 'triangle', 880, 860, 0.17, 0.06);
        this.tone(o, t + 0.06, 'triangle', 1320, 1300, 0.17, 0.12);
      },
      ui: () => this.tone(o, t, 'triangle', 640, 700, 0.13, 0.04),
      uiBack: () => this.tone(o, t, 'triangle', 480, 380, 0.13, 0.06),
      goal: () => {
        this.tone(o, t, 'triangle', 587, 587, 0.15, 0.14);
        this.tone(o, t + 0.1, 'triangle', 784, 784, 0.15, 0.26);
      },
      pass: () => [62, 69, 74, 77, 81].forEach((m, i) => this.tone(o, t + i * 0.11, 'triangle', midi(m), midi(m), 0.22, 0.9 - i * 0.08)),
      fail: () => [57, 53, 48, 41].forEach((m, i) => this.tone(o, t + i * 0.2, 'sawtooth', midi(m), midi(m) * 0.98, 0.12, 0.8)),
      powerUp: () => {
        this.tone(o, t, 'sawtooth', 50, 120, 0.22, 0.9, 0.2);
        this.tone(o, t + 0.12, 'triangle', 240, 480, 0.16, 0.7, 0.1);
        this.burst(o, t, n, 'bandpass', 3000, 0.3, 0.05, 3);
      },
      powerDown: () => {
        this.tone(o, t, 'sawtooth', 130 * r, 26, 0.28, 1.2);
        this.tone(o, t, 'triangle', 420 * r, 50, 0.16, 0.9);
        this.burst(o, t, n, 'lowpass', 1800, 0.5, 0.08);
      },
      thunder: () => {
        this.burst(o, t, b, 'lowpass', 420, 1.5, 2.6, 0.5, 60, 0.05);
        this.burst(o, t, n, 'lowpass', 1500, 0.4, 0.3, 0.6, 200);
      },
      scream: () => {
        this.tone(o, t, 'sawtooth', 620 * r, 880 * r, 0.09, 0.32, 0.05);
        this.tone(o, t, 'triangle', 630 * r, 900 * r, 0.16, 0.36, 0.05);
      },
      fuse: () => [76, 83, 88].forEach((m, i) => this.tone(o, t + i * 0.07, 'sine', midi(m), midi(m), 0.2, 0.4)),
      spray: () => this.burst(o, t, n, 'highpass', 3600, 0.34, 0.9, 0.6, 5200, 0.08),
      land: () => this.burst(o, t, b, 'lowpass', 480, 0.9, 0.09),
      roll: () => this.burst(o, t, b, 'lowpass', 900, 0.7, 0.32, 0.6, 300, 0.05),
      tick: () => this.tone(o, t, 'square', 990, 990, 0.09, 0.03),
      coil: () => {
        this.tone(o, t, 'sawtooth', 2400, 40, 0.34, 1.1);
        this.burst(o, t, n, 'bandpass', 4200, 0.6, 0.4, 2, 500);
      },
    });
  }

  /** Keeps the continuous sounds, the radio and the voices in step with the game. */
  update(dt: number, sim: Sim, story: Story, police: Police, sky: Sky, paused: boolean): void {
    const c = this.ctx;
    if (!c) return;
    const { cam, player } = sim;
    this.x = cam.x;
    this.y = cam.y;
    this.z = cam.z;
    this.rx = -Math.cos(cam.yaw);
    this.rz = Math.sin(cam.yaw);
    const t = c.currentTime;
    const set = (p: AudioParam, v: number, k = 0.06): void => void p.setTargetAtTime(v, t, k);
    set(this.out.gain, paused ? this.volume.master * 0.25 : this.volume.master);

    const near = sim.cars.filter((v) => (v.driver !== null || v === player.car) && !v.dead).sort((a, b) => this.gapTo(a) - this.gapTo(b)).slice(0, 3);
    this.engine.forEach((e, i) => {
      const v = near[i];
      const d = v ? this.gapTo(v) : 99;
      const mine = v === player.car;
      const heavy = v ? clamp01((v.spec.mass - 0.9) / 3) : 0;
      const f = v ? (44 - heavy * 14) * (1 + v.rpm * 3.1) : 40;
      set(e.a.frequency, f, 0.04);
      set(e.b.frequency, f * 0.502, 0.04);
      set(e.f.frequency, 220 + (v ? v.rpm * 1500 + Math.abs(v.ctl.throttle) * 500 : 0), 0.05);
      set(e.g.gain, v ? ((mine ? 0.15 : 0.1) * (0.5 + v.rpm * 0.7)) / (1 + (mine ? 0 : (d / 9) ** 1.8)) : 0, 0.09);
    });
    const car = player.car;
    const speed = car ? Math.hypot(car.vx, car.vz) : 0;
    set(this.loops.road.g.gain, car && car.grounded ? Math.min(0.5, speed * 0.013) : 0);
    set(this.loops.wind.g.gain, Math.min(0.12, Math.max(0, speed - 12) * 0.0036));
    set(this.loops.skid.g.gain, car && car.grounded && car.slip > 3.4 ? Math.min(0.3, (car.slip - 3.4) * 0.05) : 0, 0.05);
    set(this.loops.rain.g.gain, sky.rain * 0.1, 0.5);
    set(this.loops.city.g.gain, 0.12 + (1 - sky.night) * 0.07, 0.6);
    const h = police.heli;
    const hd = h ? Math.hypot(h.x - cam.x, h.y - cam.y, h.z - cam.z) : 999;
    const hg = h ? 0.5 / (1 + (hd / 34) ** 1.6) : 0;
    set(this.loops.heli.g.gain, hg * 0.6, 0.2);
    set(this.loops.chop.g.gain, hg * 0.5, 0.2);

    const loud = sim.cars.filter((v) => v.siren && !v.dead).sort((a, b) => this.gapTo(a) - this.gapTo(b));
    this.siren.forEach((s, i) => {
      const v = loud[i];
      const w = v ? (sim.time * (i ? 1.7 : 0.42) + v.id * 0.37) % 1 : 0;
      set(s.o.frequency, 640 + 620 * (w < 0.5 ? w * 2 : 2 - w * 2), 0.03);
      set(s.g.gain, v ? 0.12 / (1 + (this.gapTo(v) / 26) ** 1.7) : 0, 0.1);
    });

    this.speak(story);
    const fighting = sim.npcs.some((n) => n.mode === 'fight' && !n.a.dead && n.lost < 5) || story.hunters.some((k) => !k.beaten) || police.level >= 2;
    this.heat = damp(this.heat, fighting && !story.scene ? 1 : 0, fighting ? 1.4 : 0.35, dt);
    this.band(t, car !== null, story.scene, paused);
  }

  private gapTo(v: Vehicle): number {
    return Math.hypot(v.x - this.x, v.z - this.z);
  }

  /** Short pitched blips while a line is being typed out, in each speaker's own register. */
  private speak(story: Story): void {
    const c = this.ctx;
    const s = story.subtitle;
    if (!c || !s) {
      this.typed = 0;
      return;
    }
    const n = Math.min(s.text.length, Math.floor(s.t * 42));
    if (n < this.typed) this.typed = 0;
    if (n - this.typed < 3 || n >= s.text.length) return;
    this.typed = n;
    const ch = s.text.charCodeAt(n);
    if (ch === 32 || ch === 46) return;
    const base = 150 * s.pitch * (1 + ((ch % 7) - 3) * 0.035);
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = s.phone ? 1700 : 650 + (ch % 5) * 190;
    f.Q.value = s.phone ? 2.2 : 1.1;
    f.connect(this.sfx);
    this.tone(f, c.currentTime, 'sawtooth', base, base * 0.93, s.phone ? 0.2 : 0.17, 0.06, 0.006);
    window.setTimeout(() => f.disconnect(), 300);
  }

  /** Schedules the next few beats of whatever should be playing. */
  private band(t: number, driving: boolean, scene: boolean, paused: boolean): void {
    const radio = driving && this.station < 3;
    const want = scene ? 4 : radio ? this.station : this.heat > 0.12 ? 3 : 5;
    this.music.gain.setTargetAtTime(paused ? 0 : this.volume.music * (want === 3 ? 0.55 * this.heat : want === 5 ? 0.3 : scene ? 0.34 : 0.5), t, 0.3);
    if (want !== this.playing) {
      this.playing = want;
      this.step = 0;
      this.bar = 0;
      this.chords = [];
      this.beatAt = t + 0.12;
    }
    if (this.beatAt < t - 0.5) this.beatAt = t + 0.05;
    while (this.beatAt < t + 0.28) {
      const len = PLAYERS[want].len;
      this.play(want, this.beatAt);
      this.beatAt += len;
      this.step++;
      if (this.step >= 16) {
        this.step = 0;
        this.bar++;
      }
    }
  }

  private play(id: number, t: number): void {
    const p = PLAYERS[id];
    const o = this.music;
    const s = this.step;
    // A fresh progression every eight bars, walked at random through each station's own chords.
    if (this.chords.length === 0 || (s === 0 && this.bar % 8 === 0)) this.chords = Array.from({ length: 4 }, () => pick(p.chords));
    const ch = this.chords[this.bar % 4];
    const root = ch[0];
    if (id === 0) {
      if (s === 0 || (s === 10 && Math.random() < 0.6)) ch.forEach((m, i) => this.keys(o, t + i * 0.012, midi(m + 12), 0.075, 1.9));
      if (s % 8 === 0 || (s === 6 && Math.random() < 0.5)) this.tone(o, t, 'triangle', midi(root - 12), midi(root - 12), 0.26, 0.5, 0.01);
      if (s % 4 === 2) this.burst(o, t, this.noise, 'highpass', 6500, 0.035, 0.09, 0.7, 0, 0.02);
      if (s % 2 === 0 && Math.random() < 0.3) this.keys(o, t, midi(pick(ch) + 24), 0.05, 0.8);
    } else if (id === 1) {
      if (s % 4 === 0) this.kick(o, t, 0.5);
      if (s % 4 === 2) this.burst(o, t, this.noise, 'highpass', 8000, 0.1, 0.05);
      if (s === 4 || s === 12) this.burst(o, t, this.noise, 'bandpass', 1900, 0.22, 0.13);
      const m = root - 12 + pick([0, 0, 12, 7]);
      if (s % 2 === 0 || Math.random() < 0.35) this.tone(o, t, 'sawtooth', midi(m), midi(m), 0.12, 0.12);
      if (s === 0) ch.forEach((n) => this.tone(o, t, 'sawtooth', midi(n + 12), midi(n + 12), 0.03, 1.8, 0.2));
      if (this.bar % 4 > 1 && s % 3 === 0) this.tone(o, t, 'square', midi(pick(ch) + 24), midi(pick(ch) + 24), 0.035, 0.1);
    } else if (id === 2) {
      if (s === 0 || s === 7) this.kick(o, t, 0.44);
      if (s === 8) this.burst(o, t, this.noise, 'bandpass', 2300, 0.2, 0.05, 3);
      if (s % 8 === 4) for (let e = 0; e < 4; e++) ch.forEach((m) => this.tone(o, t + e * 0.27, 'square', midi(m + 12), midi(m + 12), 0.045 * 0.55 ** e, 0.09));
      if (s === 0 || s === 3 || s === 10) this.tone(o, t, 'sine', midi(root - 12), midi(root - 12), 0.42, 0.34, 0.01);
      if (Math.random() < 0.07) for (let e = 0; e < 5; e++) this.tone(o, t + e * 0.4, 'triangle', midi(pick(ch) + 24), midi(pick(ch) + 24), 0.05 * 0.6 ** e, 0.25);
    } else if (id === 3) {
      if (s % 8 === 0 || s === 6 || s === 11) this.kick(o, t, 0.5);
      if (s % 2 === 0) this.tone(o, t, 'sawtooth', midi(root - 12), midi(root - 12), s % 4 === 0 ? 0.15 : 0.09, 0.11);
      if (s === 4 || s === 12) this.burst(o, t, this.noise, 'bandpass', 1500, 0.32, 0.16);
      if (s % 2 === 1) this.burst(o, t, this.noise, 'highpass', 7500, 0.07, 0.03);
      if (s === 0 && this.bar % 2 === 0) ch.forEach((m) => this.tone(o, t, 'sawtooth', midi(m), midi(m) * 0.997, 0.04, 2.2, 0.3));
    } else {
      // Quiet bed for conversations and for walking around.
      if (s === 0) ch.forEach((m, i) => this.tone(o, t + i * 0.05, 'triangle', midi(m), midi(m), 0.075, 3.4, 0.7));
      if (s % 4 === 0 && Math.random() < 0.4) this.keys(o, t, midi(pick(ch) + 12), 0.05, 2);
    }
  }

  private kick(o: AudioNode, t: number, g: number): void {
    this.tone(o, t, 'sine', 128, 42, g, 0.17);
    this.burst(o, t, this.noise, 'lowpass', 2500, g * 0.2, 0.012);
  }

  /** Soft electric piano: a sine with a quick bright edge. */
  private keys(o: AudioNode, t: number, f: number, g: number, d: number): void {
    this.tone(o, t, 'sine', f, f, g, d, 0.004);
    this.tone(o, t, 'sine', f * 2, f * 2, g * 0.35, d * 0.4, 0.002);
    this.tone(o, t, 'triangle', f * 5, f * 5, g * 0.12, 0.05, 0.001);
  }
}

/** Length of a sixteenth and the chords each player wanders between. */
const PLAYERS: { len: number; chords: number[][] }[] = [
  { len: 0.21, chords: [[45, 55, 60, 64], [50, 57, 60, 65], [43, 53, 59, 62], [48, 55, 59, 64], [52, 59, 62, 67]] },
  { len: 0.123, chords: [[45, 57, 60, 64], [41, 57, 60, 65], [48, 55, 60, 64], [43, 55, 59, 62]] },
  { len: 0.178, chords: [[50, 57, 62, 65], [46, 58, 62, 65], [48, 55, 60, 64], [45, 57, 60, 64]] },
  { len: 0.133, chords: [[38, 50, 53, 57], [38, 50, 53, 58], [36, 48, 55, 60], [41, 53, 56, 60]] },
  { len: 0.26, chords: [[45, 52, 57, 60], [41, 53, 57, 60], [43, 50, 55, 59], [38, 50, 57, 62]] },
  { len: 0.32, chords: [[45, 57, 64, 67], [41, 57, 60, 67], [48, 55, 64, 71], [50, 57, 65, 69]] },
];

function switchSound(id: Sfx, map: Partial<Record<Sfx, () => void>>): void {
  map[id]?.();
}

