import type { Uniforms } from '../gfx/materials';
import { clamp01, damp, lerp } from '../core/math';

/** Lighting at one hour: sky top, horizon, sun or moon, light from above, light from below, glow. */
type Key = [h: number, top: number[], hor: number[], sun: number[], amb: number[], low: number[], glow: number[], night: number, exposure: number];

const KEYS: Key[] = [
  [0, [0.005, 0.008, 0.021], [0.014, 0.021, 0.042], [0.13, 0.18, 0.3], [0.055, 0.074, 0.13], [0.026, 0.03, 0.046], [0.02, 0.03, 0.05], 1, 1.35],
  [4.6, [0.006, 0.01, 0.026], [0.02, 0.026, 0.05], [0.12, 0.16, 0.27], [0.06, 0.078, 0.135], [0.028, 0.031, 0.047], [0.02, 0.03, 0.05], 1, 1.35],
  [5.4, [0.02, 0.034, 0.095], [0.17, 0.11, 0.15], [0, 0, 0], [0.1, 0.115, 0.185], [0.05, 0.047, 0.06], [0.32, 0.14, 0.09], 0.8, 1.2],
  [6.1, [0.05, 0.1, 0.24], [0.66, 0.36, 0.26], [1.05, 0.5, 0.26], [0.19, 0.21, 0.3], [0.11, 0.092, 0.09], [0.9, 0.42, 0.18], 0.3, 1],
  [7.2, [0.08, 0.2, 0.44], [0.74, 0.58, 0.46], [2.5, 1.65, 0.98], [0.33, 0.39, 0.5], [0.2, 0.175, 0.16], [0.7, 0.4, 0.2], 0, 0.88],
  [9.5, [0.075, 0.235, 0.54], [0.52, 0.66, 0.74], [2.95, 2.55, 2.02], [0.42, 0.5, 0.6], [0.24, 0.225, 0.2], [0.3, 0.25, 0.17], 0, 0.8],
  [13, [0.07, 0.235, 0.58], [0.48, 0.64, 0.75], [3.1, 2.85, 2.42], [0.45, 0.53, 0.63], [0.26, 0.25, 0.23], [0.22, 0.2, 0.15], 0, 0.78],
  [16.3, [0.08, 0.22, 0.49], [0.66, 0.62, 0.55], [3, 2.32, 1.5], [0.41, 0.45, 0.54], [0.25, 0.21, 0.18], [0.48, 0.32, 0.16], 0, 0.82],
  [18, [0.09, 0.135, 0.34], [0.98, 0.5, 0.26], [2.6, 1.15, 0.45], [0.31, 0.29, 0.38], [0.2, 0.15, 0.13], [1.05, 0.48, 0.16], 0.08, 0.95],
  [18.9, [0.05, 0.065, 0.2], [0.62, 0.27, 0.21], [0.95, 0.32, 0.16], [0.18, 0.17, 0.27], [0.105, 0.085, 0.1], [0.85, 0.28, 0.12], 0.5, 1.1],
  [19.5, [0.02, 0.028, 0.085], [0.17, 0.095, 0.13], [0, 0, 0], [0.1, 0.105, 0.18], [0.055, 0.05, 0.066], [0.28, 0.1, 0.08], 0.85, 1.25],
  [20.4, [0.007, 0.011, 0.03], [0.026, 0.028, 0.055], [0.12, 0.16, 0.27], [0.06, 0.078, 0.135], [0.03, 0.033, 0.05], [0.03, 0.03, 0.05], 1, 1.35],
  [24, [0.005, 0.008, 0.021], [0.014, 0.021, 0.042], [0.13, 0.18, 0.3], [0.055, 0.074, 0.13], [0.026, 0.03, 0.046], [0.02, 0.03, 0.05], 1, 1.35],
];

/** Time of day and weather. */
export class Sky {
  hour = 7;
  /** Game hours per real second. */
  rate = 1 / 75;
  frozen = false;
  /** 0 clear, 1 full storm. */
  storm = 0;
  stormTarget = 0;
  night = 0;
  flash = 0;
  /** Called when lightning strikes, with a delay for the thunder. */
  onThunder: (delay: number) => void = () => {};
  private wet = 0;
  private nextBolt = 6;
  private time = 0;

  update(dt: number): void {
    this.time += dt;
    if (!this.frozen) this.hour = (this.hour + dt * this.rate) % 24;
    this.storm = damp(this.storm, this.stormTarget, 0.35, dt);
    this.wet = damp(this.wet, this.storm > 0.45 ? 1 : 0, this.storm > 0.45 ? 0.25 : 0.05, dt);
    this.flash = Math.max(0, this.flash - dt * 3.4);
    if (this.storm > 0.75) {
      this.nextBolt -= dt;
      if (this.nextBolt <= 0) {
        this.nextBolt = 5 + Math.random() * 11;
        this.flash = 0.7 + Math.random() * 0.5;
        this.onThunder(0.4 + Math.random() * 2.2);
      }
    }
  }

  get rain(): number {
    return clamp01((this.storm - 0.35) * 1.7);
  }

  apply(u: Uniforms): void {
    let i = 0;
    while (i < KEYS.length - 2 && this.hour >= KEYS[i + 1][0]) i++;
    const a = KEYS[i];
    const b = KEYS[i + 1];
    const t = clamp01((this.hour - a[0]) / (b[0] - a[0]));
    const mix = (k: 1 | 2 | 3 | 4 | 5 | 6, c: number): number => lerp(a[k][c], b[k][c], t);
    const s = this.storm;
    this.night = lerp(a[7], b[7], t);
    const grey = (r: number, g: number, bl: number): number => r * 0.3 + g * 0.5 + bl * 0.2;
    const tops = [mix(1, 0), mix(1, 1), mix(1, 2)];
    const hors = [mix(2, 0), mix(2, 1), mix(2, 2)];
    const gt = grey(tops[0], tops[1], tops[2]);
    const gh = grey(hors[0], hors[1], hors[2]);
    const cool = [0.92, 1, 1.12];
    const top = tops.map((v, k) => lerp(v, gt * cool[k] * 0.75, s));
    const hor = hors.map((v, k) => lerp(v, gh * cool[k] * 0.55, s * 0.92));
    u.uSkyTop.value.set(top[0], top[1], top[2]);
    u.uSkyHor.value.set(hor[0], hor[1], hor[2]);
    const dim = 1 - 0.88 * s;
    u.uSunCol.value.set(mix(3, 0) * dim, mix(3, 1) * dim, mix(3, 2) * dim);
    const amb = 1 - 0.3 * s;
    u.uAmbTop.value.set(mix(4, 0) * amb, mix(4, 1) * amb, mix(4, 2) * amb);
    u.uAmbBot.value.set(mix(5, 0) * amb, mix(5, 1) * amb, mix(5, 2) * amb);
    u.uGlowCol.value.set(mix(6, 0) * dim, mix(6, 1) * dim, mix(6, 2) * dim);
    u.uNight.value = Math.max(this.night, s * 0.45);
    u.uExposure.value = lerp(a[8], b[8], t);
    u.uCloud.value = lerp(0.32, 1, s);
    u.uFog.value = lerp(0.0015, 0.0036, s) * lerp(1, 1.12, this.night);
    u.uWet.value = this.wet;
    u.uFlash.value = this.flash * this.flash;
    u.uTime.value = this.time % 3600;

    // The sun crosses from east to west by day; the moon takes the same path at night.
    const day = (this.hour - 5.4) / 14.1;
    const isDay = day > 0 && day < 1;
    const arc = (k: number): [number, number, number] => {
      const y = Math.sin(Math.PI * k);
      return [Math.cos(Math.PI * k) * 0.92, y * 0.86, 0.42];
    };
    const sun = arc(day);
    const moonT = ((this.hour - 19.5 + 24) % 24) / 9.9;
    const moon = moonT < 1 ? arc(0.12 + moonT * 0.76) : [0, -1, 0];
    u.uSunPos.value.set(sun[0], isDay ? sun[1] : -1, sun[2]).normalize();
    u.uMoonPos.value.set(moon[0], moon[1], moon[2]).normalize();
    const l = isDay ? sun : moon;
    u.uSunDir.value.set(l[0], Math.max(l[1], 0.2), l[2]).normalize();
  }
}
