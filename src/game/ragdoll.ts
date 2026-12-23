import type { World } from '../world/world';

/** Node order: crown, neck, pelvis, then left and right shoulder, elbow, hand, hip, knee, foot. */
export const NODE = { CROWN: 0, NECK: 1, PELVIS: 2, LSH: 3, LEL: 4, LHA: 5, RSH: 6, REL: 7, RHA: 8, LHI: 9, LKN: 10, LFO: 11, RHI: 12, RKN: 13, RFO: 14 } as const;
const N = 15;

const BONES: [number, number, number][] = [
  [0, 1, 1], [1, 2, 1], [1, 3, 1], [1, 6, 1], [3, 6, 1], [2, 3, 1], [2, 6, 1], [3, 4, 1], [4, 5, 1], [6, 7, 1], [7, 8, 1],
  [2, 9, 1], [2, 12, 1], [9, 12, 1], [1, 9, 1], [1, 12, 1], [9, 10, 1], [10, 11, 1], [12, 13, 1], [13, 14, 1],
  // Loose braces that keep the head up and the legs from folding through each other.
  [0, 3, 0.25], [0, 6, 0.25], [10, 13, 0.06], [2, 10, 0.08], [2, 13, 0.08],
];

/** Falling body made of points and rods. */
export class Ragdoll {
  readonly p = new Float32Array(N * 3);
  private readonly q = new Float32Array(N * 3);
  private readonly len = new Float32Array(BONES.length);
  age = 0;
  asleep = false;
  private owed = 0;

  constructor(joints: Float32Array, vx: number, vy: number, vz: number, dt = 1 / 60) {
    this.p.set(joints);
    for (let i = 0; i < N; i++) {
      this.q[i * 3] = joints[i * 3] - vx * dt;
      this.q[i * 3 + 1] = joints[i * 3 + 1] - vy * dt;
      this.q[i * 3 + 2] = joints[i * 3 + 2] - vz * dt;
    }
    BONES.forEach(([a, b], i) => {
      this.len[i] = Math.hypot(this.p[a * 3] - this.p[b * 3], this.p[a * 3 + 1] - this.p[b * 3 + 1], this.p[a * 3 + 2] - this.p[b * 3 + 2]);
    });
  }

  /** Kicks nodes near a point, in metres per second. */
  push(x: number, y: number, z: number, vx: number, vy: number, vz: number, radius: number, dt = 1 / 60): void {
    this.asleep = false;
    this.age = Math.min(this.age, 2);
    for (let i = 0; i < N; i++) {
      const o = i * 3;
      const d = Math.hypot(this.p[o] - x, this.p[o + 1] - y, this.p[o + 2] - z);
      if (d > radius) continue;
      const k = (1 - d / radius) * dt;
      this.q[o] -= vx * k;
      this.q[o + 1] -= vy * k;
      this.q[o + 2] -= vz * k;
    }
  }

  update(world: World, dt: number): void {
    if (this.asleep) return;
    this.age += dt;
    this.owed = Math.min(this.owed + dt, 0.05);
    while (this.owed >= 1 / 61) {
      this.owed -= 1 / 60;
      this.step(world);
    }
    if (this.age > 4.5) this.asleep = true;
  }

  private step(world: World): void {
    const { p, q } = this;
    const g = 11 / 3600;
    for (let i = 0; i < N; i++) {
      const o = i * 3;
      const vx = (p[o] - q[o]) * 0.992;
      const vy = (p[o + 1] - q[o + 1]) * 0.995;
      const vz = (p[o + 2] - q[o + 2]) * 0.992;
      q[o] = p[o];
      q[o + 1] = p[o + 1];
      q[o + 2] = p[o + 2];
      p[o] += Math.max(-0.5, Math.min(0.5, vx));
      p[o + 1] += Math.max(-0.5, Math.min(0.5, vy)) - g;
      p[o + 2] += Math.max(-0.5, Math.min(0.5, vz));
    }
    for (let it = 0; it < 5; it++) {
      for (let i = 0; i < BONES.length; i++) {
        const [a, b, k] = BONES[i];
        const ax = a * 3;
        const bx = b * 3;
        const dx = p[bx] - p[ax];
        const dy = p[bx + 1] - p[ax + 1];
        const dz = p[bx + 2] - p[ax + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-4;
        const f = ((d - this.len[i]) / d) * 0.5 * k;
        p[ax] += dx * f;
        p[ax + 1] += dy * f;
        p[ax + 2] += dz * f;
        p[bx] -= dx * f;
        p[bx + 1] -= dy * f;
        p[bx + 2] -= dz * f;
      }
    }
    const r = 0.07;
    for (let i = 0; i < N; i++) {
      const o = i * 3;
      if (i % 3 !== 1 && world.boxHit(p[o] - r, p[o + 1] - r, p[o + 2] - r, p[o] + r, p[o + 1] + r, p[o + 2] + r)) {
        // Slide back along whichever axis was clear a moment ago.
        if (!world.boxHit(p[o] - r, q[o + 1] - r, p[o + 2] - r, p[o] + r, q[o + 1] + r, p[o + 2] + r)) p[o + 1] = q[o + 1];
        else {
          p[o] = q[o];
          p[o + 2] = q[o + 2];
        }
        q[o] = p[o] - (p[o] - q[o]) * 0.4;
        q[o + 2] = p[o + 2] - (p[o + 2] - q[o + 2]) * 0.4;
      }
      const floor = world.surface(p[o], p[o + 2]) + r;
      if (p[o + 1] < floor) {
        p[o + 1] = floor;
        q[o] = p[o] - (p[o] - q[o]) * 0.62;
        q[o + 2] = p[o + 2] - (p[o + 2] - q[o + 2]) * 0.62;
        q[o + 1] = floor;
      }
    }
  }
}
