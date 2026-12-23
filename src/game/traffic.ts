import { clamp, dist2, hash2, lerp, wrapAngle } from '../core/math';
import { DIR_X, DIR_Z, DISTRICT } from '../world/plan';
import type { Actor } from './actor';
import { CAR_SCALE, type CarId } from './cars';
import { CROWDS } from './looks';
import { laneOffsets, lanePoint, type Pt } from './nav';
import { Sim, type System } from './sim';
import type { Vehicle } from './vehicle';

interface Way extends Pt {
  /** Speed to be down to on reaching this point. */
  v: number;
  /** Junction and direction whose signal must be green to pass, or -1. */
  node: number;
  dir: number;
}

const GREEN = 9;
const AMBER = 2;
const CLEAR = 1.2;
const HALF = GREEN + AMBER + CLEAR;

/** Steers one vehicle along a list of points, slowing for corners, signals, cars and people. */
export class Pilot {
  ways: Way[] = [];
  cruise = 11.5;
  /** Ignores signals and people. */
  wild = false;
  /** Seconds spent unable to move. */
  jam = 0;
  /** Sideways shift, positive left, while passing something parked in the way. */
  private dodge = 0;
  private dodgeFor = 0;
  private waiting = false;
  /** Where it was at the last progress check, and seconds since. */
  private mx = 0;
  private mz = 0;
  private since = 0;
  private back = 0;
  private backSteer = 1;

  constructor(private readonly sim: Sim, readonly v: Vehicle, private readonly lights: Signals | null) {}

  follow(pts: Pt[], v = this.cruise): void {
    this.ways = pts.map((p) => ({ x: p.x, z: p.z, v, node: -1, dir: 0 }));
    // Slow down for sharp corners.
    for (let i = 1; i < this.ways.length - 1; i++) {
      const a = this.ways[i - 1];
      const b = this.ways[i];
      const c = this.ways[i + 1];
      const turn = Math.abs(wrapAngle(Math.atan2(c.x - b.x, c.z - b.z) - Math.atan2(b.x - a.x, b.z - a.z)));
      if (turn > 0.12) b.v = Math.min(b.v, Math.max(6.5, 17 - turn * 16));
    }
  }

  /** Drives towards a moving point with no route, for pursuit. */
  aim(x: number, z: number, speed: number, dt: number): void {
    this.steer(x, z);
    const off = Math.abs(wrapAngle(Math.atan2(x - this.v.x, z - this.v.z) - this.v.yaw));
    this.speed(off > 1.2 ? Math.min(speed, 9) : speed, dt);
  }

  private steer(x: number, z: number): void {
    const { v } = this;
    const d = Math.max(3, Math.hypot(x - v.x, z - v.z));
    const alpha = wrapAngle(Math.atan2(x - v.x, z - v.z) - v.yaw);
    const base = (v.spec.wf - v.spec.wr) * CAR_SCALE;
    const angle = Math.abs(alpha) > 1.4 ? Math.sign(alpha) * 0.6 : Math.atan((2 * base * Math.sin(alpha)) / d);
    const lock = lerp(0.6, 0.12, Math.sqrt(clamp(Math.abs(v.speed) / v.spec.top, 0, 1)));
    v.ctl.steer = clamp(-angle / lock, -1, 1);
  }

  private speed(want: number, dt: number): void {
    const { v } = this;
    const c = v.ctl;
    if (this.back > 0) {
      this.back -= dt;
      c.throttle = -0.8;
      c.steer = this.backSteer;
      c.handbrake = false;
      return;
    }
    if (want < 0.4) {
      // Brakes hold the car still; reversing is never the way to stop.
      c.handbrake = v.speed < 1.5;
      c.throttle = v.speed > 1.5 ? -0.8 : 0;
      // Waiting at a red light is fine; waiting behind something that will never move is not.
      if (!this.waiting && Math.abs(v.speed) < 0.7) this.jam += dt;
      return;
    }
    c.handbrake = false;
    c.throttle = clamp((want - v.speed) * 0.55, v.speed > 1 ? -1 : 0, 1);
    if (Math.abs(v.speed) < 0.7) this.jam += dt;
    else this.jam = Math.max(0, this.jam - dt * 2);
    // Rocking against a pole counts as stuck too, even though the wheels are turning.
    this.since += dt;
    if (this.since > 1.6) {
      if (dist2(v.x, v.z, this.mx, this.mz) < 1.3) this.jam += 3;
      this.mx = v.x;
      this.mz = v.z;
      this.since = 0;
    }
  }

  /** Backs out of whatever it is stuck against. */
  reverse(t = 1.3): void {
    this.back = t;
    this.backSteer = -Math.sign(this.v.ctl.steer || Math.random() - 0.5);
    this.jam = 0;
  }

  get done(): boolean {
    return this.ways.length === 0;
  }

  drive(dt: number): void {
    const { v, ways } = this;
    while (ways.length > 0) {
      const p = ways[0];
      const d = dist2(v.x, v.z, p.x, p.z);
      const q = ways[1];
      const passed = q ? (v.x - p.x) * (q.x - p.x) + (v.z - p.z) * (q.z - p.z) > 0 && d < 9 : false;
      if (d < 1.8 || passed) ways.shift();
      else break;
    }
    if (ways.length === 0) {
      this.speed(0, dt);
      return;
    }
    // Look ahead along the route.
    let left = clamp(4 + Math.abs(v.speed) * 0.5, 4.5, 15);
    let x = v.x;
    let z = v.z;
    let tx = ways[0].x;
    let tz = ways[0].z;
    for (const p of ways) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d >= left) {
        tx = x + ((p.x - x) / d) * left;
        tz = z + ((p.z - z) / d) * left;
        break;
      }
      left -= d;
      x = tx = p.x;
      z = tz = p.z;
    }
    this.dodgeFor -= dt;
    if (this.dodgeFor <= 0) this.dodge = 0;
    this.steer(tx + this.dodge * v.fz, tz - this.dodge * v.fx);
    this.waiting = false;

    let want = this.cruise;
    let run = 0;
    x = v.x;
    z = v.z;
    for (const p of ways) {
      run += Math.hypot(p.x - x, p.z - z);
      x = p.x;
      z = p.z;
      if (run > 60) break;
      want = Math.min(want, Math.sqrt(p.v * p.v + 2 * 6 * run));
      if (p.node >= 0 && !this.wild && this.lights) {
        const l = this.lights.state(p.node, p.dir);
        const nose = run - v.spec.hl;
        if ((l === 2 || (l === 1 && nose > (v.speed * v.speed) / 12)) || (l === 3 && this.lights.busy(p.node, p.dir, v))) {
          want = Math.min(want, nose < 0.4 ? 0 : Math.sqrt(2 * 5 * nose) * 0.9);
          if (want < 0.4) this.waiting = true;
        }
      }
    }
    want = Math.min(want, this.gapSpeed());
    this.speed(want, dt);
  }

  /** Fastest safe speed given what is in front. */
  private gapSpeed(): number {
    const { v, sim } = this;
    const reach = 7 + v.speed * v.speed * 0.09 + v.speed * 0.6;
    const { fx, fz } = v;
    let want = Infinity;
    const slack = this.jam > 5 ? 0.75 : 1;
    for (const o of sim.cars) {
      if (o === v) continue;
      const dx = o.x - v.x;
      const dz = o.z - v.z;
      const ahead = dx * fx + dz * fz;
      if (ahead < 0 || ahead > reach + 6) continue;
      const along = Math.abs(o.fx * fx + o.fz * fz);
      const across = Math.abs(o.fx * fz - o.fz * fx);
      const side = Math.abs(dx * fz - dz * fx);
      if (side > (v.spec.hw + across * o.spec.hl + along * o.spec.hw + 0.25) * slack) continue;
      // Oncoming traffic in the next lane is not in the way.
      if (o.fx * fx + o.fz * fz < -0.7 && side > v.spec.hw + o.spec.hw - 0.3) continue;
      const gap = ahead - v.spec.hl - along * o.spec.hl - across * o.spec.hw;
      const pace = Math.max(0, o.vx * fx + o.vz * fz);
      // Ordinary drivers wait a moment before pulling out; anyone in a hurry goes straight round.
      const still = o.parked || o.dead || !o.driver;
      if (pace < 0.5 && gap < 9 && (this.wild ? still || this.jam > 0.5 : still && (this.jam > 1 || this.dodge !== 0))) {
        // Go round it, on whichever side it leaves more room.
        if (this.dodge === 0) {
          const left = dx * fz - dz * fx;
          const room = v.spec.hw + across * o.spec.hl + along * o.spec.hw + 0.7;
          const ways = [room + left, left - room];
          const clear = ways.map((w) => this.sim.nav.open(v.x, v.z, o.x + (w - left) * fz + fx * 3, o.z - (w - left) * fx + fz * 3, v.spec.hw * 0.8));
          this.dodge = clear[0] === clear[1] ? (left < 0 ? ways[0] : ways[1]) : clear[0] ? ways[0] : ways[1];
        }
        this.dodgeFor = 0.9;
        want = Math.min(want, gap < 0.5 ? 0 : 5);
        continue;
      }
      want = Math.min(want, pace * 0.95 + (gap < 1.4 ? 0 : Math.sqrt(2 * 4.5 * (gap - 1.4))));
    }
    if (!this.wild) for (const a of sim.actors) {
      if (a.riding || a.dead) continue;
      const dx = a.x - v.x;
      const dz = a.z - v.z;
      const ahead = dx * fx + dz * fz;
      if (ahead < 0 || ahead > reach || Math.abs(dx * fz - dz * fx) > v.spec.hw + 0.55) continue;
      const gap = ahead - v.spec.hl - 1.3;
      want = Math.min(want, gap < 0 ? 0 : Math.sqrt(2 * 6 * gap));
    }
    return want;
  }
}

/** Traffic lights. Every junction that has them runs the same cycle with its own offset. */
export class Signals {
  private readonly has = new Set<number>();
  t = 0;

  constructor(private readonly sim: Sim) {
    for (const s of sim.world.plan.signals) this.has.add(s.node);
  }

  /** 0 green, 1 amber, 2 red, 3 no working signal: give way. */
  state(node: number, dir: number): number {
    const n = this.sim.world.plan.nodes[node];
    if (!this.has.has(node) || this.sim.world.power[this.sim.world.plan.districtAt(n.x, n.z)] < 0.5) return 3;
    const t = (this.t + hash2(node, 5) * HALF * 2) % (HALF * 2);
    const mine = dir % 2 === 0 ? t : (t + HALF) % (HALF * 2);
    return mine < GREEN ? 0 : mine < GREEN + AMBER ? 1 : 2;
  }

  /** Someone else is already crossing. */
  busy(node: number, dir: number, v: Vehicle): boolean {
    const n = this.sim.world.plan.nodes[node];
    for (const o of this.sim.cars) {
      if (o === v || o.parked || Math.abs(o.x - n.x) > n.hx + 1 || Math.abs(o.z - n.z) > n.hz + 1) continue;
      if (Math.abs(o.speed) > 0.6 && Math.abs(o.fx * DIR_X[dir] + o.fz * DIR_Z[dir]) < 0.75) return true;
    }
    return false;
  }
}

interface Cruiser {
  pilot: Pilot;
  a: Actor;
  /** Junction being driven towards, and the way there. */
  node: number;
  dir: number;
  lane: number;
  panic: number;
}

/** Everyday cars: the ones driving around and the ones parked at the kerb. */
export class Traffic implements System {
  readonly cruisers: Cruiser[] = [];
  readonly lights: Signals;
  /** Scales how many cars are about. */
  /** Set by missions, and by the graphics settings. */
  density = 1;
  load = 1;
  on = true;
  private readonly parked = new Map<number, Vehicle>();
  private readonly taken = new Map<number, number>();
  private wait = 0;

  constructor(private readonly sim: Sim) {
    this.lights = new Signals(sim);
  }

  private pickCar(x: number, z: number, r: number): CarId {
    const rich = this.sim.world.plan.districtAt(x, z) === DISTRICT.MERIDIAN;
    const list = Object.values(this.sim.specs);
    const weight = (id: CarId, w: number): number => (rich ? (id === 'vesper' ? w * 4 : id === 'cab' ? w * 1.8 : id === 'ox' ? w * 0.5 : w) : w);
    let total = 0;
    for (const s of list) total += weight(s.id, s.common);
    let k = r * total;
    for (const s of list) if ((k -= weight(s.id, s.common)) <= 0 && s.common > 0) return s.id;
    return 'marlin';
  }

  /** Not on screen, or too far away to notice. */
  private hidden(x: number, z: number, far: number): boolean {
    const c = this.sim.cam;
    const d = dist2(x, z, c.x, c.z);
    if (d > far) return true;
    return Math.abs(wrapAngle(Math.atan2(x - c.x, z - c.z) - c.yaw)) > 1.15;
  }

  update(dt: number): void {
    this.lights.t += dt;
    const { sim } = this;
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = 0.3;
      this.populate();
    }
    for (let i = this.cruisers.length - 1; i >= 0; i--) {
      const c = this.cruisers[i];
      const v = c.pilot.v;
      if (!sim.cars.includes(v) || v.dead || v.driver !== c.a || c.a.dead) {
        this.cruisers.splice(i, 1);
        if (v.driver === c.a && c.a.dead) v.driver = null;
        continue;
      }
      c.panic = Math.max(0, c.panic - dt);
      c.pilot.wild = c.panic > 0;
      c.pilot.cruise = c.panic > 0 ? 24 : 11.5;
      if (c.pilot.ways.length < 7) this.extend(c);
      c.pilot.drive(dt);
      if (c.pilot.jam > 4 && c.pilot.jam - dt <= 4) {
        v.horn = 0.4;
        sim.sound.at('horn', v.x, v.y + 1, v.z, 0.35, 0.9 + hash2(v.id, 1) * 0.3);
      }
      if (c.pilot.jam > 7 && (c.panic > 0 || c.pilot.jam > 11)) c.pilot.reverse(1);
      v.lights = sim.night() > 0.35;
    }
  }

  /** Adds the next junction to a car's route. */
  private extend(c: Cruiser): void {
    const { plan } = this.sim.world;
    const n = plan.nodes[c.node];
    const d = c.dir;
    const offs = laneOffsets(plan, c.node, d);
    const lane = Math.min(c.lane, offs.length - 1);
    const off = offs[lane];
    const options: number[] = [];
    for (let k = 0; k < 4; k++) {
      if (n.links[k] < 0 || k === (d + 2) % 4) continue;
      const right = k === (d + 1) % 4;
      const left = k === (d + 3) % 4;
      if (offs.length > 1 && ((right && lane === 0) || (left && lane === 1))) continue;
      options.push(k);
      if (k === d) options.push(k);
    }
    if (options.length === 0) for (let k = 0; k < 4; k++) if (n.links[k] >= 0 && k !== (d + 2) % 4) options.push(k);
    if (options.length === 0) options.push((d + 2) % 4);
    const nd = options[Math.floor(Math.random() * options.length)];
    const half = d % 2 === 0 ? n.hz : n.hx;
    const half2 = nd % 2 === 0 ? n.hz : n.hx;
    const outs = laneOffsets(plan, c.node, nd);
    const next = nd === (d + 1) % 4 ? outs.length - 1 : nd === (d + 3) % 4 ? 0 : Math.min(lane, outs.length - 1);
    const o2 = outs[next];
    const stop = lanePoint(plan, c.node, d, -(half + 1.6), off);
    const exit = lanePoint(plan, c.node, nd, half2 + 2, o2);
    c.pilot.ways.push({ ...stop, v: nd === d ? 30 : 7, node: c.node, dir: d });
    if (nd !== d) {
      const mx = n.x - DIR_Z[d] * off - DIR_Z[nd] * o2;
      const mz = n.z + DIR_X[d] * off + DIR_X[nd] * o2;
      for (const t of [0.25, 0.5, 0.75]) {
        const u = 1 - t;
        c.pilot.ways.push({ x: u * u * stop.x + 2 * u * t * mx + t * t * exit.x, z: u * u * stop.z + 2 * u * t * mz + t * t * exit.z, v: 6.8, node: -1, dir: 0 });
      }
    }
    c.pilot.ways.push({ ...exit, v: nd === d ? 30 : 9, node: -1, dir: 0 });
    c.node = n.links[nd];
    c.dir = nd;
    c.lane = next;
  }

  private populate(): void {
    const { sim } = this;
    const { plan } = sim.world;
    const p = sim.player.a;
    const away = (x: number, z: number): number => dist2(x, z, p.x, p.z);

    for (const v of [...sim.cars]) {
      if (v.keep || v === sim.player.car || v.driver === p) continue;
      const d = away(v.x, v.z);
      const cruiser = this.cruisers.find((c) => c.pilot.v === v);
      const lost = cruiser && cruiser.pilot.jam > 9 && d > 45;
      if (d > 225 || ((lost || v.dead || v.sunk > 6) && d > 40 && this.hidden(v.x, v.z, 170))) sim.removeCar(v);
    }
    for (const [i, v] of this.parked) if (!sim.cars.includes(v)) this.parked.delete(i);
    if (!this.on) return;

    const early = sim.fresh < 2;
    let budget = early ? 30 : 2;
    plan.parking.forEach((s, i) => {
      if (budget <= 0 || this.parked.has(i) || !Sim.coin(i, 0.62)) return;
      const d = away(s.x, s.z);
      if (d > 135 || (!early && (d < 45 || !this.hidden(s.x, s.z, 110))) || (this.taken.get(i) ?? -999) > sim.time - 90) return;
      if (sim.cars.some((c) => c.gap(s.x, s.z) < 3)) return;
      const v = sim.car(this.pickCar(s.x, s.z, hash2(i, 77)), s.x, s.z, s.yaw, Math.floor(hash2(i, 12) * 97));
      v.parked = true;
      this.parked.set(i, v);
      budget--;
    });

    const busy = 1 - 0.4 * sim.night();
    const target = Math.round(17 * this.density * this.load * busy);
    if (this.cruisers.length >= target) return;
    for (let tries = 0; tries < 6; tries++) {
      const n = plan.nodes[Math.floor(Math.random() * plan.nodes.length)];
      const dir = Math.floor(Math.random() * 4);
      const to = n.links[dir];
      if (to < 0) continue;
      const m = plan.nodes[to];
      const len = Math.abs(m.x - n.x) + Math.abs(m.z - n.z);
      const offs = laneOffsets(plan, n.id, dir);
      const lane = Math.floor(Math.random() * offs.length);
      const s = lanePoint(plan, n.id, dir, len * (0.25 + Math.random() * 0.4), offs[lane]);
      const d = away(s.x, s.z);
      if (d > 185 || d < (early ? 28 : 60) || (!early && !this.hidden(s.x, s.z, 135))) continue;
      if (sim.cars.some((c) => dist2(c.x, c.z, s.x, s.z) < 13)) continue;
      const v = sim.car(this.pickCar(s.x, s.z, Math.random()), s.x, s.z, Math.atan2(DIR_X[dir], DIR_Z[dir]));
      const a = sim.person(CROWDS.civil[Math.floor(Math.random() * CROWDS.civil.length)], 'civil', s.x, s.z);
      a.riding = true;
      v.driver = a;
      v.vx = DIR_X[dir] * 8;
      v.vz = DIR_Z[dir] * 8;
      this.cruisers.push({ pilot: new Pilot(sim, v, this.lights), a, node: to, dir, lane, panic: 0 });
      return;
    }
  }

  onNoise(x: number, z: number, r: number): void {
    if (r < 30) return;
    for (const c of this.cruisers) if (dist2(c.pilot.v.x, c.pilot.v.z, x, z) < r * 0.75) c.panic = Math.max(c.panic, 9 + Math.random() * 5);
  }

  onTouch(v: Vehicle, by: Actor | null): void {
    if (by !== this.sim.player.a) return;
    const c = this.cruisers.find((k) => k.pilot.v === v);
    if (c) c.panic = Math.max(c.panic, 12);
    for (const [i, p] of this.parked) if (p === v) {
      this.taken.set(i, this.sim.time);
      this.parked.delete(i);
    }
  }

  /** Clears the streets, for a fresh start somewhere else. */
  clear(): void {
    for (const c of [...this.cruisers]) this.sim.removeCar(c.pilot.v);
    for (const v of this.parked.values()) if (v !== this.sim.player.car && !v.keep) this.sim.removeCar(v);
    this.cruisers.length = 0;
    this.parked.clear();
  }
}
