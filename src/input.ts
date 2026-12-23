import { WEAPON_ORDER } from './game/guns';
import { NO_INPUT, type Input, type Sim } from './game/sim';
import type { Story } from './game/story';
import type { Hud } from './ui/hud';

const BLOCK = new Set(['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Slash', 'Quote', 'F1', 'F3']);
const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, VIEW: 8, MENU: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

export interface ControlPrefs {
  sens: number;
  invert: boolean;
}

/** Turns the keyboard, mouse and gamepad into one Input for the game. */
export class Controls {
  /** The mouse is captured, or the browser refuses to capture it and plain movement has to do. */
  locked = false;
  free = false;
  /** Only true while the game itself should react. */
  active = false;
  onPause: () => void = () => undefined;
  onMap: () => void = () => undefined;
  onRadio: () => void = () => undefined;
  /** Menu movement from a gamepad: up, down, left, right, ok, back. */
  onMenu: (move: 'up' | 'down' | 'left' | 'right' | 'ok' | 'back') => void = () => undefined;
  private readonly held = new Set<string>();
  private readonly hit = new Set<string>();
  private readonly mouse = [false, false, false];
  private readonly clicked = [false, false, false];
  private dx = 0;
  private dy = 0;
  private roll = 0;
  private was: boolean[] = [];
  private stick = 0;
  private wx = 0;
  private wy = 0;
  private pickX = 0;
  private since = 0;
  private repeat = 0;
  private running = false;

  constructor(private readonly view: HTMLElement, private readonly sim: Sim, private readonly story: Story, private readonly hud: Hud, private readonly prefs: ControlPrefs) {
    window.addEventListener('keydown', (e) => this.key(e));
    window.addEventListener('keyup', (e) => this.held.delete(e.code));
    window.addEventListener('blur', () => {
      this.release();
      if (this.active) this.onPause();
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.active || (!this.locked && !this.free)) return;
      // Some browsers send one wild jump when the pointer is captured.
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.dx += e.movementX;
      this.dy += e.movementY;
      if (e.movementX || e.movementY) this.hud.view.pad = false;
    });
    view.addEventListener('mousedown', (e) => {
      if (!this.active) return;
      e.preventDefault();
      if (this.hud.view.map) {
        const r = view.getBoundingClientRect();
        if (e.button === 0) this.hud.pinAt(((e.clientX - r.left) / r.width) * this.hud.canvas.width, ((e.clientY - r.top) / r.height) * this.hud.canvas.height);
        return;
      }
      if (!this.locked) {
        // Browsers refuse to capture the pointer for a moment after Escape, so every click asks again.
        const usable = this.free;
        this.capture();
        if (!usable) return;
      }
      if (e.button < 3) this.mouse[e.button] = this.clicked[e.button] = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button < 3) this.mouse[e.button] = false;
    });
    view.addEventListener('contextmenu', (e) => e.preventDefault());
    view.addEventListener('wheel', (e) => {
      if (!this.active) return;
      e.preventDefault();
      this.roll += Math.sign(e.deltaY);
    }, { passive: false });
    document.addEventListener('pointerlockchange', () => {
      const on = document.pointerLockElement === view;
      const lost = this.locked && !on;
      this.locked = on;
      if (on) this.free = false;
      if (lost && this.active && !this.hud.view.map) this.onPause();
    });
    document.addEventListener('pointerlockerror', () => {
      this.free = true;
    });
  }

  /** Asks the browser to hide the pointer and report raw movement. */
  capture(): void {
    if (this.locked) return;
    if (typeof this.view.requestPointerLock !== 'function') {
      this.free = true;
      return;
    }
    try {
      const p = this.view.requestPointerLock() as unknown as Promise<void> | undefined;
      p?.catch?.(() => {
        this.free = true;
      });
    } catch {
      this.free = true;
    }
  }

  letGo(): void {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  release(): void {
    this.held.clear();
    this.hit.clear();
    this.mouse.fill(false);
    this.clicked.fill(false);
    this.dx = this.dy = this.roll = 0;
    this.running = false;
    this.hud.view.wheel = -2;
  }

  private key(e: KeyboardEvent): void {
    if (!this.active) return;
    if (BLOCK.has(e.code)) e.preventDefault();
    if (e.ctrlKey && e.code !== 'ControlLeft') return;
    if (e.repeat) return;
    this.hud.view.pad = false;
    if (e.code === 'Escape' || e.code === 'KeyP') {
      // Marks the press as used, or the menu it opens would take it as a request to close.
      e.preventDefault();
      if (this.hud.view.map) this.onMap();
      else this.onPause();
      return;
    }
    if (e.code === 'KeyM') {
      this.onMap();
      return;
    }
    if (e.code === 'KeyT') this.onRadio();
    this.held.add(e.code);
    this.hit.add(e.code);
  }

  private down(...codes: string[]): boolean {
    return codes.some((c) => this.held.has(c));
  }

  private pressed(...codes: string[]): boolean {
    return codes.some((c) => this.hit.has(c));
  }

  /** Menus driven from a gamepad. */
  menu(dt: number): void {
    const g = pad();
    this.repeat = Math.max(0, this.repeat - dt);
    if (!g) return;
    const on = g.buttons.map((b) => b.pressed);
    const tap = (i: number): boolean => on[i] && !this.was[i];
    const y = g.axes[1] ?? 0;
    const x = g.axes[0] ?? 0;
    if (tap(PAD.A)) this.onMenu('ok');
    if (tap(PAD.B) || tap(PAD.MENU)) this.onMenu('back');
    if (this.repeat <= 0) {
      const move = on[PAD.UP] || y < -0.5 ? 'up' : on[PAD.DOWN] || y > 0.5 ? 'down' : on[PAD.LEFT] || x < -0.6 ? 'left' : on[PAD.RIGHT] || x > 0.6 ? 'right' : null;
      if (move) {
        this.hud.view.pad = true;
        this.repeat = 0.2;
        this.onMenu(move);
      }
    }
    this.was = on;
  }

  /** Reads everything pressed since the last frame. */
  read(dt: number): Input {
    const { hud, story, sim } = this;
    const { view } = hud;
    const out: Input = { ...NO_INPUT };
    const k = 0.0021 * this.prefs.sens;
    const flip = this.prefs.invert ? -1 : 1;
    const g = pad();
    const b = (i: number): boolean => g !== null && g.buttons[i]?.pressed === true;
    const v = (i: number): number => g?.buttons[i]?.value ?? 0;
    const tap = (i: number): boolean => b(i) && !this.was[i];
    const dead = (n: number): number => (Math.abs(n) < 0.16 ? 0 : (n - Math.sign(n) * 0.16) / 0.84);
    const lx = dead(g?.axes[0] ?? 0);
    const ly = dead(g?.axes[1] ?? 0);
    const rx = dead(g?.axes[2] ?? 0);
    const ry = dead(g?.axes[3] ?? 0);
    if (g && (g.buttons.some((q) => q.pressed) || Math.abs(lx) + Math.abs(ly) + Math.abs(rx) + Math.abs(ry) > 0.3)) view.pad = true;
    const go = this.pressed('Space', 'Enter', 'NumpadEnter') || this.clicked[0] || tap(PAD.A);

    if (tap(PAD.MENU)) this.onPause();
    if (tap(PAD.VIEW) || (view.map && tap(PAD.B))) this.onMap();
    if (tap(PAD.RIGHT)) this.onRadio();

    this.since += dt;
    if (story.over) {
      if (go && story.over.t > 1.3) story.retry();
    } else if (story.choice) {
      this.answer(go, lx);
    } else {
      this.since = 0;
      this.pickX = 0;
      if (story.scene) {
        if (go) story.skip = true;
      } else if (!view.map) this.play(out, dt, { k, flip, lx, ly, rx, ry, b, v, tap });
    }

    this.dx = this.dy = this.roll = 0;
    this.hit.clear();
    this.clicked.fill(false);
    this.was = g ? g.buttons.map((q) => q.pressed) : [];
    if (sim.player.locked) view.wheel = -2;
    return out;
  }

  private answer(go: boolean, lx: number): void {
    const { story, hud } = this;
    const c = story.choice;
    if (!c) return;
    this.pickX += this.dx;
    const n = c.options.length;
    if (this.pressed('KeyA', 'ArrowLeft') || this.pickX < -50 || (lx < -0.5 && this.stick >= -0.5)) {
      hud.view.pick = Math.max(0, hud.view.pick - 1);
      this.pickX = 0;
    }
    if (this.pressed('KeyD', 'ArrowRight') || this.pickX > 50 || (lx > 0.5 && this.stick <= 0.5)) {
      hud.view.pick = Math.min(n - 1, hud.view.pick + 1);
      this.pickX = 0;
    }
    this.stick = lx;
    // A moment to read before a stray click can decide anything.
    if (this.since < 0.7) return;
    for (let i = 0; i < n; i++) if (this.pressed('Digit' + (i + 1), 'Numpad' + (i + 1))) {
      hud.view.pick = i;
      c.picked = i;
    }
    if (go) c.picked = hud.view.pick;
    if (c.picked >= 0) this.sim.sound.flat('ui', 0.7);
  }

  private play(out: Input, dt: number, p: {
    k: number; flip: number; lx: number; ly: number; rx: number; ry: number;
    b: (i: number) => boolean; v: (i: number) => number; tap: (i: number) => boolean;
  }): void {
    const { sim, hud } = this;
    const { view } = hud;
    const driving = sim.player.car !== null;
    const { b, v, tap } = p;

    // Weapon wheel: hold to open, point, let go to choose.
    const wheel = !driving && !sim.player.a.dead && (this.down('Tab') || b(PAD.LB));
    if (wheel) {
      if (view.wheel === -2) {
        view.wheel = -1;
        this.wx = this.wy = 0;
        sim.sound.flat('ui', 0.4);
      }
      this.wx = this.wx * 0.98 + this.dx + p.rx * 40;
      this.wy = this.wy * 0.98 + this.dy + p.ry * 40;
      const l = Math.hypot(this.wx, this.wy);
      if (l > 130) {
        this.wx *= 130 / l;
        this.wy *= 130 / l;
      }
      if (l > 26) {
        const n = WEAPON_ORDER.length;
        const i = ((Math.round((Math.atan2(this.wx, -this.wy) / (Math.PI * 2)) * n) % n) + n) % n;
        if (i !== view.wheel) sim.sound.flat('tick', 0.3);
        view.wheel = i;
      }
    } else if (view.wheel > -2) {
      if (view.wheel >= 0) out.slot = view.wheel + 1;
      view.wheel = -2;
    }

    out.mx = (this.down('KeyD', 'ArrowRight') ? 1 : 0) - (this.down('KeyA', 'ArrowLeft') ? 1 : 0) + p.lx;
    out.mz = (this.down('KeyW', 'ArrowUp') ? 1 : 0) - (this.down('KeyS', 'ArrowDown') ? 1 : 0) - (driving ? 0 : p.ly);
    if (driving) out.mz += v(PAD.RT) - v(PAD.LT);
    out.mx = Math.max(-1, Math.min(1, out.mx));
    out.mz = Math.max(-1, Math.min(1, out.mz));
    if (!wheel) {
      const curve = (n: number): number => Math.sign(n) * n * n;
      // The stick slows down over a target so it is possible to stay on it.
      const sticky = sim.player.target.foe ? 0.5 : 1;
      out.lookX = this.dx * p.k + curve(p.rx) * dt * 3.4 * this.prefs.sens * sticky;
      out.lookY = (-this.dy * p.k - curve(p.ry) * dt * 2.3 * this.prefs.sens * sticky) * p.flip;
    }
    const gunPad = driving ? b(PAD.RB) : v(PAD.RT) > 0.35;
    const gunWas = driving ? this.was[PAD.RB] === true : this.was[PAD.RT] === true;
    out.fire = !wheel && (this.mouse[0] || gunPad);
    out.firePress = !wheel && (this.clicked[0] || (gunPad && !gunWas));
    out.aim = this.mouse[2] || (driving ? b(PAD.LB) : v(PAD.LT) > 0.35);
    if (tap(PAD.L3) && !driving) this.running = !this.running;
    if (Math.hypot(out.mx, out.mz) < 0.3) this.running = false;
    out.sprint = this.down('ShiftLeft', 'ShiftRight') || this.running;
    out.jump = this.pressed('Space') || tap(PAD.A);
    out.jumpHeld = this.down('Space') || b(PAD.A);
    out.crouch = this.pressed('KeyC') || (!driving && tap(PAD.B));
    const near = sim.player.prompt.startsWith('E');
    out.reload = this.pressed('KeyR') || (tap(PAD.X) && !near);
    out.use = this.pressed('KeyE') || (tap(PAD.X) && near);
    out.enter = this.pressed('KeyF', 'Enter') || tap(PAD.Y);
    out.view = this.pressed('KeyV') || tap(PAD.UP);
    out.shoulder = this.pressed('KeyQ') || (!driving && tap(PAD.R3));
    out.horn = this.pressed('KeyH') || (driving && tap(PAD.L3));
    out.lights = this.pressed('KeyL') || tap(PAD.LEFT);
    for (let i = 1; i <= 9; i++) if (this.pressed('Digit' + i)) out.slot = i;
    if (this.roll !== 0) out.wheel = Math.sign(this.roll);
    else if ((!driving && tap(PAD.RB)) || tap(PAD.DOWN)) out.wheel = 1;
  }
}

function pad(): Gamepad | null {
  if (typeof navigator.getGamepads !== 'function') return null;
  try {
    for (const g of navigator.getGamepads()) if (g && g.connected && g.mapping === 'standard') return g;
  } catch {
    // Some embedded pages are not allowed to read gamepads.
  }
  return null;
}
