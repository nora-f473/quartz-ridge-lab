import { clamp, clamp01, damp, dampAngle, dist2, TAU, wrapAngle } from '../core/math';
import type { Actor } from './actor';
import type { Npc } from './brain';
import { CROWDS } from './looks';
import type { Crime, Sim, System } from './sim';
import { Pilot } from './traffic';
import type { Vehicle } from './vehicle';

const LEVELS = [0, 10, 34, 78, 150, 245];
const WEIGHT: Record<Crime, number> = { gunfire: 1.1, assault: 5, murder: 13, copHurt: 7, copKill: 26, theft: 8, hitRun: 6, ram: 6 };

interface Unit {
  v: Vehicle;
  pilot: Pilot;
  crew: Actor[];
  /** Officers currently on foot. */
  out: Npc[];
  heavy: boolean;
  think: number;
  leaving: boolean;
  /** Closest it has come to where the player was last seen, and seconds since it last got closer. */
  best: number;
  late: number;
}

/** Police helicopter: circles, lights up the player and fires now and then. */
export class Heli {
  x = 0;
  y = 60;
  z = 0;
  vx = 0;
  vz = 0;
  vy = 0;
  yaw = 0;
  roll = 0;
  pitch = 0;
  hp = 950;
  spin = 0;
  down = false;
  gone = false;
  readonly oy = 1.2;
  readonly r = 1.9;
  /** Where the searchlight points. */
  lx = 0;
  ly = 0;
  lz = 0;
  sees = false;
  private orbit = Math.random() * TAU;
  private shot = 3;

  constructor(private readonly sim: Sim) {}

  update(dt: number, leave: boolean): void {
    const { sim } = this;
    const p = sim.player.a;
    this.spin += dt * (this.down ? 9 : 30);
    if (this.down) {
      this.vy -= 8 * dt;
      this.yaw += dt * 4.5;
      this.roll = damp(this.roll, 0.5, 1, dt);
      this.x += this.vx * dt;
      this.z += this.vz * dt;
      this.y += this.vy * dt;
      sim.fx.burn(this.x, this.y + 1, this.z, 1, dt * 2);
      if (this.y <= sim.world.surface(this.x, this.z) + 0.6 || sim.world.boxHit(this.x - 1, this.y, this.z - 1, this.x + 1, this.y + 1.5, this.z + 1)) {
        this.gone = true;
        sim.combat.blast(this.x, this.y + 0.6, this.z, 7, 190, null);
      }
      return;
    }
    this.orbit += dt * 0.24;
    const r = leave ? 400 : 24;
    const tx = p.x + Math.sin(this.orbit) * r;
    const tz = p.z + Math.cos(this.orbit) * r;
    const ground = sim.world.surface(this.x, this.z);
    this.vx = damp(this.vx, clamp((tx - this.x) * 0.8, -30, 30), 1.4, dt);
    this.vz = damp(this.vz, clamp((tz - this.z) * 0.8, -30, 30), 1.4, dt);
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    // Climb over anything tall in the way.
    let high = 0;
    sim.world.near(this.x + this.vx * 1.2, this.z + this.vz * 1.2, 7, (s) => (high = Math.max(high, s.y1)));
    this.y = damp(this.y, Math.max(ground + 25, p.y + 25, high + 7) + (leave ? 40 : 0), 1.1, dt);
    this.yaw = dampAngle(this.yaw, Math.atan2(p.x - this.x, p.z - this.z), 1.8, dt);
    this.pitch = damp(this.pitch, clamp(Math.hypot(this.vx, this.vz) * 0.012, 0, 0.3), 2, dt);
    this.roll = damp(this.roll, clamp((this.vx * Math.cos(this.yaw) - this.vz * Math.sin(this.yaw)) * -0.014, -0.3, 0.3), 2, dt);
    const wob = Math.sin(sim.time * 0.9) * 1.4;
    this.lx = damp(this.lx, p.x + wob, 2.6, dt);
    this.lz = damp(this.lz, p.z + Math.cos(sim.time * 0.7) * 1.4, 2.6, dt);
    this.ly = sim.world.surface(this.lx, this.lz);
    if (leave) {
      if (dist2(this.x, this.z, p.x, p.z) > 240) this.gone = true;
      return;
    }
    this.sees = !p.dead && sim.world.clear(this.x, this.y - 1, this.z, p.x, p.eyeY + (p.riding ? 0.9 : 0.2), p.z);
    this.shot -= dt;
    if (this.sees && this.shot <= 0) {
      this.shot = 1.6 + Math.random() * 1.5;
      const dx = p.x - this.x;
      const dy = p.chestY - this.y;
      const dz = p.z - this.z;
      const l = Math.hypot(dx, dy, dz);
      const miss = Math.random() < 0.45 + clamp01(p.speed / 9) * 0.4;
      const ex = miss ? (Math.random() - 0.5) * 3.4 : 0;
      const ez = miss ? (Math.random() - 0.5) * 3.4 : 0;
      const hx = p.x + ex;
      const hz = p.z + ez;
      sim.fx.flash(this.x + dx / l, this.y + dy / l, this.z + dz / l, 9, 4, 2.4, 1, 0.06, 0.5);
      sim.fx.tracer(this.x, this.y - 0.6, this.z, hx, miss ? sim.world.surface(hx, hz) : p.chestY, hz, [1, 0.85, 0.6], 0.035);
      sim.sound.at('longlight', this.x, this.y, this.z, 0.8);
      if (miss) sim.fx.impact('stone', hx, sim.world.surface(hx, hz), hz, 0, 1, 0, dx / l, dy / l, dz / l, 60, true);
      else if (sim.player.car) sim.player.car.damage(70, null);
      else sim.combat.hurt(p, 26 * sim.toughness() * 1.6, null, 'chest', dx / l, dy / l, dz / l, 4);
    }
  }

  damage(n: number): void {
    if (this.down) return;
    this.hp -= n;
    if (this.hp <= 0) {
      this.down = true;
      this.vy = 0;
      this.sim.fx.explosion(this.x, this.y + 1, this.z, 3.4);
      this.sim.sound.at('blast', this.x, this.y, this.z, 0.8);
      this.sim.crime('copKill', this.x, this.z);
    }
  }
}

/** The response to crime: Heat from one to five, patrols, tactical teams, a helicopter, and losing them again. */
export class Police implements System {
  level = 0;
  /** Crime points behind the level. */
  score = 0;
  /** An officer can see the player right now. */
  sees = false;
  /** Seconds out of sight, and how many are needed to get away. */
  evade = 0;
  readonly last = { x: 0, z: 0 };
  units: Unit[] = [];
  heli: Heli | null = null;
  /** Progress of an arrest, 0-1. */
  cuff = 0;
  /** Highest level allowed; missions that should stay quiet set 0. */
  cap = 5;
  onArrest: () => void = () => undefined;
  private wait = 0;
  private look = 0;
  private hot = 0;
  private lastShot = -9;

  constructor(private readonly sim: Sim) {}

  get need(): number {
    return 7 + this.level * 3.5;
  }

  /** Raises Heat to at least a level, for story reasons. */
  raise(level: number): void {
    const { sim } = this;
    this.score = Math.max(this.score, LEVELS[Math.min(level, 5)] + 1);
    this.last.x = sim.player.a.x;
    this.last.z = sim.player.a.z;
    this.evade = 0;
    this.sync();
  }

  clear(): void {
    if (this.level > 0) this.sim.sound.flat('heatDown', 0.6);
    this.score = 0;
    this.level = 0;
    this.evade = 0;
    this.cuff = 0;
    this.sees = false;
  }

  /** Removes every unit at once. */
  dismiss(): void {
    this.clear();
    for (const u of this.units) {
      for (const n of u.out) this.sim.removeActor(n.a);
      if (u.v !== this.sim.player.car) this.sim.removeCar(u.v);
    }
    this.units = [];
    this.dropHeli();
  }

  private dropHeli(): void {
    const i = this.heli ? this.sim.targets.indexOf(this.heli) : -1;
    if (i >= 0) this.sim.targets.splice(i, 1);
    this.heli = null;
  }

  private sync(): void {
    let l = 0;
    while (l < 5 && this.score >= LEVELS[l + 1]) l++;
    l = Math.min(l, this.cap);
    if (l > this.level) {
      this.sim.sound.flat('heatUp', 0.7, 0.9 + l * 0.06);
      this.wait = Math.min(this.wait, 1.2);
    }
    this.level = l;
  }

  onCrime(kind: Crime, x: number, z: number): void {
    if (this.cap <= 0) return;
    const { sim } = this;
    if (kind === 'gunfire') {
      this.lastShot = sim.time;
      if (sim.time < this.hot) return;
      this.hot = sim.time + 0.9;
    }
    const cop = kind === 'copHurt' || kind === 'copKill' || kind === 'ram';
    if (!cop) {
      const reach = kind === 'theft' ? 34 : 48;
      const seen = sim.actors.some((a) => !a.dead && (a.team === 'civil' || a.team === 'police') && dist2(a.x, a.z, x, z) < reach);
      if (!seen) return;
    }
    this.score = Math.min(300, this.score + WEIGHT[kind]);
    if (this.level > 0 || this.score >= LEVELS[1]) {
      this.last.x = sim.player.a.x;
      this.last.z = sim.player.a.z;
      if (kind !== 'theft') this.evade = Math.max(0, this.evade - 4);
    }
    this.sync();
  }

  update(dt: number): void {
    const { sim } = this;
    const p = sim.player.a;
    this.look -= dt;
    if (this.look <= 0) {
      this.look = 0.25;
      this.sees = this.level > 0 && !p.dead && this.spot();
    }
    if (this.level > 0 && !p.dead) {
      if (this.sees) {
        this.evade = 0;
        this.last.x = p.x;
        this.last.z = p.z;
      } else {
        this.evade += dt * (dist2(p.x, p.z, this.last.x, this.last.z) > 80 ? 1.8 : 1);
        if (this.evade > this.need) {
          this.clear();
          sim.emit({ type: 'toast', text: 'You lost them', tone: 'good' });
        }
      }
    } else if (this.level === 0) this.score = Math.max(0, this.score - dt * 0.4);

    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = 2.4;
      const target = [0, 1, 2, 3, 4, 5][this.level];
      const active = this.units.filter((u) => !u.leaving && !u.v.dead).length;
      if (active < target) this.dispatch();
    }
    if (this.level >= 5 && !this.heli) {
      this.heli = new Heli(sim);
      const w = Math.random() * TAU;
      this.heli.x = p.x + Math.sin(w) * 190;
      this.heli.z = p.z + Math.cos(w) * 190;
      sim.targets.push(this.heli);
    }
    if (this.heli) {
      this.heli.update(dt, this.level < 5);
      if (this.heli.gone) this.dropHeli();
    }
    for (let i = this.units.length - 1; i >= 0; i--) {
      if (!this.command(this.units[i], dt)) this.units.splice(i, 1);
    }
    this.arrest(dt);
  }

  private spot(): boolean {
    const { sim } = this;
    const p = sim.player.a;
    const top = p.riding ? p.y + 0.5 : p.eyeY;
    if (this.heli?.sees) return true;
    for (const u of this.units) {
      if (u.v.driver && u.v.driver.team === 'police' && dist2(u.v.x, u.v.z, p.x, p.z) < 58 && sim.world.clear(u.v.x, u.v.y + 1.7, u.v.z, p.x, top, p.z)) return true;
      for (const n of u.out) if (!n.a.dead && dist2(n.a.x, n.a.z, p.x, p.z) < 62 && sim.world.clear(n.a.x, n.a.eyeY, n.a.z, p.x, top, p.z)) return true;
    }
    return false;
  }

  /** Too far away to notice, or behind the camera. */
  private unseen(x: number, z: number): boolean {
    const c = this.sim.cam;
    return dist2(x, z, c.x, c.z) > 120 || Math.abs(wrapAngle(Math.atan2(x - c.x, z - c.z) - c.yaw)) > 1.1;
  }

  /** Sends another car from somewhere out of sight. */
  private dispatch(): void {
    const { sim } = this;
    const { plan } = sim.world;
    const p = sim.player.a;
    if (p.x > 690) return;
    const lead = 2.5;
    const ax = p.x + p.vx * lead;
    const az = p.z + p.vz * lead;
    let best: { x: number; z: number; to: number; dir: number } | null = null;
    let low = Infinity;
    for (let i = 0; i < 26; i++) {
      const n = plan.nodes[Math.floor(Math.random() * plan.nodes.length)];
      const dir = Math.floor(Math.random() * 4);
      if (n.links[dir] < 0) continue;
      const m = plan.nodes[n.links[dir]];
      const t = 0.2 + Math.random() * 0.6;
      const x = n.x + (m.x - n.x) * t;
      const z = n.z + (m.z - n.z) * t;
      const d = dist2(x, z, ax, az);
      if (d < 75 || d > 210) continue;
      if (!this.unseen(x, z)) continue;
      if (sim.cars.some((v) => dist2(v.x, v.z, x, z) < 10)) continue;
      if (d < low) {
        low = d;
        best = { x, z, to: m.id, dir };
      }
    }
    if (!best) return;
    const heavyNow = this.units.filter((u) => u.heavy && !u.v.dead && !u.leaving).length;
    const heavy = this.level >= 4 && heavyNow < this.level - 3;
    const yaw = Math.atan2(plan.nodes[best.to].x - best.x, plan.nodes[best.to].z - best.z);
    const v = sim.car(heavy ? 'bulwark' : 'patrol', best.x - Math.cos(yaw) * 2, best.z + Math.sin(yaw) * 2, yaw, 0);
    v.siren = true;
    v.lights = true;
    v.keep = true;
    v.vx = Math.sin(yaw) * 14;
    v.vz = Math.cos(yaw) * 14;
    const crew: Actor[] = [];
    for (let i = 0; i < (heavy ? 4 : 2); i++) {
      const look = heavy ? CROWDS.tactical : CROWDS.police;
      const a = sim.person(look[Math.floor(Math.random() * look.length)], 'police', v.x, v.z);
      a.riding = true;
      a.hp = a.maxHp = heavy ? 130 : 90;
      a.armor = heavy ? 65 : this.level >= 3 ? 25 : 0;
      const gun = heavy ? (i === 3 ? 'dockhand' : 'warden') : this.level >= 3 ? (i === 0 ? 'hornet' : 'dockhand') : 'kestrel';
      a.gun = { id: gun, clip: 6, reserve: 9999, up: [] };
      a.gun.clip = a.clipSize();
      crew.push(a);
    }
    v.driver = crew[0];
    v.riders = crew.slice(1);
    const pilot = new Pilot(sim, v, null);
    pilot.wild = true;
    this.units.push({ v, pilot, crew, out: [], heavy, think: 0, leaving: false, best: Infinity, late: 0 });
  }

  /** Runs one unit. Returns false once it is finished. */
  private command(u: Unit, dt: number): boolean {
    const { sim } = this;
    const { v } = u;
    const p = sim.player.a;
    const away = dist2(v.x, v.z, p.x, p.z);
    u.out = u.out.filter((n) => !n.a.dead && sim.actors.includes(n.a));
    u.crew = u.crew.filter((a) => !a.dead && sim.actors.includes(a));
    const gone = !sim.cars.includes(v);
    if (v.driver?.dead) v.driver = null;
    if (this.level === 0) u.leaving = true;
    else if (u.leaving && u.crew.length > 0 && !v.dead) u.leaving = false;

    if (u.crew.length === 0 || (gone && u.out.length === 0)) {
      v.siren = false;
      v.keep = false;
      return false;
    }
    if (u.leaving || v.dead || gone) {
      // Nothing left to do here: fade out once nobody is looking.
      for (const n of [...u.out]) {
        if (u.leaving && !v.dead && !gone && dist2(n.a.x, n.a.z, v.x, v.z) < 26) this.reboard(u, n, dt);
        else if (u.leaving) {
          n.calm = true;
          n.mode = 'idle';
          if (dist2(n.a.x, n.a.z, p.x, p.z) > 70) sim.removeActor(n.a);
        }
      }
      if (gone || v.dead) {
        for (const n of u.out) this.brief(n);
        return u.out.length > 0;
      }
      v.siren = !u.leaving;
      if (v.driver && u.out.length === 0) this.patrolAway(u, dt);
      if (away > 150 && u.leaving) {
        sim.removeCar(v);
        return false;
      }
      return true;
    }

    v.siren = true;
    const chase = sim.player.car;
    const slow = !chase || Math.hypot(chase.vx, chase.vz) < 3.5;
    if (v.driver && v.driver !== p) {
      if (v.driver.team !== 'police') return false;
      const near = away < (u.heavy ? 26 : 21) && this.sees;
      const spot = this.sees ? p : this.last;
      const gap = dist2(v.x, v.z, spot.x, spot.z);
      if (!slow || gap < u.best - 4) {
        u.best = gap;
        u.late = 0;
      } else u.late += dt;
      if (gap > 50 && u.late > 8 && this.unseen(v.x, v.z)) {
        // Stuck in traffic somewhere: a closer car takes over.
        sim.removeCar(v);
        return false;
      }
      // Not everywhere can be driven to. Park where the road comes closest and walk from there.
      const road = gap < 50 && slow && !near ? sim.nav.road(spot.x, spot.z) : null;
      const parked = road !== null && (u.late > 4 || dist2(v.x, v.z, road.x, road.z) < 13);
      if ((near || parked) && slow) {
        v.ctl.throttle = v.speed > 1 ? -1 : 0;
        v.ctl.handbrake = true;
        v.ctl.steer = 0;
        if (Math.abs(v.speed) < 2) this.dismount(u);
      } else this.pursue(u, dt, chase, away);
      return true;
    }
    // On foot: fight, arrest, or get back in if the player drives off.
    const fled = away > 52 || (chase && !slow && away > 24);
    for (const n of [...u.out]) {
      if (fled && !v.dead && dist2(n.a.x, n.a.z, v.x, v.z) < 30 && v.driver !== p && !(v.driver as Actor | null)) this.reboard(u, n, dt);
      else if (fled && dist2(n.a.x, n.a.z, p.x, p.z) > 110) sim.removeActor(n.a);
      else this.brief(n);
    }
    if (v.driver === p) {
      v.keep = false;
      return u.out.length > 0;
    }
    return true;
  }

  private brief(n: Npc): void {
    const { sim } = this;
    const p = sim.player.a;
    const shooting = sim.time - this.lastShot < 6;
    n.calm = this.level <= 1 && !shooting;
    n.target = p;
    if (n.mode !== 'fight') n.mode = 'fight';
    if (this.sees) {
      n.last.x = p.x;
      n.last.z = p.z;
      n.last.y = p.riding ? p.y : p.chestY;
      n.lost = Math.min(n.lost, 1.5);
    } else n.lost = Math.min(n.lost, 6);
  }

  private dismount(u: Unit): void {
    const { sim } = this;
    const { v } = u;
    const all = v.driver ? [v.driver, ...v.riders] : [...v.riders];
    v.driver = null;
    v.riders = [];
    v.ctl.throttle = 0;
    all.forEach((a, i) => {
      sim.player.eject(v, a, i % 2 === 0 ? 1 : -1);
      const n = sim.npcOf(a) ?? sim.fighterFrom(a);
      n.skill = u.heavy ? 0.62 : 0.3 + this.level * 0.06;
      n.sight = 70;
      n.last.x = this.last.x;
      n.last.z = this.last.z;
      n.last.y = sim.world.surface(this.last.x, this.last.z) + 1.2;
      this.brief(n);
      u.out.push(n);
    });
    sim.sound.at('door', v.x, v.y + 1, v.z, 0.7);
  }

  private reboard(u: Unit, n: Npc, dt: number): void {
    const { v } = u;
    const { a } = n;
    n.mode = 'hold';
    const d = v.door(1);
    if (v.gap(a.x, a.z) < 1.3 || n.travel(d.x, d.z, 5, dt)) {
      a.riding = true;
      a.aiming = false;
      if (!v.driver) v.driver = a;
      else v.riders.push(a);
      n.mode = 'idle';
      u.out = u.out.filter((o) => o !== n);
      u.think = u.late = 0;
      u.best = Infinity;
    }
  }

  private pursue(u: Unit, dt: number, chase: Vehicle | null, away: number): void {
    const { sim } = this;
    const { v, pilot } = u;
    const p = sim.player.a;
    u.think -= dt;
    if (pilot.jam > 1.6) pilot.reverse(1.1 + Math.random() * 0.5);
    const tx = this.sees ? p.x : this.last.x;
    const tz = this.sees ? p.z : this.last.z;
    if (away < 42 && this.sees && sim.nav.open(v.x, v.z, p.x, p.z, 1)) {
      // Close enough to go straight for them: alongside at first, into them at higher Heat.
      const pace = chase ? Math.hypot(chase.vx, chase.vz) : 0;
      const lead = clamp(away / 26, 0.15, 0.9);
      const side = this.level >= 3 ? 0 : (u.v.id % 2 ? 1 : -1) * 2.6;
      const w = chase ? chase.yaw : 0;
      pilot.aim(p.x + p.vx * lead + Math.cos(w) * side, p.z + p.vz * lead - Math.sin(w) * side, Math.min(v.spec.top * (0.66 + this.level * 0.06), pace + 3 + away * 0.2), dt);
      u.think = 0;
      return;
    }
    if (u.think <= 0 || pilot.done) {
      u.think = 2.2 + Math.random();
      const speed = u.heavy ? 21 : 25;
      pilot.cruise = speed;
      pilot.follow(sim.nav.lanes(sim.nav.drive(v.x, v.z, tx, tz)), speed);
      // The first point may be behind the car after a new route is found.
      if (pilot.ways.length > 1 && (pilot.ways[0].x - v.x) * v.fx + (pilot.ways[0].z - v.z) * v.fz < 0) pilot.ways.shift();
    }
    pilot.drive(dt);
  }

  private patrolAway(u: Unit, dt: number): void {
    const { sim } = this;
    if (u.pilot.done || u.pilot.jam > 6) {
      if (u.pilot.jam > 6) u.pilot.reverse();
      const n = sim.world.plan.nodes[Math.floor(Math.random() * sim.world.plan.nodes.length)];
      u.pilot.cruise = 13;
      u.pilot.follow(sim.nav.lanes(sim.nav.drive(u.v.x, u.v.z, n.x, n.z)), 13);
    }
    u.pilot.drive(dt);
  }

  private arrest(dt: number): void {
    const { sim } = this;
    const { player } = sim;
    const p = player.a;
    let held = false;
    if (this.level > 0 && this.level <= 2 && !p.dead && !player.locked) {
      const still = player.car ? Math.abs(player.car.speed) < 1 : p.speed < 1.2;
      if (still && sim.time - this.lastShot > 2.5) {
        held = this.units.some((u) => u.out.some((n) => !n.a.dead && n.a.stun <= 0 && dist2(n.a.x, n.a.z, p.x, p.z) < (player.car ? 3.4 : 2.6)));
      }
      // Officers making an arrest walk right up instead of taking cover.
      for (const u of this.units) for (const n of u.out) if (n.calm && n.mode === 'fight') n.leash = 0;
    }
    this.cuff = held ? Math.min(1, this.cuff + dt / 1.8) : Math.max(0, this.cuff - dt * 1.5);
    if (this.cuff >= 1) {
      this.cuff = 0;
      sim.stats.arrests++;
      this.onArrest();
    }
  }
}
