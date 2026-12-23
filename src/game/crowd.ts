import { dampAngle, dist2, wrapAngle } from '../core/math';
import { DISTRICT } from '../world/plan';
import type { Actor, Gesture } from './actor';
import { CROWDS } from './looks';
import type { Sim, System } from './sim';
import type { Signals } from './traffic';

interface Walker {
  a: Actor;
  from: number;
  to: number;
  side: number;
  pace: number;
  state: 'walk' | 'stand' | 'flee' | 'cower' | 'hands';
  t: number;
  fx: number;
  fz: number;
  stuck: number;
}

const IDLE: Gesture[] = ['talk', 'phone', 'phone', 'crossed', 'lean'];

/** People on the pavements: they walk, chat, wait for signals, and run when trouble starts. */
export class Crowd implements System {
  readonly walkers: Walker[] = [];
  density = 1;
  load = 1;
  on = true;
  private wait = 0;
  private scream = 0;

  constructor(private readonly sim: Sim, private readonly lights: Signals) {}

  update(dt: number): void {
    const { sim } = this;
    this.wait -= dt;
    this.scream -= dt;
    if (this.wait <= 0) {
      this.wait = 0.25;
      this.populate();
    }
    for (let i = this.walkers.length - 1; i >= 0; i--) {
      const w = this.walkers[i];
      if (w.a.dead || !sim.actors.includes(w.a)) {
        this.walkers.splice(i, 1);
        continue;
      }
      if (w.a.rag || w.a.riding) continue;
      this.walk(w, dt);
    }
  }

  private walk(w: Walker, dt: number): void {
    const { sim } = this;
    const { a } = w;
    const { foot } = sim.world.plan;
    w.t -= dt;
    if (a.stun > 0) {
      a.move(sim.world, 0, 0, 8, dt);
      return;
    }
    if (w.state === 'stand' || w.state === 'cower' || w.state === 'hands') {
      a.move(sim.world, 0, 0, 10, dt);
      a.crouching = false;
      if (w.state === 'hands') a.yaw = dampAngle(a.yaw, Math.atan2(w.fx - a.x, w.fz - a.z), 8, dt);
      if (w.t <= 0) {
        a.gesture = 'none';
        if (w.state === 'stand') w.state = 'walk';
        else this.flee(w, w.fx, w.fz, 9);
      }
      this.threatened(w);
      return;
    }
    const f = foot[w.to];
    const g = foot[w.from];
    const dx = f.x - g.x;
    const dz = f.z - g.z;
    const l = Math.hypot(dx, dz) || 1;
    const tx = f.x - (dz / l) * w.side * 0.7;
    const tz = f.z + (dx / l) * w.side * 0.7;
    const d = dist2(a.x, a.z, tx, tz);
    const running = w.state === 'flee';
    if (d < 0.9) {
      this.turn(w);
      return;
    }
    if (running && w.t <= 0) w.state = 'walk';

    // Wait at the kerb until the traffic being crossed has a red light.
    let speed = running ? 5 : w.pace;
    const cross = g.cross[g.links.indexOf(w.to)] ?? -1;
    if (cross >= 0 && !running && dist2(a.x, a.z, g.x, g.z) < 1.6) {
      const s = this.lights.state(cross >> 1, cross % 2 === 0 ? 0 : 1);
      const clear = s === 2 || (s === 3 && !sim.cars.some((c) => Math.abs(c.speed) > 2.5 && dist2(c.x, c.z, a.x, a.z) < 17));
      if (!clear) speed = 0;
    }
    let ux = (tx - a.x) / d;
    let uz = (tz - a.z) / d;
    const near = dist2(a.x, a.z, sim.cam.x, sim.cam.z) < 60;
    if (near && speed > 0) {
      for (const o of sim.actors) {
        if (o === a || o.riding || o.dead) continue;
        const ox = a.x - o.x;
        const oz = a.z - o.z;
        const od = ox * ox + oz * oz;
        if (od > 0.9 || od < 1e-4) continue;
        ux += ox * 0.7;
        uz += oz * 0.7;
      }
      const n = Math.hypot(ux, uz) || 1;
      ux /= n;
      uz /= n;
    }
    if (near) {
      a.move(sim.world, ux * speed, uz * speed, 7, dt);
      w.stuck = speed > 0 && a.speed < speed * 0.25 ? w.stuck + dt : 0;
      if (w.stuck > 1.6) {
        // Something is parked in the way: turn round.
        const t = w.from;
        w.from = w.to;
        w.to = t;
        w.side = -w.side;
        w.stuck = 0;
      }
    } else {
      a.vx = ux * speed;
      a.vz = uz * speed;
      a.x += a.vx * dt;
      a.z += a.vz * dt;
      a.y = sim.world.surface(a.x, a.z);
    }
    if (speed > 0) a.yaw = dampAngle(a.yaw, Math.atan2(ux, uz), 7, dt);
    a.aimYaw = a.yaw;
    this.threatened(w);
  }

  /** A gun pointed at someone up close makes them freeze, then run. */
  private threatened(w: Walker): void {
    const p = this.sim.player;
    if (w.state === 'flee' || w.state === 'hands' || !p.a.aiming || p.a.aim < 0.6 || p.a.since < 1) return;
    const dx = w.a.x - p.a.x;
    const dz = w.a.z - p.a.z;
    const d = Math.hypot(dx, dz);
    if (d > 9 || Math.abs(wrapAngle(Math.atan2(dx, dz) - p.yaw)) > 0.16) return;
    w.state = 'hands';
    w.a.gesture = 'surrender';
    w.t = 1.4 + Math.random();
    w.fx = p.a.x;
    w.fz = p.a.z;
  }

  private turn(w: Walker): void {
    const { foot } = this.sim.world.plan;
    const here = foot[w.to];
    let options = here.links.filter((n) => n !== w.from);
    if (options.length === 0) options = [w.from];
    let next = options[Math.floor(Math.random() * options.length)];
    if (w.state === 'flee') {
      let far = -Infinity;
      for (const n of here.links) {
        const d = dist2(foot[n].x, foot[n].z, w.fx, w.fz) + Math.random() * 14;
        if (d > far) {
          far = d;
          next = n;
        }
      }
    } else if (Math.random() < 0.14) {
      w.state = 'stand';
      w.t = 4 + Math.random() * 9;
      w.a.gesture = IDLE[Math.floor(Math.random() * IDLE.length)];
    }
    w.from = w.to;
    w.to = next;
    w.side = Math.random() * 2 - 1;
  }

  flee(w: Walker, x: number, z: number, time: number): void {
    const { foot } = this.sim.world.plan;
    w.fx = x;
    w.fz = z;
    if (w.state !== 'flee' && dist2(foot[w.to].x, foot[w.to].z, x, z) < dist2(foot[w.from].x, foot[w.from].z, x, z)) {
      const t = w.from;
      w.from = w.to;
      w.to = t;
    }
    w.state = 'flee';
    w.t = time + Math.random() * 4;
    w.a.gesture = 'none';
    w.a.crouching = false;
  }

  /** Takes over someone who was doing something else, such as a driver pulled from a car. */
  adopt(a: Actor, x: number, z: number): void {
    const { foot } = this.sim.world.plan;
    let best = 0;
    let low = Infinity;
    foot.forEach((f, i) => {
      const d = dist2(f.x, f.z, a.x, a.z);
      if (d < low) {
        low = d;
        best = i;
      }
    });
    const w: Walker = { a, from: foot[best].links[0], to: best, side: 0, pace: 1.4, state: 'walk', t: 0, fx: x, fz: z, stuck: 0 };
    this.walkers.push(w);
    this.flee(w, x, z, 12);
  }

  onNoise(x: number, z: number, r: number): void {
    if (r < 30) return;
    for (const w of this.walkers) {
      const d = dist2(w.a.x, w.a.z, x, z);
      if (d > r * 0.7) continue;
      if (this.scream <= 0 && d < 30) {
        this.scream = 1.6 + Math.random() * 2;
        this.sim.sound.at('scream', w.a.x, w.a.eyeY, w.a.z, 0.5, 0.85 + Math.random() * 0.4);
      }
      if (w.state === 'cower') w.t = Math.max(w.t, 3);
      else if (w.state !== 'flee' && Math.random() < 0.22) {
        w.state = 'cower';
        w.a.gesture = 'cower';
        w.t = 5 + Math.random() * 4;
        w.fx = x;
        w.fz = z;
      } else this.flee(w, x, z, 9);
    }
  }

  onHurt(a: Actor, by: Actor | null): void {
    const w = this.walkers.find((k) => k.a === a);
    if (w && !a.dead) this.flee(w, by ? by.x : a.x, by ? by.z : a.z, 14);
  }

  private populate(): void {
    const { sim } = this;
    const { plan } = sim.world;
    const c = sim.cam;
    const p = sim.player.a;
    for (let i = this.walkers.length - 1; i >= 0; i--) {
      const { a } = this.walkers[i];
      const d = dist2(a.x, a.z, p.x, p.z);
      if (d > 125 || (d > 55 && !this.on)) {
        this.walkers.splice(i, 1);
        sim.removeActor(a);
      }
    }
    if (!this.on) return;
    const here = plan.districtAt(p.x, p.z);
    const lively = here === DISTRICT.LANTERN ? 1.35 : here === DISTRICT.MERIDIAN ? 1.2 : here === DISTRICT.SLIPS ? 0.45 : here === DISTRICT.BREAKER || here === DISTRICT.GRID ? 0 : 0.95;
    const target = Math.round(26 * this.density * this.load * lively * (1 - 0.45 * sim.night()));
    const early = sim.fresh < 2;
    for (let n = 0; n < (early ? 12 : 2) && this.walkers.length < target; n++) {
      const i = Math.floor(Math.random() * plan.foot.length);
      const f = plan.foot[i];
      const k = Math.floor(Math.random() * f.links.length);
      if (f.links.length === 0 || (f.cross[k] ?? -1) >= 0) continue;
      const g = plan.foot[f.links[k]];
      const t = Math.random();
      const x = f.x + (g.x - f.x) * t;
      const z = f.z + (g.z - f.z) * t;
      const d = dist2(x, z, p.x, p.z);
      if (d > 105 || d < (early ? 9 : 22) || sim.world.isBlocked(x, z)) continue;
      const unseen = Math.abs(wrapAngle(Math.atan2(x - c.x, z - c.z) - c.yaw)) > 1.1;
      if (!early && !unseen && d < 78) continue;
      const a = sim.person(CROWDS.civil[Math.floor(Math.random() * CROWDS.civil.length)], 'civil', x, z, Math.random() * 6);
      a.hp = a.maxHp = 60;
      this.walkers.push({ a, from: i, to: f.links[k], side: Math.random() * 2 - 1, pace: 1.15 + Math.random() * 0.6, state: 'walk', t: 0, fx: 0, fz: 0, stuck: 0 });
    }
  }

  clear(): void {
    for (const w of this.walkers) this.sim.removeActor(w.a);
    this.walkers.length = 0;
  }
}
