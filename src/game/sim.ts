import { clamp01, dist2, hash2 } from '../core/math';
import type { World } from '../world/world';
import { WATER_Y } from '../world/plan';
import { Actor, type Team } from './actor';
import { Npc } from './brain';
import { Cam } from './camera';
import { buildCars, type CarId, type CarSpec } from './cars';
import { Combat } from './combat';
import { Fx } from './fx';
import type { WeaponId } from './guns';
import type { Look } from './looks';
import { Nav } from './nav';
import { NO_INPUT, Player, type Input } from './player';
import type { Ragdoll } from './ragdoll';
import { SILENT, type Sound } from './sound';
import { bump, Vehicle, type CarHooks } from './vehicle';

export type GameEvent =
  | { type: 'mark'; kind: 'hit' | 'head' | 'kill' | 'armor' }
  | { type: 'toast'; text: string; tone: 'info' | 'cash' | 'warn' | 'good' }
  | { type: 'banner'; title: string; sub: string; tone: 'mission' | 'pass' | 'fail' | 'place' }
  | { type: 'hurt'; x: number; z: number; amount: number }
  | { type: 'open'; menu: 'shop' | 'garage' };

export type Crime = 'gunfire' | 'assault' | 'murder' | 'copHurt' | 'copKill' | 'theft' | 'hitRun' | 'ram';

export interface Pickup {
  kind: 'gun' | 'cash' | 'health' | 'armor' | 'fuse';
  x: number;
  y: number;
  z: number;
  gun?: WeaponId;
  n: number;
  /** Seconds left, or Infinity to stay. */
  t: number;
  index: number;
}

/** Something the player can use by pressing the interact key nearby. */
export interface Spot {
  x: number;
  z: number;
  r: number;
  label: string;
  use: () => void;
  on: () => boolean;
  /** Works from inside a vehicle. */
  car?: boolean;
}

/** Something other than a person or vehicle that bullets can hit. */
export interface Target {
  x: number;
  y: number;
  z: number;
  /** Height of its middle above y, and its radius. */
  oy: number;
  r: number;
  /** Belongs to a mission and goes when it ends. */
  story?: boolean;
  damage(n: number): void;
}

/** Extra systems that hook into the simulation: crowds, traffic, police and the story. */
export interface System {
  update(dt: number): void;
  onKill?(a: Actor, by: Actor | null): void;
  onHurt?(a: Actor, by: Actor | null): void;
  onNoise?(x: number, z: number, r: number, by: Actor | null): void;
  onTouch?(v: Vehicle, by: Actor | null): void;
  onCrime?(kind: Crime, x: number, z: number): void;
  onCarGone?(v: Vehicle): void;
}

export interface Settings {
  difficulty: 'easy' | 'normal' | 'hard';
  shake: number;
}

/** The whole running game apart from drawing and sound, so it can also run in tests. */
export class Sim {
  readonly specs: Record<CarId, CarSpec>;
  readonly nav: Nav;
  readonly fx: Fx;
  readonly combat: Combat;
  readonly player: Player;
  readonly cam: Cam;
  readonly systems: System[] = [];
  readonly settings: Settings = { difficulty: 'normal', shake: 1 };
  sound: Sound = SILENT;
  emit: (e: GameEvent) => void = () => undefined;
  /** A hidden fuse was picked up. */
  onFuse: (index: number) => void = () => undefined;
  actors: Actor[] = [];
  npcs: Npc[] = [];
  cars: Vehicle[] = [];
  pickups: Pickup[] = [];
  spots: Spot[] = [];
  targets: Target[] = [];
  time = 0;
  /** Seconds since the streets were last emptied; they refill at once while this is low. */
  fresh = 0;
  readonly stats = { kills: 0, driven: 0, walked: 0, deaths: 0, arrests: 0, wrecks: 0 };
  readonly carHooks: CarHooks;
  private readonly lastCrash = new Map<number, number>();

  constructor(readonly world: World) {
    this.specs = buildCars();
    this.nav = new Nav(world);
    this.fx = new Fx(world);
    this.combat = new Combat(this);
    this.player = new Player(this);
    this.cam = new Cam(this);
    this.actors.push(this.player.a);
    this.carHooks = {
      debris: (d, vx, vy, vz) => this.fx.debris(d, vx, vy, vz),
      crash: (v, x, y, z, dv, into) => this.crashed(v, x, y, z, dv, into),
      explode: (v) => {
        this.stats.wrecks++;
        for (const a of v.driver ? [v.driver, ...v.riders] : v.riders) {
          a.hp = Math.min(a.hp, 1);
          this.combat.hurt(a, 999, v.lastHitBy, 'chest', 0, 1, 0, 8);
        }
        this.combat.blast(v.x, v.y + 0.8, v.z, 5.4, 150, v.lastHitBy);
      },
    };
    world.onDebris = (d) => this.fx.debris(d);
    world.onSnap = (st, vx, vz) => {
      this.fx.tumble(st, vx, vz);
      this.sound.at('snap', st.x, st.y + 0.5, st.z, Math.min(1, 0.4 + Math.hypot(vx, vz) * 0.03));
    };
    world.onVolatile = (x, y, z, by) => this.combat.later(0.05 + Math.random() * 0.16, x, y, z, 5, 135, by);
  }

  /** How dark it is, 0-1. Set by whoever owns the sky. */
  night: () => number = () => 0;

  /** Damage multiplier for everything aimed at the player. */
  toughness(): number {
    const d = this.settings.difficulty;
    return d === 'easy' ? 0.2 : d === 'normal' ? 0.34 : 0.6;
  }

  person(look: Look, team: Team, x: number, z: number, yaw = 0, name = ''): Actor {
    const a = new Actor(look, team, name);
    a.x = x;
    a.z = z;
    a.y = this.world.support(x, z, 0.25, this.world.surface(x, z) + 0.3);
    a.yaw = a.aimYaw = yaw;
    this.actors.push(a);
    return a;
  }

  /** Someone who can fight. */
  fighter(look: Look, team: Team, x: number, z: number, yaw: number, gun: WeaponId, hp = 100, armor = 0): Npc {
    const a = this.person(look, team, x, z, yaw);
    a.hp = a.maxHp = hp;
    a.armor = armor;
    a.gun = { id: gun, clip: 0, reserve: 9999, up: [] };
    a.gun.clip = a.clipSize();
    return this.fighterFrom(a);
  }

  /** Gives an existing person a mind of their own. */
  fighterFrom(a: Actor): Npc {
    const n = new Npc(this, a);
    this.npcs.push(n);
    return n;
  }

  car(id: CarId, x: number, z: number, yaw: number, look = -1): Vehicle {
    const spec = this.specs[id];
    const row = spec.rows[look >= 0 ? look % spec.rows.length : Math.floor(Math.random() * spec.rows.length)];
    const v = new Vehicle(spec, row).put(this.world, x, z, yaw);
    this.cars.push(v);
    return v;
  }

  removeActor(a: Actor): void {
    const i = this.actors.indexOf(a);
    if (i >= 0) this.actors.splice(i, 1);
    const n = this.npcs.findIndex((p) => p.a === a);
    if (n >= 0) this.npcs.splice(n, 1);
    for (const v of this.cars) {
      if (v.driver === a) v.driver = null;
      const r = v.riders.indexOf(a);
      if (r >= 0) v.riders.splice(r, 1);
    }
  }

  removeCar(v: Vehicle): void {
    const i = this.cars.indexOf(v);
    if (i < 0) return;
    this.cars.splice(i, 1);
    for (const a of v.driver ? [v.driver, ...v.riders] : [...v.riders]) if (a !== this.player.a) this.removeActor(a);
    this.lastCrash.delete(v.id);
    for (const s of this.systems) s.onCarGone?.(v);
  }

  npcOf(a: Actor): Npc | undefined {
    return this.npcs.find((n) => n.a === a);
  }

  drop(kind: Pickup['kind'], x: number, z: number, n: number, gun?: WeaponId, t = 60, index = -1): Pickup {
    const p: Pickup = { kind, x, z, y: this.world.support(x, z, 0.2, this.world.surface(x, z) + 1), n, gun, t, index };
    this.pickups.push(p);
    return p;
  }

  noise(x: number, z: number, r: number, by: Actor | null): void {
    for (const n of this.npcs) if (n.a !== by && dist2(n.a.x, n.a.z, x, z) < r) n.hear(x, z, by);
    for (const s of this.systems) s.onNoise?.(x, z, r, by);
    if (by === this.player.a) this.crime('gunfire', x, z);
  }

  crime(kind: Crime, x: number, z: number): void {
    for (const s of this.systems) s.onCrime?.(kind, x, z);
  }

  wounded(a: Actor, by: Actor | null): void {
    this.npcOf(a)?.hit(by);
    for (const s of this.systems) s.onHurt?.(a, by);
    if (by === this.player.a && a !== by) this.crime(a.team === 'police' ? 'copHurt' : a.team === 'civil' ? 'assault' : 'gunfire', a.x, a.z);
  }

  killed(a: Actor, by: Actor | null): void {
    if (by === this.player.a && a !== by) {
      this.stats.kills++;
      if (a.team === 'police') this.crime('copKill', a.x, a.z);
      else if (a.team === 'civil') this.crime('murder', a.x, a.z);
    }
    if (a !== this.player.a && !a.riding) {
      if (a.gun && a.gun.id !== 'wrench') this.drop('gun', a.x + 0.4, a.z, Math.max(6, Math.round(a.clipSize() * 0.8)), a.gun.id, 45);
      if (Math.random() < 0.7) this.drop('cash', a.x - 0.4, a.z + 0.2, 10 + Math.floor(Math.random() * (a.team === 'civil' ? 45 : 90)), undefined, 45);
      if (a.team !== 'civil' && Math.random() < 0.22) this.drop('health', a.x, a.z - 0.5, 30, undefined, 45);
    }
    for (const s of this.systems) s.onKill?.(a, by);
  }

  touched(v: Vehicle, by: Actor | null): void {
    for (const s of this.systems) s.onTouch?.(v, by);
  }

  private crashed(v: Vehicle, x: number, y: number, z: number, dv: number, into: 'static' | 'car'): void {
    const last = this.lastCrash.get(v.id) ?? -9;
    if (this.time - last < 0.12) return;
    this.lastCrash.set(v.id, this.time);
    const k = clamp01(dv / 16);
    this.sound.at('crash', x, y, z, 0.25 + k * 0.75, 1.15 - k * 0.3);
    for (let i = Math.floor(4 + k * 16); i > 0; i--) this.fx.spark(x, y, z, (Math.random() - 0.5) * 10 + v.vx * 0.3, Math.random() * 5, (Math.random() - 0.5) * 10 + v.vz * 0.3, 0.2 + Math.random() * 0.4);
    const mine = v === this.player.car;
    if (mine) {
      this.fx.trauma = Math.min(1, this.fx.trauma + k * 0.75);
      if (dv > 13) this.combat.hurt(this.player.a, (dv - 13) * 2.2, null, 'chest', 0, 0, 0, 0);
    }
    if (into === 'car' && this.player.car && dv > 4) for (const c of this.cars) if (c !== this.player.car && c.gap(x, z) < 1) {
      this.touched(c, this.player.a);
      if (c.driver?.team === 'police') this.crime('ram', x, z);
    }
  }

  /** People in front of moving cars get knocked down or worse. */
  private runOver(v: Vehicle): void {
    const speed = Math.hypot(v.vx, v.vz);
    if (speed < 2.2) return;
    for (const a of this.actors) {
      if (a.riding || a.dead || a.rag || Math.abs(a.x - v.x) > 6 || Math.abs(a.z - v.z) > 6 || a.y > v.y + 1.3) continue;
      if (v.gap(a.x, a.z) > a.radius + 0.05) continue;
      const dx = a.x - v.x;
      const dz = a.z - v.z;
      const l = Math.hypot(dx, dz) || 1;
      const into = (v.vx * dx + v.vz * dz) / l;
      if (into < 1.2) continue;
      const by = v.driver;
      const hard = Math.max(0, speed - 4.5);
      this.sound.at('thud', a.x, a.y + 0.8, a.z, Math.min(1, 0.4 + speed * 0.04));
      if (hard > 0) {
        this.combat.hurt(a, hard * hard * 0.62 + hard * 5, by, 'chest', v.vx / speed, 0.4, v.vz / speed, 5 + speed * 0.35);
        // knock ignores the dead, whose bodies are thrown instead.
        this.combat.knock(a, v.vx * 0.85, 2.5 + speed * 0.12, v.vz * 0.85, a === this.player.a ? 1 : 1.9);
        if (a.hp <= 0) (a.rag as Ragdoll | null)?.push(a.x, a.y + 0.6, a.z, v.vx * 0.6, 3 + speed * 0.18, v.vz * 0.6, 1.8);
        v.vx *= 0.97;
        v.vz *= 0.97;
        if (by === this.player.a && a.team === 'civil') this.crime('hitRun', a.x, a.z);
      } else {
        a.vx += (dx / l) * 4;
        a.vz += (dz / l) * 4;
      }
    }
  }

  /** Runs one fixed step. */
  step(dt: number, input: Input): void {
    this.time += dt;
    this.fresh += dt;
    const { fx, cam, player } = this;
    fx.camX = cam.x;
    fx.camY = cam.y;
    fx.camZ = cam.z;
    player.update(dt, input);
    for (let i = this.npcs.length - 1; i >= 0; i--) this.npcs[i].update(dt);
    for (const s of this.systems) s.update(dt);

    for (const v of this.cars) {
      v.step(this.world, dt, this.carHooks);
      this.runOver(v);
      this.carFx(v, dt);
    }
    for (let i = 0; i < this.cars.length; i++) {
      const a = this.cars[i];
      for (let j = i + 1; j < this.cars.length; j++) {
        const b = this.cars[j];
        if (a.parked && b.parked) continue;
        if (Math.abs(a.x - b.x) < 8 && Math.abs(a.z - b.z) < 8) bump(a, b, this.carHooks);
      }
    }
    for (const v of this.cars) {
      const all = v.driver ? [v.driver, ...v.riders] : v.riders;
      all.forEach((a, i) => {
        v.seat(v.driver ? i : i + 1, a);
        a.vx = v.vx;
        a.vz = v.vz;
        a.riding = true;
      });
    }

    for (let i = this.actors.length - 1; i >= 0; i--) {
      const a = this.actors[i];
      a.animate(dt);
      if (a.rag) {
        a.rag.update(this.world, dt);
        const p = a.rag.p;
        if (!a.dead) {
          a.x = p[6];
          a.z = p[8];
          a.down -= dt;
          if (a.down <= 0) this.stand(a);
        }
      }
      if (a.dead && a !== player.a) {
        a.deadFor += dt;
        const away = dist2(a.x, a.z, cam.x, cam.z);
        if (a.deadFor > 14 && (away > 60 || a.deadFor > 40)) this.removeActor(a);
      }
    }
    this.combat.update(dt);
    fx.update(dt);
    this.collect(dt);
    cam.update(dt, input.lookX !== 0 || input.lookY !== 0);
  }

  /** Gets someone back on their feet where they fell. */
  private stand(a: Actor): void {
    const p = this.nav.free(a.x, a.z, 4);
    a.rag = null;
    a.down = 0;
    if (p) {
      a.x = p.x;
      a.z = p.z;
    }
    a.y = this.world.support(a.x, a.z, 0.2, this.world.surface(a.x, a.z) + 0.6);
    a.vx = a.vy = a.vz = 0;
    a.crouch = 1;
    a.grounded = true;
    a.stun = 0.25;
  }

  private carFx(v: Vehicle, dt: number): void {
    const { fx } = this;
    if (Math.abs(v.x - this.cam.x) > 130 || Math.abs(v.z - this.cam.z) > 130) return;
    const s = v.spec;
    const nose = s.hl * 0.72;
    if (v.dead) {
      if (v.deadFor < 24) fx.burn(v.x, v.y + s.h * 0.5, v.z, v.deadFor < 15 ? 1 : 0.4, dt);
    } else if (v.burning > 0) fx.burn(v.x + v.fx * nose, v.y + s.h * 0.55, v.z + v.fz * nose, 1, dt);
    else if (v.hp < s.hp * 0.35) fx.burn(v.x + v.fx * nose, v.y + s.h * 0.55, v.z + v.fz * nose, v.hp < s.hp * 0.2 ? 0.5 : 0.1, dt);
    if (v.sunk > 0 && v.sunk < 5 && Math.random() < dt * 12) fx.splash(v.x, v.z, 0.7);
    if (v.sunk > 0 && v.sunk - dt <= 0) {
      fx.splash(v.x, v.z, 3);
      this.sound.at('splash', v.x, WATER_Y, v.z);
    }
    if (v.grounded && v.sunk <= 0 && (v.slip > 4 || (v.ctl.handbrake && v.driver && Math.abs(v.speed) > 5))) {
      const back = -s.hl * 0.62;
      for (const side of [1, -1]) {
        const lx = side * s.hw * 0.78;
        const x = v.x + lx * v.fz + back * v.fx;
        const z = v.z - lx * v.fx + back * v.fz;
        fx.skidMark(x - v.vx * dt, z - v.vz * dt, x, z, this.world.surface(x, z), 0.2);
        if (Math.random() < dt * (6 + v.slip * 1.6)) fx.smoke(x, v.y + 0.12, z, -v.vx * 0.05, 0.5, -v.vz * 0.05, 0.12, 0.7, 0.9, 0.42);
      }
    }
  }

  private collect(dt: number): void {
    const p = this.player;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const k = this.pickups[i];
      k.t -= dt;
      if (k.t <= 0) {
        this.pickups.splice(i, 1);
        continue;
      }
      if (p.a.dead || p.car || Math.abs(k.y - p.a.y) > 1.6 || dist2(k.x, k.z, p.a.x, p.a.z) > 1.15) continue;
      if (p.take(k)) this.pickups.splice(i, 1);
    }
  }

  /** Deterministic coin flip for things that should not change between visits. */
  static coin(i: number, p: number): boolean {
    return hash2(i, 991) < p;
  }
}

export { NO_INPUT };
export type { Input };
