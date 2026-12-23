import { clamp, clamp01, damp, dist2, wrapAngle } from '../core/math';
import { WEAPON_ORDER, WEAPONS } from '../game/guns';
import type { Police } from '../game/police';
import type { GameEvent, Sim } from '../game/sim';
import type { Story } from '../game/story';
import { DISTRICT_NAMES, WORLD } from '../world/plan';
import type { Sky } from '../world/sky';
import { CityMap } from './citymap';
import { fit, gunIcon } from './icons';
import { chamfer, FONT, pixels, pixelWidth, wrap } from './text';

const AMBER = '#ffa63d';
const CYAN = '#7fe3ff';
const PAPER = '#f6ecd9';
const RED = '#ff5140';
const GREEN = '#8fe0a0';
const DIM = 'rgba(246,236,217,.62)';
const INK = 'rgba(11,14,20,.66)';

/** What the controls and menus tell the HUD. */
export interface HudView {
  /** Weapon wheel: -2 closed, -1 open with nothing under the pointer, otherwise an index into WEAPON_ORDER. */
  wheel: number;
  map: boolean;
  /** Highlighted answer when a choice is on screen. */
  pick: number;
  /** Show gamepad buttons in prompts. */
  pad: boolean;
  fps: number;
  radio: string;
  /** Hides everything except story text, for menus over the running city. */
  quiet: boolean;
}

interface Toast {
  text: string;
  tone: 'info' | 'cash' | 'warn' | 'good';
  t: number;
}

const TONE = { info: PAPER, cash: GREEN, warn: RED, good: CYAN, mission: AMBER, pass: CYAN, fail: RED, place: PAPER };

/** Lightning bolt for the Heat meter, 5 by 7. */
const BOLT = [0b00011, 0b00110, 0b01100, 0b11111, 0b00110, 0b01100, 0b11000];

/** Lessons shown once each, when they first matter. */
const TIPS: { id: string; keys: string; pad: string; when: (h: Hud) => boolean }[] = [
  { id: 'move', keys: 'WASD to move, mouse to look, Shift to run, Space to jump or climb', pad: 'Left stick to move, right stick to look, L3 to run, A to jump or climb', when: (h) => !h.sim.player.car },
  { id: 'goal', keys: 'Follow the amber light. M opens the map', pad: 'Follow the amber light. View opens the map', when: (h) => h.story.goal.kind === 'go' && h.sim.stats.walked > 12 },
  { id: 'car', keys: 'W and S drive, A and D steer, Space is the handbrake, T changes the radio', pad: 'Triggers drive, left stick steers, A is the handbrake, D-pad right changes the radio', when: (h) => h.sim.player.car !== null },
  { id: 'gun', keys: 'Tap Space while aiming to roll out of the way. Q swaps shoulders, V goes first person', pad: 'A while aiming rolls out of the way. R3 swaps shoulders, D-pad up goes first person', when: (h) => h.sim.player.a.def !== null && h.sim.player.a.def.hold !== 'melee' && h.sim.stats.kills > 0 },
  { id: 'heat', keys: 'Every bolt is Heat. Get out of sight and stay there until they go dark', pad: 'Every bolt is Heat. Get out of sight and stay there until they go dark', when: (h) => h.police.level > 0 },
  { id: 'hurt', keys: 'Out of the line of fire you recover to half. Med kits do the rest', pad: 'Out of the line of fire you recover to half. Med kits do the rest', when: (h) => h.sim.player.a.hp < 42 && !h.sim.player.a.dead },
  { id: 'wheel', keys: 'Hold Tab to pick a weapon. Time slows while you choose', pad: 'Hold LB to pick a weapon. Time slows while you choose', when: (h) => h.sim.player.guns.size >= 3 && !h.sim.player.car },
  { id: 'shop', keys: 'Brack\'s sells guns, ammunition and upgrades. It is the B on your map', pad: 'Brack\'s sells guns, ammunition and upgrades. It is the B on your map', when: (h) => h.story.mission === null && h.sim.player.money > 300 && !h.story.scene },
];

/** Everything drawn over the 3D view. It all goes on one canvas, so recordings show exactly what the player sees. */
export class Hud {
  readonly map: CityMap;
  readonly view: HudView = { wheel: -2, map: false, pick: 0, pad: false, fps: 0, radio: '', quiet: false };
  /** Tips already shown, kept between visits. */
  readonly seen = new Set<string>();
  /** Small marks on the map that come from outside the story. */
  marks: { x: number; z: number; letter: string; color: string; name: string }[] = [];
  /** Screen edge margin in design pixels, so the video and small windows can tighten it. */
  margin = 26;
  private readonly g: CanvasRenderingContext2D;
  private w = 1280;
  private h = 720;
  private k = 1;
  private t = 0;
  private gap = 10;
  private hit: { kind: 'hit' | 'head' | 'kill' | 'armor'; t: number } | null = null;
  private hurts: { x: number; z: number; n: number; t: number }[] = [];
  private pain = 0;
  private toasts: Toast[] = [];
  private banner: { title: string; sub: string; tone: 'mission' | 'pass' | 'fail' | 'place'; t: number } | null = null;
  private place = '';
  private placeT = 9;
  private radioT = 9;
  private radio = '';
  private zoom = 1.35;
  private hp = 100;
  private armor = 0;
  private money = 40;
  private goal = '';
  private goalT = 9;
  private heatT = 0;
  private cardT = 0;
  private card = '';
  private boss = 0;
  private tip: { id: string; text: string; t: number } | null = null;
  private tipWait = 1.5;
  private wheelT = 0;
  private readonly edge: HTMLCanvasElement;

  constructor(readonly canvas: HTMLCanvasElement, readonly sim: Sim, readonly story: Story, readonly police: Police, private readonly sky: Sky) {
    this.g = canvas.getContext('2d') as CanvasRenderingContext2D;
    this.map = new CityMap(sim.world);
    // Red edges for when she is hurt, drawn once small and stretched over the screen.
    this.edge = document.createElement('canvas');
    this.edge.width = 128;
    this.edge.height = 72;
    const e = this.edge.getContext('2d') as CanvasRenderingContext2D;
    e.scale(1, 72 / 128);
    const v = e.createRadialGradient(64, 64, 34, 64, 64, 84);
    v.addColorStop(0, 'rgba(150,12,8,0)');
    v.addColorStop(0.6, 'rgba(150,12,8,.42)');
    v.addColorStop(1, 'rgba(90,4,4,.95)');
    e.fillStyle = v;
    e.fillRect(0, 0, 128, 128);
  }

  resize(w: number, h: number): void {
    this.w = this.canvas.width = Math.max(1, Math.round(w));
    this.h = this.canvas.height = Math.max(1, Math.round(h));
    this.k = Math.max(0.55, Math.min(this.w / 1280, this.h / 720));
  }

  event(e: GameEvent): void {
    if (e.type === 'mark') {
      const rank = { hit: 0, armor: 1, head: 2, kill: 3 };
      if (!this.hit || this.hit.t > 0.08 || rank[e.kind] >= rank[this.hit.kind]) this.hit = { kind: e.kind, t: 0 };
    } else if (e.type === 'toast') {
      const last = this.toasts[this.toasts.length - 1];
      if (last && last.text === e.text && last.t < 1) return;
      this.toasts.push({ text: e.text, tone: e.tone, t: 0 });
      if (this.toasts.length > 5) this.toasts.shift();
    } else if (e.type === 'banner') this.banner = { title: e.title, sub: e.sub, tone: e.tone, t: 0 };
    else if (e.type === 'hurt') {
      this.hurts.push({ x: e.x, z: e.z, n: e.amount, t: 0 });
      if (this.hurts.length > 6) this.hurts.shift();
      this.pain = Math.min(1, this.pain + 0.16 + e.amount * 0.012);
    }
  }

  /** Forgets anything on screen, for a fresh start. */
  clear(): void {
    this.toasts = [];
    this.hurts = [];
    this.banner = null;
    this.hit = null;
    this.pain = 0;
    this.tip = null;
  }

  /** Design pixels to screen pixels. */
  private p(n: number): number {
    return n * this.k;
  }

  /** Size of one lettering block, never so small that it cannot be read. */
  private b(n: number): number {
    return Math.max(2, Math.round(n * this.k));
  }

  private font(size: number, weight = 600): void {
    this.g.font = weight + ' ' + Math.max(11, Math.round(size * this.k)) + 'px ' + FONT;
  }

  private body(s: string, x: number, y: number, color: string, align: CanvasTextAlign = 'left'): void {
    const { g } = this;
    g.textAlign = align;
    g.textBaseline = 'alphabetic';
    g.fillStyle = 'rgba(5,7,11,.8)';
    const o = Math.max(1, this.k * 1.3);
    g.fillText(s, x + o, y + o);
    g.fillStyle = color;
    g.fillText(s, x, y);
  }

  private panel(x: number, y: number, w: number, h: number, edge = '', c = 7): void {
    const { g } = this;
    chamfer(g, x, y, w, h, this.p(c));
    g.fillStyle = INK;
    g.fill();
    if (!edge) return;
    g.strokeStyle = edge;
    g.lineWidth = Math.max(1, this.p(1.5));
    g.stroke();
  }

  draw(dt: number): void {
    const { g, w, h, story, view } = this;
    this.t += dt;
    this.advance(dt);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.clearRect(0, 0, w, h);
    const live = !story.scene && !story.over && !view.quiet && !view.map;
    if (live) this.play(dt);
    if (story.bars > 0.01) {
      g.fillStyle = '#05070b';
      const b = Math.round(h * 0.125 * story.bars);
      g.fillRect(0, 0, w, b);
      g.fillRect(0, h - b, w, b);
    }
    if (story.fade > 0.003) {
      g.fillStyle = 'rgba(3,4,7,' + clamp01(story.fade) + ')';
      g.fillRect(0, 0, w, h);
    }
    if (!view.quiet) {
      this.title(dt);
      this.speech();
      this.headline();
      this.choose();
      this.ended();
    }
    if (view.map) this.atlas();
    if (view.wheel > -2 && live) this.wheel(dt);
    if (view.fps > 0) pixels(g, Math.round(view.fps) + ' FPS', this.p(8), this.p(6), this.b(2), DIM);
  }

  private advance(dt: number): void {
    const { sim, story, police } = this;
    const { player } = sim;
    const a = player.a;
    this.hp = damp(this.hp, a.hp, 12, dt);
    this.armor = damp(this.armor, a.armor, 12, dt);
    this.money = Math.abs(player.money - this.money) < 1 ? player.money : damp(this.money, player.money, 7, dt);
    this.pain = Math.max(0, this.pain - dt * 1.5);
    if (this.hit && (this.hit.t += dt) > 0.5) this.hit = null;
    for (const t of this.toasts) t.t += dt;
    this.toasts = this.toasts.filter((t) => t.t < 4.2);
    for (const t of this.hurts) t.t += dt;
    this.hurts = this.hurts.filter((t) => t.t < 1.5);
    if (story.over || (this.banner && !story.scene && story.fade <= 0.6 && (this.banner.t += dt) > 4.4)) this.banner = null;
    const d = DISTRICT_NAMES[sim.world.plan.districtAt(a.x, a.z)] ?? '';
    this.placeT += dt;
    if (d !== this.place && this.placeT > 1.2) {
      this.place = d;
      this.placeT = 0;
    }
    this.radioT += dt;
    const radio = player.car ? this.view.radio : '';
    if (radio !== this.radio) {
      this.radio = radio;
      this.radioT = 0;
    }
    // Counters tick inside a goal without making it look new.
    const goal = story.goal.text.replace(/ {2}\d+\/\d+$/, '');
    this.goalT += dt;
    if (goal !== this.goal) {
      this.goal = goal;
      this.goalT = 0;
    }
    this.heatT = police.level > 0 ? 2.5 : Math.max(0, this.heatT - dt);
    const to = this.destination();
    this.map.update(dt, sim, to ? to.x : null, to ? to.z : 0);
    this.teach(dt);
  }

  /** Where the route line leads: the player's own pin first, then the story. */
  private destination(): { x: number; z: number } | null {
    const { pin } = this.map;
    if (pin) return pin;
    const g = this.story.goal;
    return g.kind === 'none' || g.kind === 'lose' || g.kind === 'fight' || g.kind === 'shoot' ? null : g;
  }

  private teach(dt: number): void {
    const { story } = this;
    if (story.scene || story.over || story.fade > 0.2 || this.view.quiet) return;
    if (this.tip) {
      if ((this.tip.t += dt) > 7.5) {
        this.tip = null;
        this.tipWait = 2.5;
      }
      return;
    }
    this.tipWait -= dt;
    if (this.tipWait > 0) return;
    const next = TIPS.find((t) => !this.seen.has(t.id) && t.when(this));
    if (!next) return;
    this.seen.add(next.id);
    this.tip = { id: next.id, text: this.view.pad ? next.pad : next.keys, t: 0 };
  }

  // While playing.

  private play(dt: number): void {
    const { g, w, h, sim, story } = this;
    const a = sim.player.a;
    const low = a.dead ? 1 : clamp01((38 - a.hp) / 38) * (0.75 + 0.25 * Math.sin(this.t * 5));
    const red = Math.max(low * 0.8, this.pain);
    if (red > 0.02) {
      g.globalAlpha = clamp01(red);
      g.drawImage(this.edge, 0, 0, w, h);
      g.globalAlpha = 1;
    }
    if (sim.cam.scoped) this.scope();
    this.crosshair(dt);
    this.wounds();
    this.meter(dt);
    if (sim.player.car) this.dash();
    else this.weapon();
    this.purse();
    const y = this.orders();
    this.notes(y);
    this.clock();
    this.target(dt);
    this.prompt();
    this.where();
    if (story.choice) return;
  }

  private crosshair(dt: number): void {
    const { g, w, h, sim } = this;
    const { player, cam, combat } = sim;
    const a = player.a;
    const d = a.def;
    const cx = Math.round(w / 2);
    const cy = Math.round(h / 2);
    if (this.hit) this.marker(cx, cy);
    if (a.dead || cam.scoped || this.view.wheel > -2) return;
    const armed = d !== null && d.hold !== 'melee' && (!player.car || (player.wantAim && (d.hold === 'pistol' || d.id === 'hornet')));
    const color = player.target.foe ? '#ff7a5c' : '#fffaf0';
    const u = Math.max(1, Math.round(this.k * 1.6));
    if (!armed || !d) {
      if (player.car) return;
      g.fillStyle = 'rgba(5,7,11,.5)';
      g.fillRect(cx - u - 1, cy - u - 1, u * 2 + 2, u * 2 + 2);
      g.fillStyle = 'rgba(255,250,240,.75)';
      g.fillRect(cx - u, cy - u, u * 2, u * 2);
      return;
    }
    const per = h / 2 / Math.tan((cam.fov * Math.PI) / 360);
    const want = Math.max(this.p(3.5), Math.tan((combat.spread(a) * Math.PI) / 180) * per);
    this.gap = damp(this.gap, want, 28, dt);
    // The iron sights do this job once a first-person gun is up.
    g.globalAlpha = cam.inside ? 1 - cam.ads * 0.85 : 1;
    const r = Math.round(this.gap);
    const tick = (x: number, y: number, tw: number, th: number): void => {
      g.fillStyle = 'rgba(5,7,11,.55)';
      g.fillRect(x - 1, y - 1, tw + 2, th + 2);
      g.fillStyle = color;
      g.fillRect(x, y, tw, th);
    };
    const l = Math.round(this.p(7));
    if (d.pellets > 1) {
      // A shotgun shows the circle its pattern fills.
      for (const [c, lw] of [['rgba(5,7,11,.5)', u + 2], [color, u]] as [string, number][]) {
        g.strokeStyle = c;
        g.lineWidth = lw;
        for (let i = 0; i < 4; i++) {
          g.beginPath();
          g.arc(cx, cy, r, i * 1.5708 + 0.32, i * 1.5708 + 1.25);
          g.stroke();
        }
      }
      tick(cx - (u >> 1), cy - (u >> 1), u, u);
    } else if (d.blast) {
      tick(cx - (u >> 1), cy - (u >> 1), u, u);
      for (let i = 1; i < 4; i++) {
        const s = Math.round(this.p(14 - i * 3));
        tick(cx - s, cy + Math.round(this.p(9) * i), s * 2, u);
      }
      tick(cx - r - l * 2, cy, l, u);
      tick(cx + r + l, cy, l, u);
    } else if (d.arc) {
      for (let i = 0; i < 3; i++) {
        const v = -1.5708 + i * 2.0944 + this.t * 0.7;
        const x = cx + Math.cos(v) * (r + this.p(8));
        const y = cy + Math.sin(v) * (r + this.p(8));
        g.fillStyle = player.target.foe ? color : CYAN;
        g.save();
        g.translate(x, y);
        g.rotate(v);
        g.fillRect(-u * 2, -u, u * 4, u * 2);
        g.restore();
      }
      tick(cx - (u >> 1), cy - (u >> 1), u, u);
    } else {
      tick(cx - r - l, cy - (u >> 1), l, u);
      tick(cx + r, cy - (u >> 1), l, u);
      tick(cx - (u >> 1), cy + r, u, l);
      if (d.auto) tick(cx - (u >> 1), cy - r - l, u, l);
      else tick(cx - (u >> 1), cy - (u >> 1), u, u);
    }
    if (a.reload > 0) {
      g.strokeStyle = AMBER;
      g.lineWidth = this.p(3);
      g.beginPath();
      g.arc(cx, cy, r + this.p(19), -1.5708, -1.5708 + a.reload * 6.283);
      g.stroke();
    }
    g.globalAlpha = 1;
    const gun = a.gun;
    if (gun && gun.clip === 0 && a.reload <= 0) {
      const s = gun.reserve > 0 ? 'RELOAD' : 'NO AMMO';
      if (Math.sin(this.t * 9) > -0.4) pixels(g, s, cx, cy + this.p(34), this.b(2), gun.reserve > 0 ? AMBER : RED, 0.5);
    }
  }

  private marker(cx: number, cy: number): void {
    const { g, hit } = this;
    if (!hit) return;
    const life = hit.kind === 'kill' ? 0.42 : 0.22;
    const f = hit.t / life;
    if (f >= 1) return;
    const color = hit.kind === 'kill' ? RED : hit.kind === 'head' ? AMBER : hit.kind === 'armor' ? CYAN : '#fffaf0';
    const a = this.p((hit.kind === 'kill' ? 9 : 7) + f * 5);
    const b = a + this.p(hit.kind === 'kill' ? 11 : hit.kind === 'head' ? 10 : 7);
    g.globalAlpha = 1 - f * f;
    g.lineCap = 'butt';
    for (const [c, lw] of [['rgba(5,7,11,.6)', this.p(4.4)], [color, this.p(2.4)]] as [string, number][]) {
      g.strokeStyle = c;
      g.lineWidth = lw;
      g.beginPath();
      for (const [x, y] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        g.moveTo(cx + x * a, cy + y * a);
        g.lineTo(cx + x * b, cy + y * b);
      }
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  private scope(): void {
    const { g, w, h, sim } = this;
    const cx = Math.round(w / 2);
    const cy = Math.round(h / 2);
    const r = h * 0.43;
    g.fillStyle = '#04060a';
    g.beginPath();
    g.rect(0, 0, w, h);
    g.arc(cx, cy, r, 0, Math.PI * 2, true);
    g.fill();
    const v = g.createRadialGradient(cx, cy, r * 0.72, cx, cy, r);
    v.addColorStop(0, 'rgba(4,6,10,0)');
    v.addColorStop(1, 'rgba(4,6,10,.85)');
    g.fillStyle = v;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(180,140,80,.8)';
    g.lineWidth = this.p(3);
    g.stroke();
    const u = Math.max(1, Math.round(this.k));
    g.fillStyle = 'rgba(8,10,14,.92)';
    g.fillRect(cx - r, cy - (u >> 1), r - this.p(16), u);
    g.fillRect(cx + this.p(16), cy - (u >> 1), r - this.p(16), u);
    g.fillRect(cx - (u >> 1), cy + this.p(16), u, r - this.p(16));
    g.fillRect(cx - (u >> 1), cy - r, u, r - this.p(16));
    for (const s of [-1, 1]) g.fillRect(cx + (s > 0 ? r * 0.55 : -r), cy - u * 2, r * 0.45, u * 4);
    g.fillRect(cx - u * 2, cy + r * 0.55, u * 4, r * 0.45);
    for (let i = 1; i < 5; i++) for (const s of [-1, 1]) {
      g.fillRect(cx + s * r * 0.11 * i - u, cy - u * 2, u * 2, u * 4);
      if (s > 0) g.fillRect(cx - u * 2, cy + r * 0.11 * i - u, u * 4, u * 2);
    }
    g.fillStyle = sim.player.target.foe ? RED : AMBER;
    g.fillRect(cx - u, cy - u, u * 2, u * 2);
    const t = sim.player.target;
    const away = Math.hypot(t.x - sim.cam.x, t.y - sim.cam.y, t.z - sim.cam.z);
    pixels(g, away > 390 ? '--- M' : Math.round(away) + ' M', cx + r * 0.3, cy + r * 0.42, this.b(2), sim.player.target.foe ? RED : AMBER);
    const gun = sim.player.a.gun;
    if (gun) for (let i = 0; i < sim.player.a.clipSize(); i++) {
      g.fillStyle = i < gun.clip ? AMBER : 'rgba(255,166,61,.22)';
      g.fillRect(cx - r * 0.5 + i * this.p(8), cy + r * 0.42, this.p(4), this.p(11));
    }
  }

  /** Arcs pointing at whoever just hurt her. */
  private wounds(): void {
    const { g, w, h, sim } = this;
    const { cam, player } = sim;
    for (const e of this.hurts) {
      const [sx, sy] = this.turn(e.x - player.a.x, e.z - player.a.z, cam.yaw);
      if (Math.hypot(e.x - player.a.x, e.z - player.a.z) < 0.4) continue;
      const v = Math.atan2(sy, sx);
      const half = 0.2 + Math.min(0.2, e.n * 0.008);
      g.globalAlpha = (1 - e.t / 1.5) * 0.9;
      g.strokeStyle = RED;
      g.lineWidth = this.p(7);
      g.beginPath();
      g.arc(w / 2, h / 2, this.p(128), v - half, v + half);
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  /** World offset to screen offset on a map that keeps the view direction up. */
  private turn(dx: number, dz: number, yaw: number): [number, number] {
    const c = -Math.cos(yaw);
    const s = -Math.sin(yaw);
    return [dx * c - dz * s, dx * s + dz * c];
  }

  /** Runs along half of the meter's rim, from the bottom up. side is -1 for left, 1 for right. */
  private rim(cx: number, cy: number, r: number, side: number, f: number): void {
    const { g } = this;
    const flat = r * Math.cos(Math.PI / 8);
    const v = r * Math.sin(Math.PI / 8);
    const pts = [[side * v * 0.45, flat], [side * v, flat], [side * flat, v], [side * flat, -v], [side * v, -flat], [side * v * 0.45, -flat]];
    let all = 0;
    for (let i = 1; i < pts.length; i++) all += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    let left = all * clamp01(f);
    g.beginPath();
    g.moveTo(cx + pts[0][0], cy + pts[0][1]);
    for (let i = 1; i < pts.length && left > 0; i++) {
      const [ax, ay] = pts[i - 1];
      const [bx, by] = pts[i];
      const l = Math.hypot(bx - ax, by - ay);
      const q = Math.min(1, left / l);
      g.lineTo(cx + ax + (bx - ax) * q, cy + ay + (by - ay) * q);
      left -= l;
    }
  }

  /** The map, with health up its left side and armour up its right. */
  private meter(dt: number): void {
    const { g, w, h, sim, story, police } = this;
    const { player, cam } = sim;
    const a = player.a;
    const r = this.p(82);
    const cx = Math.round(w - this.p(this.margin) - r - this.p(12));
    const cy = Math.round(h - this.p(this.margin) - r - this.p(8));
    const car = player.car;
    const speed = car ? Math.hypot(car.vx, car.vz) : 0;
    this.zoom = damp(this.zoom, car ? Math.max(0.62, 1 - speed * 0.011) : 1.35, 2, dt);
    const z = this.zoom * this.k;
    const octagon = (q: number): void => {
      g.beginPath();
      for (let i = 0; i < 8; i++) {
        const v = Math.PI / 8 + (i * Math.PI) / 4;
        g.lineTo(cx + Math.cos(v) * q, cy + Math.sin(v) * q);
      }
      g.closePath();
    };
    octagon(r + this.p(12));
    g.fillStyle = INK;
    g.fill();
    g.save();
    octagon(r);
    g.clip();
    g.fillStyle = '#0d1b27';
    g.fillRect(cx - r, cy - r, r * 2, r * 2);
    g.save();
    g.translate(cx, cy);
    g.rotate(cam.yaw + Math.PI);
    g.scale(z, z);
    g.translate(-a.x, -a.z);
    const reach = Math.ceil((r / z) * 1.02);
    const x0 = clamp(Math.floor(a.x - reach), 0, WORLD - 1);
    const z0 = clamp(Math.floor(a.z - reach), 0, WORLD - 1);
    const x1 = clamp(Math.ceil(a.x + reach), 1, WORLD);
    const z1 = clamp(Math.ceil(a.z + reach), 1, WORLD);
    if (x1 > x0 && z1 > z0) g.drawImage(this.map.sheet, x0, z0, x1 - x0, z1 - z0, x0, z0, x1 - x0, z1 - z0);
    if (this.map.route.length > 1) {
      g.lineJoin = 'round';
      this.map.trace(g);
      g.strokeStyle = 'rgba(10,12,18,.8)';
      g.lineWidth = 8.5;
      g.stroke();
      g.strokeStyle = this.map.pin ? CYAN : AMBER;
      g.lineWidth = 5;
      g.stroke();
    }
    g.restore();

    const inner = r * 0.86;
    const dot = (x: number, zz: number, hold: boolean, fn: (sx: number, sy: number) => void): void => {
      const [dx, dy] = this.turn((x - a.x) * z, (zz - a.z) * z, cam.yaw);
      const l = Math.hypot(dx, dy);
      if (l > r && !hold) return;
      const f = l > inner && hold ? inner / l : 1;
      fn(cx + dx * f, cy + dy * f);
    };
    const square = (q: number, c: string) => (sx: number, sy: number): void => {
      const s = this.p(q);
      g.fillStyle = 'rgba(6,8,12,.75)';
      g.fillRect(sx - s - 1, sy - s - 1, s * 2 + 2, s * 2 + 2);
      g.fillStyle = c;
      g.fillRect(sx - s, sy - s, s * 2, s * 2);
    };
    for (const m of this.marks) dot(m.x, m.z, false, (sx, sy) => {
      square(5.5, 'rgba(14,18,26,.95)')(sx, sy);
      pixels(g, m.letter, sx - this.b(1.6), sy - this.b(1.6) * 1.6, this.b(1.6) , m.color, 0, 0);
    });
    for (const k of sim.pickups) if (k.kind === 'fuse' && dist2(k.x, k.z, a.x, a.z) < 48) dot(k.x, k.z, false, square(2.4 + Math.sin(this.t * 5) * 0.7, CYAN));
    const goal = story.goal;
    const beat = Math.floor(this.t * 5) % 2 === 0;
    for (const n of sim.npcs) {
      if (n.a.dead || n.a.riding || n.a.team === 'ally' || n.a.team === 'civil') continue;
      if (n.a.team === 'police') dot(n.a.x, n.a.z, false, square(2.3, beat ? '#5a8cff' : '#dfe8ff'));
      else if (n.mode === 'fight' || goal.foes.includes(n)) dot(n.a.x, n.a.z, goal.foes.includes(n), square(2.6, RED));
    }
    for (const v of sim.cars) if (v.siren && !v.dead) dot(v.x, v.z, false, square(3.6, beat ? '#5a8cff' : RED));
    for (const q of story.hunters) if (!q.beaten) dot(q.v.x, q.v.z, true, square(3.6, RED));
    if (police.heli && !police.heli.gone) dot(police.heli.x, police.heli.z, true, square(4, beat ? '#5a8cff' : '#ffffff'));
    const diamond = (c: string) => (sx: number, sy: number): void => {
      const s = this.p(6.5 + Math.sin(this.t * 4) * 0.9);
      for (const [q, col] of [[s + this.p(2), 'rgba(6,8,12,.85)'], [s, c]] as [number, string][]) {
        g.fillStyle = col;
        g.beginPath();
        g.moveTo(sx, sy - q);
        g.lineTo(sx + q, sy);
        g.lineTo(sx, sy + q);
        g.lineTo(sx - q, sy);
        g.fill();
      }
    };
    if (goal.kind === 'go' || goal.kind === 'use' || goal.kind === 'enter' || goal.kind === 'shoot') dot(goal.x, goal.z, true, diamond(goal.kind === 'shoot' ? CYAN : AMBER));
    if (goal.kind === 'chase' && goal.car) dot(goal.car.x, goal.car.z, true, diamond(RED));
    if (this.map.pin) dot(this.map.pin.x, this.map.pin.z, true, diamond(CYAN));

    g.save();
    g.translate(cx, cy);
    g.rotate(-wrapAngle((car ? car.yaw : a.yaw) - cam.yaw));
    for (const [q, c] of [[8.6, 'rgba(6,8,12,.9)'], [6.4, '#ffffff']] as [number, string][]) {
      const s = this.p(q);
      g.fillStyle = c;
      g.beginPath();
      g.moveTo(0, -s * 1.15);
      g.lineTo(s * 0.82, s * 0.85);
      g.lineTo(0, s * 0.4);
      g.lineTo(-s * 0.82, s * 0.85);
      g.fill();
    }
    g.restore();
    g.restore();

    const nx = -Math.sin(cam.yaw);
    const ny = Math.cos(cam.yaw);
    const nr = r * 0.88;
    pixels(g, 'N', cx + nx * nr - this.b(2) * 1.5, cy + ny * nr - this.b(2) * 2.5, this.b(2), PAPER);

    const seg = this.p(13.6);
    const line = (side: number, f: number, c: string): void => {
      g.setLineDash([seg - this.p(2.4), this.p(2.4)]);
      g.lineWidth = this.p(6.4);
      g.strokeStyle = 'rgba(246,236,217,.16)';
      this.rim(cx, cy, r + this.p(6), side, 1);
      g.stroke();
      if (f > 0.005) {
        g.strokeStyle = c;
        this.rim(cx, cy, r + this.p(6), side, f);
        g.stroke();
      }
      g.setLineDash([]);
    };
    const hp = clamp01(this.hp / a.maxHp);
    const alarm = hp < 0.34 && Math.sin(this.t * 9) > 0;
    line(-1, hp, alarm ? '#ffffff' : hp < 0.34 ? RED : hp < 0.6 ? '#ff9a55' : AMBER);
    line(1, clamp01(this.armor / 100), CYAN);
    // Cross and shield at the foot of each bar say which is which.
    const by = cy + r + this.p(6);
    g.fillStyle = hp < 0.34 ? RED : AMBER;
    const q = this.p(1.9);
    g.fillRect(cx - this.p(9) - q * 2.5, by - q * 0.5 - this.p(5.4), q * 5, q * 1.6);
    g.fillRect(cx - this.p(9) - q * 0.8, by - q * 2.2 - this.p(5.4), q * 1.6, q * 5);
    g.fillStyle = CYAN;
    g.beginPath();
    const sx = cx + this.p(9);
    g.moveTo(sx - q * 2.4, by - q * 2.4 - this.p(5));
    g.lineTo(sx + q * 2.4, by - q * 2.4 - this.p(5));
    g.lineTo(sx + q * 2.1, by + q * 0.4 - this.p(5));
    g.lineTo(sx, by + q * 2.8 - this.p(5));
    g.lineTo(sx - q * 2.1, by + q * 0.4 - this.p(5));
    g.fill();
  }

  private weapon(): void {
    const { g, w, h, sim } = this;
    const a = sim.player.a;
    const d = a.def;
    if (!d || !a.gun) return;
    const right = w - this.p(this.margin + 212);
    const base = h - this.p(this.margin + 4);
    const icon = gunIcon(d.id);
    if (d.hold === 'melee') {
      fit(g, icon, right - this.p(110), base - this.p(44), this.p(110), this.p(26));
      pixels(g, d.name.toUpperCase(), right, base - this.p(12), this.b(2), DIM, 1);
      return;
    }
    const clip = String(a.gun.clip);
    const big = this.b(6);
    const small = this.b(3);
    const low = a.gun.clip <= Math.ceil(a.clipSize() * 0.25);
    const spare = String(a.gun.reserve);
    const sw = pixelWidth(spare, small);
    pixels(g, spare, right, base - small * 5, small, a.gun.reserve > 0 ? DIM : RED, 1);
    pixels(g, clip, right - sw - this.p(16), base - big * 5, big, low ? RED : PAPER, 1);
    // One tick per round, the way you would count them in your head.
    const n = a.clipSize();
    const pitch = Math.min(this.p(9), this.p(128) / n);
    for (let i = 0; i < n; i++) {
      g.fillStyle = i < a.gun.clip ? (low ? RED : d.arc ? CYAN : AMBER) : 'rgba(246,236,217,.18)';
      g.fillRect(right - (i + 1) * pitch, base - big * 5 - this.p(18), Math.max(1, pitch * 0.6), this.p(9));
    }
    const top = base - big * 5 - this.p(30);
    pixels(g, d.name.toUpperCase(), right, top - this.b(2) * 5, this.b(2), PAPER, 1);
    fit(g, icon, right - this.p(132), top - this.b(2) * 5 - this.p(52), this.p(132), this.p(44));
  }

  /** Speed, what she is driving and how much of it is left. */
  private dash(): void {
    const { g, w, h, sim } = this;
    const v = sim.player.car;
    if (!v) return;
    const right = w - this.p(this.margin + 212);
    const base = h - this.p(this.margin + 4);
    const big = this.b(7);
    const kmh = Math.round(Math.hypot(v.vx, v.vz) * 3.6);
    pixels(g, 'KM/H', right, base - this.b(2) * 5, this.b(2), DIM, 1);
    pixels(g, String(kmh), right - pixelWidth('KM/H', this.b(2)) - this.p(10), base - big * 5, big, PAPER, 1);
    const f = clamp01(v.hp / v.spec.hp);
    const bw = this.p(150);
    const y = base - big * 5 - this.p(14);
    g.fillStyle = 'rgba(11,14,20,.6)';
    g.fillRect(right - bw - 2, y - 2, bw + 4, this.p(5) + 4);
    g.fillStyle = f < 0.3 ? RED : f < 0.55 ? '#ff9a55' : AMBER;
    g.fillRect(right - bw * f, y, bw * f, this.p(5));
    pixels(g, v.spec.name.toUpperCase(), right, y - this.b(2) * 5 - this.p(7), this.b(2), PAPER, 1);
    const a = sim.player.a;
    if (a.gun && a.def && a.def.hold !== 'melee' && (sim.player.wantAim || a.since < 2)) {
      pixels(g, a.gun.clip + '/' + a.gun.reserve, right, y - this.b(2) * 5 - this.p(26), this.b(2), AMBER, 1);
    }
  }

  /** Money, time and Heat. */
  private purse(): void {
    const { g, w, sim, police, sky } = this;
    const right = w - this.p(this.margin);
    let y = this.p(this.margin);
    const cash = '$' + Math.round(this.money).toLocaleString('en-US');
    pixels(g, cash, right, y, this.b(4), this.money < sim.player.money - 0.5 ? GREEN : this.money > sim.player.money + 0.5 ? RED : PAPER, 1);
    y += this.b(4) * 5 + this.p(9);
    const min = Math.floor(sky.hour * 60) % 1440;
    const hh = String(Math.floor(min / 60)).padStart(2, '0');
    const mm = String(min % 60).padStart(2, '0');
    pixels(g, hh + ':' + mm, right, y, this.b(3), DIM, 1);
    if (this.heatT <= 0) return;
    y += this.b(3) * 5 + this.p(12);
    const u = this.b(3);
    const hidden = police.level > 0 && !police.sees;
    const blink = Math.sin(this.t * 8) > 0;
    g.globalAlpha = Math.min(1, this.heatT);
    for (let i = 0; i < 5; i++) {
      const lit = i < police.level;
      const x = Math.round(right - (5 - i) * u * 7 + u * 2);
      for (let pass = 0; pass < 2; pass++) {
        g.fillStyle = pass === 0 ? 'rgba(6,8,12,.6)' : !lit ? 'rgba(246,236,217,.2)' : hidden ? (blink ? PAPER : 'rgba(246,236,217,.35)') : Math.floor(this.t * 6 + i) % 2 ? '#ff7a2e' : RED;
        const o = pass === 0 ? Math.max(1, Math.round(u * 0.6)) : 0;
        BOLT.forEach((bits, r) => {
          for (let c = 0; c < 5; c++) if (bits & (16 >> c)) g.fillRect(x + c * u + o, Math.round(y) + r * u + o, u, u);
        });
      }
    }
    if (hidden) {
      y += u * 7 + this.p(9);
      const bw = this.p(118);
      g.fillStyle = 'rgba(11,14,20,.65)';
      g.fillRect(right - bw, y, bw, this.p(5));
      g.fillStyle = CYAN;
      g.fillRect(right - bw, y, bw * clamp01(police.evade / police.need), this.p(5));
      pixels(g, 'OUT OF SIGHT', right, y + this.p(11), this.b(2), CYAN, 1);
    }
    g.globalAlpha = 1;
  }

  /** Current objective. Returns where the next thing below it can start. */
  private orders(): number {
    const { g, sim, story } = this;
    const x = this.p(this.margin);
    let y = this.p(this.margin + (this.view.fps > 0 ? 12 : 0));
    const goal = story.goal;
    if (goal.kind === 'none' || !goal.text) return y;
    const fresh = clamp01(1 - this.goalT / 1.2);
    this.font(17);
    const rows = wrap(g, goal.text, this.p(330));
    const label = story.mission ? story.mission.title.toUpperCase() : 'NEXT JOB';
    const lh = this.p(23);
    const inner = Math.max(pixelWidth(label, this.b(2)), ...rows.map((r) => g.measureText(r).width));
    const target = this.destination();
    const away = target && !this.map.pin && goal.kind !== 'lose' ? this.map.distance(sim, goal.x, goal.z) : 0;
    const far = away > 12 ? (away > 950 ? (away / 1000).toFixed(1) + ' KM' : Math.round(away / 5) * 5 + ' M') : '';
    const pw = Math.max(inner, pixelWidth(label, this.b(2)) + this.p(24) + pixelWidth(far, this.b(2))) + this.p(30);
    const ph = this.b(2) * 5 + rows.length * lh + this.p(26);
    this.panel(x, y, pw, ph);
    g.fillStyle = AMBER;
    g.fillRect(x, y + this.p(7), this.p(3) + fresh * this.p(9), ph - this.p(14));
    pixels(g, label, x + this.p(16), y + this.p(11), this.b(2), AMBER);
    if (far) pixels(g, far, x + pw - this.p(14), y + this.p(11), this.b(2), CYAN, 1);
    this.font(17);
    rows.forEach((r, i) => this.body(r, x + this.p(16), y + this.p(12) + this.b(2) * 5 + lh * (i + 0.86), fresh > 0 ? '#ffffff' : PAPER));
    y += ph + this.p(12);
    return y;
  }

  private notes(y: number): void {
    const { g } = this;
    const x = this.p(this.margin);
    for (const t of this.toasts) {
      const f = clamp01(t.t / 0.18);
      g.globalAlpha = Math.min(f, clamp01((4.2 - t.t) / 0.5));
      this.font(15.5);
      const tw = g.measureText(t.text).width + this.p(26);
      const ox = x - (1 - f) * this.p(30);
      this.panel(ox, y, tw, this.p(30), '', 5);
      g.fillStyle = TONE[t.tone];
      g.fillRect(ox, y + this.p(5), this.p(3), this.p(20));
      this.body(t.text, ox + this.p(13), y + this.p(20.5), TONE[t.tone]);
      y += this.p(35);
    }
    g.globalAlpha = 1;
    if (!this.tip) return;
    const { tip } = this;
    g.globalAlpha = Math.min(clamp01(tip.t / 0.3), clamp01((7.5 - tip.t) / 0.6));
    this.font(16);
    const rows = wrap(g, tip.text, this.p(300));
    const ph = this.p(26) + rows.length * this.p(22);
    const top = Math.max(y + this.p(8), this.h * 0.42);
    const pw = Math.max(...rows.map((r) => g.measureText(r).width)) + this.p(32);
    this.panel(x, top, pw, ph, 'rgba(127,227,255,.5)');
    rows.forEach((r, i) => this.body(r, x + this.p(16), top + this.p(29) + i * this.p(22), PAPER));
    g.globalAlpha = 1;
  }

  /** Mission countdown. */
  private clock(): void {
    const { g, w, story } = this;
    if (story.timer < 0) return;
    const s = Math.ceil(story.timer);
    const text = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    const hot = s <= 15;
    const u = this.b(hot && story.timer % 1 > 0.7 ? 6.6 : 6);
    pixels(g, text, w / 2, this.p(this.margin), u, hot ? RED : PAPER, 0.5);
  }

  /** Bar for one tough opponent, or for the car being chased. */
  private target(dt: number): void {
    const { g, w, story } = this;
    const goal = story.goal;
    let name = '';
    let f = 0;
    if (goal.kind === 'fight' && goal.foes.length === 1 && goal.foes[0].a.maxHp >= 250) {
      const a = goal.foes[0].a;
      name = a.name || 'Ansel Roke';
      f = (Math.max(0, a.hp) + a.armor * 0.5) / (a.maxHp + 30);
    } else if (goal.kind === 'chase' && goal.car) {
      name = goal.car.spec.name;
      f = goal.car.hp / goal.car.spec.hp;
    }
    if (!name) {
      this.boss = 0;
      return;
    }
    this.boss = this.boss === 0 ? 0.01 : damp(this.boss, clamp01(f), 6, dt);
    const bw = this.p(380);
    const x = w / 2 - bw / 2;
    const y = this.p(this.margin + (story.timer >= 0 ? 48 : 4));
    pixels(g, name.toUpperCase(), w / 2, y, this.b(3), PAPER, 0.5);
    const by = y + this.b(3) * 5 + this.p(8);
    g.fillStyle = 'rgba(11,14,20,.7)';
    g.fillRect(x - 2, by - 2, bw + 4, this.p(8) + 4);
    g.fillStyle = RED;
    g.fillRect(x, by, bw * this.boss, this.p(8));
    g.fillStyle = 'rgba(11,14,20,.7)';
    for (let i = 1; i < 10; i++) g.fillRect(x + (bw * i) / 10 - 1, by, 2, this.p(8));
  }

  private prompt(): void {
    const { g, w, h, sim, police } = this;
    const y = h * 0.735;
    if (police.cuff > 0.02) {
      const bw = this.p(230);
      pixels(g, 'BREAK AWAY', w / 2, y - this.p(58), this.b(3), Math.sin(this.t * 14) > 0 ? RED : PAPER, 0.5);
      g.fillStyle = 'rgba(11,14,20,.7)';
      g.fillRect(w / 2 - bw / 2 - 2, y - this.p(34), bw + 4, this.p(10));
      g.fillStyle = RED;
      g.fillRect(w / 2 - bw / 2, y - this.p(34) + 2, bw * clamp01(police.cuff), this.p(10) - 4);
    }
    const ride = sim.player.car;
    if (ride && ride.burning > 0 && !ride.dead) {
      const on = Math.sin(this.t * 12) > -0.2;
      pixels(g, 'ON FIRE - GET OUT', w / 2, h * 0.3, this.b(4), on ? RED : PAPER, 0.5);
      this.font(17);
      this.body(this.view.pad ? 'Y to jump clear' : 'F to jump clear', w / 2, h * 0.3 + this.b(4) * 5 + this.p(26), PAPER, 'center');
    }
    const s = sim.player.prompt;
    if (!s || sim.player.locked) return;
    const cut = s.indexOf('|');
    const key = s.slice(0, cut);
    const label = s.slice(cut + 1);
    this.font(17);
    const lw = g.measureText(label).width;
    const cap = this.p(28);
    const pw = lw + cap + this.p(34);
    const x = w / 2 - pw / 2;
    this.panel(x, y - this.p(21), pw, this.p(42));
    this.cap(this.view.pad ? (key === 'E' ? 'X' : 'Y') : key, x + this.p(9), y - cap / 2, cap);
    this.font(17);
    this.body(label, x + cap + this.p(20), y + this.p(6), PAPER);
  }

  /** One key or button. */
  private cap(key: string, x: number, y: number, size: number, hot = true): void {
    const { g } = this;
    const u = this.b(3);
    const kw = Math.max(size, pixelWidth(key, u) + this.p(12));
    chamfer(g, x, y, kw, size, this.p(4));
    g.fillStyle = hot ? AMBER : 'rgba(246,236,217,.75)';
    g.fill();
    pixels(g, key, Math.round(x + kw / 2), Math.round(y + size / 2 - (u * 5) / 2), u, '#14161c', 0.5, 0);
  }

  private where(): void {
    const { g, h } = this;
    const x = this.p(this.margin);
    const base = h - this.p(this.margin);
    if (this.placeT < 4 && this.place) {
      g.globalAlpha = Math.min(clamp01(this.placeT / 0.5), clamp01((4 - this.placeT) / 0.8));
      pixels(g, this.place.toUpperCase(), x, base - this.b(4) * 5, this.b(4), PAPER);
      g.globalAlpha = 1;
    }
    if (this.radioT < 3.4 && this.radio) {
      g.globalAlpha = Math.min(clamp01(this.radioT / 0.3), clamp01((3.4 - this.radioT) / 0.6));
      pixels(g, this.radio.toUpperCase(), x, base - this.b(4) * 5 - this.p(28), this.b(2), CYAN);
      g.globalAlpha = 1;
    }
  }

  private wheel(dt: number): void {
    const { g, w, h, sim, view } = this;
    this.wheelT = damp(this.wheelT, 1, 16, dt);
    const cx = w / 2;
    const cy = h / 2;
    const r1 = this.p(232);
    const r0 = this.p(98);
    g.fillStyle = 'rgba(5,7,11,.45)';
    g.fillRect(0, 0, w, h);
    const n = WEAPON_ORDER.length;
    WEAPON_ORDER.forEach((id, i) => {
      const own = sim.player.guns.get(id);
      const a0 = -Math.PI / 2 + ((i - 0.5) / n) * Math.PI * 2 + 0.018;
      const a1 = -Math.PI / 2 + ((i + 0.5) / n) * Math.PI * 2 - 0.018;
      const on = view.wheel === i && own !== undefined;
      g.beginPath();
      g.arc(cx, cy, r1 + (on ? this.p(8) : 0), a0, a1);
      g.arc(cx, cy, r0, a1, a0, true);
      g.closePath();
      g.fillStyle = on ? 'rgba(255,166,61,.34)' : 'rgba(11,14,20,.78)';
      g.fill();
      if (on || sim.player.held === id) {
        g.strokeStyle = on ? AMBER : 'rgba(246,236,217,.4)';
        g.lineWidth = this.p(2);
        g.stroke();
      }
      const m = (a0 + a1) / 2;
      const x = cx + Math.cos(m) * (r0 + r1) * 0.5;
      const y = cy + Math.sin(m) * (r0 + r1) * 0.5;
      fit(g, gunIcon(id), x - this.p(50), y - this.p(24), this.p(100), this.p(38), own ? 1 : 0.14);
      if (own && own.id !== 'wrench') pixels(g, own.clip + '/' + own.reserve, x, y + this.p(20), this.b(2), own.clip + own.reserve > 0 ? DIM : RED, 0.5);
    });
    const id = WEAPON_ORDER[view.wheel >= 0 && sim.player.guns.has(WEAPON_ORDER[view.wheel]) ? view.wheel : Math.max(0, WEAPON_ORDER.indexOf(sim.player.held ?? 'wrench'))];
    const d = WEAPONS[id];
    const parts = d.name.toUpperCase().split(' ');
    const u = this.b(3);
    parts.forEach((s, i) => pixels(g, s, cx, cy - this.p(34) + i * u * 6.4, u, PAPER, 0.5));
    this.font(13, 500);
    wrap(g, d.blurb, this.p(142)).slice(0, 4).forEach((s, i) => this.body(s, cx, cy + this.p(18) + i * this.p(17), DIM, 'center'));
  }

  // Story text.

  private title(dt: number): void {
    const { g, w, h, story } = this;
    const c = story.card;
    if (!c) {
      this.card = '';
      return;
    }
    if (this.card !== c.title) {
      this.card = c.title;
      this.cardT = 0;
    }
    this.cardT += dt;
    const t = this.cardT;
    // Comes on like a street lamp: a couple of false starts, then steady.
    const strike = t < 0.12 ? 0.8 : t < 0.26 ? 0.08 : t < 0.36 ? 0.7 : t < 0.52 ? 0.2 : 1;
    const max = w * 0.86;
    let u = this.b(9);
    while (u > 2 && pixelWidth(c.title, u) > max) u--;
    const y = h * 0.44 - u * 2.5;
    if (story.credits) {
      this.credits(t, u);
      return;
    }
    g.globalAlpha = strike * 0.2;
    const glow = g.createRadialGradient(w / 2, y + u * 2.5, 0, w / 2, y + u * 2.5, Math.max(this.p(260), pixelWidth(c.title, u) * 0.62));
    glow.addColorStop(0, AMBER);
    glow.addColorStop(1, 'rgba(255,166,61,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, w, h);
    g.globalAlpha = strike;
    pixels(g, c.title, w / 2, y, u, AMBER, 0.5, 0.3);
    g.globalAlpha = clamp01((t - 0.9) / 0.6);
    this.font(19, 500);
    wrap(g, c.sub, w * 0.7).forEach((s, i) => this.body(s, w / 2, h * 0.44 + u * 2.5 + this.p(46 + i * 27), DIM, 'center'));
    g.globalAlpha = 1;
  }

  private credits(t: number, u: number): void {
    const { g, w, h } = this;
    // Scrolls until the last entry reaches the middle, and leaves it there.
    const last = u * 5 + this.p(40 + 74 * (CREDITS.length - 1));
    let y = Math.max(h * 0.62 - t * this.p(46), h * 0.45 - last);
    pixels(g, 'HARBOR DARK', w / 2, y, u, AMBER, 0.5, 0.3);
    y += u * 5 + this.p(40);
    for (const [head, body] of CREDITS) {
      pixels(g, head.toUpperCase(), w / 2, y, this.b(2), CYAN, 0.5);
      this.font(20, 500);
      this.body(body, w / 2, y + this.p(36), PAPER, 'center');
      y += this.p(74);
    }
  }

  private speech(): void {
    const { g, w, h, story } = this;
    const s = story.subtitle;
    if (!s || story.over) return;
    const scene = story.scene;
    this.font(scene ? 21 : 19);
    // Over play the text keeps clear of the ammunition counter.
    const rows = wrap(g, s.text, scene ? Math.min(w * 0.8, this.p(760)) : this.p(490));
    const lh = this.p(scene ? 26 : 24);
    const width = Math.max(...rows.map((r) => g.measureText(r).width));
    const tall = rows.length * lh + this.b(2) * 5 + this.p(8);
    const bottom = scene ? h - this.p(14) - Math.max(0, (h * 0.125 - this.p(28) - tall) / 2) : h * 0.905;
    const top = bottom - tall;
    const name = (s.name || 'Message').toUpperCase() + (s.phone ? ' - ON THE LINE' : '');
    if (!scene) this.panel(w / 2 - Math.max(width, pixelWidth(name, this.b(2))) / 2 - this.p(18), top - this.p(12), Math.max(width, pixelWidth(name, this.b(2))) + this.p(36), tall + this.p(20));
    pixels(g, name, w / 2, top, this.b(2), s.color, 0.5);
    let left = Math.floor(s.t * 42);
    this.font(scene ? 21 : 19);
    rows.forEach((r, i) => {
      if (left <= 0) return;
      const x = w / 2 - g.measureText(r).width / 2;
      this.body(r.slice(0, left), x, top + this.b(2) * 5 + this.p(4) + lh * (i + 0.86), PAPER);
      left -= r.length + 1;
    });
    if (story.scene && s.t > 1.2 && !this.view.quiet && this.sim.stats.walked < 60) {
      this.font(13, 500);
      this.body(this.view.pad ? 'A  hurry along' : 'Space  hurry along', w - this.p(this.margin), h - this.p(12), 'rgba(246,236,217,.4)', 'right');
    }
  }

  private headline(): void {
    const { g, w, h, banner, story } = this;
    if (!banner || story.scene || story.fade > 0.6) return;
    const t = banner.t;
    const a = Math.min(clamp01(t / 0.35), clamp01((4.4 - t) / 0.7));
    if (a <= 0) return;
    const color = TONE[banner.tone];
    let u = this.b(7);
    while (u > 2 && pixelWidth(banner.title, u) > w * 0.8) u--;
    const y = h * 0.25;
    const half = (pixelWidth(banner.title, u) / 2 + this.p(40)) * Math.min(1, t / 0.5);
    g.globalAlpha = a * 0.62;
    const band = g.createLinearGradient(w / 2 - half * 1.5, 0, w / 2 + half * 1.5, 0);
    band.addColorStop(0, 'rgba(8,10,15,0)');
    band.addColorStop(0.25, 'rgba(8,10,15,.85)');
    band.addColorStop(0.75, 'rgba(8,10,15,.85)');
    band.addColorStop(1, 'rgba(8,10,15,0)');
    g.fillStyle = band;
    g.fillRect(w / 2 - half * 1.5, y - this.p(26), half * 3, u * 5 + this.p(72));
    g.globalAlpha = a;
    g.fillStyle = color;
    g.fillRect(w / 2 - half, y - this.p(14), half * 2, this.p(2));
    g.fillRect(w / 2 - half, y + u * 5 + this.p(12), half * 2, this.p(2));
    pixels(g, banner.title, w / 2, y, u, color, 0.5);
    this.font(17);
    this.body(banner.sub, w / 2, y + u * 5 + this.p(35), PAPER, 'center');
    g.globalAlpha = 1;
  }

  /** Card positions for the current choice, shared with the pointer. */
  cards(): { x: number; y: number; w: number; h: number }[] {
    const n = this.story.choice?.options.length ?? 0;
    const cw = Math.min(this.p(430), (this.w * 0.92) / Math.max(1, n));
    const gap = this.p(22);
    const left = this.w / 2 - (cw * n + gap * (n - 1)) / 2;
    return Array.from({ length: n }, (_, i) => ({ x: left + i * (cw + gap), y: this.h * 0.62, w: cw, h: this.p(122) }));
  }

  private choose(): void {
    const { g, w, h, story, view } = this;
    const c = story.choice;
    if (!c) return;
    const v = g.createLinearGradient(0, h * 0.4, 0, h);
    v.addColorStop(0, 'rgba(4,6,10,0)');
    v.addColorStop(0.35, 'rgba(4,6,10,.72)');
    v.addColorStop(1, 'rgba(4,6,10,.95)');
    g.fillStyle = v;
    g.fillRect(0, h * 0.4, w, h * 0.6);
    pixels(g, c.title.toUpperCase(), w / 2, h * 0.555, this.b(3), AMBER, 0.5);
    this.cards().forEach((r, i) => {
      const on = view.pick === i;
      const o = c.options[i];
      chamfer(g, r.x, r.y, r.w, r.h, this.p(10));
      g.fillStyle = on ? 'rgba(66,42,16,.94)' : 'rgba(13,17,24,.92)';
      g.fill();
      g.strokeStyle = on ? AMBER : 'rgba(246,236,217,.25)';
      g.lineWidth = this.p(on ? 2.5 : 1.2);
      g.stroke();
      this.cap(String(i + 1), r.x + this.p(14), r.y + this.p(14), this.p(27), on);
      this.font(20, 700);
      wrap(g, o.label, r.w - this.p(70)).slice(0, 2).forEach((s, q) => this.body(s, r.x + this.p(54), r.y + this.p(35 + q * 23), on ? '#ffffff' : PAPER));
      this.font(15, 500);
      wrap(g, o.note, r.w - this.p(70)).slice(0, 3).forEach((s, q) => this.body(s, r.x + this.p(54), r.y + this.p(66 + q * 20), DIM));
    });
    this.font(14, 500);
    this.body(view.pad ? 'Left stick to choose, A to decide' : 'Move the mouse to choose, click to decide', w / 2, h * 0.62 + this.p(158), 'rgba(246,236,217,.5)', 'center');
  }

  private ended(): void {
    const { g, w, h, story, view } = this;
    const o = story.over;
    if (!o) return;
    const f = clamp01(o.t / 0.9);
    g.fillStyle = 'rgba(4,5,9,' + 0.8 * f + ')';
    g.fillRect(0, 0, w, h);
    const color = o.kind === 'arrest' ? '#7ea6ff' : o.kind === 'dead' ? RED : AMBER;
    // The letters gutter out instead of appearing all at once.
    const strike = o.t < 0.2 ? 0 : o.t < 0.3 ? 0.9 : o.t < 0.45 ? 0.15 : o.t < 0.55 ? 0.8 : o.t < 0.7 ? 0.3 : 1;
    let u = this.b(11);
    while (u > 2 && pixelWidth(o.title, u) > w * 0.86) u--;
    g.globalAlpha = strike;
    pixels(g, o.title, w / 2, h * 0.4 - u * 2.5, u, color, 0.5);
    g.globalAlpha = clamp01((o.t - 0.8) / 0.5);
    this.font(19, 500);
    this.body(o.text, w / 2, h * 0.4 + u * 2.5 + this.p(44), PAPER, 'center');
    if (o.t > 1.3) {
      g.globalAlpha = 0.65 + 0.35 * Math.sin(this.t * 4);
      this.font(17);
      const s = (view.pad ? 'Press A' : 'Press Enter or click') + (story.mission ? ' to try again from the last checkpoint' : ' to carry on');
      this.body(s, w / 2, h * 0.4 + u * 2.5 + this.p(94), AMBER, 'center');
    }
    g.globalAlpha = 1;
  }

  // Full map.

  /** Where the map sits on screen: left, top and pixels per metre. Only the part with land on it is shown. */
  frame(): { x: number; y: number; s: number } {
    const s = Math.min((this.h - this.p(50)) / VIEW.h, (this.w - this.p(330)) / VIEW.w);
    return { x: this.w / 2 - (VIEW.w * s) / 2 + this.p(120), y: this.h / 2 - (VIEW.h * s) / 2, s };
  }

  private atlas(): void {
    const { g, w, h, sim, story } = this;
    const { x, y, s } = this.frame();
    g.fillStyle = 'rgba(6,9,14,.93)';
    g.fillRect(0, 0, w, h);
    g.drawImage(this.map.sheet, VIEW.x, VIEW.z, VIEW.w, VIEW.h, x, y, VIEW.w * s, VIEW.h * s);
    g.strokeStyle = 'rgba(246,236,217,.25)';
    g.lineWidth = this.p(1.5);
    g.strokeRect(x, y, VIEW.w * s, VIEW.h * s);
    g.save();
    g.translate(x - VIEW.x * s, y - VIEW.z * s);
    g.scale(s, s);
    if (this.map.route.length > 1) {
      g.lineJoin = 'round';
      this.map.trace(g);
      g.strokeStyle = 'rgba(8,10,16,.8)';
      g.lineWidth = 7 / s;
      g.stroke();
      g.strokeStyle = this.map.pin ? CYAN : AMBER;
      g.lineWidth = 4 / s;
      g.stroke();
    }
    g.restore();
    const at = (mx: number, mz: number): [number, number] => [x + (mx - VIEW.x) * s, y + (mz - VIEW.z) * s];
    for (const [name, mx, mz] of LABELS) {
      const [lx, ly] = at(mx, mz);
      pixels(g, name.toUpperCase(), lx, ly, this.b(2), 'rgba(246,236,217,.85)', 0.5, 0.8);
    }
    const box = (bx: number, by: number, letter: string, color: string): void => {
      const q = this.p(9);
      g.fillStyle = 'rgba(8,11,17,.95)';
      g.fillRect(bx - q, by - q, q * 2, q * 2);
      g.strokeStyle = color;
      g.lineWidth = this.p(1.4);
      g.strokeRect(bx - q, by - q, q * 2, q * 2);
      pixels(g, letter, Math.round(bx), Math.round(by - this.b(2) * 2.5), this.b(2), color, 0.5, 0);
    };
    for (const m of this.marks) box(...at(m.x, m.z), m.letter, m.color);
    const diamond = (mx: number, mz: number, c: string): void => {
      const [px, py] = at(mx, mz);
      const q = this.p(9 + Math.sin(this.t * 4) * 1.4);
      g.fillStyle = 'rgba(8,10,16,.9)';
      g.fillRect(px - 1, py - 1, 2, 2);
      g.beginPath();
      for (let i = 0; i < 4; i++) g.lineTo(px + Math.sin((i * Math.PI) / 2) * q, py - Math.cos((i * Math.PI) / 2) * q);
      g.closePath();
      g.fillStyle = c;
      g.fill();
      g.strokeStyle = 'rgba(8,10,16,.9)';
      g.lineWidth = this.p(2);
      g.stroke();
    };
    const goal = story.goal;
    if (goal.kind !== 'none' && goal.kind !== 'lose' && (goal.x || goal.z)) diamond(goal.x, goal.z, goal.kind === 'fight' || goal.kind === 'chase' ? RED : AMBER);
    if (this.map.pin) diamond(this.map.pin.x, this.map.pin.z, CYAN);
    const p = sim.player;
    const [px, py] = at(p.a.x, p.a.z);
    g.save();
    g.translate(px, py);
    // North is up here, and yaw 0 faces south.
    g.rotate(Math.PI - (p.car ? p.car.yaw : p.a.yaw));
    for (const [q, c] of [[13, 'rgba(8,10,16,.95)'], [9.5, '#ffffff']] as [number, string][]) {
      const z = this.p(q);
      g.fillStyle = c;
      g.beginPath();
      g.moveTo(0, -z * 1.15);
      g.lineTo(z * 0.82, z * 0.85);
      g.lineTo(0, z * 0.4);
      g.lineTo(-z * 0.82, z * 0.85);
      g.fill();
    }
    g.restore();

    const lx = Math.max(this.p(this.margin), x - this.p(244));
    let ly = this.p(60);
    pixels(g, 'PORT', lx, ly, this.b(5), AMBER);
    pixels(g, 'CALDER', lx, ly + this.b(5) * 6.4, this.b(5), AMBER);
    ly += this.b(5) * 13 + this.p(26);
    this.font(15, 500);
    const text = goal.text ? (story.mission ? story.mission.title + ': ' : 'Next: ') + goal.text : 'Nothing pressing. Drive somewhere.';
    for (const r of wrap(g, text, this.p(214))) {
      this.body(r, lx, ly, PAPER);
      ly += this.p(20);
    }
    ly += this.p(20);
    for (const m of this.marks.filter((q, i, all) => all.findIndex((o) => o.name === q.name) === i)) {
      box(lx + this.p(9), ly, m.letter, m.color);
      this.font(15, 500);
      this.body(m.name, lx + this.p(28), ly + this.p(5), PAPER);
      ly += this.p(27);
    }
    ly += this.p(14);
    this.font(14, 500);
    for (const r of this.view.pad ? ['View or B closes the map'] : ['Click the map to set a route', 'Click again to clear it', 'M or Esc to close']) {
      this.body(r, lx, ly, DIM);
      ly += this.p(20);
    }
  }

  /** Sets or clears the player's own marker from a click on the full map, in screen pixels. */
  pinAt(sx: number, sy: number): void {
    const { x, y, s } = this.frame();
    const mx = (sx - x) / s + VIEW.x;
    const mz = (sy - y) / s + VIEW.z;
    if (mx < VIEW.x || mz < VIEW.z || mx > VIEW.x + VIEW.w || mz > VIEW.z + VIEW.h) return;
    const { map } = this;
    map.pin = map.pin && dist2(map.pin.x, map.pin.z, mx, mz) < 26 ? null : { x: mx, z: mz };
  }
}

/** The part of the world the full map shows. */
const VIEW = { x: 24, z: 20, w: 912, h: 806 };

/** District names on the full map. */
const LABELS: [string, number, number][] = [
  ['Kiln Hill', 142, 140], ['Meridian', 424, 318], ['Lantern Market', 566, 228], ['Tallow Row', 236, 548], ['The Slips', 566, 640], ['Saltgate', 142, 700],
  ['Breaker Island', 850, 214],
];

const CREDITS: [string, string][] = [
  ['The lineworker', 'Mara Quill'], ['The brother', 'Teo Marsh'], ['The voice on the air', 'June Abara'], ['The Tollmen', 'Odette Crane'],
  ['The broker', 'Pell Vance'], ['The law', 'Insp. Sallow'], ['The hired gun', 'Ansel Roke'], ['The chairman', 'Victor Halden'], ['The father', 'Abel Orr'],
  ['Every building, car, gun and face', 'Made one voxel at a time'], ['Every sound and song', 'Synthesised as you listened'],
  ['For the nine', 'Keep the lights on'],
];
