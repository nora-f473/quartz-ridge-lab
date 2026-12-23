import { clamp01, lerp, smooth, wrapAngle } from '../core/math';
import { at, child, limb, m4, mul, place, reach, v3, voxelMatrix, type M4, type V3 } from '../core/mat';
import type { VoxelBatch } from '../gfx/batch';
import type { Gfx } from '../gfx/gfx';
import type { Actor } from './actor';
import { GUN_SCALE, gunModel, gunMotion, gunPoint, newMotion, WEAPONS, type GunModel, type WeaponId } from './guns';
import { BODY as B, buildParts, type PartDef } from './looks';
import { NODE } from './ragdoll';

interface Part {
  def: PartDef;
  batch: VoxelBatch;
}

interface GunBatches {
  model: GunModel;
  body: VoxelBatch;
  slide: VoxelBatch | null;
  mag: VoxelBatch | null;
}

const ARM = 5.5 * B;
const SHOULDER_X = 5.3 * B;
const SHOULDER_Y = 10.3 * B;

/** All meshes for people and weapons, and the code that poses them. */
export class Wardrobe {
  private readonly parts = new Map<string, Part>();
  private readonly guns = new Map<WeaponId, GunBatches>();
  private readonly viewGuns = new Map<WeaponId, GunBatches>();
  private readonly viewArm: Part;

  constructor(private readonly gfx: Gfx) {
    const defs = buildParts();
    for (const [id, def] of defs) this.parts.set(id, { def, batch: gfx.batch(def.model, { cap: 16 }) });
    const fore = defs.get('fore') as PartDef;
    this.viewArm = { def: fore, batch: gfx.batch(fore.model, { cap: 2, view: true }) };
  }

  begin(): void {
    for (const p of this.parts.values()) p.batch.begin();
    for (const set of [this.guns, this.viewGuns]) for (const g of set.values()) {
      g.body.begin();
      g.slide?.begin();
      g.mag?.begin();
    }
    this.viewArm.batch.begin();
  }

  end(): void {
    for (const p of this.parts.values()) p.batch.end();
    for (const set of [this.guns, this.viewGuns]) for (const g of set.values()) {
      g.body.end();
      g.slide?.end();
      g.mag?.end();
    }
    this.viewArm.batch.end();
  }

  private gun(id: WeaponId, view: boolean): GunBatches {
    const set = view ? this.viewGuns : this.guns;
    let g = set.get(id);
    if (!g) {
      const model = gunModel(id);
      const make = (m: GunModel['slide']): VoxelBatch | null => (m ? this.gfx.batch(m, { cap: 4, view }) : null);
      g = { model, body: make(model.body) as VoxelBatch, slide: make(model.slide), mag: make(model.mag) };
      for (const b of [g.body, g.slide, g.mag]) b?.begin();
      set.set(id, g);
    }
    return g;
  }

  private part(id: string, m: M4, row: number, seed: number, flags: number, shadow: boolean, seen: boolean): void {
    const p = this.parts.get(id);
    if (!p) return;
    voxelMatrix(OUT, m, B, p.def.px, p.def.py, p.def.pz);
    if (seen) p.batch.push(OUT, 0, row, 7, seed, flags);
    if (shadow) p.batch.pushShadow(OUT, 0);
  }

  /** Draws a gun (body, slide and magazine) with its grip at the matrix origin. */
  drawGun(id: WeaponId, g: M4, view: boolean, shadow: boolean, seen: boolean): void {
    const b = this.gun(id, view);
    const { grip } = b.model;
    voxelMatrix(OUT, g, GUN_SCALE, grip[0], grip[1], grip[2]);
    if (seen) b.body.push(OUT, 0, 0, 7, 0, 0);
    if (shadow) b.body.pushShadow(OUT, 0);
    if (!seen) return;
    if (b.slide) {
      child(TMP, g, 0, 0, -MOTION.slide * b.model.travel);
      voxelMatrix(OUT, TMP, GUN_SCALE, grip[0], grip[1], grip[2]);
      b.slide.push(OUT, 0, 0, 7, 0, 0);
    }
    if (b.mag && MOTION.mag && (!b.model.magInside || MOTION.my < -0.01)) {
      child(TMP, g, MOTION.mx, MOTION.my, MOTION.mz);
      voxelMatrix(OUT, TMP, GUN_SCALE, grip[0], grip[1], grip[2]);
      b.mag.push(OUT, 0, 0, 7, 0, 0);
    }
  }

  drawActor(a: Actor, shadow: boolean, seen: boolean): void {
    const { row, seed, head, torso } = a.look;
    const flags = a.hurt > 0 ? 16 : 0;
    const draw = (id: string, m: M4): void => this.part(id, m, row, seed, flags, shadow, seen);
    if (a.rag) {
      this.drawFallen(a, draw);
      return;
    }
    const c = a.crouch;
    const run = clamp01(a.speed / 5.4);
    const mv = smooth(0.12, 0.9, a.speed);
    const s = Math.sin(a.phase) * a.legBack;
    const co = Math.cos(a.phase);
    const amp = (0.4 + 0.5 * run) * mv;
    const sit = a.gesture === 'sit';
    const cower = a.gesture === 'cower';
    const air = a.grounded ? 0 : clamp01(a.airTime * 5);
    const low = Math.max(c, cower ? 0.85 : 0);
    let hipY = (13.6 - 4.9 * low) * B + 0.022 * run * mv * Math.cos(a.phase * 2);
    if (sit) hipY = 7.6 * B;

    if (a.roll > 0) {
      place(R0, a.x, a.y + 0.42, a.z, a.roll * Math.PI * 2, a.rollYaw, 0);
      child(ROOT, R0, 0, -0.42, 0);
      hipY = 8.6 * B;
    } else if (a.swimming) {
      place(ROOT, a.x, a.y + 0.5 + 0.05 * Math.sin(a.clock * 2.4), a.z, 0.9, a.yaw, 0);
    } else {
      place(ROOT, a.x, a.y, a.z, 0, a.yaw, 0);
    }

    // Hips and legs turn into the direction of travel while the chest keeps facing the target.
    child(HIP, ROOT, 0, hipY, 0, 0, a.legYaw, 0);
    const swim = a.swimming ? Math.sin(a.clock * 7) * 0.45 : 0;
    for (const side of [1, -1]) {
      const sw = -side * s;
      const lift = Math.max(0, co * -side * a.legBack);
      let th = amp * sw * 1 - 1.02 * low - 0.35 * air * (side > 0 ? 1 : 0.35);
      let kn = 0.06 + (0.35 + 1.05 * run) * mv * lift + 1.78 * low + 0.7 * air;
      if (sit) {
        th = -1.5;
        kn = 1.45;
      } else if (a.roll > 0) {
        th = -1.7;
        kn = 2.1;
      } else if (a.swimming) {
        th = swim * side;
        kn = 0.3;
      }
      child(U, HIP, side * 2.05 * B, 0, 0, th, 0, 0);
      draw('thigh', U);
      child(L, U, 0, -6.1 * B, 0, kn, 0, 0);
      draw(a.look.shorts ? 'shinB' : 'shin', L);
      at(U, 0, 0, 0, P);
      setJoint(a, side > 0 ? NODE.LHI : NODE.RHI, P);
      at(L, 0, 0, 0, P);
      setJoint(a, side > 0 ? NODE.LKN : NODE.RKN, P);
      at(L, 0, -7 * B, 0, P);
      setJoint(a, side > 0 ? NODE.LFO : NODE.RFO, P);
    }

    const def = a.def;
    const armed = def !== null && def.hold !== 'melee';
    const hold = armed ? a.aim : 0;
    const fx = Math.sin(a.flinchYaw - a.yaw) * a.flinch;
    const fz = Math.cos(a.flinchYaw - a.yaw) * a.flinch;
    const swingK = a.swing > 0 ? Math.sin(Math.min(1, a.swing * 1.15) * Math.PI) : 0;
    const lean = 0.05 + 0.2 * run * mv * (hold > 0.5 ? 0.45 : 1) * a.legBack + 0.34 * low + (sit ? 0.12 : 0) + 0.32 * fz + (a.roll > 0 ? 0.7 : 0);
    const twist = (armed ? -0.18 - 0.22 * hold : 0.12 * mv * s) + (a.swing > 0 ? 0.75 - 1.5 * a.swing : 0);
    const breathe = Math.sin(a.clock * 1.7) * 0.012 * (1 - mv);
    child(TORSO, ROOT, 0, hipY, 0, lean, twist, -0.3 * fx);
    draw('t:' + torso, TORSO);
    at(TORSO, 0, 0, 0, P);
    setJoint(a, NODE.PELVIS, P);

    // The head keeps looking where they aim, within a natural range.
    const headYaw = Math.max(-1.15, Math.min(1.15, wrapAngle(a.aimYaw - a.yaw)));
    const nod = a.gesture === 'talk' ? 0.06 * Math.sin(a.clock * 5.3) : a.gesture === 'phone' ? 0.12 : 0;
    child(NECK, TORSO, 0, 11.6 * B, 0, -a.aimPitch * 0.75 - lean + nod + (cower ? 0.5 : 0) + 0.2 * fz, headYaw - twist, 0.3 * fx);
    draw('h:' + head, NECK);
    at(NECK, 0, 0, 0, P);
    setJoint(a, NODE.NECK, P);
    at(NECK, 0, 7.6 * B, 0, P);
    setJoint(a, NODE.CROWN, P);
    a.jointsFresh = 0.3;

    at(TORSO, -SHOULDER_X, SHOULDER_Y + breathe, 0, SR);
    at(TORSO, SHOULDER_X, SHOULDER_Y + breathe, 0, SL);
    const upper = torso === 'plate' ? 'armP' : 'arm';
    const fore = a.look.bare ? 'foreB' : 'fore';
    const sy = Math.sin(a.yaw);
    const cy = Math.cos(a.yaw);

    if (armed && def && !a.swimming && a.roll === 0) {
      this.gunPose(a, hipY, hold, lean);
      if (seen && !this.hideGun) this.drawGun(def.id, GUN, false, shadow, true);
      else if (shadow) this.drawGun(def.id, GUN, false, true, false);
      const gm = gunModel(def.id);
      at(GUN, 0, -0.01, -0.015, HR);
      const f = gunPoint(gm, gm.fore);
      const w = gunPoint(gm, gm.well);
      at(GUN, f[0], f[1], f[2] - MOTION.slide * (def.id === 'dockhand' ? gm.travel : 0), HL);
      const oneHand = def.hold === 'pistol' && hold < 0.6 && a.reload <= 0;
      if (oneHand) {
        this.freeArm(a, 1, s, amp, run, upper, fore, draw);
      } else {
        if (MOTION.hand === 1) mix(HL, at(GUN, w[0] + MOTION.mx, w[1] + MOTION.my, w[2] + MOTION.mz, P), MOTION.handT);
        else if (MOTION.hand === 2) mix(HL, at(TORSO, 3.4 * B, 2 * B, 3.6 * B, P), MOTION.handT);
        else if (MOTION.hand === 3) {
          const e = gunPoint(gm, gm.eject);
          mix(HL, at(GUN, e[0] + 0.03, e[1], e[2] - MOTION.slide * gm.travel, P), MOTION.handT);
        }
        reach(SL, HL, ARM, ARM, 0.75 * cy - 0.1 * sy, -1, -0.75 * sy - 0.1 * cy, EL, HA);
        this.arm(a, 1, SL, EL, HA, upper, fore, draw);
      }
      reach(SR, HR, ARM, ARM, -0.8 * cy - 0.3 * sy, -0.9, 0.8 * sy - 0.3 * cy, EL, HA);
      this.arm(a, -1, SR, EL, HA, upper, fore, draw);
      const mz = gunPoint(gm, gm.muzzle);
      at(GUN, mz[0], mz[1], mz[2], a.muzzle);
      a.muzzleFresh = 0.12;
      return;
    }

    // Free arms, gestures and the wrench.
    this.freeArm(a, 1, s, amp, run, upper, fore, draw);
    if (a.swing > 0) {
      const t = a.swing;
      const rx = t < 0.3 ? lerp(-0.5, -2.7, t / 0.3) : lerp(-2.7, -0.35, smooth(0.3, 0.62, t));
      child(U, TORSO, -SHOULDER_X, SHOULDER_Y, 0, rx, 0, -0.25);
      child(L, U, 0, -ARM, 0, -0.5 * (1 - swingK), 0, 0);
      this.fk(a, -1, upper, fore, draw);
    } else {
      this.freeArm(a, -1, s, amp, run, upper, fore, draw);
    }
    if (def && def.hold === 'melee' && a.roll === 0 && !a.swimming) {
      MOTION.slide = 0;
      MOTION.mag = false;
      child(GUN, L, 0, -ARM, 0.02, a.swing > 0 ? 0.25 : 0.5, 0, 0);
      this.drawGun(def.id, GUN, false, shadow, seen && !this.hideGun);
    }
  }

  /** Skip third-person guns, for the frame where the first-person one is drawn. */
  hideGun = false;

  private gunPose(a: Actor, hipY: number, hold: number, lean: number): void {
    const def = a.def as NonNullable<Actor['def']>;
    const pistol = def.hold === 'pistol';
    gunMotion(def, a.reload, a.since, a.gun !== null && a.gun.clip === 0, MOTION);
    const p = a.aimPitch;
    const kick = Math.exp(-a.since * 13) * Math.min(1, def.climb * 0.32 + 0.2);
    const dy = hipY + SHOULDER_Y - 0.02 * lean;
    // Raised pose, turned about the shoulders by the aim pitch.
    const ax = pistol ? -0.045 : -0.1;
    const ay = pistol ? 0.1 : def.id === 'longlight' ? 0.075 : 0.05;
    const az = (pistol ? 0.44 : 0.2) - kick * 0.09;
    const ry = ay * Math.cos(p) + az * Math.sin(p);
    const rz = az * Math.cos(p) - ay * Math.sin(p);
    const t = hold * hold * (3 - 2 * hold);
    const bob = Math.sin(a.phase * 2) * 0.012 * clamp01(a.speed / 4);
    const x = lerp(pistol ? -0.27 : -0.17, ax, t);
    const y = lerp(pistol ? -0.4 : -0.27, ry, t) + dy + bob - MOTION.drop;
    const z = lerp(pistol ? 0.1 : 0.15, rz, t);
    const pitch = lerp(pistol ? 1.2 : 0.5, -p - kick * 0.12, t) + MOTION.pitch;
    const yaw = lerp(pistol ? 0.05 : 0.75, wrapAngle(a.aimYaw - a.yaw), t);
    place(R0, a.x, a.y, a.z, 0, a.yaw, 0);
    child(GUN, R0, x, y, z, pitch, yaw, MOTION.roll + lerp(pistol ? 0 : 0.15, 0, t));
  }

  private freeArm(a: Actor, side: number, s: number, amp: number, run: number, upper: string, fore: string, draw: (id: string, m: M4) => void): void {
    let rx = side * s * amp * 0.95;
    let rz = side * 0.09;
    let el = -(0.18 + 1.05 * run);
    let ry = 0;
    const t = a.clock;
    if (!a.grounded && a.airTime > 0.15) {
      rx = -0.5;
      rz = side * 0.9;
      el = -0.6;
    }
    if (a.swimming) {
      rx = -1.7 + Math.sin(t * 5 + (side > 0 ? 0 : Math.PI)) * 0.9;
      el = -0.4;
    } else if (a.roll > 0) {
      rx = -1.3;
      el = -1.9;
    } else if (a.gesture === 'talk' && side < 0) {
      rx = -0.55 + 0.22 * Math.sin(t * 2.9);
      el = -1.2 + 0.35 * Math.sin(t * 4.1 + 1);
      rz = -0.2;
    } else if (a.gesture === 'talk') {
      rx = -0.12 + 0.08 * Math.sin(t * 2.1);
      el = -0.5 + 0.2 * Math.sin(t * 3.3);
    } else if (a.gesture === 'phone' && side < 0) {
      rx = -0.75;
      el = -2.35;
      rz = -0.35;
    } else if (a.gesture === 'cower') {
      rx = -2.5;
      el = -1.7;
      rz = side * -0.25;
    } else if (a.gesture === 'surrender') {
      rx = -2.9;
      el = -0.35;
      rz = side * 0.3;
    } else if (a.gesture === 'crossed') {
      rx = -0.7;
      el = -1.75;
      ry = side * -0.95;
      rz = side * 0.12;
    } else if (a.gesture === 'sit') {
      rx = -0.75;
      el = -0.85;
      rz = side * 0.05;
    }
    child(U, TORSO, side * SHOULDER_X, SHOULDER_Y, 0, rx, ry, rz);
    child(L, U, 0, -ARM, 0, el, 0, 0);
    this.fk(a, side, upper, fore, draw);
  }

  private fk(a: Actor, side: number, upper: string, fore: string, draw: (id: string, m: M4) => void): void {
    draw(upper, U);
    draw(fore, L);
    at(U, 0, 0, 0, P);
    setJoint(a, side > 0 ? NODE.LSH : NODE.RSH, P);
    at(L, 0, 0, 0, P);
    setJoint(a, side > 0 ? NODE.LEL : NODE.REL, P);
    at(L, 0, -ARM, 0, P);
    setJoint(a, side > 0 ? NODE.LHA : NODE.RHA, P);
  }

  private arm(a: Actor, side: number, sh: V3, el: V3, ha: V3, upper: string, fore: string, draw: (id: string, m: M4) => void): void {
    const fx = Math.sin(a.yaw);
    const fz = Math.cos(a.yaw);
    draw(upper, limb(U, sh.x, sh.y, sh.z, el.x, el.y, el.z, fx, 0.3, fz));
    draw(fore, limb(L, el.x, el.y, el.z, ha.x, ha.y, ha.z, fx, 0.6, fz));
    setJoint(a, side > 0 ? NODE.LSH : NODE.RSH, sh);
    setJoint(a, side > 0 ? NODE.LEL : NODE.REL, el);
    setJoint(a, side > 0 ? NODE.LHA : NODE.RHA, ha);
  }

  private drawFallen(a: Actor, draw: (id: string, m: M4) => void): void {
    const p = (a.rag as NonNullable<Actor['rag']>).p;
    const seg = (i: number, j: number, hx: number, hy: number, hz: number): M4 => limb(U, p[i * 3], p[i * 3 + 1], p[i * 3 + 2], p[j * 3], p[j * 3 + 1], p[j * 3 + 2], hx, hy, hz);
    // Chest forward is perpendicular to the shoulders and the spine.
    const sx = p[NODE.LSH * 3] - p[NODE.RSH * 3];
    const sy = p[NODE.LSH * 3 + 1] - p[NODE.RSH * 3 + 1];
    const sz = p[NODE.LSH * 3 + 2] - p[NODE.RSH * 3 + 2];
    const ux = p[3] - p[6];
    const uy = p[4] - p[7];
    const uz = p[5] - p[8];
    const fx = sy * uz - sz * uy;
    const fy = sz * ux - sx * uz;
    const fz = sx * uy - sy * ux;
    limb(L, p[6], p[7], p[8], p[6] - ux, p[7] - uy, p[8] - uz, fx, fy, fz);
    draw('t:' + a.look.torso, L);
    limb(L, p[3], p[4], p[5], p[3] * 2 - p[0], p[4] * 2 - p[1], p[5] * 2 - p[2], fx, fy, fz);
    draw('h:' + a.look.head, L);
    const plate = a.look.torso === 'plate' ? 'armP' : 'arm';
    const fore = a.look.bare ? 'foreB' : 'fore';
    const shin = a.look.shorts ? 'shinB' : 'shin';
    draw(plate, seg(NODE.LSH, NODE.LEL, fx, fy, fz));
    draw(fore, seg(NODE.LEL, NODE.LHA, fx, fy, fz));
    draw(plate, seg(NODE.RSH, NODE.REL, fx, fy, fz));
    draw(fore, seg(NODE.REL, NODE.RHA, fx, fy, fz));
    draw('thigh', seg(NODE.LHI, NODE.LKN, fx, fy, fz));
    draw(shin, seg(NODE.LKN, NODE.LFO, fx, fy, fz));
    draw('thigh', seg(NODE.RHI, NODE.RKN, fx, fy, fz));
    draw(shin, seg(NODE.RKN, NODE.RFO, fx, fy, fz));
  }

  /**
   * First-person gun and forearms. sway is the lag from turning the camera, bob the walking cycle.
   */
  drawView(a: Actor, cx: number, cy: number, cz: number, yaw: number, pitch: number, ads: number, swayX: number, swayY: number): void {
    const def = a.def;
    if (!def) return;
    const gm = gunModel(def.id);
    const melee = def.hold === 'melee';
    gunMotion(def, a.reload, a.since, a.gun !== null && a.gun.clip === 0, MOTION);
    if (melee) MOTION.mag = false;
    const pistol = def.hold === 'pistol';
    const kick = Math.exp(-a.since * 12) * Math.min(1.25, def.climb * 0.3 + 0.25) * (melee ? 0 : 1);
    const t = ads * ads * (3 - 2 * ads) * (a.reload > 0 ? 0.25 : 1);
    const walk = clamp01(a.speed / 5) * (1 - 0.82 * t);
    const bx = Math.cos(a.phase) * 0.009 * walk;
    const by = -Math.abs(Math.sin(a.phase)) * 0.011 * walk;
    const sight = (gm.sight - gm.grip[1]) * GUN_SCALE;
    const idle = Math.sin(a.clock * 1.4) * 0.0018 * (1 - t);
    const run = clamp01((a.speed - 5.2) / 1.5) * (1 - t);
    let x = lerp(-0.115, 0, t) + bx + swayX * 0.02;
    let y = lerp(pistol ? -0.135 : -0.15, -sight, t) + by + idle - swayY * 0.02 - MOTION.drop - run * 0.05;
    let z = (pistol ? lerp(0.4, 0.46, t) : lerp(0.27, def.scope ? 0.12 : 0.23, t)) - kick * (pistol ? 0.05 : 0.065);
    let rx = -kick * 0.1 * (1 - 0.45 * t) + MOTION.pitch * 1.2 + swayY * 0.06 + run * 0.35;
    let ry = swayX * 0.07 + run * 0.55 + lerp(0.035, 0, t);
    let rz = MOTION.roll + swayX * 0.05 - bx * 2;
    if (melee) {
      const k = a.swing;
      x = -0.2 + (k > 0 ? 0.34 * smooth(0.25, 0.7, k) : 0);
      y = -0.2 + (k > 0 ? 0.16 * Math.sin(k * Math.PI) : 0) + by;
      z = 0.34 + (k > 0 ? 0.16 * Math.sin(k * Math.PI) : 0);
      rx = -1 + (k > 0 ? 1.5 * smooth(0.2, 0.6, k) - 0.5 * (1 - smooth(0, 0.2, k)) : 0);
      ry = k > 0 ? 0.9 * smooth(0.25, 0.7, k) : 0.1;
      rz = 0.2;
    }
    place(R0, cx, cy, cz, -pitch, yaw, 0);
    child(GUN, R0, x, y, z, rx, ry, rz);
    this.drawGun(def.id, GUN, true, false, true);
    const mz = gunPoint(gm, gm.muzzle);
    at(GUN, mz[0], mz[1], mz[2], a.muzzle);
    a.muzzleFresh = 0.12;

    // Forearms reach in from the bottom corners of the view.
    const k = 0.031;
    const armAt = (hand: V3, ex: number, ey: number, ez: number): void => {
      at(R0, ex, ey, ez, EL);
      limb(L, hand.x, hand.y, hand.z, EL.x, EL.y, EL.z, R0[8], R0[9], R0[10]);
      voxelMatrix(OUT, L, k, this.viewArm.def.px, 1, this.viewArm.def.pz);
      // The forearm model has its hand at the bottom, so flip it end for end.
      FLIP[0] = 1;
      FLIP[5] = -1;
      FLIP[10] = -1;
      FLIP[12] = 0;
      FLIP[13] = 2;
      FLIP[14] = this.viewArm.def.pz * 2;
      FLIP[15] = 1;
      mul(OUT2, OUT, FLIP);
      this.viewArm.batch.push(OUT2, 0, a.look.row, 7, a.look.seed, 0);
    };
    at(GUN, 0, -0.012, -0.012, HR);
    armAt(HR, -0.24, -0.42, -0.06);
    if (melee) return;
    const f = gunPoint(gm, gm.fore);
    const w = gunPoint(gm, gm.well);
    at(GUN, f[0], f[1] - 0.012, f[2] - MOTION.slide * (def.id === 'dockhand' ? gm.travel : 0), HL);
    if (MOTION.hand === 1) mix(HL, at(GUN, w[0] + MOTION.mx, w[1] + MOTION.my, w[2] + MOTION.mz, P), MOTION.handT);
    else if (MOTION.hand === 2) mix(HL, at(R0, 0.12, -0.5, 0.12, P), MOTION.handT);
    else if (MOTION.hand === 3) {
      const e = gunPoint(gm, gm.eject);
      mix(HL, at(GUN, e[0] + 0.02, e[1], e[2] - MOTION.slide * gm.travel, P), MOTION.handT);
    }
    armAt(HL, 0.26, -0.44, 0);
  }
}

function setJoint(a: Actor, i: number, p: V3): void {
  a.joints[i * 3] = p.x;
  a.joints[i * 3 + 1] = p.y;
  a.joints[i * 3 + 2] = p.z;
}

function mix(a: V3, b: V3, t: number): void {
  a.x += (b.x - a.x) * t;
  a.y += (b.y - a.y) * t;
  a.z += (b.z - a.z) * t;
}

const R0 = m4();
const ROOT = m4();
const HIP = m4();
const TORSO = m4();
const NECK = m4();
const U = m4();
const L = m4();
const GUN = m4();
const TMP = m4();
const OUT = m4();
const OUT2 = m4();
const FLIP = m4();
const P = v3();
const SR = v3();
const SL = v3();
const HR = v3();
const HL = v3();
const EL = v3();
const HA = v3();
const MOTION = newMotion();

export { WEAPONS };
