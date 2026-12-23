import { clamp01, damp, dist2, lerp } from '../core/math';
import type { Sky } from '../world/sky';
import type { Actor } from './actor';
import type { Npc } from './brain';
import type { CarId } from './cars';
import type { Crowd } from './crowd';
import { Hunter } from './hunter';
import { CAST, type CastId } from './looks';
import type { Police } from './police';
import type { Sim, Spot, System } from './sim';
import type { Traffic } from './traffic';
import type { Vehicle } from './vehicle';

/** Script that runs a little every step. Each yield waits for the next one. */
export type Script = Generator<void, void, void>;

/** What the player should be doing now. The HUD, the map and the test pilot all read this. */
export interface Goal {
  kind: 'none' | 'go' | 'enter' | 'fight' | 'use' | 'lose' | 'chase' | 'shoot';
  text: string;
  x: number;
  z: number;
  r: number;
  foes: Npc[];
  car: Vehicle | null;
  /** Must arrive in a vehicle. */
  drive: boolean;
}

export interface Stage {
  name: string;
  /** Hour, storm and where the player stands when starting or retrying here. */
  hour: number;
  storm?: number;
  at: { x: number; z: number; yaw: number };
  setup?: (s: Story) => void;
  run: (s: Story) => Script;
}

export interface Mission {
  id: string;
  title: string;
  sub: string;
  /** Where to go to begin, and who is waiting. */
  start: string;
  label: string;
  reward: number;
  stages: Stage[];
}

export interface Subtitle {
  name: string;
  text: string;
  color: string;
  t: number;
  life: number;
  phone: boolean;
  /** Voice pitch for the blips. */
  pitch: number;
}

export interface Choice {
  title: string;
  options: { label: string; note: string }[];
  picked: number;
}

export type Speaker = CastId | 'tollman' | 'guard' | 'foreman' | 'text';

export const VOICES: Record<string, { name: string; color: string; pitch: number }> = {
  mara: { name: 'Mara', color: '#f2a33a', pitch: 1.12 },
  teo: { name: 'Teo', color: '#58b7b2', pitch: 0.82 },
  crane: { name: 'Odette Crane', color: '#d8655a', pitch: 0.96 },
  june: { name: 'June Abara', color: '#f0cf5a', pitch: 1.22 },
  halden: { name: 'Victor Halden', color: '#c9b9a6', pitch: 0.7 },
  sallow: { name: 'Insp. Sallow', color: '#b39a6a', pitch: 0.76 },
  roke: { name: 'Ansel Roke', color: '#7fe3ff', pitch: 0.6 },
  vance: { name: 'Pell Vance', color: '#b58ae0', pitch: 1.3 },
  abel: { name: 'Abel Orr', color: '#a8bccb', pitch: 0.72 },
  tollman: { name: 'Tollman', color: '#c98a1e', pitch: 0.88 },
  guard: { name: 'Halden Security', color: '#8fa6b5', pitch: 0.9 },
  foreman: { name: 'Foreman', color: '#cdbb95', pitch: 0.8 },
};

const NONE: Goal = { kind: 'none', text: '', x: 0, z: 0, r: 0, foes: [], car: null, drive: false };

/** Runs missions, conversations, cutscenes, checkpoints and the choices that decide the ending. */
export class Story implements System {
  goal: Goal = { ...NONE };
  mission: Mission | null = null;
  stage = 0;
  /** Next mission in the story. */
  next = 0;
  subtitle: Subtitle | null = null;
  choice: Choice | null = null;
  /** 0 clear, 1 black. */
  fade = 1;
  fadeTo = 0;
  bars = 0;
  scene = false;
  /** Seconds left on the mission clock, or -1. */
  timer = -1;
  timerText = '';
  /** Big text over black. */
  card: { title: string; sub: string } | null = null;
  over: { kind: 'dead' | 'arrest' | 'fail'; title: string; text: string; t: number } | null = null;
  /** Decisions that change later missions. */
  forgave: boolean | null = null;
  ending: 'light' | 'dark' | null = null;
  credits = false;
  /** Set by input to hurry a line along. */
  skip = false;
  hunters: Hunter[] = [];
  /** Things scripts hand from one stage to the next. */
  vars: Record<string, unknown> = {};
  onStage: () => void = () => undefined;
  onMission: () => void = () => undefined;
  private script: Script | null = null;
  private side: Script | null = null;
  private readonly people: Actor[] = [];
  private readonly things: Vehicle[] = [];
  private spots: Spot[] = [];
  private readonly here = new Map<string, Actor>();
  private shots = 0;
  private lastSpeaker = '';

  constructor(readonly sim: Sim, readonly missions: Mission[], readonly sky: Sky, readonly police: Police, readonly traffic: Traffic, readonly crowd: Crowd) {
    police.onArrest = () => this.lose('arrest', 'LOCKED UP', 'Insp. Sallow sends his regards.');
  }

  place(id: string): { x: number; z: number; yaw: number } {
    const p = this.sim.world.plan.places[id];
    if (!p) throw new Error('Unknown place ' + id);
    return p;
  }

  // Starting, retrying and finishing.

  begin(i: number, stage = 0): void {
    this.take(this.missions[i], stage);
  }

  /** Starts any job, including ones outside the main story. */
  take(m: Mission, stage = 0): void {
    this.tidy();
    this.vars = {};
    this.mission = m;
    this.stage = Math.min(stage, m.stages.length - 1);
    this.over = null;
    this.enter();
    if (this.stage === 0) this.sim.emit({ type: 'banner', title: m.title, sub: m.sub, tone: 'mission' });
  }

  private enter(): void {
    const m = this.mission;
    if (!m) return;
    const s = m.stages[this.stage];
    this.sky.hour = s.hour;
    this.sky.stormTarget = s.storm ?? 0;
    this.sky.storm = s.storm ?? 0;
    this.police.dismiss();
    this.police.cap = 0;
    this.traffic.clear();
    this.crowd.clear();
    this.traffic.on = this.crowd.on = true;
    this.sim.fresh = 0;
    // Scripts that open on black ask for it themselves.
    this.fadeTo = 0;
    this.power(1);
    this.sim.player.revive();
    this.sim.player.place(s.at.x, s.at.z, s.at.yaw);
    s.setup?.(this);
    this.script = s.run(this);
    this.onStage();
  }

  /** Tries the current stage again after a failure. */
  retry(): void {
    const { over, mission } = this;
    if (!over) return;
    this.over = null;
    const p = this.sim.player;
    if (mission) {
      const keep = this.stage;
      this.tidy();
      this.mission = mission;
      this.stage = keep;
      // Never leave someone without the means to finish.
      if (p.a.armor < 25) p.a.armor = 25;
      for (const g of p.guns.values()) {
        const need = p.sim.combat.minimum(g.id);
        if (g.reserve < need) g.reserve = need;
      }
      this.enter();
      return;
    }
    const at = this.place(over.kind === 'arrest' ? 'police' : 'hospital');
    const cost = Math.min(500, Math.floor(p.money * 0.1));
    p.money -= cost;
    p.revive();
    this.police.dismiss();
    this.traffic.clear();
    this.crowd.clear();
    this.sim.fresh = 0;
    const free = this.sim.nav.free(at.x, at.z + 14, 14) ?? at;
    p.place(free.x, free.z, 0);
    this.fade = 1;
    this.fadeTo = 0;
    if (cost > 0) this.sim.emit({ type: 'toast', text: (over.kind === 'arrest' ? 'Bail: -$' : 'Hospital bill: -$') + cost, tone: 'warn' });
    this.free();
  }

  /** Drops the current mission and returns to the open city. */
  quit(): void {
    this.over = null;
    this.tidy();
    const p = this.sim.player;
    p.revive();
    this.police.dismiss();
    this.free();
  }

  lose(kind: 'dead' | 'arrest' | 'fail', title: string, text: string): void {
    if (this.over || this.ending !== null && this.scene) return;
    this.over = { kind, title, text, t: 0 };
    this.script = null;
    this.side = null;
    this.subtitle = null;
    this.choice = null;
    this.timer = -1;
    this.endScene();
    if (kind !== 'dead') this.sim.player.locked = true;
    this.sim.sound.flat('fail', 0.8);
  }

  private passed(): void {
    const m = this.mission;
    if (!m) return;
    this.next = Math.max(this.next, this.missions.indexOf(m) + 1);
    this.tidy();
    if (m.reward > 0) this.sim.player.earn(m.reward);
    this.sim.emit({ type: 'banner', title: m.title, sub: 'Mission complete', tone: 'pass' });
    this.sim.sound.flat('pass', 0.9);
    this.onMission();
    this.free();
  }

  /** Back to roaming, with the next mission marked. */
  free(): void {
    this.mission = null;
    this.script = null;
    this.police.cap = 5;
    this.traffic.on = this.crowd.on = true;
    this.sim.player.locked = false;
    this.power(1);
    this.sky.stormTarget = 0;
    this.fadeTo = 0;
    for (const s of this.spots) this.sim.spots = this.sim.spots.filter((k) => k !== s);
    this.spots = [];
    const m = this.missions[this.next];
    if (!m) {
      this.goal = { ...NONE };
      return;
    }
    const p = this.place(m.start);
    this.goal = { ...NONE, kind: 'use', text: m.label, x: p.x, z: p.z, r: 2.6 };
    this.spot(p.x, p.z, 2.8, m.label, () => this.begin(this.next), () => this.police.level === 0 && !this.mission);
  }

  private tidy(): void {
    const { sim } = this;
    this.script = this.side = null;
    this.subtitle = null;
    this.choice = null;
    this.card = null;
    this.timer = -1;
    this.goal = { ...NONE };
    this.endScene();
    for (const a of this.people) sim.removeActor(a);
    for (const h of this.hunters) {
      for (const a of h.crew) sim.removeActor(a);
      if (h.v !== sim.player.car) sim.removeCar(h.v);
    }
    for (const v of this.things) {
      v.keep = v.locked = false;
      if (v !== sim.player.car) sim.removeCar(v);
    }
    sim.spots = sim.spots.filter((s) => !this.spots.includes(s));
    sim.targets = sim.targets.filter((t) => !t.story);
    this.spots = [];
    // Supplies placed for a mission go with it.
    sim.pickups = sim.pickups.filter((k) => k.t < 1e6 || k.kind === 'fuse');
    this.hunters = [];
    this.people.length = this.things.length = 0;
    this.here.clear();
  }

  // Building blocks for scripts.

  cast(id: CastId, x: number, z: number, yaw = 0): Actor {
    const old = this.here.get(id);
    if (old) this.sim.removeActor(old);
    const a = this.sim.person(CAST[id], 'ally', x, z, yaw, VOICES[id].name);
    a.story = a.invulnerable = true;
    this.people.push(a);
    this.here.set(id, a);
    return a;
  }

  own<T extends Actor>(a: T): T {
    this.people.push(a);
    return a;
  }

  foes(list: Npc[]): Npc[] {
    for (const n of list) this.people.push(n.a);
    return list;
  }

  vehicle(id: CarId, x: number, z: number, yaw: number, look = 0): Vehicle {
    const v = this.sim.car(id, x, z, yaw, look);
    v.keep = true;
    v.parked = true;
    this.things.push(v);
    return v;
  }

  /** Leaves a vehicle in the city for good, instead of clearing it away with the next mission. */
  give(v: Vehicle): void {
    const i = this.things.indexOf(v);
    if (i >= 0) this.things.splice(i, 1);
  }

  spot(x: number, z: number, r: number, label: string, use: () => void, on: () => boolean = () => true, car = false): Spot {
    const s: Spot = { x, z, r, label, use, on, car };
    this.spots.push(s);
    this.sim.spots.push(s);
    return s;
  }

  unspot(s: Spot): void {
    this.spots = this.spots.filter((k) => k !== s);
    this.sim.spots = this.sim.spots.filter((k) => k !== s);
  }

  /** Runs a second script alongside the main one, for talk over the action. */
  meanwhile(s: Script): void {
    this.side = s;
  }

  power(on: number, ...districts: number[]): void {
    const list = districts.length ? districts : [0, 1, 2, 3, 4, 5, 6, 7];
    for (const d of list) this.sim.world.setPower(d, on);
  }

  *wait(t: number): Script {
    const end = this.sim.time + t;
    while (this.sim.time < end) yield;
  }

  *until(fn: () => boolean): Script {
    while (!fn()) yield;
  }

  *black(on: boolean, speed = 1): Script {
    this.fadeTo = on ? 1 : 0;
    while (Math.abs(this.fade - this.fadeTo) > 0.02) {
      if (speed > 1) this.fade = this.fadeTo;
      yield;
    }
  }

  /** Title over black. */
  *title(title: string, sub: string, t = 3): Script {
    this.card = { title, sub };
    yield* this.wait(t);
    this.card = null;
    yield* this.wait(0.4);
  }

  startScene(): void {
    const p = this.sim.player;
    this.scene = true;
    p.locked = true;
    p.a.invulnerable = true;
    p.a.vx = p.a.vz = 0;
    this.lastSpeaker = '';
  }

  endScene(): void {
    const { sim } = this;
    this.scene = false;
    sim.cam.shot = null;
    sim.player.locked = false;
    sim.player.a.invulnerable = false;
    sim.player.a.gesture = 'none';
    for (const a of this.here.values()) if (a.gesture === 'talk') a.gesture = 'none';
    sim.cam.reset();
  }

  look(x: number, y: number, z: number, tx: number, ty: number, tz: number, fov = 42): void {
    this.sim.cam.shot = { x, y, z, yaw: Math.atan2(tx - x, tz - z), pitch: Math.atan2(ty - y, Math.hypot(tx - x, tz - z)), fov };
  }

  /** Slow camera move between two framings. */
  *glide(from: number[], to: number[], t: number): Script {
    const start = this.sim.time;
    while (this.sim.time < start + t) {
      // The scene can end first, and the camera belongs to the player again from then on.
      if (!this.scene) return;
      const k = clamp01((this.sim.time - start) / t);
      const e = k * k * (3 - 2 * k);
      const v = from.map((a, i) => lerp(a, to[i], e));
      this.look(v[0], v[1], v[2], v[3], v[4], v[5], v[6] ?? 45);
      yield;
    }
  }

  private who(id: string): Actor | null {
    return id === 'mara' ? this.sim.player.a : (this.here.get(id) ?? null);
  }

  /** Frames whoever is talking, over the shoulder of whoever is listening. */
  private frame(a: Actor, b: Actor | null): void {
    const { world } = this.sim;
    const y = a.y + (a.gesture === 'sit' ? 1.15 : 1.58);
    const f = b ? Math.atan2(b.x - a.x, b.z - a.z) : a.yaw;
    const side = this.shots++ % 2 ? 0.5 : -0.5;
    let best = 0;
    let bx = 0;
    let bz = 0;
    // Try a few angles and keep the one with the clearest view.
    for (const w of [side, -side, side * 1.8, -side * 1.8, 0.05]) {
      const dx = Math.sin(f + w);
      const dz = Math.cos(f + w);
      const h = world.raycast(a.x, y, a.z, dx, 0.02, dz, 2.6);
      const d = h.kind === 'none' ? 2.1 : Math.max(0.7, h.t - 0.3);
      if (d > best + 0.25) {
        best = d;
        bx = dx;
        bz = dz;
      }
    }
    this.look(a.x + bx * best, y + 0.06, a.z + bz * best, a.x - bz * 0.12, y - 0.1, a.z + bx * 0.12, best < 1.4 ? 52 : 38);
  }

  /** One line of dialogue. During scenes the camera cuts to the speaker. */
  *say(id: Speaker, text: string, hold = 0): Script {
    const v = VOICES[id] ?? { name: '', color: '#ffffff', pitch: 1 };
    const a = this.who(id);
    const life = Math.max(1.5, text.length * 0.046 + 1) + hold;
    if (this.scene && a) {
      const others = [this.sim.player.a, ...this.here.values()].filter((o) => o !== a && dist2(o.x, o.z, a.x, a.z) < 7);
      const b = (this.lastSpeaker && others.find((o) => o === this.who(this.lastSpeaker))) || others[0] || null;
      if (this.lastSpeaker !== id) this.frame(a, b);
      if (b) a.yaw = Math.atan2(b.x - a.x, b.z - a.z);
      a.gesture = a.gesture === 'sit' ? 'sit' : 'talk';
    }
    this.lastSpeaker = id;
    this.subtitle = { name: v.name, text, color: v.color, t: 0, life, phone: !a && id in CAST, pitch: v.pitch };
    this.skip = false;
    const mine = this.subtitle;
    while (this.subtitle === mine && mine.t < life) {
      // The first press completes the line, the next one moves on.
      if (this.skip && this.scene) {
        this.skip = false;
        const typed = text.length / 42;
        if (mine.t < typed) mine.t = typed;
        else break;
      }
      yield;
    }
    if (this.subtitle === mine) this.subtitle = null;
    if (a && a.gesture === 'talk') a.gesture = 'none';
  }

  *talk(lines: [Speaker, string][]): Script {
    for (const [who, text] of lines) yield* this.say(who, text);
  }

  *decide(title: string, options: Choice['options']): Generator<void, number, void> {
    this.choice = { title, options, picked: -1 };
    while (this.choice.picked < 0) yield;
    const n = this.choice.picked;
    this.choice = null;
    return n;
  }

  private aim(g: Partial<Goal>): void {
    this.goal = { ...NONE, ...g };
    this.sim.sound.flat('goal', 0.5);
  }

  *go(text: string, x: number, z: number, r = 4, drive = false, car: Vehicle | null = null): Script {
    this.aim({ kind: 'go', text, x, z, r, drive, car });
    const p = this.sim.player;
    for (;;) {
      const there = dist2(p.a.x, p.a.z, x, z) < r;
      if (there && (!drive || p.car) && (!car || p.car === car)) break;
      if (car && (car.dead || car.sunk > 3)) {
        this.lose('fail', 'MISSION FAILED', 'The ' + car.spec.name + ' was destroyed.');
        yield;
      }
      yield;
    }
    this.goal = { ...NONE };
  }

  *enter_(text: string, car: Vehicle): Script {
    this.aim({ kind: 'enter', text, x: car.x, z: car.z, r: 3, car });
    while (this.sim.player.car !== car) {
      this.goal.x = car.x;
      this.goal.z = car.z;
      if (car.dead || car.sunk > 3) {
        this.lose('fail', 'MISSION FAILED', 'The ' + car.spec.name + ' was destroyed.');
        yield;
      }
      yield;
    }
    this.goal = { ...NONE };
  }

  /** Waits until everyone on the list is dead. */
  *fight(text: string, foes: Npc[]): Script {
    this.aim({ kind: 'fight', text, foes });
    while (foes.some((n) => !n.a.dead)) {
      const left = foes.filter((n) => !n.a.dead);
      const p = this.sim.player.a;
      const near = left.reduce((a, b) => (dist2(a.a.x, a.a.z, p.x, p.z) < dist2(b.a.x, b.a.z, p.x, p.z) ? a : b));
      this.goal.text = text + (foes.length > 1 ? '  ' + (foes.length - left.length) + '/' + foes.length : '');
      this.goal.x = near.a.x;
      this.goal.z = near.a.z;
      // Nobody hides forever: stragglers come looking.
      if (left.length <= 2) for (const n of left) if (n.mode !== 'fight' && n.mode !== 'hold') n.alert(p, p.x, p.z);
      yield;
    }
    this.goal = { ...NONE };
  }

  /** Waits for the player to use something. */
  *use(text: string, label: string, x: number, z: number, r = 2): Script {
    let done = false;
    const s = this.spot(x, z, r, label, () => (done = true));
    this.aim({ kind: 'use', text, x, z, r });
    while (!done) yield;
    this.unspot(s);
    this.goal = { ...NONE };
  }

  *shake(text: string): Script {
    this.aim({ kind: 'lose', text });
    while (this.police.level > 0) yield;
    this.goal = { ...NONE };
  }

  aimAt(g: Partial<Goal>): void {
    this.aim(g);
  }

  clearGoal(): void {
    this.goal = { ...NONE };
  }

  chaser(h: Hunter): Hunter {
    this.hunters.push(h);
    return h;
  }

  update(dt: number): void {
    const { sim } = this;
    const p = sim.player;
    this.fade = this.fade < this.fadeTo ? Math.min(this.fadeTo, this.fade + dt * 1.5) : Math.max(this.fadeTo, this.fade - dt * 1.3);
    this.bars = damp(this.bars, this.scene ? 1 : 0, 7, dt);
    if (this.subtitle) {
      const s = this.subtitle;
      s.t += dt;
      // Lines spoken over play end by themselves even if no script is waiting.
      if (s.t > s.life + 0.5) this.subtitle = null;
    }
    if (this.over) {
      this.over.t += dt;
      return;
    }
    if (p.a.dead && !this.scene) {
      sim.stats.deaths++;
      this.lose('dead', 'LIGHTS OUT', this.mission ? 'The city keeps humming.' : 'You wake up at St. Odile\'s, lighter in the pocket.');
      return;
    }
    for (const h of this.hunters) h.update(dt);
    if (this.timer >= 0) {
      this.timer -= dt;
      if (this.timer < 0) {
        this.lose('fail', 'OUT OF TIME', this.timerText);
        return;
      }
    }
    if (this.side && this.side.next().done) this.side = null;
    if (this.script && this.script.next().done) {
      const m = this.mission;
      this.script = null;
      if (!m || this.over) return;
      if (this.stage + 1 < m.stages.length) this.advance(m);
      else this.passed();
    }
    if (!this.scene && p.locked && !this.choice) p.locked = false;
  }

  /** Moves to the next stage without resetting the world, so play carries straight on. */
  private advance(m: Mission): void {
    this.stage++;
    this.script = m.stages[this.stage].run(this);
    this.onStage();
  }
}
