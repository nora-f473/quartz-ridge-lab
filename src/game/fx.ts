import { clamp01, damp, lerp, TAU } from '../core/math';
import { m4, place, type M4 } from '../core/mat';
import type { Gfx } from '../gfx/gfx';
import { WATER_Y } from '../world/plan';
import type { Surface } from '../world/props';
import type { Debris, Loose, Static, World } from '../world/world';

const CAP = 1500;
const DECALS = 130;
const SKIDS = 240;

const CHUNK = 0;
const SPARK = 1;
const SMOKE = 2;
const FIRE = 3;
const SHELL = 4;

interface Tracer { ax: number; ay: number; az: number; dx: number; dy: number; dz: number; len: number; t: number; r: number; g: number; b: number; w: number }
interface Flash { x: number; y: number; z: number; r: number; cr: number; cg: number; cb: number; t: number; life: number; size: number; star: number }
interface Arc { pts: number[]; t: number }
interface Tumble { loose: Loose; x: number; y: number; z: number; vx: number; vy: number; vz: number; rx: number; ry: number; rz: number; wx: number; wy: number; wz: number; h: number; t: number; m: M4 }

const lin = (v: number): number => Math.pow(v / 255, 2.2);
const rnd = (a: number, b: number): number => a + (b - a) * Math.random();
const spread = (k: number): number => (Math.random() - 0.5) * 2 * k;

/** Everything short-lived: debris, sparks, smoke, fire, tracers, flashes, marks on the ground and camera shake. */
export class Fx {
  /** Scales how much is thrown around, set from the quality preset. */
  density = 1;
  /** Camera position, used to scale shake and skip far effects. */
  camX = 0;
  camY = 0;
  camZ = 0;
  trauma = 0;
  live = 0;

  private readonly x = new Float32Array(CAP);
  private readonly y = new Float32Array(CAP);
  private readonly z = new Float32Array(CAP);
  private readonly vx = new Float32Array(CAP);
  private readonly vy = new Float32Array(CAP);
  private readonly vz = new Float32Array(CAP);
  private readonly size = new Float32Array(CAP);
  private readonly grow = new Float32Array(CAP);
  private readonly r = new Float32Array(CAP);
  private readonly g = new Float32Array(CAP);
  private readonly b = new Float32Array(CAP);
  private readonly life = new Float32Array(CAP);
  private readonly max = new Float32Array(CAP);
  private readonly grav = new Float32Array(CAP);
  private readonly drag = new Float32Array(CAP);
  private readonly yaw = new Float32Array(CAP);
  private readonly spin = new Float32Array(CAP);
  private readonly kind = new Uint8Array(CAP);
  private head = 0;

  /** x, y, z, axis (0 x, 1 y, 2 z), size, r, g, b, life. */
  private readonly decal = new Float32Array(DECALS * 9);
  private decalHead = 0;
  private readonly skid = new Float32Array(SKIDS * 7);
  private skidHead = 0;
  private readonly tracers: Tracer[] = [];
  private readonly flashes: Flash[] = [];
  private readonly arcs: Arc[] = [];
  private readonly tumbles: Tumble[] = [];

  constructor(private readonly world: World) {}

  private add(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, r: number, g: number, b: number, grav: number, drag: number, grow = 0): void {
    const i = this.head;
    this.head = (i + 1) % CAP;
    this.kind[i] = kind;
    this.x[i] = x;
    this.y[i] = y;
    this.z[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.size[i] = size;
    this.grow[i] = grow;
    this.r[i] = r;
    this.g[i] = g;
    this.b[i] = b;
    this.life[i] = this.max[i] = life;
    this.grav[i] = grav;
    this.drag[i] = drag;
    this.yaw[i] = Math.random() * TAU;
    this.spin[i] = spread(9);
  }

  private count(n: number): number {
    const v = n * this.density;
    return Math.floor(v) + (Math.random() < v % 1 ? 1 : 0);
  }

  private far(x: number, z: number, d: number): boolean {
    return Math.abs(x - this.camX) > d || Math.abs(z - this.camZ) > d;
  }

  debris(d: Debris, vx = spread(2.4), vy = rnd(1, 4), vz = spread(2.4)): void {
    this.add(CHUNK, d.x, d.y, d.z, vx + spread(0.8), vy, vz + spread(0.8), d.size, rnd(1.6, 3.2), lin(d.r), lin(d.g), lin(d.b), 15, 0.3);
  }

  chunk(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, r: number, g: number, b: number): void {
    this.add(CHUNK, x, y, z, vx, vy, vz, size, life, r, g, b, 15, 0.3);
  }

  spark(x: number, y: number, z: number, vx: number, vy: number, vz: number, life = 0.35, r = 3.2, g = 1.7, b = 0.5): void {
    this.add(SPARK, x, y, z, vx, vy, vz, 0.018, life, r, g, b, 13, 0.6);
  }

  smoke(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, grow: number, life: number, shade: number): void {
    this.add(SMOKE, x, y, z, vx, vy, vz, size, life, shade, shade * 0.98, shade * 0.95, -0.9, 1.3, grow);
  }

  fire(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number): void {
    this.add(FIRE, x, y, z, vx, vy, vz, size, life, 1, 1, 1, -3, 2.2);
  }

  /** Bullet strike, with a different look for each material. n is the surface normal, d the bullet's direction. */
  impact(surf: Surface, x: number, y: number, z: number, nx: number, ny: number, nz: number, dx: number, dy: number, dz: number, power: number, mark: boolean): void {
    if (this.far(x, z, 130)) return;
    const k = clamp01(power / 60) * 0.7 + 0.5;
    // Mirror the bullet off the surface for whatever flies back.
    const dn = dx * nx + dy * ny + dz * nz;
    const rx = dx - 2 * dn * nx;
    const ry = dy - 2 * dn * ny;
    const rz = dz - 2 * dn * nz;
    const px = x + nx * 0.03;
    const py = y + ny * 0.03;
    const pz = z + nz * 0.03;
    const kick = (n: number, speed: number, fn: (vx: number, vy: number, vz: number) => void): void => {
      for (let i = this.count(n * k); i > 0; i--) {
        const s = speed * rnd(0.35, 1);
        fn((nx * 0.75 + rx * 0.4 + spread(0.6)) * s, (ny * 0.75 + ry * 0.4 + spread(0.6)) * s + 0.6, (nz * 0.75 + rz * 0.4 + spread(0.6)) * s);
      }
    };
    if (surf === 'metal') {
      kick(9, 9, (a, b, c) => this.spark(px, py, pz, a, b, c, rnd(0.12, 0.42)));
      this.flash(px, py, pz, 2.6, 2.2, 1.3, 0.5, 0.06, 0.16);
    } else if (surf === 'glass') {
      kick(9, 4.5, (a, b, c) => this.add(CHUNK, px, py, pz, a, b, c, rnd(0.02, 0.06), rnd(0.5, 1.2), 0.42, 0.62, 0.7, 15, 0.3));
    } else if (surf === 'wood') {
      kick(7, 4.5, (a, b, c) => this.add(CHUNK, px, py, pz, a, b, c, rnd(0.03, 0.07), rnd(0.6, 1.4), 0.2, 0.1, 0.045, 15, 0.4));
      kick(3, 1.2, (a, b, c) => this.smoke(px, py, pz, a, b, c, 0.05, 0.16, rnd(0.25, 0.5), 0.2));
    } else if (surf === 'leaf') {
      kick(6, 2.6, (a, b, c) => this.add(CHUNK, px, py, pz, a, b, c, rnd(0.05, 0.1), rnd(0.8, 1.6), 0.09, 0.2, 0.035, 5, 1.6));
    } else if (surf === 'dirt') {
      kick(8, 4.6, (a, b, c) => this.add(CHUNK, px, py, pz, a, b, c, rnd(0.03, 0.08), rnd(0.5, 1.1), 0.17, 0.11, 0.055, 15, 0.4));
      kick(4, 1.6, (a, b, c) => this.smoke(px, py, pz, a, b, c, 0.08, 0.3, rnd(0.3, 0.7), 0.17));
    } else if (surf === 'water') {
      kick(9, 5, (a, b, c) => this.add(CHUNK, px, py, pz, a * 0.4, Math.abs(b) + 1.6, c * 0.4, rnd(0.04, 0.09), rnd(0.3, 0.7), 0.5, 0.68, 0.72, 13, 0.3));
      return;
    } else if (surf === 'flesh') {
      // Kept small on purpose: enough to read as a hit, no more.
      kick(5, 2.6, (a, b, c) => this.add(CHUNK, px, py, pz, a + dx * 1.2, b, c + dz * 1.2, rnd(0.02, 0.05), rnd(0.3, 0.6), 0.22, 0.012, 0.01, 14, 0.4));
      return;
    } else {
      kick(6, 5, (a, b, c) => this.add(CHUNK, px, py, pz, a, b, c, rnd(0.02, 0.06), rnd(0.5, 1.2), 0.3, 0.28, 0.25, 15, 0.4));
      kick(5, 1.8, (a, b, c) => this.smoke(px, py, pz, a, b, c, 0.07, 0.3, rnd(0.3, 0.65), 0.32));
      if (Math.random() < 0.4) kick(3, 7, (a, b, c) => this.spark(px, py, pz, a, b, c, rnd(0.1, 0.25)));
    }
    if (mark) this.mark(x, y, z, nx, ny, nz, rnd(0.05, 0.08) * (0.8 + k * 0.4), 0.012, 0.011, 0.01);
  }

  mark(x: number, y: number, z: number, nx: number, ny: number, nz: number, size: number, r: number, g: number, b: number): void {
    const o = this.decalHead * 9;
    this.decalHead = (this.decalHead + 1) % DECALS;
    const axis = Math.abs(ny) > 0.5 ? 1 : Math.abs(nx) > Math.abs(nz) ? 0 : 2;
    this.decal.set([x + nx * 0.004, y + ny * 0.004, z + nz * 0.004, axis, size, r, g, b, 45], o);
  }

  /** Removes marks near a hole, so none hang in the air. */
  clearMarks(x: number, y: number, z: number, r: number): void {
    for (let i = 0; i < DECALS; i++) {
      const o = i * 9;
      if (this.decal[o + 8] > 0 && Math.hypot(this.decal[o] - x, this.decal[o + 1] - y, this.decal[o + 2] - z) < r) this.decal[o + 8] = 0;
    }
  }

  tracer(ax: number, ay: number, az: number, bx: number, by: number, bz: number, c: readonly number[], w = 0.022): void {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 2.5 || this.tracers.length > 60) return;
    this.tracers.push({ ax, ay, az, dx: dx / len, dy: dy / len, dz: dz / len, len, t: 0, r: c[0] * 4, g: c[1] * 4, b: c[2] * 4, w });
  }

  /** Brief light. star draws a voxel muzzle flash of that size. */
  flash(x: number, y: number, z: number, r: number, cr: number, cg: number, cb: number, life: number, size: number, star = 0): void {
    if (this.flashes.length > 40) this.flashes.shift();
    this.flashes.push({ x, y, z, r, cr, cg, cb, t: life, life, size, star });
  }

  muzzle(x: number, y: number, z: number, dx: number, dy: number, dz: number, power: number, electric: boolean): void {
    if (electric) {
      this.flash(x, y, z, 11, 1.1, 3.4, 4, 0.09, 0.4, 0.05);
      return;
    }
    const s = 0.045 + power * 0.045;
    this.flash(x + dx * 0.06, y + dy * 0.06, z + dz * 0.06, 7 + power * 5, 4.6, 2.7, 1.05, 0.055, 0.22 + power * 0.22, s);
    for (let i = this.count(1 + power * 2.5); i > 0; i--) this.smoke(x + dx * 0.1, y + dy * 0.1, z + dz * 0.1, dx * rnd(1, 3.4) + spread(0.4), dy * 2 + rnd(0.1, 0.6), dz * rnd(1, 3.4) + spread(0.4), 0.03 + power * 0.03, 0.13 + power * 0.1, rnd(0.25, 0.6), 0.34);
  }

  /** Ejected case. right is the unit vector to the shooter's right. */
  shell(x: number, y: number, z: number, rx: number, rz: number, big: boolean, red: boolean): void {
    if (this.far(x, z, 40)) return;
    const s = rnd(1.5, 2.6);
    this.add(SHELL, x, y, z, rx * s + spread(0.4), rnd(1.5, 2.6), rz * s + spread(0.4), big ? 0.034 : 0.02, 2.6, red ? 0.35 : 0.62, red ? 0.03 : 0.38, red ? 0.02 : 0.09, 14, 0.2);
  }

  explosion(x: number, y: number, z: number, r: number): void {
    const k = r / 5;
    const g = this.world.surface(x, z);
    this.flash(x, y + 0.6, z, r * 5.5, 11, 5.4, 1.7, 0.42, r * 1.2);
    this.flash(x, y + 0.4, z, r * 2.6, 8, 6.4, 4, 0.12, r * 0.9);
    for (let i = this.count(40 * k); i > 0; i--) {
      const a = Math.random() * TAU;
      const e = rnd(-0.15, 1.3);
      const s = rnd(2, 9.5) * k;
      this.fire(x + spread(0.4), y + spread(0.3), z + spread(0.4), Math.cos(a) * Math.cos(e) * s, Math.sin(e) * s + 1.5, Math.sin(a) * Math.cos(e) * s, rnd(0.3, 0.85) * k, rnd(0.35, 0.95));
    }
    for (let i = this.count(22 * k); i > 0; i--) {
      const a = Math.random() * TAU;
      const s = rnd(0.6, 4) * k;
      this.smoke(x + spread(1), y + rnd(0.2, 1.4), z + spread(1), Math.cos(a) * s, rnd(1.2, 4.4), Math.sin(a) * s, rnd(0.35, 0.7) * k, rnd(0.7, 1.7) * k, rnd(1.3, 3.1), rnd(0.02, 0.09));
    }
    for (let i = this.count(30 * k); i > 0; i--) {
      const a = Math.random() * TAU;
      const s = rnd(6, 19);
      this.spark(x, y + 0.3, z, Math.cos(a) * s, rnd(2, 14), Math.sin(a) * s, rnd(0.4, 1.1), 5, 2.3, 0.5);
    }
    if (y - g < 2.2) {
      const wet = g < WATER_Y;
      for (let i = this.count(18 * k); i > 0; i--) {
        const a = Math.random() * TAU;
        const s = rnd(2, 8);
        if (wet) this.add(CHUNK, x, WATER_Y, z, Math.cos(a) * s * 0.5, rnd(5, 13), Math.sin(a) * s * 0.5, rnd(0.1, 0.26), rnd(0.8, 1.6), 0.46, 0.64, 0.7, 13, 0.3);
        else this.add(CHUNK, x, g + 0.2, z, Math.cos(a) * s, rnd(3, 10), Math.sin(a) * s, rnd(0.07, 0.2), rnd(1, 2.6), 0.09, 0.085, 0.08, 15, 0.3);
      }
      if (!wet) {
        for (let i = this.count(20 * k); i > 0; i--) {
          const a = Math.random() * TAU;
          this.smoke(x + Math.cos(a), g + 0.25, z + Math.sin(a), Math.cos(a) * 9 * k, 0.3, Math.sin(a) * 9 * k, 0.25, 0.8, rnd(0.4, 0.9), 0.24);
        }
        for (let i = 0; i < 12; i++) {
          const a = Math.random() * TAU;
          const d = Math.sqrt(Math.random()) * r * 0.42;
          const sx = x + Math.cos(a) * d;
          const sz = z + Math.sin(a) * d;
          this.mark(sx, this.world.surface(sx, sz), sz, 0, 1, 0, rnd(0.5, 1.2), 0.014, 0.013, 0.012);
        }
      }
    }
    this.clearMarks(x, y, z, r * 0.7);
    this.shake(0.95, x, y, z, r * 8);
  }

  /** Jagged discharge through a list of x, y, z points. */
  arc(pts: number[]): void {
    this.arcs.push({ pts, t: 0.16 });
    const n = pts.length;
    this.flash(pts[n - 3], pts[n - 2], pts[n - 1], 9, 1, 3.2, 4, 0.12, 0.7);
    for (let i = this.count(10); i > 0; i--) this.spark(pts[n - 3], pts[n - 2], pts[n - 1], spread(6), rnd(0, 6), spread(6), rnd(0.15, 0.5), 1.2, 3.6, 4.4);
  }

  splash(x: number, z: number, k: number): void {
    for (let i = this.count(12 * k); i > 0; i--) {
      const a = Math.random() * TAU;
      this.add(CHUNK, x + spread(0.4), WATER_Y, z + spread(0.4), Math.cos(a) * rnd(0.6, 2.4) * k, rnd(2, 5) * k, Math.sin(a) * rnd(0.6, 2.4) * k, rnd(0.05, 0.13), rnd(0.4, 0.9), 0.5, 0.68, 0.72, 13, 0.3);
    }
  }

  /** Continuous smoke or flames from something burning. */
  burn(x: number, y: number, z: number, heat: number, dt: number): void {
    if (this.far(x, z, 160)) return;
    const n = dt * 26 * this.density;
    if (Math.random() < n * (0.3 + heat * 0.5)) this.smoke(x + spread(0.3), y + 0.3, z + spread(0.3), spread(0.4), rnd(1.4, 2.6), spread(0.4), 0.16, 0.6 + heat * 0.5, rnd(0.9, 2.2), heat > 0.5 ? 0.03 : 0.2);
    if (heat > 0.5) {
      if (Math.random() < n) this.fire(x + spread(0.5), y + spread(0.15), z + spread(0.5), spread(0.4), rnd(1, 2.4), spread(0.4), rnd(0.14, 0.34), rnd(0.25, 0.6));
      if (Math.random() < dt * 14) this.flash(x, y + 0.7, z, 9, 2.6, 1.15, 0.3, 0.1, 0);
    }
  }

  skidMark(ax: number, az: number, bx: number, bz: number, y: number, w: number): void {
    if (this.far(ax, az, 90)) return;
    const o = this.skidHead * 7;
    this.skidHead = (this.skidHead + 1) % SKIDS;
    this.skid.set([(ax + bx) / 2, y + 0.012, (az + bz) / 2, Math.hypot(bx - ax, bz - az) + 0.05, Math.atan2(bx - ax, bz - az), w, 16], o);
  }

  shake(amount: number, x: number, y: number, z: number, reach: number): void {
    const d = Math.hypot(x - this.camX, y - this.camY, z - this.camZ);
    this.trauma = Math.min(1, this.trauma + amount * clamp01(1 - d / reach) ** 1.4);
  }

  /** A prop knocked off its base: keeps its mesh and falls over. */
  tumble(st: Static, vx: number, vz: number): void {
    const { def } = st;
    const speed = Math.hypot(vx, vz);
    const m = m4();
    const loose: Loose = { def, row: st.row, district: st.district, seed: st.seed, m };
    this.world.loose.push(loose);
    const h = def.model.sy * def.scale;
    const lift = Math.min(5, 1.2 + speed * 0.16);
    // Topple about the axis across the direction of travel.
    const s = Math.sin((st.rot * Math.PI) / 2);
    const c = Math.cos((st.rot * Math.PI) / 2);
    const lz = vx * s + vz * c;
    const lx = vx * c - vz * s;
    const w = Math.min(7, (1.4 + speed * 0.32) / Math.max(0.5, h * 0.42));
    this.tumbles.push({
      loose, x: st.x, y: st.y, z: st.z, vx: vx * 0.62, vy: lift, vz: vz * 0.62, rx: 0, ry: (st.rot * Math.PI) / 2, rz: 0,
      wx: (lz / (speed || 1)) * w, wy: spread(1.2), wz: (-lx / (speed || 1)) * w, h, t: 7, m,
    });
    if (this.tumbles.length > 26) this.drop(0);
    if (st.lamp >= 0 && this.world.power[st.district] > 0) {
      for (let i = this.count(26); i > 0; i--) this.spark(st.x, st.y + 0.3, st.z, spread(5), rnd(2, 8), spread(5), rnd(0.3, 0.9), 2.4, 3, 4);
      this.flash(st.x, st.y + 1, st.z, 12, 1.6, 2.6, 3.4, 0.2, 0.8);
    }
  }

  private drop(i: number): void {
    const t = this.tumbles[i];
    this.tumbles.splice(i, 1);
    const k = this.world.loose.indexOf(t.loose);
    if (k >= 0) this.world.loose.splice(k, 1);
  }

  update(dt: number): void {
    this.trauma = Math.max(0, this.trauma - dt * 1.35);
    let live = 0;
    for (let i = 0; i < CAP; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      live++;
      const k = this.kind[i];
      this.vy[i] -= this.grav[i] * dt;
      const d = Math.exp(-this.drag[i] * dt);
      this.vx[i] *= d;
      this.vy[i] *= d;
      this.vz[i] *= d;
      this.x[i] += this.vx[i] * dt;
      this.y[i] += this.vy[i] * dt;
      this.z[i] += this.vz[i] * dt;
      this.yaw[i] += this.spin[i] * dt;
      if ((k === CHUNK || k === SHELL || k === SPARK) && this.vy[i] < 0) {
        const g = this.world.surface(this.x[i], this.z[i]);
        const floor = Math.max(g, WATER_Y) + this.size[i] * 0.5;
        if (this.y[i] < floor) {
          if (g < WATER_Y) {
            this.life[i] = 0;
            continue;
          }
          this.y[i] = floor;
          this.vy[i] = this.vy[i] < -1.2 ? -this.vy[i] * 0.34 : 0;
          this.vx[i] *= 0.6;
          this.vz[i] *= 0.6;
          this.spin[i] *= 0.4;
        }
      }
    }
    this.live = live;
    for (let i = 0; i < DECALS; i++) if (this.decal[i * 9 + 8] > 0) this.decal[i * 9 + 8] -= dt;
    for (let i = 0; i < SKIDS; i++) if (this.skid[i * 7 + 6] > 0) this.skid[i * 7 + 6] -= dt;
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.t += dt * 330;
      if (t.t - 7 > t.len) this.tracers.splice(i, 1);
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) if ((this.flashes[i].t -= dt) <= 0) this.flashes.splice(i, 1);
    for (let i = this.arcs.length - 1; i >= 0; i--) if ((this.arcs[i].t -= dt) <= 0) this.arcs.splice(i, 1);
    for (let i = this.tumbles.length - 1; i >= 0; i--) this.fall(i, dt);
  }

  private fall(i: number, dt: number): void {
    const t = this.tumbles[i];
    t.t -= dt;
    if (t.t <= 0) {
      this.drop(i);
      return;
    }
    t.vy -= 15 * dt;
    t.x += t.vx * dt;
    t.y += t.vy * dt;
    t.z += t.vz * dt;
    t.rx += t.wx * dt;
    t.ry += t.wy * dt;
    t.rz += t.wz * dt;
    const g = this.world.surface(t.x, t.z);
    if (t.y < g) {
      t.y = g;
      t.vy = t.vy < -2 ? -t.vy * 0.28 : 0;
      t.vx = damp(t.vx, 0, 5, dt);
      t.vz = damp(t.vz, 0, 5, dt);
      t.wy = damp(t.wy, 0, 5, dt);
      // Comes to rest lying flat.
      const lie = (v: number): number => (Math.abs(v) > Math.PI / 2 ? Math.sign(v) * (Math.PI / 2) : v);
      if (Math.abs(t.rx) >= Math.PI / 2 - 0.02 || Math.abs(t.rz) >= Math.PI / 2 - 0.02) {
        t.rx = lie(t.rx);
        t.rz = lie(t.rz);
        t.wx = t.wz = 0;
      }
    }
    const sink = t.t < 1 ? (1 - t.t) * 0.8 : 0;
    place(t.m, t.x, t.y - sink, t.z, t.rx, t.ry, t.rz);
  }

  draw(gfx: Gfx): void {
    const { x, y, z } = this;
    for (let i = 0; i < CAP; i++) {
      const l = this.life[i];
      if (l <= 0) continue;
      const s0 = this.size[i];
      if (!gfx.sphereVisible(x[i], y[i], z[i], s0 + this.grow[i])) continue;
      const k = 1 - l / this.max[i];
      const kind = this.kind[i];
      if (kind === SPARK) {
        const q = 0.024;
        const e = 1 - k * 0.6;
        gfx.beam(x[i], y[i], z[i], x[i] - this.vx[i] * q, y[i] - this.vy[i] * q, z[i] - this.vz[i] * q, s0, 0.1, 0.08, 0.05, 0);
        gfx.glow(x[i], y[i], z[i], 0.09, this.r[i] * 0.3 * e, this.g[i] * 0.3 * e, this.b[i] * 0.3 * e, 1);
      } else if (kind === SMOKE) {
        const s = (s0 + this.grow[i] * Math.sqrt(k)) * (k > 0.55 ? 1 - (k - 0.55) / 0.45 : 1);
        gfx.cube(x[i], y[i], z[i], s, s, s, this.yaw[i] * 0.2, this.r[i], this.g[i], this.b[i], 0);
      } else if (kind === FIRE) {
        const s = s0 * (k < 0.2 ? 0.6 + k * 2 : 1 - (k - 0.2) * 0.85);
        const h = 1 - k;
        gfx.cube(x[i], y[i], z[i], s, s, s, this.yaw[i] * 0.3, 1, lerp(0.09, 0.72, h * h), lerp(0.01, 0.3, h * h * h), 0.5 + 3.2 * h);
      } else {
        const s = s0 * Math.min(1, l * 3.5);
        gfx.cube(x[i], y[i], z[i], s, kind === SHELL ? s * 0.8 : s, kind === SHELL ? s * 2.1 : s, this.yaw[i], this.r[i], this.g[i], this.b[i], 0);
      }
    }
    for (let i = 0; i < DECALS; i++) {
      const o = i * 9;
      const d = this.decal;
      if (d[o + 8] <= 0 || !gfx.sphereVisible(d[o], d[o + 1], d[o + 2], 1)) continue;
      const s = d[o + 4] * Math.min(1, d[o + 8]);
      const a = d[o + 3];
      gfx.cube(d[o], d[o + 1], d[o + 2], a === 0 ? 0.012 : s, a === 1 ? 0.012 : s, a === 2 ? 0.012 : s, 0, d[o + 5], d[o + 6], d[o + 7], 0);
    }
    for (let i = 0; i < SKIDS; i++) {
      const o = i * 7;
      const d = this.skid;
      if (d[o + 6] <= 0 || !gfx.sphereVisible(d[o], d[o + 1], d[o + 2], 1.5)) continue;
      gfx.cube(d[o], d[o + 1], d[o + 2], d[o + 5] * Math.min(1, d[o + 6] * 0.5), 0.006, d[o + 3], d[o + 4], 0.012, 0.012, 0.013, 0);
    }
    for (const t of this.tracers) {
      const a = Math.max(0, t.t - 7);
      const b = Math.min(t.len, t.t);
      if (b <= a) continue;
      gfx.beam(t.ax + t.dx * a, t.ay + t.dy * a, t.az + t.dz * a, t.ax + t.dx * b, t.ay + t.dy * b, t.az + t.dz * b, t.w, t.r * 0.25, t.g * 0.25, t.b * 0.25, 3);
    }
    for (const f of this.flashes) {
      const k = f.t / f.life;
      gfx.light(f.x, f.y, f.z, f.r, f.cr * k, f.cg * k, f.cb * k);
      if (f.size > 0) gfx.glow(f.x, f.y, f.z, f.size * (1.3 - 0.3 * k), f.cr * 0.24 * k, f.cg * 0.24 * k, f.cb * 0.24 * k, 1);
      if (f.star > 0) {
        const blue = f.cb > f.cr;
        for (let i = 0; i < 5; i++) {
          const s = f.star * rnd(0.6, 1.5);
          gfx.cube(f.x + spread(f.star), f.y + spread(f.star), f.z + spread(f.star), s, s, s, Math.random() * TAU, blue ? 0.3 : 1, blue ? 0.9 : 0.68, blue ? 1 : 0.26, 3.4);
        }
      }
    }
    for (const a of this.arcs) this.drawArc(gfx, a);
  }

  private drawArc(gfx: Gfx, a: Arc): void {
    const p = a.pts;
    const e = clamp01(a.t / 0.16) * 3.4 + 0.6;
    for (let k = 0; k + 5 < p.length; k += 3) {
      const dx = p[k + 3] - p[k];
      const dy = p[k + 4] - p[k + 1];
      const dz = p[k + 5] - p[k + 2];
      const len = Math.hypot(dx, dy, dz);
      const n = Math.max(3, Math.min(26, Math.ceil(len / 0.9)));
      for (let line = 0; line < 2; line++) {
        let x = p[k];
        let y = p[k + 1];
        let z = p[k + 2];
        for (let i = 1; i <= n; i++) {
          const t = i / n;
          const j = i === n ? 0 : 0.24 + line * 0.16;
          const nx = p[k] + dx * t + spread(j);
          const ny = p[k + 1] + dy * t + spread(j);
          const nz = p[k + 2] + dz * t + spread(j);
          gfx.beam(x, y, z, nx, ny, nz, line ? 0.014 : 0.03, line ? 0.2 : 0.55, 0.95, 1, e);
          x = nx;
          y = ny;
          z = nz;
        }
      }
      gfx.light(p[k + 3], p[k + 4], p[k + 5], 9, 0.8 * e * 0.4, 2.6 * e * 0.4, 3.4 * e * 0.4);
    }
  }
}
