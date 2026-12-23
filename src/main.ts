import './style.css';
import { Audio, STATIONS } from './audio';
import { clamp01 } from './core/math';
import type { CarId } from './game/cars';
import { Crowd } from './game/crowd';
import { Extras } from './game/extras';
import { MISSIONS, park } from './game/missions';
import { Police } from './game/police';
import { NO_INPUT, Sim } from './game/sim';
import { Story } from './game/story';
import { Traffic } from './game/traffic';
import { Gfx, QUALITY } from './gfx/gfx';
import { Controls } from './input';
import { clearSave, loadPrefs, loadSave, storePrefs, storeSave, type Save } from './save';
import { Stage } from './stage';
import { Hud } from './ui/hud';
import { Menus, sign } from './ui/menus';
import { Sky } from './world/sky';
import { World } from './world/world';

const find = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

/** Loads the city, then runs the game: input, simulation, picture, sound and saving. */
class App {
  readonly prefs = loadPrefs();
  readonly audio = new Audio();
  readonly sky = new Sky();
  gfx!: Gfx;
  world!: World;
  sim!: Sim;
  traffic!: Traffic;
  crowd!: Crowd;
  police!: Police;
  story!: Story;
  extras!: Extras;
  stage!: Stage;
  hud!: Hud;
  menus!: Menus;
  controls!: Controls;
  /** What the frame loop should be doing. */
  mode: 'title' | 'play' | 'pause' = 'title';
  /** Stops the frame loop so that something else can call tick itself. */
  hold = false;
  private last = 0;
  private fps = 60;
  private slow = 0;
  private quick = 0;
  private ceiling = 1;
  private saveIn = 20;
  private later: { t: number; fn: () => void }[] = [];
  private tour = 0;

  async load(): Promise<void> {
    const box = find('load');
    find('mark').append(sign('HARBOR DARK', 8, '#ffa63d'));
    const bar = box.querySelector('i') as HTMLElement;
    const line = box.querySelector('p') as HTMLElement;
    const rest = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
    await rest();
    try {
      this.gfx = new Gfx(find<HTMLCanvasElement>('view'));
    } catch {
      line.textContent = 'This browser could not start WebGL 2, which the game needs. Try a current Chrome, Edge, Firefox or Safari with hardware acceleration on.';
      return;
    }
    this.world = new World();
    let n = 0;
    for (const step of this.world.build(this.gfx)) {
      line.textContent = step;
      bar.style.width = Math.min(96, ++n * 9) + '%';
      await rest();
    }
    this.wire();
    bar.style.width = '100%';
    await rest();
    this.toTitle();
    this.last = performance.now();
    requestAnimationFrame((t) => this.frame(t));
    box.classList.add('done');
    setTimeout(() => (box.hidden = true), 800);
    document.title = 'Harbor Dark';
  }

  private wire(): void {
    const { world, sky, prefs, audio } = this;
    const sim = (this.sim = new Sim(world));
    this.traffic = new Traffic(sim);
    this.crowd = new Crowd(sim, this.traffic.lights);
    this.police = new Police(sim);
    this.story = new Story(sim, MISSIONS, sky, this.police, this.traffic, this.crowd);
    sim.night = () => sky.night;
    sim.sound = audio;
    sim.systems.push(this.traffic, this.crowd, this.police, this.story);
    sky.onThunder = (t) => this.later.push({ t, fn: () => audio.flat('thunder', 0.9) });
    this.stage = new Stage(this.gfx, world, sim, this.traffic, this.police, this.story, sky);
    this.hud = new Hud(find<HTMLCanvasElement>('hud'), sim, this.story, this.police, sky);
    this.extras = new Extras(sim, this.story, this.police, sky);
    this.extras.onFound = () => this.save();
    this.hud.marks = this.extras.marks();
    this.controls = new Controls(find('game'), sim, this.story, this.hud, prefs);
    this.controls.onPause = () => this.pause();
    this.controls.onMap = () => this.toggleMap();
    this.controls.onRadio = () => this.tune();
    this.controls.onMenu = (m) => (m === 'ok' ? this.menus.press() : m === 'back' ? this.menus.back() : this.menus.move(m));
    this.menus = new Menus(find('menu'), {
      sim, story: this.story, prefs,
      saved: () => {
        const s = loadSave(MISSIONS.length);
        return s ? (s.mission >= 0 ? MISSIONS[s.mission].title : MISSIONS[s.next]?.title ?? 'Port Calder, after') : null;
      },
      play: () => this.start(loadSave(MISSIONS.length)),
      fresh: () => {
        clearSave();
        this.start(null);
      },
      resume: () => this.resume(),
      map: () => {
        this.resume();
        this.toggleMap();
      },
      leaveMission: () => {
        this.story.quit();
        this.hud.clear();
        this.resume();
        this.save();
      },
      toTitle: () => {
        if (this.story.mission === null) this.save();
        this.toTitle();
      },
      changed: () => this.apply(),
      bought: () => {
        if (this.story.mission === null) this.save();
      },
      repaint: (row) => this.repaint(row),
      deliver: (id) => this.deliver(id),
      rest: () => this.rest(),
    });
    sim.emit = (e) => {
      this.hud.event(e);
      if (e.type === 'mark') audio.flat(e.kind === 'kill' ? 'markKill' : e.kind === 'head' ? 'markHead' : 'mark', 0.6);
      else if (e.type === 'open') this.open(e.menu);
    };
    this.story.onMission = () => this.save();
    this.story.onStage = () => this.save();
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause();
    });
    this.apply();
    this.resize();
  }

  private resize(): void {
    this.gfx.resize();
    const ratio = Math.min(window.devicePixelRatio || 1, 2, 2560 / Math.max(1, window.innerWidth));
    this.hud.resize(window.innerWidth * ratio, window.innerHeight * ratio);
    if (this.mode === 'pause') this.draw(0);
  }

  /** Pushes the settings into everything they affect. */
  apply(): void {
    const { prefs, gfx, sim, audio } = this;
    const q = QUALITY[prefs.quality === 'auto' ? 'medium' : prefs.quality];
    if (gfx.quality !== q || gfx.stats.calls === 0) {
      gfx.scale = this.ceiling = 1;
      gfx.setQuality(q);
    }
    sim.fx.density = this.traffic.load = this.crowd.load = q.density;
    sim.settings.difficulty = prefs.difficulty;
    sim.settings.shake = prefs.shake;
    sim.cam.baseFov = prefs.fov;
    audio.volume.master = prefs.master;
    audio.volume.music = prefs.music;
    audio.station = prefs.station;
    this.hud.view.radio = STATIONS[prefs.station].name;
    storePrefs(prefs);
  }

  // Starting and stopping.

  private wipe(): void {
    const { sim, story, police, traffic, crowd, hud } = this;
    story.quit();
    sim.cam.shot = null;
    const p = sim.player;
    p.leave(true);
    p.a.riding = false;
    p.guns.clear();
    p.held = p.lastHeld = null;
    p.a.gun = null;
    p.a.armor = 0;
    p.money = 40;
    p.firstPerson = false;
    police.dismiss();
    traffic.clear();
    crowd.clear();
    for (const v of [...sim.cars]) sim.removeCar(v);
    for (const a of [...sim.actors]) if (a !== p.a) sim.removeActor(a);
    sim.pickups = [];
    sim.combat.shells.length = 0;
    Object.assign(sim.stats, { kills: 0, driven: 0, walked: 0, deaths: 0, arrests: 0, wrecks: 0 });
    story.next = 0;
    story.forgave = null;
    story.ending = null;
    story.fade = 1;
    story.fadeTo = 0;
    this.extras.found.clear();
    hud.clear();
    hud.seen.clear();
    hud.map.pin = null;
    hud.view.map = false;
  }

  start(s: Save | null): void {
    const { sim, story, hud, extras } = this;
    this.audio.start();
    this.wipe();
    this.sky.frozen = false;
    const p = sim.player;
    if (s) {
      story.next = s.next;
      story.forgave = s.forgave;
      story.ending = s.ending;
      p.money = s.money;
      p.a.armor = s.armor;
      for (const g of s.guns) p.guns.set(g.id, { ...g, up: [...g.up] });
      for (const i of s.fuses) extras.found.add(i);
      for (const t of s.seen) hud.seen.add(t);
      for (const k of Object.keys(sim.stats) as (keyof typeof sim.stats)[]) sim.stats[k] = s.stats[k] ?? 0;
      p.hold(s.held);
    }
    extras.scatter();
    this.mode = 'play';
    if (s && s.mission < 0) {
      this.sky.hour = s.hour;
      const home = story.place('garage');
      const at = sim.nav.free(home.x + 9, home.z + 6, 10) ?? home;
      p.revive();
      p.place(at.x, at.z, 0);
      sim.fresh = 0;
      story.free();
    } else story.begin(s ? s.mission : 0, s ? s.stage : 0);
    this.menus.hide();
    this.hud.view.quiet = false;
    this.controls.release();
    this.controls.active = true;
    this.controls.capture();
    this.last = performance.now();
  }

  toTitle(): void {
    this.wipe();
    const { sim, sky, story } = this;
    this.mode = 'title';
    this.controls.active = false;
    this.controls.letGo();
    sky.hour = 19.05;
    sky.frozen = true;
    sky.storm = sky.stormTarget = 0;
    const at = story.place('square');
    story.clearGoal();
    sim.player.place(at.x, at.z, 0);
    sim.player.a.riding = true;
    sim.player.a.invulnerable = true;
    sim.spots = sim.spots.filter((q) => !q.label.startsWith('Go home'));
    sim.fresh = 0;
    this.hud.view.quiet = true;
    this.tour = 0;
    this.menus.show('title');
  }

  pause(): void {
    if (this.mode !== 'play') return;
    this.mode = 'pause';
    this.hud.view.map = false;
    this.controls.active = false;
    this.controls.release();
    this.controls.letGo();
    this.menus.show('pause');
    this.hud.view.quiet = true;
    this.draw(0);
  }

  private open(menu: 'shop' | 'garage'): void {
    this.mode = 'pause';
    this.controls.active = false;
    this.controls.release();
    this.controls.letGo();
    this.menus.show(menu);
    this.hud.view.quiet = true;
    this.draw(0);
  }

  resume(): void {
    this.menus.hide();
    this.hud.view.quiet = false;
    this.mode = 'play';
    this.controls.release();
    this.controls.active = true;
    this.controls.capture();
    this.last = performance.now();
  }

  toggleMap(): void {
    const { view } = this.hud;
    if (this.mode !== 'play' || this.story.scene || this.story.over || this.story.choice) return;
    view.map = !view.map;
    this.sim.sound.flat(view.map ? 'ui' : 'uiBack', 0.5);
    this.controls.release();
    if (view.map) this.controls.letGo();
    else this.controls.capture();
  }

  private tune(): void {
    if (!this.sim.player.car) return;
    this.prefs.station = (this.prefs.station + 1) % STATIONS.length;
    this.audio.station = this.prefs.station;
    this.hud.view.radio = STATIONS[this.prefs.station].name;
    this.sim.sound.flat('tick', 0.5);
    storePrefs(this.prefs);
  }

  save(): void {
    const { sim, story, extras, hud, sky } = this;
    if (this.mode === 'title') return;
    const p = sim.player;
    const i = story.mission ? MISSIONS.indexOf(story.mission) : -1;
    storeSave({
      v: 1, next: story.next, mission: i, stage: i >= 0 ? story.stage : 0, money: p.money, armor: p.a.armor,
      guns: [...p.guns.values()].map((g) => ({ ...g, up: [...g.up] })), held: p.held, forgave: story.forgave, ending: story.ending,
      fuses: [...extras.found], seen: [...hud.seen], stats: { ...sim.stats }, hour: sky.hour,
    });
  }

  // The garage.

  /** Mends the car the player is sitting in and gives it a colour. A different one also shakes off Heat. */
  private repaint(row: number): void {
    const v = this.sim.player.car;
    if (!v) return;
    this.stage.cars.release(v);
    v.model = v.spec.model;
    v.own = null;
    v.dirty = false;
    v.hp = v.spec.hp;
    v.tyres = 4;
    v.burning = 0;
    if (v.row !== row) {
      v.row = row;
      this.police.dismiss();
      this.sim.sound.flat('spray', 0.7);
    }
  }

  private deliver(id: CarId): boolean {
    const { sim, story } = this;
    const d = story.place('garageDoor');
    if (sim.cars.some((c) => Math.hypot(c.x - d.x - 6, c.z - d.z - 9) < 3)) return false;
    const v = park(story, id, d.x + 6, d.z + 9, Math.PI / 2, id === 'vesper' ? 1 : 0);
    story.give(v);
    return !v.dead;
  }

  private rest(): void {
    const { sim, sky, story } = this;
    sim.player.a.hp = sim.player.a.maxHp;
    sky.hour = (sky.hour + 8) % 24;
    story.fade = 1;
    story.fadeTo = 0;
    this.save();
  }

  // Frames.

  private frame(now: number): void {
    requestAnimationFrame((t) => this.frame(t));
    if (this.hold) {
      this.last = now;
      return;
    }
    const real = Math.max(0.001, (now - this.last) / 1000);
    this.last = now;
    this.fps += (1 / real - this.fps) * 0.08;
    if (this.mode === 'pause') {
      this.controls.menu(real);
      this.audio.update(real, this.sim, this.story, this.police, this.sky, true);
      return;
    }
    if (this.mode === 'title') this.controls.menu(real);
    this.tick(Math.min(real, 1 / 12));
    if (!document.hidden) this.adapt(real);
  }

  /** Moves everything on by dt seconds and draws the result. */
  tick(dt: number): void {
    const { sim, story, sky, controls } = this;
    let input = NO_INPUT;
    if (this.mode === 'title') this.fly(dt);
    else input = controls.read(dt);
    // Reading input can open a menu.
    if (this.mode === 'pause') return;
    if (!this.hud.view.map || this.mode === 'title') {
      const wheel = this.hud.view.wheel > -2 ? 0.22 : 1;
      const down = story.over?.kind === 'dead' && story.over.t < 1.4 ? 0.4 : 1;
      const t = dt * wheel * down;
      const n = Math.max(1, Math.ceil(t * 60 - 0.01));
      for (let i = 0; i < n; i++) {
        sim.step(t / n, i === 0 ? input : { ...input, lookX: 0, lookY: 0, firePress: false, jump: false, crouch: false, reload: false, use: false, enter: false, view: false, shoulder: false, horn: false, lights: false, slot: 0, wheel: 0 });
        if ((this.mode as string) === 'pause') break;
      }
      sky.update(t);
      for (const l of this.later) l.t -= t;
      for (const l of this.later.filter((q) => q.t <= 0)) l.fn();
      this.later = this.later.filter((q) => q.t > 0);
    }
    this.audio.update(dt, sim, story, this.police, sky, false);
    this.draw(dt);
    if (this.mode === 'play' && story.mission === null && this.police.level === 0 && !sim.player.a.dead && (this.saveIn -= dt) < 0) {
      this.saveIn = 20;
      this.save();
    }
  }

  draw(dt: number): void {
    this.stage.draw(dt);
    this.hud.view.fps = this.prefs.fps && this.mode !== 'title' ? this.fps : 0;
    this.hud.draw(dt);
  }

  /** Slow circle over Lantern Market behind the title. */
  private fly(dt: number): void {
    this.tour += dt;
    const c = this.story.place('square');
    const w = this.tour * 0.045 + 0.7;
    const r = 74;
    const x = c.x + Math.sin(w) * r;
    const z = c.z + Math.cos(w) * r;
    const y = 27 + Math.sin(this.tour * 0.09) * 6;
    this.sim.cam.shot = { x, y, z, yaw: Math.atan2(c.x - x, c.z - z) + 0.34, pitch: -0.2, fov: 56 };
  }

  /** Lowers the resolution when frames run late and raises it again once there is room. */
  private adapt(real: number): void {
    const { gfx, prefs } = this;
    if (real > 0.25) return;
    const auto = prefs.quality === 'auto';
    const ms = real * 1000;
    this.slow = clamp01(this.slow + (ms > 21 ? dtShare(ms) : -0.02));
    this.quick = ms < 17.6 ? this.quick + real : Math.max(0, this.quick - real * 3);
    if (this.slow >= 1) {
      this.slow = 0;
      this.quick = 0;
      if (gfx.scale > 0.56) {
        this.ceiling = Math.max(0.6, gfx.scale - 0.05);
        gfx.scale = Math.max(0.55, gfx.scale - 0.12);
        gfx.resize();
      } else if (auto && gfx.quality !== QUALITY.low) {
        // Still too slow at half resolution: give up shadows and distance too.
        gfx.scale = 1;
        this.ceiling = 1;
        gfx.setQuality(QUALITY.low);
        this.sim.fx.density = this.traffic.load = this.crowd.load = QUALITY.low.density;
      }
    } else if (this.quick > 5 && gfx.scale < this.ceiling) {
      this.quick = 0;
      gfx.scale = Math.min(this.ceiling, gfx.scale + 0.06);
      gfx.resize();
    }
  }
}

/** How strongly one late frame counts towards lowering the resolution. */
const dtShare = (ms: number): number => Math.min(0.08, (ms - 21) * 0.004 + 0.012);

const app = new App();
if (import.meta.env.DEV) Object.assign(window, { app });
void app.load();
