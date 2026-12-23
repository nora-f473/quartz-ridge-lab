import { clamp01, damp, dampAngle, dist2, TAU, wrapAngle } from '../core/math';
import type { Actor } from './actor';
import type { WeaponId } from './guns';
import type { Pt } from './nav';
import type { Sim } from './sim';

export type Mode = 'idle' | 'patrol' | 'search' | 'fight' | 'follow' | 'go' | 'cower' | 'hold';

/** Distance each gun likes to fight at. */
const RANGE: Record<WeaponId, number> = { wrench: 1.2, kestrel: 15, magistrate: 18, hornet: 12, dockhand: 8, warden: 24, longlight: 48, breaker: 24, arclance: 13 };

/** Drives one armed person: watching, taking cover, firing in bursts, flanking and chasing. */
export class Npc {
  mode: Mode = 'idle';
  target: Actor | null = null;
  home: Pt;
  homeYaw: number;
  /** Will not stray further than this from home. */
  leash = Infinity;
  /** 0 clumsy, 1 sharp. */
  skill = 0.4;
  /** Distance at which it notices the player unprompted. */
  sight = 46;
  walk = 1.5;
  run = 4.6;
  route: Pt[] = [];
  leader: Actor | null = null;
  /** Never shoots first, used by police making an arrest. */
  calm = false;
  /** Runs when mode 'go' arrives. */
  onArrive: (() => void) | null = null;
  tag = '';

  seen = 0;
  lost = 99;
  readonly last = { x: 0, y: 0, z: 0 };
  private path: Pt[] = [];
  private pathAt = 0;
  private pathFor: Pt | null = null;
  private pathAge = 99;
  private think = Math.random() * 0.25;
  private visible = false;
  private burst = 0;
  private pause = 0.4 + Math.random() * 0.5;
  private cover: Pt | null = null;
  private coverFor = 0;
  private low = false;
  private wide = Math.random() < 0.35 ? (Math.random() < 0.5 ? 1 : -1) : 0;
  private errX = 0;
  private errY = 0;
  private patrolAt = 0;
  private wait = 0;
  private stuck = 0;
  private blind = 0;

  constructor(private readonly sim: Sim, readonly a: Actor) {
    this.home = { x: a.x, z: a.z };
    this.homeYaw = a.yaw;
  }

  hear(x: number, z: number, by: Actor | null): void {
    if (this.a.dead || this.mode === 'hold' || !by || !this.foe(by)) return;
    if (this.mode === 'idle' || this.mode === 'patrol' || this.mode === 'search') this.alert(by, x, z);
  }

  hit(by: Actor | null): void {
    if (this.a.dead) return;
    if (by && this.foe(by)) {
      this.alert(by, by.x, by.z);
      // Being shot while still means this spot is no good.
      if (Math.random() < 0.4) this.coverFor = 99;
    }
  }

  private foe(o: Actor): boolean {
    const t = this.a.team;
    if (o.team === t) return false;
    if (t === 'ally') return o.team === 'gang' || o.team === 'guard' || (o.team === 'police' && this.leader !== null);
    return o.team === 'player' || o.team === 'ally';
  }

  alert(by: Actor, x: number, z: number): void {
    if (this.mode === 'hold') return;
    if (this.mode !== 'follow') this.mode = 'fight';
    this.target = by;
    this.last.x = x;
    this.last.z = z;
    this.last.y = by.chestY;
    this.lost = Math.min(this.lost, 1);
  }

  /** Sends it somewhere, walking or running. */
  go(x: number, z: number, then: (() => void) | null = null): void {
    this.mode = 'go';
    this.home = { x, z };
    this.onArrive = then;
  }

  update(dt: number): void {
    const { a, sim } = this;
    if (a.dead || a.riding || a.rag) return;
    if (a.stun > 0) {
      a.aiming = false;
      a.move(sim.world, 0, 0, 6, dt);
      return;
    }
    this.pathAge += dt;
    this.think -= dt;
    if (this.think <= 0) {
      this.think = 0.18 + Math.random() * 0.1;
      this.look();
    }
    if (this.visible) {
      this.seen += dt;
      this.lost = 0;
    } else {
      this.lost += dt;
      this.seen = Math.max(0, this.seen - dt * 0.6);
    }
    sim.combat.loadGun(a, dt);

    if (this.mode === 'fight' && this.target) this.fight(dt);
    else if (this.mode === 'follow') this.follow(dt);
    else if (this.mode === 'search') {
      if (this.travel(this.last.x, this.last.z, this.walk * 1.5, dt) || this.lost > 14) this.mode = this.route.length ? 'patrol' : 'go';
      this.relax(dt);
    } else if (this.mode === 'go') {
      if (this.travel(this.home.x, this.home.z, this.onArrive ? this.run : this.walk, dt)) {
        this.mode = 'idle';
        const f = this.onArrive;
        this.onArrive = null;
        f?.();
      }
      this.relax(dt);
    } else if (this.mode === 'patrol' && this.route.length) {
      if (this.wait > 0) {
        this.wait -= dt;
        this.stop(dt);
      } else {
        const p = this.route[this.patrolAt % this.route.length];
        if (this.travel(p.x, p.z, this.walk, dt)) {
          this.patrolAt++;
          this.wait = 1.5 + Math.random() * 3;
        }
      }
      this.relax(dt);
    } else {
      this.stop(dt);
      if (this.mode !== 'cower') a.yaw = dampAngle(a.yaw, this.homeYaw, 4, dt);
      this.relax(dt);
    }
  }

  private relax(dt: number): void {
    const { a } = this;
    a.aiming = false;
    a.crouching = this.mode === 'cower';
    a.aimYaw = dampAngle(a.aimYaw, a.yaw, 6, dt);
    a.aimPitch = damp(a.aimPitch, 0, 6, dt);
  }

  private stop(dt: number): void {
    this.a.move(this.sim.world, 0, 0, 10, dt);
  }

  /** Decides who it can see. */
  private look(): void {
    const { a, sim } = this;
    if (this.mode === 'hold' || this.mode === 'cower') {
      this.visible = false;
      return;
    }
    let best: Actor | null = null;
    let low = Infinity;
    for (const o of sim.actors) {
      if (o === a || o.dead || !this.foe(o) || (this.calm && o !== this.target)) continue;
      if (o.team === 'player' && o.invulnerable) continue;
      const d = dist2(a.x, a.z, o.x, o.z);
      const known = this.target === o && this.mode === 'fight';
      const range = known ? 95 : this.sight * (o.crouching ? 0.6 : 1);
      if (d > range) continue;
      if (!known && this.mode !== 'fight') {
        // Unaware people only see what is in front of them.
        const off = Math.abs(wrapAngle(Math.atan2(o.x - a.x, o.z - a.z) - a.yaw));
        if (off > 1.25 && d > 4) continue;
      }
      if (d >= low) continue;
      const top = o.riding ? o.y + 0.2 : o.eyeY;
      if (sim.world.clear(a.x, a.eyeY, a.z, o.x, top, o.z) || sim.world.clear(a.x, a.eyeY, a.z, o.x, o.riding ? o.y : o.chestY, o.z)) {
        low = d;
        best = o;
      }
    }
    this.visible = best !== null;
    if (!best) {
      if (this.target?.dead) {
        this.target = null;
        if (this.mode === 'fight') this.mode = this.route.length ? 'patrol' : 'go';
      }
      return;
    }
    const fresh = this.mode !== 'fight' && this.mode !== 'follow';
    this.target = best;
    this.last.x = best.x;
    this.last.y = best.riding ? best.y : best.chestY;
    this.last.z = best.z;
    if (fresh) {
      this.mode = 'fight';
      this.pause = 0.35 + (1 - this.skill) * 0.6;
      // Shout to anyone close by.
      for (const n of sim.npcs) if (n !== this && n.a.team === a.team && dist2(n.a.x, n.a.z, a.x, a.z) < 26) n.hear(best.x, best.z, best);
    }
  }

  private fight(dt: number): void {
    const { a, sim, last } = this;
    const t = this.target;
    const gun = a.def;
    if (!t || !gun) {
      this.stop(dt);
      return;
    }
    const d = dist2(a.x, a.z, last.x, last.z);
    const face = Math.atan2(last.x - a.x, last.z - a.z);

    if (gun.hold === 'melee') {
      a.aiming = false;
      const near = d < 1.75;
      if (!near) this.travel(last.x, last.z, this.run * 1.05, dt);
      else this.stop(dt);
      a.yaw = dampAngle(a.yaw, face, 12, dt);
      a.aimYaw = a.yaw;
      this.pause -= dt;
      if (d < 2 && this.visible && this.pause <= 0) {
        sim.combat.pull(a, t.x, t.chestY, t.z, true);
        this.pause = 0.75 + Math.random() * 0.7;
      }
      if (this.lost > 16) this.mode = 'search';
      return;
    }

    if (this.lost > 9) {
      this.mode = 'search';
      this.cover = null;
      return;
    }

    // Making an arrest: walk right up with the gun raised.
    if (this.calm && !t.riding) {
      if (d > 1.9) this.travel(last.x, last.z, d > 7 ? this.run : 2.6, dt);
      else this.stop(dt);
      a.crouching = false;
      a.aiming = d < 16;
      if (d < 16) a.yaw = dampAngle(a.yaw, face, 10, dt);
      a.aimYaw = dampAngle(a.aimYaw, face, 12, dt);
      return;
    }

    // Movement: into cover, then out again once the position goes stale.
    const range = RANGE[gun.id];
    this.coverFor += dt;
    const stale = this.coverFor > 5.5 + this.skill * 2 || (this.lost > 2.2 && this.coverFor > 2.4) || (d > range * 2.2 && this.coverFor > 2.5);
    if (!this.cover || stale) this.pickCover(range);
    let moving = false;
    if (this.cover) {
      const c = dist2(a.x, a.z, this.cover.x, this.cover.z);
      if (c > 0.6) {
        moving = true;
        const quick = c > 3 || !this.visible;
        this.travel(this.cover.x, this.cover.z, quick ? this.run : 2.6, dt);
      } else this.stop(dt);
    } else if (d > range) {
      moving = true;
      this.travel(last.x, last.z, this.run * 0.85, dt);
    } else this.stop(dt);

    a.crouching = !moving && this.low && this.pause > 0.12 && this.burst <= 0;
    const ready = this.visible || this.lost < 1.2;
    a.aiming = ready || !moving;
    if (a.speed < 3.4 || ready) a.yaw = dampAngle(a.yaw, face, 10, dt);
    a.aimYaw = dampAngle(a.aimYaw, face, 12, dt);
    const lift = Math.atan2(last.y - (a.eyeY - 0.12), Math.max(0.5, d));
    a.aimPitch = damp(a.aimPitch, lift, 12, dt);

    // Trigger discipline.
    this.pause -= dt;
    if (this.calm) return;
    if (a.gun && a.gun.clip === 0) {
      sim.combat.startReload(a);
      this.burst = 0;
      this.pause = Math.max(this.pause, 0.3);
      return;
    }
    if (this.pause > 0 || a.reload > 0 || a.aim < 0.7) return;
    const blindFire = !this.visible && this.lost < 2.5 && this.blind > 0;
    if (!this.visible && !blindFire) return;
    if (this.burst <= 0) {
      this.burst = gun.auto ? 3 + Math.floor(Math.random() * 4) : gun.id === 'kestrel' ? 2 + Math.floor(Math.random() * 3) : 1;
      this.blind = Math.random() < 0.4 ? 1 : 0;
    }
    if (a.since < (60 / gun.rpm) * (gun.auto ? 1 : 1.5)) return;
    // Aim starts wide and tightens while the target stays in view.
    const settle = 1 + 1.9 * Math.exp(-this.seen / 0.9);
    const quick = 1 + clamp01(t.speed / 7) * 0.9 + (t.roll > 0 ? 1.4 : 0);
    const err = (0.052 - 0.03 * this.skill) * settle * quick * (blindFire ? 2 : 1) * (moving ? 1.5 : 1);
    this.errX = this.errX * 0.45 + (Math.random() - 0.5) * 2 * err;
    this.errY = this.errY * 0.45 + (Math.random() - 0.5) * 1.3 * err;
    const px = -Math.cos(face);
    const pz = Math.sin(face);
    const lead = Math.min(0.12, d / 400);
    if (sim.combat.pull(a, last.x + px * this.errX * d + t.vx * lead, last.y + this.errY * d, last.z + pz * this.errX * d + t.vz * lead, true)) {
      a.shots++;
      if (--this.burst <= 0) this.pause = (gun.id === 'longlight' ? 1.8 : 0.55) + Math.random() * (1.3 - this.skill * 0.6);
    }
  }

  /** Looks for a nearby tile that hides it from the target when crouched, near its preferred range. */
  private pickCover(range: number): void {
    const { a, sim, last } = this;
    this.coverFor = 0;
    let best: Pt | null = null;
    let low = Infinity;
    let bestLow = false;
    const base = Math.atan2(a.x - last.x, a.z - last.z);
    for (let i = 0; i < 10; i++) {
      let x: number;
      let z: number;
      if (i < 4) {
        const w = base + this.wide * (0.5 + Math.random() * 0.7) + (Math.random() - 0.5) * 0.8;
        const r = range * (0.7 + Math.random() * 0.6);
        x = last.x + Math.sin(w) * r;
        z = last.z + Math.cos(w) * r;
      } else {
        const w = Math.random() * TAU;
        const r = 2 + Math.random() * 10;
        x = a.x + Math.sin(w) * r;
        z = a.z + Math.cos(w) * r;
      }
      x = Math.floor(x) + 0.5;
      z = Math.floor(z) + 0.5;
      if (sim.world.isBlocked(x, z) || dist2(x, z, this.home.x, this.home.z) > this.leash) continue;
      const y = sim.world.surface(x, z);
      if (Math.abs(y - a.y) > 3) continue;
      const from = dist2(x, z, last.x, last.z);
      const go = dist2(x, z, a.x, a.z);
      let score = Math.abs(from - range) * 0.5 + go * 0.35;
      const hidden = !sim.world.clear(x, y + 0.85, z, last.x, last.y + 0.3, last.z);
      const sees = sim.world.clear(x, y + 1.5, z, last.x, last.y, last.z);
      if (hidden && sees) score -= 9;
      else if (!sees) score += 6;
      for (const n of sim.npcs) if (n !== this && n.cover && dist2(n.cover.x, n.cover.z, x, z) < 2.4) score += 6;
      if (score < low) {
        low = score;
        best = { x, z };
        bestLow = hidden;
      }
    }
    this.cover = best;
    this.low = bestLow;
  }

  private follow(dt: number): void {
    const { a, sim } = this;
    const l = this.leader;
    if (!l) return this.stop(dt);
    if (this.target && !this.target.dead && this.visible) {
      this.fight(dt);
      return;
    }
    const d = dist2(a.x, a.z, l.x, l.z);
    if (d > 3.4) this.travel(l.x, l.z, d > 9 ? 6.4 : Math.max(2.2, l.speed + 0.4), dt);
    else {
      this.stop(dt);
      if (sim.time % 4 < 0.1) this.homeYaw = l.yaw + (Math.random() - 0.5);
    }
    this.relax(dt);
  }

  /** Walks towards a place along a found path. Returns true on arrival. */
  travel(x: number, z: number, speed: number, dt: number): boolean {
    const { a, sim } = this;
    if (dist2(a.x, a.z, x, z) < 0.55) {
      this.stop(dt);
      return true;
    }
    const f = this.pathFor;
    const moved = !f || dist2(f.x, f.z, x, z) > 1.4;
    if ((moved && this.pathAge > 0.45) || this.pathAge > 6 || (this.stuck > 0.7 && this.pathAge > 0.5)) {
      this.path = sim.nav.path(a.x, a.z, x, z, 2600) ?? [{ x, z }];
      this.pathAt = 0;
      this.pathFor = { x, z };
      this.pathAge = 0;
      if (this.stuck > 0.7) this.stuck = 0;
    }
    let p = this.path[this.pathAt];
    while (p && dist2(a.x, a.z, p.x, p.z) < 0.45 && this.pathAt < this.path.length - 1) p = this.path[++this.pathAt];
    if (!p) return true;
    let dx = p.x - a.x;
    let dz = p.z - a.z;
    const l = Math.hypot(dx, dz);
    if (l < 0.3 && this.pathAt >= this.path.length - 1) {
      this.stop(dt);
      return true;
    }
    dx /= l || 1;
    dz /= l || 1;
    // Step around each other and around cars.
    for (const o of sim.actors) {
      if (o === a || o.dead || o.riding) continue;
      const ox = a.x - o.x;
      const oz = a.z - o.z;
      const od = ox * ox + oz * oz;
      if (od > 1.4 || od < 1e-4) continue;
      const k = (1.2 - Math.sqrt(od)) * 0.9;
      dx += ox * k;
      dz += oz * k;
    }
    for (const v of sim.cars) {
      if (Math.abs(v.x - a.x) > 5 || Math.abs(v.z - a.z) > 5) continue;
      const g = v.gap(a.x, a.z);
      if (g > 1) continue;
      const ox = a.x - v.x;
      const oz = a.z - v.z;
      const ol = Math.hypot(ox, oz) || 1;
      // Slide along the side that leads towards the goal.
      const side = dx * -oz + dz * ox > 0 ? 1 : -1;
      const k = (1 - Math.max(0, g)) * 1.1;
      dx += (ox / ol) * k + (-oz / ol) * side * k;
      dz += (oz / ol) * k + (ox / ol) * side * k;
    }
    const n = Math.hypot(dx, dz) || 1;
    const v = speed * (a.limp > 0 ? 0.6 : 1) * (a.crouching ? 0.6 : 1);
    a.crouching = false;
    a.move(sim.world, (dx / n) * v, (dz / n) * v, 9, dt);
    this.stuck = Math.hypot(a.vx, a.vz) < v * 0.3 ? this.stuck + dt : Math.max(0, this.stuck - dt * 2);
    if (a.speed > 0.6) a.yaw = dampAngle(a.yaw, Math.atan2(a.vx, a.vz), 9, dt);
    return false;
  }
}
