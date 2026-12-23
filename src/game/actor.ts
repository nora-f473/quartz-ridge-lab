import { approach, clamp01, damp, dampAngle, smooth, wrapAngle } from '../core/math';
import { v3, type V3 } from '../core/mat';
import { WATER_Y } from '../world/plan';
import type { World } from '../world/world';
import { WEAPONS, type UpgradeId, type WeaponDef, type WeaponId } from './guns';
import { BODY, type Look } from './looks';
import type { Ragdoll } from './ragdoll';

export type Team = 'player' | 'civil' | 'police' | 'gang' | 'guard' | 'ally';

export interface GunState {
  id: WeaponId;
  clip: number;
  reserve: number;
  up: UpgradeId[];
}

export type Gesture = 'none' | 'talk' | 'phone' | 'cower' | 'surrender' | 'crossed' | 'sit' | 'lean';

export const STAND = 1.78;
const GRAVITY = 19;

let nextId = 1;

/** Anyone on foot: the player, passers-by, police and enemies. */
export class Actor {
  readonly id = nextId++;
  x = 0;
  y = 0;
  z = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  /** Way the body faces. */
  yaw = 0;
  /** Way they look and shoot. */
  aimYaw = 0;
  aimPitch = 0;
  aiming = false;
  /** Gun raised, 0-1. */
  aim = 0;
  hp = 100;
  maxHp = 100;
  armor = 0;
  dead = false;
  deadFor = 0;
  gun: GunState | null = null;
  /** Seconds since the last shot. */
  since = 9;
  /** Reload progress 0-1, 0 when idle. */
  reload = 0;
  /** Aim error added by recent shots, in degrees. */
  bloom = 0;
  shots = 0;
  phase = 0;
  speed = 0;
  legYaw = 0;
  legBack = 1;
  crouching = false;
  crouch = 0;
  grounded = true;
  swimming = false;
  airTime = 0;
  /** Dodge roll progress 0-1, 0 when idle. */
  roll = 0;
  rollYaw = 0;
  /** Wrench swing progress 0-1, 0 when idle. */
  swing = 0;
  /** This swing has already landed. */
  swung = false;
  /** Hit in the leg: slower for this many seconds. */
  limp = 0;
  /** Knocked over but alive: back up after this many seconds. */
  down = 0;
  flinch = 0;
  flinchYaw = 0;
  hurt = 0;
  /** Staggered: cannot shoot for this many seconds. */
  stun = 0;
  gesture: Gesture = 'none';
  clock = Math.random() * 20;
  rag: Ragdoll | null = null;
  /** Inside a vehicle, so neither drawn nor hit on foot. */
  riding = false;
  readonly joints = new Float32Array(45);
  jointsFresh = 0;
  readonly muzzle: V3 = v3();
  muzzleFresh = 0;
  invulnerable = false;
  /** Set for story characters, who cannot be hurt by the player. */
  story = false;
  radius = 0.3;

  constructor(public look: Look, public team: Team, public name = '') {}

  get def(): WeaponDef | null {
    return this.gun ? WEAPONS[this.gun.id] : null;
  }

  get height(): number {
    return STAND - 0.52 * this.crouch;
  }

  get eyeY(): number {
    return this.y + 1.56 - 0.5 * this.crouch;
  }

  get chestY(): number {
    return this.y + 1.16 - 0.42 * this.crouch;
  }

  clipSize(): number {
    const d = this.def;
    if (!d || !this.gun) return 0;
    return this.gun.up.includes('mag') ? Math.ceil(d.mag * 1.5) : d.mag;
  }

  /** Where bullets leave from. Uses the drawn gun when it is on screen. */
  gunTip(out: V3): V3 {
    if (this.muzzleFresh > 0) {
      out.x = this.muzzle.x;
      out.y = this.muzzle.y;
      out.z = this.muzzle.z;
      return out;
    }
    const s = Math.sin(this.aimYaw);
    const c = Math.cos(this.aimYaw);
    const cp = Math.cos(this.aimPitch);
    out.x = this.x + s * cp * 0.75 - c * 0.12;
    out.y = this.y + 1.34 - 0.45 * this.crouch + Math.sin(this.aimPitch) * 0.75;
    out.z = this.z + c * cp * 0.75 + s * 0.12;
    return out;
  }

  /** Walks towards a wished velocity with collision, steps, falling and swimming. */
  move(world: World, wx: number, wz: number, accel: number, dt: number): void {
    const k = this.grounded ? accel : accel * 0.22;
    this.vx = damp(this.vx, wx, k, dt);
    this.vz = damp(this.vz, wz, k, dt);
    this.slide(world, this.vx * dt, this.vz * dt);
    const floor = world.support(this.x, this.z, this.radius * 0.7, this.y);
    const deep = floor < WATER_Y - 1.1;
    if (deep && this.y <= WATER_Y - 1.05) {
      this.swimming = true;
      this.y = damp(this.y, WATER_Y - 1.18, 6, dt);
      this.vy = 0;
      this.grounded = true;
      this.airTime = 0;
      return;
    }
    this.swimming = false;
    this.vy -= GRAVITY * dt;
    this.y += this.vy * dt;
    if (this.y <= floor + 0.001 || (this.grounded && this.vy <= 0 && this.y - floor < 0.36)) {
      if (!this.grounded) this.land(-this.vy);
      this.y = this.grounded ? damp(this.y, floor, 22, dt) : floor;
      if (this.y < floor) this.y = floor;
      this.vy = 0;
      this.grounded = true;
      this.airTime = 0;
    } else {
      this.grounded = false;
      this.airTime += dt;
      if (this.vy > 0 && world.boxHit(this.x - 0.2, this.y + this.height - 0.1, this.z - 0.2, this.x + 0.2, this.y + this.height + 0.05, this.z + 0.2)) this.vy = 0;
    }
  }

  onLand: (speed: number) => void = () => {};

  private land(speed: number): void {
    if (speed > 4) this.onLand(speed);
  }

  private slide(world: World, dx: number, dz: number): void {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / 0.25));
    for (let i = 0; i < n; i++) {
      if (dx !== 0 && !this.step(world, this.x + dx / n, this.z)) this.vx = 0;
      if (dz !== 0 && !this.step(world, this.x, this.z + dz / n)) this.vz = 0;
    }
  }

  private step(world: World, x: number, z: number): boolean {
    const r = this.radius;
    const g = world.surface(x, z);
    if (g > this.y + 0.62) return false;
    const base = Math.max(this.y, g) + 0.04;
    const h = this.height - 0.08;
    if (!world.boxHit(x - r, base, z - r, x + r, base + h, z + r)) {
      this.x = x;
      this.z = z;
      return true;
    }
    // Low steps and kerbs are climbed instead of blocking.
    if (this.grounded || this.vy < 1) {
      for (const up of [0.28, 0.54]) {
        if (!world.boxHit(x - r, base + up, z - r, x + r, base + up + h, z + r)) {
          this.x = x;
          this.z = z;
          this.y = Math.max(this.y, world.support(x, z, r, this.y + up, up + 0.05));
          return true;
        }
      }
    }
    // Already inside something: let them walk out.
    if (world.boxHit(this.x - r, base, this.z - r, this.x + r, base + h, this.z + r)) {
      const free = !world.boxHit(x - 0.05, base + 0.5, z - 0.05, x + 0.05, base + 1, z + 0.05);
      if (free) {
        this.x = x;
        this.z = z;
      }
      return free;
    }
    return false;
  }

  /** Advances timers and blends that drive the animation. */
  animate(dt: number): void {
    this.clock += dt;
    this.since += dt;
    this.speed = Math.sqrt(this.vx * this.vx + this.vz * this.vz);
    this.phase += (this.speed / (0.62 + 0.13 * this.speed)) * Math.PI * dt;
    this.aim = approach(this.aim, this.aiming && this.gun !== null ? 1 : 0, dt * 7.5);
    this.crouch = approach(this.crouch, this.crouching ? 1 : 0, dt * 6);
    this.flinch = Math.max(0, this.flinch - dt * 4.2);
    this.hurt = Math.max(0, this.hurt - dt);
    this.stun = Math.max(0, this.stun - dt);
    this.limp = Math.max(0, this.limp - dt);
    this.jointsFresh -= dt;
    this.muzzleFresh -= dt;
    const d = this.def;
    if (d) this.bloom = Math.max(0, this.bloom - d.settle * dt * (this.since > 0.09 ? 1 : 0.25));
    if (this.since > 0.45) this.shots = 0;
    if (this.swing > 0) {
      this.swing += dt / 0.42;
      if (this.swing >= 1) this.swing = 0;
    }
    if (this.speed > 0.35) {
      let rel = wrapAngle(Math.atan2(this.vx, this.vz) - this.yaw);
      let back = 1;
      if (Math.abs(rel) > 1.8) {
        rel = wrapAngle(rel + Math.PI);
        back = -1;
      }
      this.legBack = back;
      this.legYaw = dampAngle(this.legYaw, rel, 12, dt);
    } else {
      this.legYaw = damp(this.legYaw, 0, 9, dt);
    }
  }

  /** Standing joint positions, for bodies that fall while off screen. */
  fillJoints(): Float32Array {
    if (this.jointsFresh > 0) return this.joints;
    const s = Math.sin(this.yaw);
    const c = Math.cos(this.yaw);
    const down = 0.3 * this.crouch;
    const pts: [number, number, number][] = [
      [0, 1.76, 0], [0, 1.4, 0], [0, 0.76, 0], [0.29, 1.32, 0], [0.31, 1.02, 0.04], [0.3, 0.74, 0.14], [-0.29, 1.32, 0], [-0.31, 1.02, 0.04], [-0.3, 0.74, 0.14],
      [0.11, 0.74, 0], [0.12, 0.4, 0.04], [0.12, 0.05, 0], [-0.11, 0.74, 0], [-0.12, 0.4, 0.04], [-0.12, 0.05, 0],
    ];
    pts.forEach(([lx, ly, lz], i) => {
      this.joints[i * 3] = this.x + lx * c + lz * s;
      this.joints[i * 3 + 1] = this.y + ly - (ly > 0.5 ? down : 0);
      this.joints[i * 3 + 2] = this.z - lx * s + lz * c;
    });
    return this.joints;
  }

  /**
   * Ray against head, chest and legs. Returns the distance or -1, and which part in hitPart.
   * Boxes turn with the body, so side-on targets are thinner.
   */
  rayHit(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): number {
    const rx = ox - this.x;
    const rz = oz - this.z;
    // Quick reject against a vertical cylinder.
    const t = Math.max(0, -(rx * dx + rz * dz) / Math.max(1e-6, dx * dx + dz * dz));
    const cx = rx + dx * t;
    const cz = rz + dz * t;
    if (cx * cx + cz * cz > 0.6 || t > max + 1) return -1;
    const s = Math.sin(this.yaw);
    const c = Math.cos(this.yaw);
    const lx = rx * c - rz * s;
    const lz = rx * s + rz * c;
    const ldx = dx * c - dz * s;
    const ldz = dx * s + dz * c;
    const ly = oy - this.y;
    const low = 0.42 * this.crouch;
    const lean = this.roll > 0 ? 0.7 : 0;
    let best = max;
    this.hitPart = 'none';
    const parts: [Part, number, number, number, number][] = [
      ['head', 0.19, 1.4 - low - lean, 1.86 - low - lean, 0.19],
      ['chest', 0.31, 0.74 - low * 0.7, 1.4 - low - lean, 0.17],
      ['legs', 0.23, 0, 0.74 - low * 0.7, 0.17],
    ];
    for (const [part, hw, y0, y1, hd] of parts) {
      const h = slab(lx, ly, lz, ldx, dy, ldz, -hw, y0, -hd, hw, y1, hd);
      if (h >= 0 && h < best) {
        best = h;
        this.hitPart = part;
      }
    }
    return this.hitPart === 'none' ? -1 : best;
  }

  hitPart: Part | 'none' = 'none';
}

export type Part = 'head' | 'chest' | 'legs';

/** Distance along a ray to an axis-aligned box, or -1. */
export function slab(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number {
  let lo = 0;
  let hi = Infinity;
  const axes: [number, number, number, number][] = [[ox, dx, x0, x1], [oy, dy, y0, y1], [oz, dz, z0, z1]];
  for (const [o, d, a, b] of axes) {
    if (Math.abs(d) < 1e-9) {
      if (o < a || o > b) return -1;
      continue;
    }
    let t0 = (a - o) / d;
    let t1 = (b - o) / d;
    if (t0 > t1) [t0, t1] = [t1, t0];
    if (t0 > lo) lo = t0;
    if (t1 < hi) hi = t1;
    if (lo > hi) return -1;
  }
  return lo;
}

export { BODY, clamp01, smooth };
