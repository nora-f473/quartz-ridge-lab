import { dist2 } from './core/math';
import { at, m4, mul, place, v3, voxelMatrix } from './core/mat';
import type { VoxelBatch } from './gfx/batch';
import type { Gfx } from './gfx/gfx';
import { CAR_SCALE, HELI_ROW, heliModels } from './game/cars';
import type { Police } from './game/police';
import { Wardrobe } from './game/rig';
import type { Pickup, Sim } from './game/sim';
import type { Story } from './game/story';
import type { Traffic } from './game/traffic';
import { CarPark, type Vehicle } from './game/vehicle';
import { DIR_X, DIR_Z } from './world/plan';
import { Scenery } from './world/scenery';
import type { Sky } from './world/sky';
import type { World } from './world/world';

const M = m4();
const OUT = m4();
const R = m4();
const T = m4();
const P = v3();

/** Draws the running game: city, people, vehicles, lights, markers and effects. */
export class Stage {
  readonly wardrobe: Wardrobe;
  readonly cars: CarPark;
  private readonly scenery: Scenery;
  private readonly heliBody: VoxelBatch;
  private readonly heliRotor: VoxelBatch;
  private readonly heliRow = HELI_ROW();
  private readonly heliSize: [number, number, number, number];
  private t = 0;

  constructor(
    private readonly gfx: Gfx, private readonly world: World, private readonly sim: Sim, private readonly traffic: Traffic,
    private readonly police: Police, private readonly story: Story, private readonly sky: Sky,
  ) {
    this.wardrobe = new Wardrobe(gfx);
    this.cars = new CarPark(gfx, Object.values(sim.specs));
    this.scenery = new Scenery(gfx, world);
    const h = heliModels();
    this.heliBody = gfx.batch(h.body, { cap: 1 });
    this.heliRotor = gfx.batch(h.rotor, { cap: 1, flat: true });
    this.heliSize = [h.body.sx / 2, h.body.sz * 0.62, h.rotor.sx / 2, h.rotor.sz / 2];
    sim.systems.push({ update: () => undefined, onCarGone: (v) => this.cars.release(v) });
  }

  draw(dt: number): void {
    const { gfx, sim, world, sky, story } = this;
    const { cam, player } = sim;
    this.t += dt;
    sky.apply(gfx.u);
    gfx.u.uPower.value.set(world.power);
    const c = gfx.camera;
    c.position.set(cam.x, cam.y, cam.z);
    const cp = Math.cos(cam.pitch);
    c.up.set(0, 1, 0);
    c.lookAt(cam.x + Math.sin(cam.yaw) * cp, cam.y + Math.sin(cam.pitch), cam.z + Math.cos(cam.yaw) * cp);
    c.rotateZ(cam.roll);
    if (Math.abs(c.fov - cam.fov) > 0.01) {
      c.fov = cam.fov;
      c.updateProjectionMatrix();
    }
    gfx.beginFrame();
    if (world.update(dt, cam.x, cam.z)) this.scenery.lampsChanged();
    this.scenery.cull();
    const reach = Math.min(34, gfx.quality.shadowDist * 0.5);
    const fx = cam.x + Math.sin(cam.yaw) * reach;
    const fz = cam.z + Math.cos(cam.yaw) * reach;
    gfx.placeShadow(fx, world.surface(fx, fz), fz);
    world.draw(gfx, cam.x, cam.z, sky.night);
    gfx.setRain(sky.rain);

    const shade = gfx.shadowsOn ? gfx.quality.shadowDist : 0;
    this.wardrobe.begin();
    const own = cam.inside || cam.scoped;
    for (const a of sim.actors) {
      if (a.riding) continue;
      const d = dist2(a.x, a.z, cam.x, cam.z);
      if (d > 170) continue;
      const seen = !(a === player.a && own) && gfx.sphereVisible(a.x, a.y + 0.9, a.z, 1.6);
      const shadow = shade > 0 && dist2(a.x, a.z, fx, fz) < shade;
      if (seen || shadow) this.wardrobe.drawActor(a, shadow, seen);
    }
    for (const k of sim.pickups) this.pickup(k);
    if (cam.inside && !story.scene) this.wardrobe.drawView(player.a, cam.x, cam.y, cam.z, cam.yaw, cam.pitch, cam.ads, player.swayX, player.swayY);
    this.wardrobe.end();

    this.cars.begin();
    for (const v of sim.cars) {
      const seen = dist2(v.x, v.z, cam.x, cam.z) < 260 && gfx.sphereVisible(v.x, v.y + 1, v.z, 4);
      const shadow = shade > 0 && dist2(v.x, v.z, fx, fz) < shade + 4;
      if (seen || shadow) this.cars.draw(v, seen, shadow);
      this.lamps(v, seen);
    }
    this.cars.end();
    this.heli();
    this.signals();
    this.markers();
    for (const s of sim.combat.shells) {
      gfx.cube(s.x, s.y, s.z, 0.09, 0.09, 0.16, Math.atan2(s.vx, s.vz), 0.3, 0.26, 0.1, 0);
      gfx.glow(s.x, s.y, s.z, 0.35, 1, 0.5, 0.12, 0.8);
    }
    sim.fx.draw(gfx);
    gfx.viewCamera.fov = 52;
    gfx.render(cam.inside && !story.scene && !player.a.dead);
  }

  private pickup(k: Pickup): void {
    const { gfx } = this;
    if (!gfx.sphereVisible(k.x, k.y + 0.6, k.z, 1) || dist2(k.x, k.z, gfx.camera.position.x, gfx.camera.position.z) > 90) return;
    if (k.t < 6 && Math.floor(k.t * 5) % 2 === 0) return;
    const y = k.y + 0.62 + Math.sin(this.t * 2.2 + k.x) * 0.07;
    const w = this.t * 1.5 + k.z;
    if (k.kind === 'gun' && k.gun) {
      place(M, k.x - Math.sin(w) * 0.2, y, k.z - Math.cos(w) * 0.2, 0, w, 0);
      this.wardrobe.drawGun(k.gun, M, false, false, true);
      gfx.glow(k.x, y, k.z, 0.7, 1, 0.5, 0.12, 0.28);
    } else if (k.kind === 'cash') {
      gfx.cube(k.x, y - 0.15, k.z, 0.3, 0.09, 0.17, w, 0.16, 0.42, 0.14, 0.15);
      gfx.cube(k.x, y - 0.15, k.z, 0.07, 0.1, 0.18, w, 0.75, 0.7, 0.55, 0.1);
    } else if (k.kind === 'health') {
      gfx.cube(k.x, y, k.z, 0.36, 0.28, 0.2, w, 0.82, 0.8, 0.75, 0.15);
      gfx.cube(k.x, y, k.z, 0.2, 0.06, 0.22, w, 0.7, 0.03, 0.03, 0.8);
      gfx.cube(k.x, y, k.z, 0.06, 0.2, 0.22, w, 0.7, 0.03, 0.03, 0.8);
    } else if (k.kind === 'armor') {
      gfx.cube(k.x, y, k.z, 0.36, 0.42, 0.16, w, 0.04, 0.12, 0.2, 0.2);
      gfx.cube(k.x, y + 0.02, k.z, 0.2, 0.2, 0.18, w, 0.1, 0.55, 0.75, 0.8);
    } else {
      gfx.cube(k.x, y, k.z, 0.12, 0.34, 0.12, w, 0.55, 0.75, 0.8, 0.5);
      gfx.cube(k.x, y + 0.18, k.z, 0.15, 0.07, 0.15, w, 0.6, 0.35, 0.1, 0);
      gfx.cube(k.x, y - 0.18, k.z, 0.15, 0.07, 0.15, w, 0.6, 0.35, 0.1, 0);
      gfx.glow(k.x, y, k.z, 1.1, 0.3, 0.9, 1, 0.6);
    }
  }

  /** Headlights, tail lights, sirens. */
  private lamps(v: Vehicle, seen: boolean): void {
    const { gfx, sim } = this;
    const d = dist2(v.x, v.z, sim.cam.x, sim.cam.z);
    if (d > 190 || v.dead) return;
    const s = v.spec;
    const nose = s.hl + 0.06;
    if (v.lights && v.sunk < 1) {
      const mine = v === sim.player.car;
      const night = Math.max(this.sky.night, this.sky.rain * 0.5);
      if (night > 0.1 && d < 60) {
        at(v.m, 0, 0.75, nose, P);
        gfx.light(P.x, P.y, P.z, mine ? 34 : 20, (mine ? 5 : 2.6) * night, (mine ? 4.5 : 2.3) * night, (mine ? 3.5 : 1.8) * night, 0.8, v.fx * 0.985, -0.16, v.fz * 0.985);
      }
      if (seen) for (const side of [1, -1]) {
        at(v.m, side * s.hw * 0.68, 0.62, nose, P);
        const front = (sim.cam.x - v.x) * v.fx + (sim.cam.z - v.z) * v.fz > 0;
        if (front) gfx.glow(P.x, P.y, P.z, 0.62, 1, 0.9, 0.7, 0.35 + night * 0.7);
        at(v.m, side * s.hw * 0.68, 0.62, -nose, P);
        if (!front) gfx.glow(P.x, P.y, P.z, v.braking ? 0.6 : 0.4, 1, 0.08, 0.04, v.braking ? 1.1 : 0.45);
      }
    }
    if (v.siren) {
      const beat = Math.floor(this.t * 7 + v.id) % 2 === 0;
      const y = s.h + 0.18;
      at(v.m, beat ? 0.35 : -0.35, y, s.cab, P);
      const r = beat ? 3.4 : 0.25;
      const b = beat ? 0.3 : 4;
      gfx.light(P.x, P.y + 0.4, P.z, 15, r, 0.35, b);
      if (seen) gfx.glow(P.x, P.y, P.z, 1.6, beat ? 1 : 0.1, 0.12, beat ? 0.1 : 1, 0.9);
    }
  }

  private heli(): void {
    const h = this.police.heli;
    this.heliBody.begin();
    this.heliRotor.begin();
    if (h) {
      const { gfx } = this;
      const k = CAR_SCALE;
      place(M, h.x, h.y, h.z, h.pitch, h.yaw, h.roll);
      voxelMatrix(OUT, M, k, this.heliSize[0], 0, this.heliSize[1]);
      this.heliBody.push(OUT, 0, this.heliRow, 7, 0.3, 4 | (h.down ? 8 : 0));
      this.heliBody.pushShadow(OUT, 0);
      place(R, 0, 18.4 * k, 0.2, 0, h.spin % (Math.PI * 2), 0);
      mul(T, M, R);
      voxelMatrix(OUT, T, k, this.heliSize[2], 0, this.heliSize[3]);
      this.heliRotor.push(OUT, 0, this.heliRow, 7, 0, 0);
      if (!h.down) {
        const dx = h.lx - h.x;
        const dy = h.ly - h.y;
        const dz = h.lz - h.z;
        const l = Math.hypot(dx, dy, dz) || 1;
        const n = 0.35 + this.sky.night;
        gfx.light(h.x, h.y, h.z, l * 1.5, 13 * n, 13.5 * n, 15 * n, 0.985, dx / l, dy / l, dz / l);
        gfx.glow(h.x + dx / l, h.y + dy / l, h.z + dz / l, 1.8, 0.9, 0.95, 1, 0.9);
        // Dust in the beam gives it a visible shaft at night.
        if (this.sky.night > 0.2) for (let i = 1; i < 12; i++) gfx.glow(h.x + (dx * i) / 12, h.y + (dy * i) / 12, h.z + (dz * i) / 12, 0.9 + i * 0.22, 0.5, 0.55, 0.65, 0.075 * this.sky.night);
      }
    }
    this.heliBody.end();
    this.heliRotor.end();
  }

  private signals(): void {
    const { gfx, sim, world } = this;
    for (const s of world.plan.signals) {
      const d = dist2(s.x, s.z, sim.cam.x, sim.cam.z);
      if (d > 130) continue;
      const lit = this.traffic.lights.state(s.node, s.dir);
      if (lit === 3) continue;
      const dx = DIR_X[s.dir];
      const dz = DIR_Z[s.dir];
      const g = world.surface(s.x, s.z);
      const x = s.x + dz * 4.1 - dx * 0.2;
      const z = s.z - dx * 4.1 - dz * 0.2;
      if (!gfx.sphereVisible(x, g + 5, z, 1)) continue;
      const row = lit === 2 ? 0 : lit === 1 ? 1 : 2;
      const y = g + 5.5 - row * 0.5;
      const col = LIGHTS[row];
      gfx.cube(x, y, z, dz ? 0.26 : 0.08, 0.26, dz ? 0.08 : 0.26, 0, col[0], col[1], col[2], 2.4);
      gfx.glow(x - dx * 0.1, y, z - dz * 0.1, 0.55, col[0], col[1], col[2], 0.5 + this.sky.night * 0.5);
    }
  }

  /** Beacon over the current goal and the live coils of the final fight. */
  private markers(): void {
    const { gfx, story, sim, world } = this;
    const g = story.goal;
    if (story.scene || story.over) return;
    const here = (x: number, z: number, r: number, cr: number, cg: number, cb: number): void => {
      const d = dist2(x, z, sim.cam.x, sim.cam.z);
      const y = world.support(x, z, 0.2, world.surface(x, z) + 1, 1);
      const pulse = 0.75 + 0.25 * Math.sin(this.t * 3);
      const tall = Math.min(60, 7 + d * 0.16);
      gfx.beam(x, y, z, x, y + tall, z, 0.08 + d * 0.0012, cr * 0.3, cg * 0.3, cb * 0.3, 2.2 * pulse);
      if (d < 70) {
        const n = 14;
        for (let i = 0; i < n; i++) {
          const w = (i / n) * Math.PI * 2 + this.t * 0.6;
          gfx.cube(x + Math.cos(w) * r, y + 0.08, z + Math.sin(w) * r, 0.24, 0.05, 0.1, -w + Math.PI / 2, cr, cg, cb, 1.6 * pulse);
        }
      }
      gfx.glow(x, y + tall, z, 0.5 + d * 0.012, cr, cg, cb, 0.7 * pulse);
    };
    if (g.kind === 'go' || g.kind === 'use') here(g.x, g.z, Math.min(3, g.r), 1, 0.5, 0.1);
    if ((g.kind === 'enter' || g.kind === 'chase') && g.car && sim.player.car !== g.car) {
      const v = g.car;
      const y = v.y + v.spec.h + 0.9 + Math.sin(this.t * 3) * 0.12;
      const red = g.kind === 'chase';
      for (let i = 0; i < 3; i++) gfx.cube(v.x, y + i * 0.16, v.z, 0.12 + i * 0.14, 0.13, 0.12 + i * 0.14, this.t * 2, 1, red ? 0.16 : 0.5, red ? 0.08 : 0.1, 1.8);
    }
    const coils = story.vars.coils as { x: number; y: number; z: number; hp: number }[] | undefined;
    if (coils && g.kind === 'shoot') for (const c of coils) {
      if (c.hp <= 0) continue;
      const k = 0.7 + 0.3 * Math.sin(this.t * 9 + c.x);
      gfx.glow(c.x, c.y + 3.3, c.z, 2.6, 0.25, 0.9, 1, 0.8 * k);
      gfx.light(c.x, c.y + 3, c.z, 13, 0.5 * k, 2.4 * k, 3.2 * k);
      for (let i = 0; i < 6; i++) {
        const w = this.t * 2 + i * 1.047;
        gfx.cube(c.x + Math.cos(w) * 1.15, c.y + 1.5 + i * 0.36, c.z + Math.sin(w) * 1.15, 0.13, 0.13, 0.13, w, 0.25, 0.9, 1, 2.6);
      }
    }
  }
}

const LIGHTS = [[1, 0.05, 0.03], [1, 0.55, 0.05], [0.08, 0.95, 0.4]];

