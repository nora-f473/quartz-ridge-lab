import { clamp, clamp01, lerp, TAU } from '../core/math';
import { v3 } from '../core/mat';
import type { Surface } from '../world/props';
import type { RayHit } from '../world/world';
import type { Actor, Part } from './actor';
import { WEAPONS, type WeaponDef, type WeaponId } from './guns';
import { Ragdoll } from './ragdoll';
import type { Sim, Target } from './sim';
import type { Vehicle } from './vehicle';

export interface Trace {
  t: number;
  x: number;
  y: number;
  z: number;
  kind: 'none' | 'world' | 'actor' | 'car' | 'target';
  nx: number;
  ny: number;
  nz: number;
  surf: Surface;
  actor: Actor | null;
  part: Part;
  car: Vehicle | null;
  target: Target | null;
}

interface Shell {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  t: number;
  by: Actor;
  def: WeaponDef;
}

interface Fuse {
  t: number;
  x: number;
  y: number;
  z: number;
  r: number;
  damage: number;
  by: Actor | null;
}

const LAWLESS = ['police', 'gang', 'guard'];
const TIP = v3();
const SEAT = v3();

/** Every shot, swing and blast in the game goes through here, whoever pulled the trigger. */
export class Combat {
  readonly shells: Shell[] = [];
  private readonly fuses: Fuse[] = [];
  readonly tr: Trace = { t: 0, x: 0, y: 0, z: 0, kind: 'none', nx: 0, ny: 1, nz: 0, surf: 'stone', actor: null, part: 'chest', car: null, target: null };

  constructor(private readonly sim: Sim) {}

  /** Cone half-angle in degrees for the next shot. */
  spread(a: Actor): number {
    const d = a.def;
    if (!d) return 0;
    const move = 1 + clamp01(a.speed / 6) * lerp(0.8, 0.3, a.aim);
    const calm = 1 - 0.22 * a.crouch;
    const air = a.grounded ? 1 : 1.7;
    return (lerp(d.hip, d.ads, a.aim) * move * air + a.bloom * lerp(1, 0.55, a.aim)) * calm;
  }

  /** Tries to fire at a point. fresh is true on the frame the trigger was first pulled. Returns true if a shot left. */
  pull(a: Actor, tx: number, ty: number, tz: number, fresh: boolean): boolean {
    const d = a.def;
    const g = a.gun;
    if (!d || !g || a.dead || a.stun > 0 || a.roll > 0 || a.down > 0 || a.swimming) return false;
    if (d.hold === 'melee') {
      if (a.swing > 0 || a.riding) return false;
      a.swing = 0.001;
      a.swung = false;
      this.sim.sound.at('swing', a.x, a.eyeY, a.z);
      return true;
    }
    if (!d.auto && !fresh) return false;
    if (a.since < 60 / d.rpm) return false;
    if (a.reload > 0) {
      if (!d.single || g.clip <= 0) return false;
      a.reload = 0;
    }
    if (g.clip <= 0) {
      if (fresh) this.sim.sound.at('dry', a.x, a.eyeY, a.z);
      this.startReload(a);
      return false;
    }
    g.clip--;
    a.since = 0;
    const cone = this.spread(a) * (Math.PI / 180);
    a.bloom = Math.min(d.bloomMax, a.bloom + d.bloom * (g.up.includes('comp') ? 0.65 : 1));

    const ox = a.riding ? tx - a.x : 0;
    const oz = a.riding ? tz - a.z : 0;
    const ol = Math.hypot(ox, oz) || 1;
    const sx = a.x + (a.riding ? (ox / ol) * 0.5 : 0);
    const sy = a.riding ? a.y + 0.1 : a.eyeY - 0.12;
    const sz = a.z + (a.riding ? (oz / ol) * 0.5 : 0);
    let dx = tx - sx;
    let dy = ty - sy;
    let dz = tz - sz;
    const dl = Math.hypot(dx, dy, dz) || 1;
    dx /= dl;
    dy /= dl;
    dz /= dl;
    if (a.riding) {
      TIP.x = sx + dx * 0.7;
      TIP.y = sy + 0.1;
      TIP.z = sz + dz * 0.7;
    } else a.gunTip(TIP);

    const { fx, sound } = this.sim;
    fx.muzzle(TIP.x, TIP.y, TIP.z, dx, dy, dz, clamp01(d.damage * d.pellets / 140), d.arc === true);
    sound.at(d.id, TIP.x, TIP.y, TIP.z);
    if (!d.arc && !d.blast && d.id !== 'magistrate') fx.shell(TIP.x - dx * 0.45, TIP.y, TIP.z - dz * 0.45, -dz, dx, d.damage > 60 || d.id === 'dockhand', d.id === 'dockhand');
    this.sim.noise(a.x, a.z, d.arc ? 40 : 62, a);

    const damage = d.damage * (g.up.includes('barrel') ? 1.18 : 1);
    if (d.blast) {
      const v = 44;
      this.shells.push({ x: sx + dx * 0.6, y: sy + dy * 0.6, z: sz + dz * 0.6, vx: dx * v, vy: dy * v + 2.4, vz: dz * v, t: 5, by: a, def: d });
      return true;
    }
    // Any two directions across the barrel, to scatter pellets around it.
    const ux = -dz;
    const uz = dx;
    const ul = Math.hypot(ux, uz) || 1;
    for (let i = 0; i < d.pellets; i++) {
      const r = Math.sqrt(Math.random()) * Math.tan(cone);
      const w = Math.random() * TAU;
      const h = Math.cos(w) * r;
      const v = Math.sin(w) * r;
      let px = dx + (ux / ul) * h - dy * (dx * v);
      let py = dy + v;
      let pz = dz + (uz / ul) * h - dy * (dz * v);
      const pl = Math.hypot(px, py, pz);
      px /= pl;
      py /= pl;
      pz /= pl;
      const tr = this.trace(sx, sy, sz, px, py, pz, d.arc ? d.far : 420, a);
      if (d.arc) this.discharge(a, d, tr, damage, px, py, pz);
      else {
        if (d.pellets === 1 || i % 3 === 0) fx.tracer(TIP.x, TIP.y, TIP.z, tr.x, tr.y, tr.z, d.tracer, d.damage > 100 ? 0.034 : 0.02);
        this.strike(tr, a, d, damage, px, py, pz);
      }
    }
    return true;
  }

  /** Spare rounds a retry tops a gun up to. */
  minimum(id: WeaponId): number {
    const d = WEAPONS[id];
    return d.hold === 'melee' ? 0 : Math.min(d.max, Math.max(d.mag * 2, d.ammo));
  }

  startReload(a: Actor): void {
    const d = a.def;
    const g = a.gun;
    if (!d || !g || d.hold === 'melee' || a.reload > 0 || g.reserve <= 0 || g.clip >= a.clipSize() || a.roll > 0) return;
    a.reload = 0.001;
    this.sim.sound.at(d.single ? 'shell' : 'reloadOut', a.x, a.eyeY, a.z);
  }

  /** Advances a reload in progress. */
  loadGun(a: Actor, dt: number): void {
    const d = a.def;
    const g = a.gun;
    if (!d || !g || a.reload <= 0) return;
    const before = a.reload;
    a.reload += dt / d.reload;
    if (!d.single && before < 0.62 && a.reload >= 0.62) this.sim.sound.at('reloadIn', a.x, a.eyeY, a.z);
    if (a.reload < 1) return;
    a.reload = 0;
    if (d.single) {
      g.clip++;
      g.reserve--;
      if (g.clip < a.clipSize() && g.reserve > 0) {
        a.reload = 0.001;
        this.sim.sound.at('shell', a.x, a.eyeY, a.z);
      } else this.sim.sound.at('rack', a.x, a.eyeY, a.z);
      return;
    }
    const n = Math.min(a.clipSize() - g.clip, g.reserve);
    g.clip += n;
    g.reserve -= n;
    this.sim.sound.at('rack', a.x, a.eyeY, a.z);
  }

  /** Nearest thing along a ray: city, person or vehicle. The result is reused by the next call. */
  trace(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, by: Actor | null): Trace {
    const { world, actors, cars } = this.sim;
    const o = this.tr;
    const h = world.raycast(ox, oy, oz, dx, dy, dz, max);
    o.t = h.kind === 'none' ? max : h.t;
    o.kind = h.kind === 'none' ? 'none' : 'world';
    o.nx = h.nx;
    o.ny = h.ny;
    o.nz = h.nz;
    o.surf = h.surf;
    o.actor = null;
    o.car = null;
    for (const a of actors) {
      if (a === by || a.riding || a.dead || a.rag) continue;
      const t = a.rayHit(ox, oy, oz, dx, dy, dz, o.t);
      if (t < 0 || t >= o.t) continue;
      o.t = t;
      o.kind = 'actor';
      o.actor = a;
      o.part = a.hitPart as Part;
      o.surf = 'flesh';
      o.nx = -dx;
      o.ny = 0.2;
      o.nz = -dz;
    }
    for (const c of cars) {
      if (by && by.riding && (c.driver === by || c.riders.includes(by))) continue;
      const t = c.rayHit(ox, oy, oz, dx, dy, dz, o.t);
      if (t < 0 || t >= o.t) continue;
      o.t = t;
      o.kind = 'car';
      o.actor = null;
      o.car = c;
      o.surf = c.hitGlass ? 'glass' : 'metal';
      o.nx = -dx;
      o.ny = -dy + 0.2;
      o.nz = -dz;
    }
    o.target = null;
    for (const g of this.sim.targets) {
      const rx = g.x - ox;
      const ry = g.y + g.oy - oy;
      const rz = g.z - oz;
      const mid = rx * dx + ry * dy + rz * dz;
      const off = g.r * g.r - (rx - dx * mid) ** 2 - (ry - dy * mid) ** 2 - (rz - dz * mid) ** 2;
      if (off <= 0) continue;
      const t = mid - Math.sqrt(off);
      if (t > 0 && t < o.t) {
        o.t = t;
        o.kind = 'target';
        o.target = g;
        o.actor = null;
        o.car = null;
        o.surf = 'metal';
        o.nx = -dx;
        o.ny = -dy;
        o.nz = -dz;
      }
    }
    o.x = ox + dx * o.t;
    o.y = oy + dy * o.t;
    o.z = oz + dz * o.t;
    return o;
  }

  falloff(d: WeaponDef, t: number): number {
    return lerp(1, d.floor, clamp01((t - d.near) / Math.max(1, d.far - d.near)));
  }

  private strike(tr: Trace, by: Actor, d: WeaponDef, damage: number, dx: number, dy: number, dz: number): void {
    if (tr.kind === 'none') return;
    const { fx, sound, world } = this.sim;
    const hurt = damage * this.falloff(d, tr.t);
    const { x, y, z, nx, ny, nz, surf } = tr;
    if (tr.kind === 'actor' && tr.actor) {
      const a = tr.actor;
      const plated = a.armor > 0 && tr.part !== 'legs';
      fx.impact(plated ? 'metal' : 'flesh', x, y, z, nx, ny, nz, dx, dy, dz, hurt * 0.6, false);
      sound.at(plated ? 'hitMetal' : 'hitFlesh', x, y, z, 0.7);
      this.hurt(a, hurt * (tr.part === 'head' ? d.head : tr.part === 'legs' ? 0.72 : 1), by, tr.part, dx, dy, dz, d.force);
      return;
    }
    if (tr.kind === 'car' && tr.car) {
      this.hitCar(tr, tr.car, by, hurt, dx, dy, dz);
      return;
    }
    if (tr.target) {
      fx.impact('metal', x, y, z, nx, ny, nz, dx, dy, dz, hurt, false);
      sound.at('hitMetal', x, y, z, 0.7);
      tr.target.damage(hurt);
      if (by === this.sim.player.a) this.sim.emit({ type: 'mark', kind: 'hit' });
      return;
    }
    // The world hit object is still the last one cast, so it can be damaged directly.
    const h: RayHit = world.hit;
    const st = h.st;
    fx.impact(surf, x, y, z, nx, ny, nz, dx, dy, dz, hurt, !st || st.def.building);
    sound.at(SURFACE_SOUND[surf], x, y, z, 0.6);
    if (st) world.damageHit(h, hurt, by);
    const p = this.sim.player.a;
    if (by !== p && Math.hypot(x - p.x, y - p.eyeY, z - p.z) < 3.2 && Math.random() < 0.5) sound.at('whiz', p.x + nx, p.eyeY, p.z + nz, 0.5);
  }

  private hitCar(tr: Trace, c: Vehicle, by: Actor, damage: number, dx: number, dy: number, dz: number): void {
    const { fx, sound } = this.sim;
    const { x, y, z, nx, ny, nz } = tr;
    const glass = c.hitGlass;
    fx.impact(glass ? 'glass' : 'metal', x, y, z, nx, ny, nz, dx, dy, dz, damage, false);
    sound.at(glass ? 'hitGlass' : 'hitMetal', x, y, z, 0.7);
    c.damage(damage * (c.hitFront ? 0.85 : 0.6), by);
    if (glass) c.dent(x, y, z, 0.13, 1, this.sim.carHooks);
    const p = c.toLocal(x, y, z);
    if (p.y < 4.6 && c.tyres > 0) {
      const s = c.spec;
      if ((Math.abs(p.z - s.wf) < 2.8 || Math.abs(p.z - s.wr) < 2.8) && Math.random() < damage / 70) {
        c.tyres--;
        sound.at('burst', x, y, z);
      }
    }
    // Anyone sitting in the bullet's path is hit too, less so through metal.
    const riders = c.driver ? [c.driver, ...c.riders] : c.riders;
    riders.forEach((a, i) => {
      c.seat(i, SEAT);
      const rx = SEAT.x - x;
      const ry = SEAT.y - y;
      const rz = SEAT.z - z;
      const t = clamp(rx * dx + ry * dy + rz * dz, 0, 4.5);
      if (Math.hypot(rx - dx * t, ry - dy * t, rz - dz * t) < 0.44) this.hurt(a, damage * (glass ? 0.8 : 0.32) * (a === this.sim.player.a ? 0.5 : 1), by, 'chest', dx, dy, dz, 2);
    });
    if (by === this.sim.player.a) this.sim.emit({ type: 'mark', kind: 'hit' });
    this.sim.touched(c, by);
  }

  /** Arc Lance: hits the first thing in the way, then jumps between people standing close together. */
  private discharge(by: Actor, d: WeaponDef, tr: Trace, damage: number, dx: number, dy: number, dz: number): void {
    const { fx, sound, actors, world } = this.sim;
    const pts = [TIP.x, TIP.y, TIP.z, tr.x, tr.y, tr.z];
    let from = tr.actor;
    const hit = new Set<Actor>([by]);
    const car = tr.car;
    if (car) {
      car.damage(damage * 1.3, by);
      car.stall = 1.6;
      this.sim.touched(car, by);
      if (car.driver) this.hurt(car.driver, damage * 0.5, by, 'chest', dx, dy, dz, 1);
      if (by === this.sim.player.a) this.sim.emit({ type: 'mark', kind: 'hit' });
    } else if (tr.target) tr.target.damage(damage * 1.5);
    else if (tr.kind === 'world') {
      const h = world.hit;
      fx.impact('metal', tr.x, tr.y, tr.z, tr.nx, tr.ny, tr.nz, dx, dy, dz, 40, false);
      if (h.st) world.damageHit(h, damage, by);
    }
    let k = 1;
    let x = tr.x;
    let y = tr.y;
    let z = tr.z;
    if (from) {
      hit.add(from);
      this.zap(from, damage * (tr.part === 'head' ? d.head : 1), by, dx, dy, dz);
    }
    for (let jump = 0; jump < 3; jump++) {
      let next: Actor | null = null;
      let best = 8;
      for (const a of actors) {
        if (hit.has(a) || a.dead || a.riding || a.story || !this.canHurt(by, a)) continue;
        const l = Math.hypot(a.x - x, a.chestY - y, a.z - z);
        if (l < best && world.clear(x - dx * 0.2, y, z - dz * 0.2, a.x, a.chestY, a.z)) {
          best = l;
          next = a;
        }
      }
      if (!next) break;
      k *= 0.72;
      hit.add(next);
      pts.push(next.x, next.chestY, next.z);
      this.zap(next, damage * k, by, next.x - x, 0, next.z - z);
      x = next.x;
      y = next.chestY;
      z = next.z;
      from = next;
    }
    fx.arc(pts);
    sound.at('zap', tr.x, tr.y, tr.z, 0.8);
  }

  private zap(a: Actor, damage: number, by: Actor, dx: number, dy: number, dz: number): void {
    const l = Math.hypot(dx, dz) || 1;
    this.hurt(a, damage, by, 'chest', dx / l, dy, dz / l, 3);
    if (a !== this.sim.player.a) a.stun = Math.max(a.stun, 0.9);
  }

  canHurt(by: Actor | null, a: Actor): boolean {
    if (a.invulnerable || a.dead) return false;
    const p = this.sim.player.a;
    if (by === p && (a.story || a.team === 'ally')) return false;
    if (!by || by === a) return true;
    if (by.team === a.team) return by.team === 'civil';
    if (by.team === 'ally' && a === p) return false;
    return true;
  }

  /** Takes health off someone. d is the direction of the blow. */
  hurt(a: Actor, amount: number, by: Actor | null, part: Part, dx: number, dy: number, dz: number, force: number): void {
    const { sim } = this;
    const mine = by === sim.player.a;
    if (!this.canHurt(by, a) || amount <= 0) {
      if (mine && a.invulnerable && !a.dead) sim.emit({ type: 'mark', kind: 'armor' });
      return;
    }
    let n = amount;
    if (a === sim.player.a) {
      n *= by ? sim.toughness() : 1;
      if (a.roll > 0) n *= 0.3;
      sim.emit({ type: 'hurt', x: by ? by.x : a.x - dx, z: by ? by.z : a.z - dz, amount: n });
      sim.player.quiet = 0;
    } else if (by && LAWLESS.includes(by.team) && LAWLESS.includes(a.team)) n *= 0.3;
    if (a.armor > 0 && part !== 'legs') {
      const soak = Math.min(a.armor, n * (part === 'head' ? 0.35 : 0.68));
      a.armor -= soak;
      n -= soak;
    }
    a.hp -= n;
    a.hurt = 0.09;
    a.flinch = 1;
    a.flinchYaw = Math.atan2(dx, dz);
    if (!a.riding && a !== sim.player.a) {
      a.vx += dx * force * 0.35;
      a.vz += dz * force * 0.35;
      if (force > 5) a.stun = Math.max(a.stun, 0.4);
      if (part === 'legs') {
        a.limp = 2.5;
        if (Math.random() < 0.35) a.stun = Math.max(a.stun, 0.45);
      }
    }
    if (a.hp <= 0) this.die(a, by, part, dx, dy, dz, force);
    if (mine && a !== by) sim.emit({ type: 'mark', kind: a.dead ? 'kill' : part === 'head' ? 'head' : a.armor > 0 ? 'armor' : 'hit' });
    sim.wounded(a, by);
  }

  die(a: Actor, by: Actor | null, part: Part, dx: number, dy: number, dz: number, force: number): void {
    if (a.dead) return;
    a.dead = true;
    a.hp = 0;
    a.deadFor = 0;
    a.gesture = 'none';
    if (!a.riding) {
      const f = Math.min(force, 16);
      const y = part === 'head' ? a.eyeY + 0.1 : part === 'legs' ? a.y + 0.5 : a.chestY;
      if (!a.rag) a.rag = new Ragdoll(a.fillJoints(), a.vx + dx * f * 0.2, Math.max(0, a.vy) + 0.5 + dy * f * 0.15, a.vz + dz * f * 0.2);
      a.rag.push(a.x, y, a.z, dx * f, dy * f + f * 0.16, dz * f, 0.85);
    }
    this.sim.killed(a, by);
  }

  /** Sends someone sprawling without killing them. */
  knock(a: Actor, vx: number, vy: number, vz: number, time: number): void {
    if (a.dead || a.riding || a.invulnerable) return;
    if (!a.rag) a.rag = new Ragdoll(a.fillJoints(), vx, vy, vz);
    else a.rag.push(a.x, a.chestY, a.z, vx, vy, vz, 1.6);
    a.down = Math.max(a.down, time);
    a.reload = 0;
    a.roll = 0;
  }

  /** Blast after a delay, so chains of fuel drums ripple instead of going off at once. */
  later(t: number, x: number, y: number, z: number, r: number, damage: number, by: Actor | null): void {
    this.fuses.push({ t, x, y, z, r, damage, by });
  }

  blast(x: number, y: number, z: number, r: number, damage: number, by: Actor | null): void {
    const { sim } = this;
    sim.fx.explosion(x, y, z, r);
    sim.sound.at('blast', x, y, z);
    sim.noise(x, z, 95, by);
    sim.world.explode(x, y, z, r, by);
    const reach = r * 1.55;
    for (const a of [...sim.actors]) {
      if (a.riding) continue;
      const dx = a.x - x;
      const dy = a.chestY - y;
      const dz = a.z - z;
      const d = Math.hypot(dx, dy, dz);
      if (d > reach) continue;
      const k = 1 - d / reach;
      const nx = dx / (d || 1);
      const nz = dz / (d || 1);
      if (a.dead) {
        a.rag?.push(x, y - 0.6, z, nx * 15, 9, nz * 15, reach);
        continue;
      }
      // Solid cover takes most of the force.
      const open = d < 1.2 || sim.world.clear(x, y + 0.3, z, a.x, a.chestY, a.z);
      const n = damage * k ** 0.8 * (open ? 1 : 0.22) * (by === a ? 0.55 : 1);
      this.hurt(a, n, by, 'chest', nx, 0.45, nz, 15 * k + 4);
      if (!a.dead && open && k > 0.3) this.knock(a, nx * 7 * k, 4.5 * k + 1.5, nz * 7 * k, a === sim.player.a ? 0.9 : 1.7);
    }
    for (const g of [...sim.targets]) {
      const d = Math.max(0, Math.hypot(g.x - x, g.y + g.oy - y, g.z - z) - g.r);
      if (d < reach) g.damage(damage * 1.6 * (1 - d / reach));
    }
    for (const c of [...sim.cars]) {
      const d = Math.max(0, c.gap(x, z));
      if (d > reach || Math.abs(c.y + 0.7 - y) > reach) continue;
      const k = 1 - d / reach;
      const dx = c.x - x;
      const dz = c.z - z;
      const l = Math.hypot(dx, dz) || 1;
      c.damage(damage * 5.2 * k, by);
      c.parked = false;
      const push = (11 * k) / Math.max(0.8, c.spec.mass);
      c.vx += (dx / l) * push;
      c.vz += (dz / l) * push;
      c.vy += push * 0.75;
      if (c.vy > 1.5) c.grounded = false;
      c.w += (Math.random() - 0.5) * push * 0.6;
      if (!c.dead) c.dent(x + (dx / l) * d, y, z + (dz / l) * d, 0.55 * k + 0.15, 9 * k, sim.carHooks);
      if (c.hp <= 0) c.blow(sim.carHooks);
      sim.touched(c, by);
    }
  }

  /** Wrench swing landing: one person, vehicle or object in front. */
  private bash(a: Actor): void {
    const d = WEAPONS.wrench;
    const { sim } = this;
    const fx = Math.sin(a.aimYaw);
    const fz = Math.cos(a.aimYaw);
    let best: Actor | null = null;
    let near = d.near + 0.35;
    for (const o of sim.actors) {
      if (o === a || o.dead || o.riding || !this.canHurt(a, o)) continue;
      const dx = o.x - a.x;
      const dz = o.z - a.z;
      const l = Math.hypot(dx, dz);
      if (l > near || Math.abs(o.y - a.y) > 1.3 || (l > 0.6 && (dx * fx + dz * fz) / l < 0.45)) continue;
      near = l;
      best = o;
    }
    if (best) {
      const l = near || 1;
      const dx = (best.x - a.x) / l;
      const dz = (best.z - a.z) / l;
      sim.fx.impact('flesh', best.x - dx * 0.2, best.chestY + 0.2, best.z - dz * 0.2, -dx, 0.2, -dz, dx, 0, dz, 40, false);
      sim.sound.at('thud', best.x, best.chestY, best.z);
      sim.fx.shake(0.16, a.x, a.eyeY, a.z, 8);
      best.stun = Math.max(best.stun, 0.55);
      const strong = a === sim.player.a ? 1 : 0.6;
      this.hurt(best, d.damage * strong * (best.stun > 0.6 ? 1.2 : 1), a, 'chest', dx, 0.1, dz, 9);
      return;
    }
    const tr = this.trace(a.x, a.eyeY - 0.3, a.z, fx, 0, fz, d.near, a);
    if (tr.kind === 'none') return;
    sim.fx.impact(tr.surf, tr.x, tr.y, tr.z, tr.nx, tr.ny, tr.nz, fx, 0, fz, 45, false);
    sim.sound.at(tr.surf === 'metal' || tr.kind === 'car' ? 'clang' : 'thud', tr.x, tr.y, tr.z);
    sim.fx.shake(0.12, a.x, a.eyeY, a.z, 8);
    if (tr.car) {
      tr.car.damage(32, a);
      tr.car.dent(tr.x, tr.y, tr.z, 0.3, 3, sim.carHooks);
      sim.touched(tr.car, a);
    } else if (sim.world.hit.st) sim.world.damageHit(sim.world.hit, 34, a);
  }

  update(dt: number): void {
    const { sim } = this;
    for (const a of sim.actors) {
      if (a.swing > 0.36 && !a.swung) {
        a.swung = true;
        this.bash(a);
      }
    }
    for (let i = this.fuses.length - 1; i >= 0; i--) {
      const f = this.fuses[i];
      if ((f.t -= dt) > 0) continue;
      this.fuses.splice(i, 1);
      this.blast(f.x, f.y, f.z, f.r, f.damage, f.by);
    }
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.t -= dt;
      s.vy -= 13 * dt;
      const l = Math.hypot(s.vx, s.vy, s.vz) || 1;
      const step = l * dt;
      const tr = this.trace(s.x, s.y, s.z, s.vx / l, s.vy / l, s.vz / l, step + 0.1, s.by);
      if (tr.kind !== 'none' || s.t <= 0) {
        this.shells.splice(i, 1);
        this.blast(tr.x - (s.vx / l) * 0.2, tr.y - (s.vy / l) * 0.2, tr.z - (s.vz / l) * 0.2, s.def.blast ?? 5, s.def.damage * (s.by.gun?.up.includes('barrel') ? 1.18 : 1), s.by);
        continue;
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      if (Math.random() < dt * 45) sim.fx.smoke(s.x, s.y, s.z, 0, 0.3, 0, 0.05, 0.16, 0.5, 0.4);
    }
  }
}

const SURFACE_SOUND = { stone: 'hitStone', metal: 'hitMetal', wood: 'hitWood', leaf: 'hitDirt', glass: 'hitGlass', dirt: 'hitDirt', flesh: 'hitFlesh', water: 'hitWater' } as const;

export type { WeaponId };
