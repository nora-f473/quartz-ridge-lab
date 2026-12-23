import { clamp, clamp01, dist2 } from '../core/math';
import type { Actor, Team } from './actor';
import type { Npc } from './brain';
import type { CarId } from './cars';
import type { WeaponId } from './guns';
import type { Look } from './looks';
import type { Pt } from './nav';
import type { Sim } from './sim';
import { Pilot } from './traffic';
import type { Vehicle } from './vehicle';

/** A carload of armed people who chase the player, shoot from the windows and pile out when they catch up. */
export class Hunter {
  readonly v: Vehicle;
  readonly pilot: Pilot;
  readonly crew: Actor[] = [];
  readonly out: Npc[] = [];
  skill = 0.35;
  /** Fixed route to follow instead of chasing. */
  route: Pt[] | null = null;
  private think = 0;
  private pause = 1.5;
  private burst = 0;

  constructor(private readonly sim: Sim, id: CarId, x: number, z: number, yaw: number, looks: readonly Look[], team: Team, guns: WeaponId[], hp = 90) {
    this.v = sim.car(id, x, z, yaw);
    this.v.keep = true;
    this.v.lights = true;
    this.pilot = new Pilot(sim, this.v, null);
    this.pilot.wild = true;
    guns.forEach((g, i) => {
      const a = sim.person(looks[i % looks.length], team, x, z, yaw);
      a.hp = a.maxHp = hp;
      a.riding = true;
      a.gun = { id: g, clip: 0, reserve: 9999, up: [] };
      a.gun.clip = a.clipSize();
      this.crew.push(a);
    });
    this.v.driver = this.crew[0];
    this.v.riders = this.crew.slice(1);
  }

  get beaten(): boolean {
    return this.crew.every((a) => a.dead || !this.sim.actors.includes(a));
  }

  update(dt: number): void {
    const { sim, v, pilot } = this;
    const p = sim.player.a;
    if (this.beaten) {
      v.keep = false;
      return;
    }
    if (v.driver?.dead) v.driver = null;
    v.riders = v.riders.filter((a) => !a.dead);
    const away = dist2(v.x, v.z, p.x, p.z);
    const inside = this.crew.filter((a) => a.riding && !a.dead);
    if (inside.length === 0) return;
    const car = sim.player.car;
    const slow = !car || Math.hypot(car.vx, car.vz) < 4;
    if (!v.driver || v.dead || v.tyres < 2 || (slow && away < 19 && !this.route)) {
      v.ctl.throttle = v.speed > 1.5 ? -1 : 0;
      v.ctl.handbrake = true;
      if (Math.abs(v.speed) < 2.5 || !v.driver) this.pile();
      return;
    }
    if (pilot.jam > 1.6) pilot.reverse(1.1);
    if (this.route) {
      if (pilot.done) pilot.follow(this.route, pilot.cruise);
      pilot.drive(dt);
    } else if (away < 46 && sim.nav.open(v.x, v.z, p.x, p.z, 1)) {
      const pace = car ? Math.hypot(car.vx, car.vz) : 0;
      const lead = clamp(away / 26, 0.1, 0.9);
      const side = (v.id % 2 ? 1 : -1) * 2.7;
      const w = car ? car.yaw : 0;
      pilot.aim(p.x + p.vx * lead + Math.cos(w) * side, p.z + p.vz * lead - Math.sin(w) * side, Math.min(v.spec.top * 0.92, pace + 3.5 + away * 0.25), dt);
      this.think = 0;
    } else {
      this.think -= dt;
      if (this.think <= 0 || pilot.done) {
        this.think = 2.5;
        pilot.cruise = 24;
        pilot.follow(sim.nav.lanes(sim.nav.drive(v.x, v.z, p.x, p.z)), 24);
        if (pilot.ways.length > 1 && (pilot.ways[0].x - v.x) * v.fx + (pilot.ways[0].z - v.z) * v.fz < 0) pilot.ways.shift();
      }
      pilot.drive(dt);
    }

    // Whoever is not driving leans out and fires in bursts.
    this.pause -= dt;
    const gunner = v.riders[0];
    if (!gunner || this.pause > 0 || away > 42) return;
    if (this.burst <= 0) {
      this.pause = 0.9 + Math.random() * 1.2;
      this.burst = 3 + Math.floor(Math.random() * 4);
      if (!sim.world.clear(v.x, v.y + 1.6, v.z, p.x, p.y + 1, p.z)) this.burst = 0;
      return;
    }
    const g = gunner.def;
    if (!g || gunner.since < 60 / g.rpm + (g.auto ? 0 : 0.12)) {
      this.pause = 0.02;
      return;
    }
    this.burst--;
    this.pause = this.burst > 0 ? 0.02 : 0.8 + Math.random();
    const e = (0.085 - this.skill * 0.05) * away * (1 + clamp01(Math.hypot(p.vx, p.vz) / 30));
    gunner.aim = 1;
    sim.combat.loadGun(gunner, 1);
    sim.combat.pull(gunner, p.x + (Math.random() - 0.5) * 2 * e, (p.riding ? p.y : p.chestY) + (Math.random() - 0.5) * e, p.z + (Math.random() - 0.5) * 2 * e, true);
  }

  private pile(): void {
    const { sim, v } = this;
    const all = v.driver ? [v.driver, ...v.riders] : [...v.riders];
    v.driver = null;
    v.riders = [];
    v.keep = false;
    all.forEach((a, i) => {
      sim.player.eject(v, a, i % 2 ? -1 : 1);
      const n = sim.fighterFrom(a);
      n.skill = this.skill;
      n.sight = 80;
      n.alert(sim.player.a, sim.player.a.x, sim.player.a.z);
      this.out.push(n);
    });
  }
}
