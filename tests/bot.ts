import { dist2, wrapAngle } from '../src/core/math';
import { Crowd } from '../src/game/crowd';
import { MISSIONS } from '../src/game/missions';
import { Police } from '../src/game/police';
import { NO_INPUT, Sim, type Input } from '../src/game/sim';
import { Story } from '../src/game/story';
import { Pilot, Traffic } from '../src/game/traffic';
import type { Pt } from '../src/game/nav';
import type { Vehicle } from '../src/game/vehicle';
import { Sky } from '../src/world/sky';
import { World } from '../src/world/world';

export interface Game {
  world: World;
  sim: Sim;
  traffic: Traffic;
  crowd: Crowd;
  police: Police;
  story: Story;
  sky: Sky;
}

export function newWorld(): World {
  const world = new World();
  for (const step of world.build(null)) void step;
  return world;
}

export function newGame(world = newWorld()): Game {
  const sim = new Sim(world);
  const sky = new Sky();
  const traffic = new Traffic(sim);
  const crowd = new Crowd(sim, traffic.lights);
  const police = new Police(sim);
  const story = new Story(sim, MISSIONS, sky, police, traffic, crowd);
  sim.night = () => sky.night;
  sim.systems.push(traffic, crowd, police, story);
  return { world, sim, traffic, crowd, police, story, sky };
}

/** Plays through the same inputs a person has: stick, mouse and buttons. It never touches the game state directly. */
export class Bot {
  retries = 0;
  picks: number[] = [];
  private path: Pt[] = [];
  private at = 0;
  private forX = 0;
  private forZ = 0;
  private age = 99;
  private pilot: Pilot | null = null;
  private routeAge = 99;
  private t = 0;
  private stuck = 0;
  private lx = 0;
  private lz = 0;
  private flee = 0;
  private blocked = 0;

  constructor(private readonly g: Game) {}

  private look(x: number, y: number, z: number, out: Input): void {
    const { cam, player } = this.g.sim;
    const yaw = Math.atan2(x - cam.x, z - cam.z);
    const pitch = Math.atan2(y - cam.y, Math.hypot(x - cam.x, z - cam.z));
    const slow = cam.ads > 0 && player.a.def ? Math.max(0.22, 1 - cam.ads * (1 - player.a.def.fov / 66)) : 1;
    // Turning speed of a steady hand, not a machine.
    const turn = Math.max(-0.12, Math.min(0.12, -wrapAngle(yaw - player.yaw)));
    out.lookX = turn / slow;
    out.lookY = Math.max(-0.08, Math.min(0.08, pitch - player.pitch)) / slow;
  }

  private steer(wx: number, wz: number, out: Input): void {
    const { player } = this.g.sim;
    const s = Math.sin(player.yaw);
    const c = Math.cos(player.yaw);
    const l = Math.hypot(wx, wz) || 1;
    out.mz = (s * wx + c * wz) / l;
    out.mx = (-c * wx + s * wz) / l;
  }

  private walk(x: number, z: number, out: Input, run = true): void {
    const { sim } = this.g;
    const a = sim.player.a;
    if (this.age > 4 || dist2(this.forX, this.forZ, x, z) > 1.5) {
      this.path = sim.nav.path(a.x, a.z, x, z, 60000) ?? [{ x, z }];
      this.at = 0;
      this.age = 0;
      this.forX = x;
      this.forZ = z;
    }
    while (this.at < this.path.length - 1 && dist2(a.x, a.z, this.path[this.at].x, this.path[this.at].z) < 0.6) this.at++;
    const p = this.path[this.at] ?? { x, z };
    this.steer(p.x - a.x, p.z - a.z, out);
    out.sprint = run && dist2(a.x, a.z, x, z) > 6;
    if (!out.aim) this.look(p.x + (p.x - a.x) * 6, sim.cam.y - 0.4, p.z + (p.z - a.z) * 6, out);
    if (dist2(a.x, a.z, this.lx, this.lz) < 0.02) this.stuck += 1 / 60;
    else this.stuck = 0;
    this.lx = a.x;
    this.lz = a.z;
    if (this.stuck > 0.8) {
      out.jump = out.jumpHeld = true;
      this.steer(Math.random() - 0.5, Math.random() - 0.5, out);
      if (this.stuck > 1.3) {
        this.stuck = 0;
        this.age = 99;
      }
    }
  }

  private drive(v: Vehicle, x: number, z: number, out: Input, speed = 22): void {
    const { sim } = this.g;
    if (!this.pilot || this.pilot.v !== v) {
      this.pilot = new Pilot(sim, v, null);
      this.pilot.wild = false;
      this.routeAge = 99;
    }
    const p = this.pilot;
    this.routeAge += 1 / 60;
    if (this.routeAge > 6 || p.done || dist2(this.forX, this.forZ, x, z) > 12) {
      p.cruise = speed;
      p.follow(sim.nav.lanes(sim.nav.drive(v.x, v.z, x, z)), speed);
      if (p.ways.length > 1 && (p.ways[0].x - v.x) * v.fx + (p.ways[0].z - v.z) * v.fz < 0) p.ways.shift();
      this.routeAge = 0;
      this.forX = x;
      this.forZ = z;
    }
    if (p.jam > 2.5) {
      p.reverse(1.2);
      this.blocked = 6;
    }
    this.blocked -= 1 / 60;
    // Someone on the run does not brake for lights or for whoever is standing in the road.
    p.wild = speed > 25;
    // Queueing behind something that will never move gets nobody anywhere, so go round it once the way is open.
    const left = dist2(v.x, v.z, x, z);
    if (this.blocked > 0 && left < 60 && sim.nav.open(v.x, v.z, x, z, 1)) p.aim(x, z, Math.min(speed, 5 + left * 0.25), 1 / 60);
    else p.drive(1 / 60);
    out.mz = v.ctl.throttle;
    out.mx = v.ctl.steer;
    out.jumpHeld = v.ctl.handbrake;
  }

  private nearCar(): Vehicle | null {
    const { sim, story } = this.g;
    const a = sim.player.a;
    if (story.goal.car && !story.goal.car.dead) return story.goal.car;
    let best: Vehicle | null = null;
    let low = 70;
    for (const v of sim.cars) {
      if (v.dead || v.sunk > 0 || v.locked || v.hp < v.spec.hp * 0.3 || Math.abs(v.speed) > 1 || (v.driver && v.driver.team !== 'civil')) continue;
      const d = dist2(v.x, v.z, a.x, a.z);
      if (d < low) {
        low = d;
        best = v;
      }
    }
    return best;
  }

  input(): Input {
    const out: Input = { ...NO_INPUT };
    const { sim, story, world, police } = this.g;
    const p = sim.player;
    const a = p.a;
    this.t += 1 / 60;
    this.age += 1 / 60;
    const tick = Math.floor(this.t * 60);
    if (story.over) {
      if (story.over.t > 1) {
        this.retries++;
        this.pilot = null;
        this.age = 99;
        story.retry();
      }
      return out;
    }
    if (story.choice) {
      story.choice.picked = this.picks.shift() ?? 0;
      return out;
    }
    if (story.scene) {
      if (tick % 10 === 0) story.skip = true;
      return out;
    }
    const goal = story.goal;
    if (a.dead) return out;

    // Threats first: anyone awake, armed and in view.
    let foe = null;
    let low = Infinity;
    for (const o of sim.actors) {
      if (o.dead || o.invulnerable || (o.team !== 'gang' && o.team !== 'guard' && !(o.team === 'police' && police.level > 1))) continue;
      if (o.riding && goal.kind !== 'fight') continue;
      const d = dist2(o.x, o.z, a.x, a.z);
      if (d > 62 || d > low) continue;
      if (!world.clear(sim.cam.x, sim.cam.y, sim.cam.z, o.x, o.riding ? o.y : o.chestY, o.z)) continue;
      low = d;
      foe = o;
    }
    const wrench = p.held === 'wrench' || p.held === null;
    const best = (['warden', 'hornet', 'dockhand', 'magistrate', 'kestrel'] as const).find((id) => {
      const g = p.guns.get(id);
      return g && g.clip + g.reserve > 0 && (id !== 'dockhand' || low < 14);
    });
    if (best && p.held !== best && !p.car && tick % 20 === 0) p.hold(best);

    if (!p.car && foe && (goal.kind !== 'enter' && goal.kind !== 'lose' || low < 16) && !(goal.kind === 'shoot' && low > 14)) {
      if (wrench) {
        this.look(foe.x, foe.chestY, foe.z, out);
        this.steer(foe.x - a.x, foe.z - a.z, out);
        if (low < 1.4) out.mz = 0;
        out.sprint = low > 4;
        out.fire = out.firePress = low < 2.3;
        return out;
      }
      out.aim = true;
      this.look(foe.x, foe.chestY + 0.1, foe.z, out);
      const on = p.target.foe;
      const beat = this.t % 0.75;
      out.fire = on && beat < 0.45;
      out.firePress = on && tick % 9 === 0;
      out.mx = Math.sin(this.t * 1.7) > 0 ? 0.9 : -0.9;
      out.mz = low > 26 && a.hp > 45 ? 0.6 : low < 6 ? -0.5 : 0;
      if (a.hp < 45) out.mz = -1;
      if ((a.gun?.clip ?? 1) === 0) out.reload = true;
      return out;
    }
    if (!p.car && a.gun && a.gun.clip < a.clipSize() * 0.5 && !foe) out.reload = true;

    if (goal.kind === 'fight') {
      if (p.car) {
        out.jumpHeld = true;
        if (Math.abs(p.car.speed) < 2) out.enter = tick % 20 === 0;
        return out;
      }
      this.walk(goal.x, goal.z, out, true);
      return out;
    }
    if (goal.kind === 'shoot') {
      const d = dist2(goal.x, goal.z, a.x, a.z);
      const t = sim.targets.find((k) => dist2(k.x, k.z, goal.x, goal.z) < 1);
      if (t && d < 34 && world.clear(sim.cam.x, sim.cam.y, sim.cam.z, t.x + (sim.cam.x - t.x) * 0.12, t.y + t.oy, t.z + (sim.cam.z - t.z) * 0.12)) {
        out.aim = true;
        this.look(t.x, t.y + t.oy, t.z, out);
        out.fire = this.t % 0.7 < 0.5;
        out.firePress = tick % 8 === 0;
        out.mx = Math.sin(this.t * 2.1) > 0 ? 1 : -1;
        if ((a.gun?.clip ?? 1) === 0) out.reload = true;
      } else this.walk(goal.x, goal.z, out);
      return out;
    }
    if (goal.kind === 'enter' && goal.car) {
      if (p.car && p.car !== goal.car) out.enter = tick % 20 === 0;
      else {
        const d = goal.car.door(1);
        this.walk(d.x, d.z, out);
        if (goal.car.gap(a.x, a.z) < 2 && tick % 12 === 0) out.enter = true;
      }
      return out;
    }
    if (goal.kind === 'lose') {
      // Keep moving between far corners of the map until the heat drops.
      const { nodes } = world.plan;
      this.flee += 1 / 60;
      const n = nodes[[1, 6, 34, 55, 49, 20][Math.floor(this.flee / 16) % 6]];
      if (p.car) this.drive(p.car, n.x, n.z, out, 30);
      else {
        const c = this.nearCar();
        if (c) {
          this.walk(c.door(1).x, c.door(1).z, out);
          if (c.gap(a.x, a.z) < 2 && tick % 12 === 0) out.enter = true;
        } else this.walk(n.x, n.z, out);
      }
      return out;
    }
    if (goal.kind === 'chase' && goal.car) {
      const v = goal.car;
      if (!p.car) {
        const c = this.nearCar();
        if (c && c !== v) {
          this.walk(c.door(1).x, c.door(1).z, out);
          if (c.gap(a.x, a.z) < 2 && tick % 12 === 0) out.enter = true;
        }
        return out;
      }
      const d = dist2(v.x, v.z, p.car.x, p.car.z);
      if (d < 40 && sim.nav.open(p.car.x, p.car.z, v.x, v.z, 1)) {
        if (!this.pilot || this.pilot.v !== p.car) this.pilot = new Pilot(sim, p.car, null);
        if (this.pilot.jam > 2) this.pilot.reverse(1);
        this.pilot.aim(v.x + v.vx * 0.3, v.z + v.vz * 0.3, 40, 1 / 60);
        out.mz = p.car.ctl.throttle;
        out.mx = p.car.ctl.steer;
        out.jumpHeld = p.car.ctl.handbrake;
        this.routeAge = 99;
      } else this.drive(p.car, v.x, v.z, out, 34);
      if (d < 45 && world.clear(sim.cam.x, sim.cam.y, sim.cam.z, v.x, v.y + 0.9, v.z)) {
        out.aim = true;
        this.look(v.x, v.y + 0.7, v.z, out);
        out.fire = true;
        out.firePress = tick % 9 === 0;
      }
      return out;
    }
    if (goal.kind === 'use' || goal.kind === 'go') {
      const d = dist2(goal.x, goal.z, a.x, a.z);
      if (p.car) {
        if (goal.car && p.car !== goal.car) out.enter = tick % 20 === 0;
        else if (d < Math.max(goal.r * 0.8, goal.kind === 'use' || !goal.drive ? 16 : 3)) {
          if (goal.drive) this.drive(p.car, goal.x, goal.z, out, 6);
          else {
            out.mz = p.car.speed > 1 ? -1 : 0;
            out.jumpHeld = true;
            if (Math.abs(p.car.speed) < 3) out.enter = tick % 20 === 0;
          }
        } else if (p.car.hp < p.car.spec.hp * 0.14 && !goal.car) out.enter = tick % 20 === 0;
        else this.drive(p.car, goal.x, goal.z, out);
        return out;
      }
      if (goal.drive || d > 90) {
        const c = this.nearCar();
        if (c) {
          this.walk(c.door(1).x, c.door(1).z, out);
          if (c.gap(a.x, a.z) < 2 && tick % 12 === 0) out.enter = true;
          return out;
        }
      }
      // Crane's office is upstairs, which the flat walking map does not know about.
      if (story.mission?.id === 'eleven' && goal.kind === 'use') this.climb(goal.x, goal.z, out);
      else this.walk(goal.x, goal.z, out);
      if (goal.kind === 'use' && d < goal.r && tick % 15 === 0) out.use = true;
    }
    return out;
  }

  private leg = 0;
  /** Waypoints up the cold store's stairs, worked out from the building once. */
  stairs: Pt[] = [];

  private climb(x: number, z: number, out: Input): void {
    const a = this.g.sim.player.a;
    if (this.stairs.length === 0) this.stairs = findStairs(this.g);
    if (this.leg >= this.stairs.length) {
      this.steer(x - a.x, z - a.z, out);
      this.look(x, a.eyeY, z, out);
      return;
    }
    const p = this.stairs[this.leg];
    if (this.leg === 0) this.walk(p.x, p.z, out);
    else {
      this.steer(p.x - a.x, p.z - a.z, out);
      this.look(p.x + (p.x - a.x) * 4, a.eyeY, p.z + (p.z - a.z) * 4, out);
    }
    if (dist2(a.x, a.z, p.x, p.z) < 0.5) this.leg++;
  }
}

/** Walks a grid outwards from the desk, over anything a person could step onto, until it reaches the ground floor. */
export function findStairs(g: Game): Pt[] {
  const { world } = g;
  const d = world.plan.places.craneDesk;
  const top = world.support(d.x, d.z, 0.2, 4.9, 2);
  const q = 0.5;
  const key = (i: number, k: number): string => i + ',' + k;
  const seen = new Map<string, string | null>();
  const high = new Map<string, number>();
  const open: [number, number][] = [[0, 0]];
  seen.set(key(0, 0), null);
  high.set(key(0, 0), top);
  while (open.length > 0) {
    const [i, k] = open.shift() as [number, number];
    const y = high.get(key(i, k)) as number;
    const x = d.x + i * q;
    const z = d.z + k * q;
    if (y < world.surface(x, z) + 0.5 && !world.isBlocked(x, z)) {
      const out: Pt[] = [];
      let c: string | null = key(i, k);
      while (c) {
        const [a, b] = c.split(',').map(Number);
        out.push({ x: d.x + a * q, z: d.z + b * q });
        c = seen.get(c) ?? null;
      }
      return out;
    }
    for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = key(i + di, k + dk);
      if (seen.has(n) || Math.abs(i + di) > 70 || Math.abs(k + dk) > 110) continue;
      const nx = x + di * q;
      const nz = z + dk * q;
      const ny = world.support(nx, nz, 0.2, y, 1.4);
      if (Math.abs(ny - y) > 0.55) continue;
      const r = 0.3;
      const base = Math.max(ny, y) + 0.06;
      if (world.boxHit(nx - r, base + 0.5, nz - r, nx + r, base + 1.6, nz + r)) continue;
      seen.set(n, key(i, k));
      high.set(n, ny);
      open.push([i + di, k + dk]);
    }
  }
  return [];
}
