import { clamp, clamp01, damp, dampAngle, dist2, wrapAngle } from '../core/math';
import { WATER_Y } from '../world/plan';
import { Actor, type GunState } from './actor';
import { WEAPON_ORDER, WEAPONS, type WeaponId } from './guns';
import { CAST } from './looks';
import type { Pickup, Sim, Spot } from './sim';
import type { Vehicle } from './vehicle';

/** What the player is asking for this step. Presses are true for one step only. */
export interface Input {
  mx: number;
  mz: number;
  /** Radians turned right and tilted up since the last step. */
  lookX: number;
  lookY: number;
  fire: boolean;
  firePress: boolean;
  aim: boolean;
  sprint: boolean;
  jump: boolean;
  jumpHeld: boolean;
  crouch: boolean;
  reload: boolean;
  use: boolean;
  enter: boolean;
  view: boolean;
  shoulder: boolean;
  horn: boolean;
  lights: boolean;
  slot: number;
  wheel: number;
}

export const NO_INPUT: Readonly<Input> = {
  mx: 0, mz: 0, lookX: 0, lookY: 0, fire: false, firePress: false, aim: false, sprint: false, jump: false, jumpHeld: false, crouch: false, reload: false,
  use: false, enter: false, view: false, shoulder: false, horn: false, lights: false, slot: 0, wheel: 0,
};

const ROLL_TIME = 0.56;

/** Mara: movement, aiming, weapons and getting in and out of vehicles. */
export class Player {
  readonly a = new Actor(CAST.mara, 'player', 'Mara Quill');
  yaw = Math.PI;
  pitch = -0.08;
  firstPerson = false;
  shoulder = 1;
  car: Vehicle | null = null;
  money = 40;
  readonly guns = new Map<WeaponId, GunState>();
  held: WeaponId | null = null;
  lastHeld: WeaponId | null = null;
  /** Seconds since last hurt. */
  quiet = 99;
  /** Controls are locked during cutscenes and menus. */
  locked = false;
  wantAim = false;
  /** Crosshair target from the last step. */
  readonly target = { x: 0, y: 0, z: 0, foe: false };
  prompt = '';
  /** Weapon rising after a switch: cannot fire yet. */
  raise = 0;
  /** Lag of the first-person weapon behind the camera. */
  swayX = 0;
  swayY = 0;
  private trigger = 0;
  private entering: { v: Vehicle; t: number; x: number; z: number } | null = null;
  /** Pulling herself up onto a ledge. */
  private climb: { x: number; y: number; z: number; fy: number; t: number } | null = null;
  private stepAt = 0;
  private kickP = 0;
  private lastFire = 9;

  constructor(readonly sim: Sim) {
    this.a.onLand = (v) => {
      this.sim.sound.at('land', this.a.x, this.a.y, this.a.z, clamp01(v / 14));
      if (v > 12.5) this.sim.combat.hurt(this.a, (v - 12.5) * 9, null, 'legs', 0, 0, 0, 0);
    };
  }

  give(id: WeaponId, ammo: number): void {
    const d = WEAPONS[id];
    const g = this.guns.get(id);
    if (g) {
      g.reserve = Math.min(d.max, g.reserve + ammo);
      return;
    }
    this.guns.set(id, { id, clip: d.mag, reserve: Math.min(d.max, Math.max(0, ammo - (d.hold === 'melee' ? 0 : d.mag))), up: [] });
  }

  hold(id: WeaponId | null): void {
    if (id === this.held && this.a.gun) return;
    const g = id ? this.guns.get(id) : null;
    if (id && !g) return;
    if (this.held && this.held !== id) this.lastHeld = this.held;
    this.held = id;
    this.a.gun = g ?? null;
    this.a.reload = 0;
    this.a.bloom = 0;
    this.a.since = 9;
    this.raise = 0.24;
    this.sim.sound.flat('swap', 0.5);
  }

  private cycle(dir: number): void {
    const owned = WEAPON_ORDER.filter((id) => this.guns.has(id));
    if (owned.length < 2) return;
    const i = owned.indexOf(this.held ?? owned[0]);
    this.hold(owned[(i + dir + owned.length) % owned.length]);
  }

  /** Moves the player, leaving any vehicle behind. */
  place(x: number, z: number, yaw: number): void {
    this.leave(true);
    const { a } = this;
    a.x = x;
    a.z = z;
    a.y = this.sim.world.support(x, z, 0.2, this.sim.world.surface(x, z) + 0.4);
    a.vx = a.vy = a.vz = 0;
    a.yaw = a.aimYaw = this.yaw = yaw;
    this.pitch = -0.06;
    a.rag = null;
    a.down = a.roll = a.stun = 0;
    a.grounded = true;
    a.crouching = false;
    this.entering = null;
    this.climb = null;
    this.sim.cam.reset();
  }

  revive(): void {
    const { a } = this;
    a.dead = false;
    a.deadFor = 0;
    a.hp = a.maxHp;
    a.rag = null;
    a.down = 0;
    a.reload = 0;
    this.quiet = 99;
  }

  take(k: Pickup): boolean {
    const { a, sim } = this;
    if (k.kind === 'cash') {
      this.earn(k.n);
      sim.sound.flat('cash', 0.5);
      return true;
    }
    if (k.kind === 'health') {
      if (a.hp >= a.maxHp) return false;
      a.hp = Math.min(a.maxHp, a.hp + k.n);
    } else if (k.kind === 'armor') {
      if (a.armor >= 100) return false;
      a.armor = Math.min(100, a.armor + k.n);
    } else if (k.kind === 'gun' && k.gun) {
      const had = this.guns.get(k.gun);
      const d = WEAPONS[k.gun];
      if (had && had.reserve >= d.max) return false;
      this.give(k.gun, had ? k.n : k.n + d.mag);
      sim.emit({ type: 'toast', text: had ? d.name + ' +' + k.n : 'Picked up ' + d.name, tone: 'info' });
      if (!had && (this.held === null || this.held === 'wrench') && !this.car) this.hold(k.gun);
    }
    sim.sound.flat(k.kind === 'fuse' ? 'fuse' : 'pickup', 0.6);
    if (k.kind === 'fuse') sim.onFuse(k.index);
    return true;
  }

  earn(n: number): void {
    this.money = Math.max(0, this.money + n);
    if (n > 0) this.sim.emit({ type: 'toast', text: '+$' + n.toLocaleString('en-US'), tone: 'cash' });
  }

  update(dt: number, raw: Input): void {
    const { a, sim } = this;
    const input = this.locked || a.dead ? NO_INPUT : raw;
    this.quiet += dt;
    this.raise = Math.max(0, this.raise - dt);
    this.lastFire += dt;
    this.trigger = input.firePress ? 0.14 : Math.max(0, this.trigger - dt);
    this.wantAim = input.aim;
    this.prompt = '';

    // Looking around, with the muzzle climb settling back most of the way.
    const def = a.def;
    const slow = sim.cam.ads > 0 && def ? Math.max(0.22, 1 - sim.cam.ads * (1 - def.fov / 66)) : 1;
    this.yaw = wrapAngle(this.yaw - input.lookX * slow);
    this.pitch = clamp(this.pitch + input.lookY * slow, -1.35, 1.35);
    const back = this.kickP * (1 - Math.exp(-(this.lastFire > 0.12 ? 7 : 1.6) * dt));
    this.kickP -= back;
    this.pitch -= back * 0.72;
    this.swayX = damp(this.swayX, clamp(input.lookX * 14, -1, 1), 9, dt);
    this.swayY = damp(this.swayY, clamp(input.lookY * 14, -1, 1), 9, dt);

    if (a.dead) return;
    // Health comes back to half on its own once things go quiet.
    if (this.quiet > 5 && a.hp < a.maxHp * 0.5) a.hp = Math.min(a.maxHp * 0.5, a.hp + dt * 9);

    if (input.view) this.firstPerson = !this.firstPerson;
    if (input.shoulder) this.shoulder = -this.shoulder;
    if (input.slot > 0) {
      const id = WEAPON_ORDER[input.slot - 1];
      if (this.guns.has(id)) this.hold(id);
    } else if (input.wheel !== 0) this.cycle(input.wheel);

    if (this.car) this.driving(dt, input);
    else this.walking(dt, input);
    this.aiming(input);
    sim.combat.loadGun(a, dt);
  }

  private walking(dt: number, input: Input): void {
    const { a, sim } = this;
    if (this.entering) {
      this.boarding(dt);
      return;
    }
    if (a.rag) {
      this.climb = null;
      return;
    }
    if (this.climb) {
      this.climbing(dt);
      return;
    }
    const s = Math.sin(this.yaw);
    const c = Math.cos(this.yaw);
    let wx = s * input.mz - c * input.mx;
    let wz = c * input.mz + s * input.mx;
    const l = Math.hypot(wx, wz);
    if (l > 1) {
      wx /= l;
      wz /= l;
    }
    const moving = l > 0.1;
    const gun = a.def;
    const aim = input.aim && gun !== null && gun.hold !== 'melee';
    const sprint = input.sprint && moving && !aim && !a.crouching && a.reload <= 0;
    if (input.crouch) a.crouching = !a.crouching;
    if (input.sprint && moving && a.crouching && !aim) a.crouching = false;

    if (input.jump && a.grounded && a.stun <= 0) {
      if (aim && moving && !a.swimming && a.roll <= 0) {
        a.roll = 0.001;
        a.rollYaw = Math.atan2(wx, wz);
        a.reload = 0;
        a.crouching = false;
        sim.sound.at('roll', a.x, a.y, a.z, 0.6);
      } else if (a.crouching) a.crouching = false;
      else if (!a.swimming) {
        a.vy = 6.9;
        a.grounded = false;
      }
    }
    if (moving && (a.swimming || (!a.grounded && input.jumpHeld)) && a.roll <= 0 && this.grab(wx, wz)) return;
    let speed = a.swimming ? 2.6 : a.crouching ? 2.1 : aim ? 2.7 : sprint ? 6.7 : 4.5;
    speed *= gun && !a.swimming ? gun.move : 1;
    if (a.limp > 0) speed *= 0.8;
    if (a.roll > 0) {
      a.roll += dt / ROLL_TIME;
      if (a.roll >= 1) a.roll = 0;
      a.move(sim.world, Math.sin(a.rollYaw) * 7.4, Math.cos(a.rollYaw) * 7.4, 30, dt);
      a.yaw = a.rollYaw;
    } else a.move(sim.world, wx * speed, wz * speed, moving ? 11 : 14, dt);
    if (a.vy > 0 && !input.jumpHeld) a.vy = Math.max(0, a.vy - 14 * dt);
    sim.stats.walked += a.speed * dt;
    this.push(dt);

    const face = this.firstPerson || input.aim || input.fire || a.since < 1.1 || a.swing > 0;
    if (a.roll <= 0) {
      if (face) a.yaw = dampAngle(a.yaw, this.yaw, 18, dt);
      else if (moving) a.yaw = dampAngle(a.yaw, Math.atan2(wx, wz), 11, dt);
    }
    a.aiming = a.gun !== null && a.def?.hold !== 'melee' && !sprint && (input.aim || input.fire || a.since < 1.1);

    this.stepAt += a.speed * dt;
    if (a.grounded && this.stepAt > (sprint ? 2.1 : 1.6)) {
      this.stepAt = 0;
      sim.sound.at(a.swimming ? 'splash' : 'step', a.x, a.y, a.z, a.crouching ? 0.15 : sprint ? 0.5 : 0.32, 0.9 + Math.random() * 0.2);
    }

    // Nearest thing to use, then nearest vehicle.
    let spot: Spot | null = null;
    let best = Infinity;
    for (const p of sim.spots) {
      const d = dist2(a.x, a.z, p.x, p.z);
      if (d < p.r && d < best && p.on()) {
        best = d;
        spot = p;
      }
    }
    const v = this.nearestCar();
    if (spot) this.prompt = 'E|' + spot.label;
    else if (v) this.prompt = 'F|' + (v.driver ? 'Take ' : 'Drive ') + v.spec.name;
    if (input.use && spot) spot.use();
    else if ((input.enter || (input.use && !spot)) && v) this.board(v);
  }

  /** Looks for a ledge within reach in front: sea walls, crates, low roofs. */
  private grab(wx: number, wz: number): boolean {
    const { a, sim } = this;
    const { world } = sim;
    const l = Math.hypot(wx, wz) || 1;
    const x = a.x + (wx / l) * 0.85;
    const z = a.z + (wz / l) * 0.85;
    const high = a.swimming ? 3.1 : 2.1;
    const y = world.support(x, z, 0.22, a.y + high - 0.35, high);
    if (y < a.y + 0.62 || y > a.y + high || y < WATER_Y) return false;
    if (world.boxHit(x - 0.25, y + 0.1, z - 0.25, x + 0.25, y + 1.5, z + 0.25)) return false;
    // Needs clear air above her own head to pull up through.
    if (world.boxHit(a.x - 0.2, a.y + 1.8, a.z - 0.2, a.x + 0.2, Math.max(a.y + 1.9, y + 1.4), a.z + 0.2)) return false;
    this.climb = { x, y, z, fy: a.y, t: 0 };
    a.vx = a.vy = a.vz = 0;
    a.reload = 0;
    a.yaw = Math.atan2(wx, wz);
    sim.sound.at('land', a.x, a.y, a.z, 0.3);
    return true;
  }

  private climbing(dt: number): void {
    const { a } = this;
    const c = this.climb;
    if (!c) return;
    c.t += dt / (0.24 + Math.max(0, c.y - c.fy) * 0.13);
    a.swimming = false;
    a.aiming = false;
    a.crouch = 0.6;
    a.y = c.fy + (c.y - c.fy) * clamp01(c.t * 1.35);
    if (c.t > 0.55) {
      a.x = damp(a.x, c.x, 16, dt);
      a.z = damp(a.z, c.z, 16, dt);
    }
    if (c.t < 1.12) return;
    a.x = c.x;
    a.z = c.z;
    a.y = c.y;
    a.grounded = true;
    this.climb = null;
  }

  /** Keeps the player out of cars and people. */
  private push(dt: number): void {
    const { a, sim } = this;
    for (const v of sim.cars) {
      if (Math.abs(v.x - a.x) > 5 || Math.abs(v.z - a.z) > 5 || a.y > v.y + v.spec.h - 0.3) continue;
      const g = v.gap(a.x, a.z) - a.radius;
      if (g >= 0) continue;
      const dx = a.x - v.x;
      const dz = a.z - v.z;
      const lx = dx * v.fz - dz * v.fx;
      const lz = dx * v.fx + dz * v.fz;
      const ox = v.spec.hw - Math.abs(lx);
      const oz = v.spec.hl - Math.abs(lz);
      const side = ox < oz;
      const nx = side ? Math.sign(lx) * v.fz : Math.sign(lz) * v.fx;
      const nz = side ? -Math.sign(lx) * v.fx : Math.sign(lz) * v.fz;
      const tx = a.x - nx * g;
      const tz = a.z - nz * g;
      if (!sim.world.boxHit(tx - 0.25, a.y + 0.5, tz - 0.25, tx + 0.25, a.y + 1.5, tz + 0.25)) {
        a.x = tx;
        a.z = tz;
      }
    }
    for (const o of sim.actors) {
      if (o === a || o.dead || o.riding || o.rag) continue;
      const dx = a.x - o.x;
      const dz = a.z - o.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.55 || d < 0.001 || Math.abs(a.y - o.y) > 1.2) continue;
      const k = ((0.55 - d) / d) * Math.min(1, dt * 14);
      a.x += dx * k * 0.5;
      a.z += dz * k * 0.5;
      if (!o.story) {
        o.x -= dx * k * 0.5;
        o.z -= dz * k * 0.5;
      }
    }
  }

  private nearestCar(): Vehicle | null {
    const { a, sim } = this;
    let best: Vehicle | null = null;
    let low = 2.4;
    for (const v of sim.cars) {
      if (v.dead || v.sunk > 0 || Math.abs(v.y - a.y) > 1.8 || v.locked) continue;
      const g = v.gap(a.x, a.z);
      if (g < low) {
        low = g;
        best = v;
      }
    }
    return best;
  }

  private board(v: Vehicle): void {
    const { a, sim } = this;
    const l = v.door(1);
    const r = v.door(-1);
    const left = dist2(a.x, a.z, l.x, l.z) < dist2(a.x, a.z, r.x, r.z) + 0.4;
    const d = left ? l : r;
    this.entering = { v, t: 0, x: d.x, z: d.z };
    a.vx = a.vz = 0;
    a.reload = 0;
    a.crouching = false;
    sim.sound.at('door', v.x, v.y + 0.8, v.z, 0.7);
    const out = v.driver;
    if (out) {
      v.driver = null;
      this.eject(v, out, -1);
      out.stun = 0.8;
      sim.touched(v, a);
      sim.crime('theft', v.x, v.z);
    }
  }

  /** Puts someone on the ground beside a vehicle. */
  eject(v: Vehicle, who: Actor, side: number): void {
    const { sim } = this;
    who.riding = false;
    let d = v.door(side);
    if (sim.world.isBlocked(d.x, d.z)) d = v.door(-side);
    const p = sim.nav.free(d.x, d.z, 5) ?? d;
    who.x = p.x;
    who.z = p.z;
    who.y = sim.world.support(p.x, p.z, 0.2, sim.world.surface(p.x, p.z) + 0.4);
    who.vx = who.vy = who.vz = 0;
    who.yaw = who.aimYaw = v.yaw;
  }

  private boarding(dt: number): void {
    const { a, sim } = this;
    const e = this.entering;
    if (!e) return;
    e.t += dt / 0.42;
    if (e.v.dead || dist2(e.v.x, e.v.z, a.x, a.z) > 7) {
      this.entering = null;
      return;
    }
    a.x = damp(a.x, e.x, 9, dt);
    a.z = damp(a.z, e.z, 9, dt);
    a.y = damp(a.y, sim.world.surface(a.x, a.z), 10, dt);
    a.yaw = dampAngle(a.yaw, Math.atan2(e.v.x - a.x, e.v.z - a.z), 12, dt);
    if (e.t >= 1) {
      this.entering = null;
      this.sit(e.v);
    }
  }

  /** Takes the wheel straight away. */
  sit(v: Vehicle): void {
    const { a, sim } = this;
    this.car = v;
    v.driver = a;
    v.parked = false;
    v.lights = v.lights || sim.night() > 0.3;
    a.riding = true;
    a.rag = null;
    a.aiming = false;
    this.yaw = v.yaw;
    this.pitch = -0.13;
    sim.sound.at('door', v.x, v.y + 0.8, v.z, 0.8, 0.85);
    if (a.def && a.def.hold !== 'pistol' && a.def.id !== 'hornet') {
      const small = (['hornet', 'kestrel', 'magistrate'] as WeaponId[]).find((id) => this.guns.has(id));
      if (small) this.hold(small);
    }
  }

  leave(quiet = false): void {
    const v = this.car;
    if (!v) return;
    const { a, sim } = this;
    this.car = null;
    v.driver = null;
    v.ctl.throttle = v.ctl.steer = 0;
    v.ctl.handbrake = false;
    v.horn = 0;
    const speed = Math.hypot(v.vx, v.vz);
    this.eject(v, a, 1);
    if (quiet) return;
    sim.sound.at('door', v.x, v.y + 0.8, v.z, 0.8);
    if (speed > 7) {
      a.vx = v.vx * 0.7;
      a.vz = v.vz * 0.7;
      sim.combat.hurt(a, (speed - 7) * 1.4, null, 'legs', 0, 0, 0, 0);
      if (!a.dead) sim.combat.knock(a, v.vx * 0.7, 1.4, v.vz * 0.7, 0.9);
    }
    sim.cam.reset();
  }

  private driving(dt: number, input: Input): void {
    const v = this.car;
    const { a, sim } = this;
    if (!v) return;
    if (v.dead || a.dead) {
      this.leave(true);
      return;
    }
    v.ctl.throttle = clamp(input.mz, -1, 1);
    v.ctl.steer = clamp(input.mx, -1, 1);
    v.ctl.handbrake = input.jumpHeld;
    if (input.horn && v.horn <= 0) {
      v.horn = 0.35;
      sim.sound.at('horn', v.x, v.y + 1, v.z, 0.8, v.spec.mass > 2 ? 0.75 : 1);
      sim.noise(v.x, v.z, 14, null);
    }
    if (input.lights) v.lights = !v.lights;
    sim.stats.driven += Math.abs(v.speed) * dt;
    a.crouching = false;
    a.aiming = input.aim || input.fire;
    a.aim = a.aiming ? 1 : 0;
    const spot = sim.spots.find((s) => s.car && dist2(v.x, v.z, s.x, s.z) < s.r && s.on());
    if (spot) this.prompt = 'E|' + spot.label;
    if (v.sunk > 1.4) this.leave();
    else if (input.use && spot) spot.use();
    else if (input.enter || input.use) {
      this.leave();
      return;
    }
    if (v.sunk > 0 && v.y < WATER_Y - 1.6) this.leave();
  }

  /** Points the gun at whatever is under the crosshair and fires. */
  private aiming(input: Input): void {
    const { a, sim } = this;
    const { cam, combat } = sim;
    const { target } = this;
    // Use this step's view direction with last step's camera position.
    const cp = Math.cos(this.pitch);
    const dx = Math.sin(this.yaw) * cp;
    const dy = Math.sin(this.pitch);
    const dz = Math.cos(this.yaw) * cp;
    // Start past the player, so nothing between the camera and her back gets in the way.
    const ahead = Math.max(0, (a.x - cam.x) * dx + (a.eyeY - cam.y) * dy + (a.z - cam.z) * dz) + (this.car ? 1.2 : 0.35);
    const start = cam.inside || cam.scoped ? 0.1 : ahead;
    const tr = combat.trace(cam.x + dx * start, cam.y + dy * start, cam.z + dz * start, dx, dy, dz, 400, a);
    target.x = tr.x;
    target.y = tr.y;
    target.z = tr.z;
    target.foe = tr.actor !== null && !tr.actor.story && tr.actor.team !== 'civil' && tr.actor.team !== 'ally';
    const vx = target.x - a.x;
    const vz = target.z - a.z;
    const l = Math.hypot(vx, vz);
    if (l > 0.8) {
      a.aimYaw = Math.atan2(vx, vz);
      a.aimPitch = Math.atan2(target.y - (a.eyeY - 0.12), l);
    } else {
      a.aimYaw = this.yaw;
      a.aimPitch = this.pitch;
    }

    if (input.reload) combat.startReload(a);
    const d = a.def;
    if (!d || this.raise > 0 || this.entering) return;
    if (this.car && d.hold !== 'pistol' && d.id !== 'hornet') return;
    // The gun has to come up before it can fire from the hip.
    if (d.hold !== 'melee' && a.aim < 0.45 && !this.car) return;
    if (!input.fire && this.trigger <= 0) return;
    const fresh = this.trigger > 0;
    if (!combat.pull(a, target.x, target.y, target.z, fresh)) return;
    this.trigger = 0;
    this.lastFire = 0;
    if (d.hold === 'melee') return;
    const comp = a.gun?.up.includes('comp') ? 0.65 : 1;
    const steady = (1 - 0.25 * sim.cam.ads) * (1 - 0.2 * a.crouch) * comp;
    const climb = d.climb * (Math.PI / 180) * steady;
    this.pitch = Math.min(1.35, this.pitch + climb);
    this.kickP += climb;
    this.yaw = wrapAngle(this.yaw - d.sway[a.shots % d.sway.length] * (Math.PI / 180) * steady);
    a.shots++;
    sim.fx.trauma = Math.min(0.55, Math.max(sim.fx.trauma, 0.12 + clamp01((d.damage * d.pellets) / 150) * 0.32));
  }
}
