import { approach, clamp, clamp01, damp, hash2, lerp } from '../core/math';
import { at, child, m4, place, v3, voxelMatrix, type M4 } from '../core/mat';
import type { VoxelBatch } from '../gfx/batch';
import type { Gfx } from '../gfx/gfx';
import { meshModel } from '../voxel/mesher';
import type { VoxelModel } from '../voxel/model';
import { palettes, GLOW } from '../voxel/palette';
import { rayVoxels, type VoxelHit } from '../voxel/raycast';
import { WATER_Y } from '../world/plan';
import type { Debris, Static, World } from '../world/world';
import type { Actor } from './actor';
import { CAR_SCALE as K, wheelModel, type CarSpec } from './cars';

export interface Controls {
  throttle: number;
  /** -1 left, 1 right. */
  steer: number;
  handbrake: boolean;
}

export interface CarHooks {
  debris(d: Debris, vx: number, vy: number, vz: number): void;
  /** Any solid knock, with the change in speed. */
  crash(v: Vehicle, x: number, y: number, z: number, dv: number, into: 'static' | 'car'): void;
  explode(v: Vehicle): void;
}

const GRAVITY = 16;
let nextId = 1;

export class Vehicle {
  readonly id = nextId++;
  x = 0;
  y = 0;
  z = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  yaw = 0;
  pitch = 0;
  roll = 0;
  /** Yaw rate. */
  w = 0;
  steer = 0;
  spin = 0;
  /** Body sway on its springs. */
  heave = 0;
  heaveV = 0;
  leanX = 0;
  leanZ = 0;
  readonly ctl: Controls = { throttle: 0, steer: 0, handbrake: false };
  hp: number;
  driver: Actor | null = null;
  riders: Actor[] = [];
  grounded = true;
  airTime = 0;
  slip = 0;
  burning = 0;
  dead = false;
  deadFor = 0;
  sunk = 0;
  siren = false;
  lights = false;
  braking = false;
  horn = 0;
  /** Unattended and still: skips physics until something touches it. */
  parked = false;
  /** Kept in the world for a mission. */
  keep = false;
  tyres = 4;
  /** Engine cut out for this many seconds, by the Arc Lance. */
  stall = 0;
  /** Cannot be entered for now, for story reasons. */
  locked = false;
  lastHitBy: Actor | null = null;
  model: VoxelModel;
  own: VoxelBatch | null = null;
  dirty = false;
  readonly m: M4 = m4();
  /** Forward speed after the last step. */
  speed = 0;
  rpm = 0;
  private readonly vh: VoxelHit = { t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, color: 0 };

  constructor(readonly spec: CarSpec, public row: number) {
    this.hp = spec.hp;
    this.model = spec.model;
  }

  get fx(): number {
    return Math.sin(this.yaw);
  }

  get fz(): number {
    return Math.cos(this.yaw);
  }

  put(world: World, x: number, z: number, yaw: number): this {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.y = world.surface(x, z);
    this.settle(world);
    this.refresh();
    return this;
  }

  private settle(world: World): void {
    const g = this.ground(world);
    this.y = g.h;
    this.pitch = g.pitch;
    this.roll = g.roll;
  }

  /** Average height and tilt of the ground under the four wheels. */
  private ground(world: World): { h: number; pitch: number; roll: number } {
    const s = this.spec;
    const sx = this.fx;
    const cz = this.fz;
    const a = s.hw * 0.85;
    const f = s.hl * 0.66;
    const h = (lx: number, lz: number): number => Math.max(world.surface(this.x + lx * cz + lz * sx, this.z - lx * sx + lz * cz), WATER_Y - 2.2);
    const lf = h(a, f);
    const rf = h(-a, f);
    const lr = h(a, -f);
    const rr = h(-a, -f);
    return { h: (lf + rf + lr + rr) / 4, pitch: Math.atan2((lr + rr - lf - rf) / 2, 2 * f), roll: Math.atan2((lf + lr - rf - rr) / 2, 2 * a) };
  }

  step(world: World, dt: number, hooks: CarHooks): void {
    const s = this.spec;
    if (this.parked && !this.driver) {
      if (Math.abs(this.vx) + Math.abs(this.vz) < 0.3 && this.grounded) {
        this.vx = this.vz = this.w = 0;
        return;
      }
      this.parked = false;
    }
    this.stall = Math.max(0, this.stall - dt);
    const alive = !this.dead && this.sunk <= 0 && this.driver !== null && this.stall <= 0;
    const throttle = alive ? this.ctl.throttle : 0;
    const hand = alive ? this.ctl.handbrake : this.driver === null;
    const fx = this.fx;
    const fz = this.fz;
    let vF = this.vx * fx + this.vz * fz;
    let vR = -this.vx * fz + this.vz * fx;
    const v0 = vF;
    this.braking = false;
    const health = clamp01(this.hp / s.hp);
    const punch = 0.72 + 0.28 * Math.sqrt(health);
    const flat = 1 - (4 - this.tyres) * 0.12;

    if (this.grounded) {
      const top = s.top * flat * (0.8 + 0.2 * health);
      if (throttle > 0) {
        if (vF < -0.5) {
          vF = Math.min(0, vF + s.brake * throttle * dt);
          this.braking = true;
        } else vF += s.accel * punch * throttle * Math.max(0, 1 - (vF / top) ** 2) * dt * (hand ? 0.35 : 1);
      } else if (throttle < 0) {
        if (vF > 0.8) {
          vF = Math.max(0, vF + s.brake * throttle * dt);
          this.braking = true;
        } else vF += s.accel * 0.6 * throttle * Math.max(0, 1 - (vF / 11) ** 2) * dt;
      }
      if (hand) vF = approach(vF, 0, (alive ? 6.5 : 5) * dt);
      vF -= vF * (0.055 + (throttle === 0 ? 0.24 : 0)) * dt;
      if (throttle === 0) vF = approach(vF, 0, 0.7 * dt);
      vF -= Math.sin(-this.pitch) * 7.5 * dt;

      // Less lock at speed, and yaw can never outrun what the tyres can hold.
      const quick = clamp01(Math.abs(vF) / s.top);
      const lock = lerp(0.6, 0.12, Math.sqrt(quick));
      this.steer = approach(this.steer, (alive ? this.ctl.steer : 0) * lock, dt * (Math.abs(this.ctl.steer) > 0.01 ? 2.6 : 4.2));
      const base = (s.wf - s.wr) * K;
      const hold = s.grip * 11.5 * flat;
      let want = (-vF * Math.tan(this.steer)) / base;
      const limit = (hold * (hand ? 2.1 : 1.12)) / Math.max(3, Math.abs(vF));
      want = clamp(want, -limit, limit);
      this.w = damp(this.w, want, hand ? 4.2 : 8.5, dt);
      const sliding = Math.abs(vR) > 3.2;
      const rate = (hand ? 1.35 : sliding ? 3.4 : 9.5) * s.grip * flat;
      const keep = Math.exp(-rate * dt);
      const lost = Math.min(Math.abs(vR) * (1 - keep), hold * 1.7 * dt);
      vR -= Math.sign(vR) * lost;
      // Part of the slide turns back into forward speed, which lets drifts carry.
      if (Math.abs(vF) > 2) vF += Math.sign(vF) * lost * 0.38;
    } else {
      this.w = damp(this.w, 0, 0.5, dt);
    }
    this.slip = Math.abs(vR);
    this.vx = fx * vF - fz * vR;
    this.vz = fz * vF + fx * vR;
    this.speed = vF;
    this.yaw += this.w * dt;
    this.spin += (vF * dt) / (2.6 * K);
    this.rpm = damp(this.rpm, alive ? clamp01(0.16 + Math.abs(throttle) * 0.2 + gearRpm(Math.abs(vF) / s.top) * 0.75) : 0, 8, dt);

    const n = Math.max(1, Math.ceil((Math.hypot(this.vx, this.vz) * dt) / 0.7));
    for (let i = 0; i < n; i++) {
      this.x += (this.vx * dt) / n;
      this.z += (this.vz * dt) / n;
      this.collide(world, hooks);
    }

    // Springs: squat under power, dive under braking, lean in corners.
    const acc = (vF - v0) / Math.max(dt, 1e-3);
    this.leanX = damp(this.leanX, clamp(-acc * 0.0042, -0.055, 0.075), 7, dt);
    this.leanZ = damp(this.leanZ, clamp(this.w * vF * 0.0052, -0.09, 0.09), 6, dt);
    this.heaveV += (-this.heave * 160 - this.heaveV * 13) * dt;
    this.heave = clamp(this.heave + this.heaveV * dt, -0.16, 0.16);

    const g = this.ground(world);
    const fall = this.y + this.vy * dt - 0.5 * GRAVITY * dt * dt;
    if (fall <= g.h + (this.grounded ? 0.1 : 0)) {
      const rise = (g.h - this.y) / Math.max(dt, 1e-3);
      if (!this.grounded) {
        this.heaveV -= Math.min(3.4, -this.vy * 0.32);
        if (this.vy < -7) this.damage((-this.vy - 7) * 24, null);
        if (this.airTime > 0.25) hooks.crash(this, this.x, this.y, this.z, Math.min(6, -this.vy * 0.5), 'static');
      } else this.heaveV += clamp(rise * 0.05, -0.5, 0.5);
      this.vy = clamp(rise, -14, 14);
      this.y = g.h;
      this.grounded = true;
      this.airTime = 0;
      this.pitch = damp(this.pitch, g.pitch, 16, dt);
      this.roll = damp(this.roll, g.roll, 16, dt);
    } else {
      this.y = fall;
      this.vy -= GRAVITY * dt;
      this.grounded = false;
      this.airTime += dt;
      this.pitch = damp(this.pitch, clamp(-this.vy * 0.02, -0.4, 0.5), 1.2, dt);
    }

    if (this.y < WATER_Y - 0.35 && world.surface(this.x, this.z) < WATER_Y - 0.6) {
      this.sunk += dt;
      this.vx = damp(this.vx, 0, 1.6, dt);
      this.vz = damp(this.vz, 0, 1.6, dt);
      this.y = Math.max(this.y, WATER_Y - 0.5 - this.sunk * 0.42);
      this.vy = 0;
      if (this.sunk > 0.5) this.hp = Math.min(this.hp, 1);
    }

    if (!this.dead && this.hp < s.hp * 0.12 && this.sunk <= 0) {
      this.burning += dt;
      if (this.burning > 5.5) this.blow(hooks);
    }
    if (this.dead) this.deadFor += dt;
    this.horn = Math.max(0, this.horn - dt);
    this.refresh();
  }

  blow(hooks: CarHooks): void {
    if (this.dead) return;
    this.dead = true;
    this.hp = 0;
    this.siren = false;
    this.lights = false;
    this.vy = 6.5;
    this.grounded = false;
    this.w += (hash2(this.id, 7) - 0.5) * 3;
    hooks.explode(this);
  }

  damage(n: number, by: Actor | null): void {
    if (this.dead) return;
    this.hp = Math.max(0, this.hp - n);
    if (by) this.lastHitBy = by;
  }

  refresh(): void {
    place(this.m, this.x, this.y + this.heave, this.z, this.pitch + this.leanX, this.yaw, this.roll + this.leanZ);
  }

  private collide(world: World, hooks: CarHooks): void {
    const { hw, hl } = this.spec;
    const fx = this.fx;
    const fz = this.fz;
    for (let i = 0; i < 8; i++) {
      const lx = EDGE[i][0] * hw;
      const lz = EDGE[i][1] * hl;
      const px = lx * fz + lz * fx;
      const pz = -lx * fx + lz * fz;
      const len = Math.hypot(px, pz);
      const dx = px / len;
      const dz = pz / len;
      // Sudden rises such as sea walls stop a car like any other wall.
      const g = world.surface(this.x + px, this.z + pz);
      if (g > this.y + 0.85) {
        const into = this.vx * dx + this.vz * dz;
        this.x -= dx * 0.12;
        this.z -= dz * 0.12;
        if (into > 0) this.strike(px, pz, -dx, -dz, hooks, null);
        continue;
      }
      const h = world.raycast(this.x, this.y + 0.62, this.z, dx, 0, dz, len, true);
      if (h.kind !== 'static' || h.st === null) continue;
      const st = h.st;
      const rate = Math.hypot(this.vx, this.vz);
      if (rate > st.def.snap || (st.def.snap < 14 && rate > st.def.snap * 0.6 && this.spec.mass > 2)) {
        world.snap(st, this.vx, this.vz, this.driver);
        const cost = Math.min(0.3, st.def.snap * 0.012) / Math.max(0.8, this.spec.mass * 0.6);
        this.vx *= 1 - cost;
        this.vz *= 1 - cost;
        this.damage(st.def.snap * 1.2, null);
        hooks.crash(this, h.x, h.y, h.z, 2, 'static');
        continue;
      }
      const nx = h.nx;
      const nz = h.nz;
      const depth = (len - h.t) * Math.max(0, -(dx * nx + dz * nz));
      this.x += nx * (depth + 0.01);
      this.z += nz * (depth + 0.01);
      this.strike(px * (h.t / len), pz * (h.t / len), nx, nz, hooks, st);
    }
  }

  /** Bounces off something fixed at offset (rx, rz) with surface normal (nx, nz). */
  private strike(rx: number, rz: number, nx: number, nz: number, hooks: CarHooks, st: Static | null): void {
    const vpx = this.vx + this.w * rz;
    const vpz = this.vz - this.w * rx;
    const vn = vpx * nx + vpz * nz;
    if (vn >= 0) return;
    const inertia = (this.spec.hl ** 2 + this.spec.hw ** 2) / 2.4;
    const arm = nx * rz - nz * rx;
    const j = (-1.18 * vn) / (1 + (arm * arm) / inertia);
    this.vx += nx * j;
    this.vz += nz * j;
    this.w = clamp(this.w + (arm * j) / inertia, -5, 5);
    const drag = 0.94;
    const tx = -nz;
    const tz = nx;
    const vt = this.vx * tx + this.vz * tz;
    this.vx -= tx * vt * (1 - drag);
    this.vz -= tz * vt * (1 - drag);
    if (j > 2.2) {
      this.damage((j - 2.2) ** 1.35 * 9, null);
      if (j > 4) this.dent(this.x + rx, this.y + 0.62, this.z + rz, Math.min(0.62, 0.14 + j * 0.022), j, hooks);
      hooks.crash(this, this.x + rx, this.y + 0.6, this.z + rz, j, 'static');
      if (st && st.def.chips && j > 5) st.hp -= j;
    }
  }

  /** Removes bodywork around a world point. */
  dent(x: number, y: number, z: number, r: number, force: number, hooks: CarHooks): void {
    const p = this.toLocal(x, y, z);
    const rr = r / K;
    const m0 = this.model;
    let m = m0;
    let cut = 0;
    for (let vy = Math.max(3, Math.floor(p.y - rr)); vy <= Math.min(m0.sy - 1, p.y + rr); vy++) {
      for (let vz = Math.max(0, Math.floor(p.z - rr)); vz <= Math.min(m0.sz - 1, p.z + rr); vz++) {
        for (let vx = Math.max(0, Math.floor(p.x - rr)); vx <= Math.min(m0.sx - 1, p.x + rr); vx++) {
          const c = m.data[m.index(vx, vy, vz)];
          if (!c) continue;
          const d = Math.hypot(vx + 0.5 - p.x, vy + 0.5 - p.y, vz + 0.5 - p.z) / rr;
          if (d > 0.6 + 0.4 * hash2(vx * 31 + vy * 7, vz + this.id)) continue;
          if (m === m0 && this.model === this.spec.model) {
            m = m0.clone();
            this.model = m;
          }
          m.data[m.index(vx, vy, vz)] = 0;
          if (cut++ < 9) {
            const [cr, cg, cb] = palettes.read(this.row, c);
            at(this.m, (vx + 0.5 - m.sx / 2) * K, (vy + 0.5) * K, (vz + 0.5 - m.sz / 2) * K, P);
            hooks.debris({ x: P.x, y: P.y, z: P.z, size: K, r: cr, g: cg, b: cb }, this.vx * 0.5 + (P.x - this.x) * force * 0.25, 1.5 + force * 0.2, this.vz * 0.5 + (P.z - this.z) * force * 0.25);
          }
        }
      }
    }
    if (cut > 0) this.dirty = true;
  }

  /** World point to voxel coordinates. */
  toLocal(x: number, y: number, z: number): { x: number; y: number; z: number } {
    const m = this.m;
    const dx = x - m[12];
    const dy = y - m[13];
    const dz = z - m[14];
    return {
      x: (dx * m[0] + dy * m[1] + dz * m[2]) / K + this.model.sx / 2,
      y: (dx * m[4] + dy * m[5] + dz * m[6]) / K,
      z: (dx * m[8] + dy * m[9] + dz * m[10]) / K + this.model.sz / 2,
    };
  }

  /** Bullet ray against the bodywork, voxel by voxel. Returns the distance or -1. */
  rayHit(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): number {
    const r = this.spec.hl + 0.6;
    const rx = this.x - ox;
    const ry = this.y + 0.8 - oy;
    const rz = this.z - oz;
    const t = rx * dx + ry * dy + rz * dz;
    if (t < -r || t > max + r) return -1;
    if ((rx - dx * t) ** 2 + (ry - dy * t) ** 2 + (rz - dz * t) ** 2 > r * r) return -1;
    const o = this.toLocal(ox, oy, oz);
    const m = this.m;
    if (!rayVoxels(
      this.model, o.x, o.y, o.z,
      (dx * m[0] + dy * m[1] + dz * m[2]) / K, (dx * m[4] + dy * m[5] + dz * m[6]) / K, (dx * m[8] + dy * m[9] + dz * m[10]) / K,
      max, this.vh,
    )) return -1;
    this.hitGlass = palettes.read(this.row, this.vh.color)[3] === GLOW.GLASS;
    this.hitFront = this.vh.z > this.model.sz * 0.68;
    this.hitCabin = this.vh.y > this.model.sy * 0.42;
    return this.vh.t;
  }

  hitGlass = false;
  hitFront = false;
  hitCabin = false;

  /** Distance from a point to the car's outline on the ground, negative inside. */
  gap(x: number, z: number): number {
    const dx = x - this.x;
    const dz = z - this.z;
    const lx = Math.abs(dx * this.fz - dz * this.fx) - this.spec.hw;
    const lz = Math.abs(dx * this.fx + dz * this.fz) - this.spec.hl;
    if (lx < 0 && lz < 0) return Math.max(lx, lz);
    return Math.hypot(Math.max(0, lx), Math.max(0, lz));
  }

  /** Where someone sits: 0 driver, 1 front passenger, 2 and 3 in the back. */
  seat(i: number, out: { x: number; y: number; z: number }): void {
    const lx = (i % 2 === 0 ? 0.42 : -0.42) * this.spec.hw;
    const lz = (i < 2 ? 0.08 : -0.26) * this.spec.hl + this.spec.cab;
    at(this.m, lx, this.spec.h * 0.66, lz, P);
    out.x = P.x;
    out.y = P.y;
    out.z = P.z;
  }

  /** World position of a door: 1 left (driver), -1 right. */
  door(side: number): { x: number; z: number } {
    const lx = side * (this.spec.hw + 0.55);
    const lz = this.spec.hl * 0.12;
    return { x: this.x + lx * this.fz + lz * this.fx, z: this.z - lx * this.fx + lz * this.fz };
  }
}

const EDGE = [[1, 1], [-1, 1], [0, 1], [1, 0.4], [-1, 0.4], [1, -1], [-1, -1], [0, -1]];
const P = v3();

/** Engine note climbs through five gears. */
function gearRpm(k: number): number {
  const g = clamp01(k) * 4.99;
  const i = Math.floor(g);
  return 0.35 + 0.65 * (g - i) * (i === 0 ? 1 : 0.8) + (i > 0 ? 0.12 : 0);
}

/** Two cars pressed together: separate them and share the momentum. */
export function bump(a: Vehicle, b: Vehicle, hooks: CarHooks): void {
  const reachR = a.spec.hl + b.spec.hl + 0.4;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  if (dx * dx + dz * dz > reachR * reachR || Math.abs(a.y - b.y) > 1.6) return;
  let depth = Infinity;
  let nx = 0;
  let nz = 0;
  for (const c of [a, b]) {
    for (const [ax, az] of [[c.fx, c.fz], [c.fz, -c.fx]]) {
      const ra = a.spec.hl * Math.abs(ax * a.fx + az * a.fz) + a.spec.hw * Math.abs(ax * a.fz - az * a.fx);
      const rb = b.spec.hl * Math.abs(ax * b.fx + az * b.fz) + b.spec.hw * Math.abs(ax * b.fz - az * b.fx);
      const d = dx * ax + dz * az;
      const o = ra + rb - Math.abs(d);
      if (o <= 0) return;
      if (o < depth) {
        depth = o;
        const s = d < 0 ? -1 : 1;
        nx = ax * s;
        nz = az * s;
      }
    }
  }
  const ma = a.dead ? a.spec.mass * 0.8 : a.spec.mass;
  const mb = b.dead ? b.spec.mass * 0.8 : b.spec.mass;
  const total = ma + mb;
  a.x -= nx * depth * (mb / total);
  a.z -= nz * depth * (mb / total);
  b.x += nx * depth * (ma / total);
  b.z += nz * depth * (ma / total);
  // Contact near the corner of each car closest to the other.
  let cx = 0;
  let cz = 0;
  let n = 0;
  for (const [c, o] of [[a, b], [b, a]] as [Vehicle, Vehicle][]) {
    for (const [ex, ez] of EDGE) {
      const px = c.x + ex * c.spec.hw * c.fz + ez * c.spec.hl * c.fx;
      const pz = c.z - ex * c.spec.hw * c.fx + ez * c.spec.hl * c.fz;
      if (o.gap(px, pz) < 0.25) {
        cx += px;
        cz += pz;
        n++;
      }
    }
  }
  if (n === 0) {
    cx = a.x + dx * 0.5;
    cz = a.z + dz * 0.5;
    n = 1;
  }
  cx /= n;
  cz /= n;
  const rax = cx - a.x;
  const raz = cz - a.z;
  const rbx = cx - b.x;
  const rbz = cz - b.z;
  const rvx = b.vx + b.w * rbz - a.vx - a.w * raz;
  const rvz = b.vz - b.w * rbx - a.vz + a.w * rax;
  const vn = rvx * nx + rvz * nz;
  if (vn >= 0) return;
  const ia = (ma * (a.spec.hl ** 2 + a.spec.hw ** 2)) / 2.4;
  const ib = (mb * (b.spec.hl ** 2 + b.spec.hw ** 2)) / 2.4;
  const aa = nx * raz - nz * rax;
  const ab = nx * rbz - nz * rbx;
  const j = (-1.2 * vn) / (1 / ma + 1 / mb + (aa * aa) / ia + (ab * ab) / ib);
  a.vx -= (nx * j) / ma;
  a.vz -= (nz * j) / ma;
  a.w = clamp(a.w - (aa * j) / ia, -5, 5);
  b.vx += (nx * j) / mb;
  b.vz += (nz * j) / mb;
  b.w = clamp(b.w + (ab * j) / ib, -5, 5);
  a.parked = b.parked = false;
  const da = j / ma;
  const db = j / mb;
  if (Math.max(da, db) > 2) {
    for (const [c, dv, o] of [[a, da, b], [b, db, a]] as [Vehicle, number, Vehicle][]) {
      if (dv > 2.2) c.damage((dv - 2.2) ** 1.3 * 8, o.driver);
      if (dv > 4) c.dent(cx, c.y + 0.6, cz, Math.min(0.6, 0.12 + dv * 0.022), dv, hooks);
    }
    hooks.crash(a, cx, a.y + 0.6, cz, Math.max(da, db), 'car');
  }
}

/** Meshes and drawing for all vehicles. */
export class CarPark {
  private readonly bodies = new Map<CarSpec, VoxelBatch>();
  private readonly wheel: VoxelBatch;
  private readonly owned = new Set<Vehicle>();

  constructor(private readonly gfx: Gfx, specs: Iterable<CarSpec>) {
    for (const s of specs) this.bodies.set(s, gfx.batch(s.model, { cap: 8 }));
    this.wheel = gfx.batch(wheelModel(), { cap: 64 });
  }

  begin(): void {
    for (const b of this.bodies.values()) b.begin();
    this.wheel.begin();
    let budget = 2;
    for (const v of this.owned) if (v.own) v.own.begin();
    for (const v of this.owned) {
      if (!v.dirty || budget <= 0) continue;
      budget--;
      v.dirty = false;
      v.own?.remesh(meshModel(v.model));
    }
  }

  draw(v: Vehicle, seen: boolean, shadow: boolean): void {
    if (v.dirty && !v.own) {
      v.own = this.gfx.batch(v.model, { cap: 1 });
      v.own.begin();
      v.dirty = false;
      this.owned.add(v);
    }
    const b = v.own ?? this.bodies.get(v.spec);
    if (!b) return;
    const s = v.spec;
    voxelMatrix(OUT, v.m, K, s.model.sx / 2, 0, s.model.sz / 2);
    const flags = (v.lights ? 1 : 0) | (v.braking ? 2 : 0) | (v.siren ? 4 : 0) | (v.dead ? 8 : 0);
    if (seen) b.push(OUT, 0, v.row, 7, (v.id % 97) / 97, flags);
    if (shadow) b.pushShadow(OUT, 0);
    const r = s.mass > 3 ? 1.28 : s.mass > 1.8 ? 1.12 : 1;
    for (let i = 0; i < 4; i++) {
      if (v.dead && i % 2 === 0) continue;
      const side = i < 2 ? 1 : -1;
      const front = i % 2 === 0;
      const lx = side * s.track * K;
      const lz = ((front ? s.wf : s.wr) - s.model.sz / 2) * K;
      child(W, v.m, lx, 2.6 * K * r - v.heave * 0.8, lz, 0, front ? -v.steer : 0, 0);
      child(W2, W, 0, 0, 0, v.spin / r, 0, 0);
      voxelMatrix(OUT, W2, K * 0.9 * r, 1.5, 3, 3);
      if (seen) this.wheel.push(OUT, 0, 0, 7, 0, v.dead ? 8 : 0);
      if (shadow) this.wheel.pushShadow(OUT, 0);
    }
  }

  end(): void {
    for (const b of this.bodies.values()) b.end();
    this.wheel.end();
    for (const v of this.owned) v.own?.end();
  }

  release(v: Vehicle): void {
    if (v.own) {
      v.own.dispose();
      v.own = null;
      this.owned.delete(v);
    }
  }
}

const OUT = m4();
const W = m4();
const W2 = m4();
