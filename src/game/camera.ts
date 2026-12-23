import { clamp, clamp01, damp, dampAngle, lerp, wrapAngle } from '../core/math';
import type { Sim } from './sim';

/** Third-person, first-person, driving and cinematic camera. Runs without a renderer, because aiming depends on it. */
export class Cam {
  x = 0;
  y = 4;
  z = 0;
  yaw = 0;
  pitch = 0;
  fov = 66;
  roll = 0;
  /** 0-1 how far the aim zoom has come in. */
  ads = 0;
  /** Looking through a rifle scope. */
  scoped = false;
  /** First-person weapon is showing. */
  inside = false;
  /** Cinematic override set by cutscenes and menus. */
  shot: { x: number; y: number; z: number; yaw: number; pitch: number; fov: number } | null = null;
  private dist = 3.2;
  private px = 0;
  private py = 0;
  private pz = 0;
  private side = 1;
  private idle = 9;
  private t = 0;
  baseFov = 66;

  constructor(private readonly sim: Sim) {}

  /** Snaps to the player with no easing, after a teleport. */
  reset(): void {
    const p = this.sim.player;
    this.px = p.a.x;
    this.py = p.a.y;
    this.pz = p.a.z;
    this.dist = 0.6;
  }

  update(dt: number, turned: boolean): void {
    const { sim } = this;
    const p = sim.player;
    const a = p.a;
    this.t += dt;
    this.idle = turned ? 0 : this.idle + dt;
    const def = a.def;
    const zoom = p.wantAim && !p.car && def && def.hold !== 'melee' && a.reload <= 0 && a.roll <= 0 ? 1 : 0;
    this.ads = zoom > this.ads ? Math.min(1, this.ads + dt * 6.5) : Math.max(0, this.ads - dt * 7.5);
    const k = this.ads * this.ads * (3 - 2 * this.ads);

    if (this.shot) {
      Object.assign(this, { x: this.shot.x, y: this.shot.y, z: this.shot.z, yaw: this.shot.yaw, pitch: this.shot.pitch, fov: this.shot.fov });
      this.inside = this.scoped = false;
      this.shaken(0.5);
      return;
    }

    this.scoped = def?.scope === true && this.ads > 0.82 && !a.dead;
    this.inside = p.firstPerson && !p.car && !a.dead && !a.rag;
    if (p.car) {
      this.drive(dt);
      return;
    }

    this.px = damp(this.px, a.x, 24, dt);
    this.pz = damp(this.pz, a.z, 24, dt);
    this.py = damp(this.py, a.y, 13, dt);
    this.yaw = p.yaw;
    this.pitch = p.pitch;
    if (this.inside || this.scoped) {
      const bob = this.scoped ? 0 : clamp01(a.speed / 5) * (1 - k * 0.8) * 0.035;
      this.x = a.x;
      this.z = a.z;
      this.y = this.py + (a.eyeY - a.y) + 0.05 + Math.abs(Math.sin(a.phase)) * bob;
      this.fov = lerp(this.baseFov + 4, def ? def.fov : this.baseFov, k);
      this.shaken(this.scoped ? 0.35 : 0.8);
      return;
    }

    this.side = damp(this.side, p.shoulder, 9, dt);
    const sprint = clamp01((a.speed - 5) / 1.6) * (1 - k);
    const s = Math.sin(this.yaw);
    const c = Math.cos(this.yaw);
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    const head = this.py + lerp(1.62, 1.5, k) - 0.46 * a.crouch - (a.roll > 0 ? 0.35 : 0);
    // Pivot over the shoulder first, then pull back; each leg stops at walls.
    const off = lerp(0.52, 0.78, k) * this.side;
    const lx = -c * off;
    const lz = s * off;
    const w = Math.hypot(lx, lz) || 1;
    const h1 = sim.world.raycast(this.px, head, this.pz, lx / w, 0, lz / w, w + 0.2);
    const free = Math.max(0.05, Math.min(w, h1.kind === 'none' ? w : h1.t - 0.2));
    const ox = this.px + (lx / w) * free;
    const oz = this.pz + (lz / w) * free;
    const want = lerp(3.5 + sprint * 0.5, 2, k) + (a.dead ? 2 : 0);
    const bx = -s * cp;
    const by = -sp;
    const bz = -c * cp;
    let hit = want;
    for (const [u, v] of PROBES) {
      const qx = ox - c * u;
      const qy = head + v;
      const qz = oz + s * u;
      const h = sim.world.raycast(qx, qy, qz, bx, by, bz, want + 0.25);
      if (h.kind !== 'none') hit = Math.min(hit, h.t - 0.25);
    }
    hit = Math.max(0.35, hit);
    this.dist = hit < this.dist ? hit : damp(this.dist, hit, 7, dt);
    this.x = ox + bx * this.dist;
    this.y = head + by * this.dist + 0.06;
    this.z = oz + bz * this.dist;
    const near = def ? Math.max(def.fov, 46) : this.baseFov;
    this.fov = lerp(this.baseFov + sprint * 5, near, k);
    this.shaken(1);
  }

  private drive(dt: number): void {
    const { sim } = this;
    const p = sim.player;
    const v = p.car;
    if (!v) return;
    const speed = Math.hypot(v.vx, v.vz);
    const going = speed > 3 ? Math.atan2(v.vx, v.vz) : v.yaw + (v.speed < -1 ? Math.PI : 0);
    // Drift back behind the car once the mouse has been still for a moment.
    if (this.idle > 0.9 && speed > 2.5 && !p.wantAim) {
      const swing = wrapAngle(going - v.yaw) * 0.55;
      const target = v.speed < -1.5 ? v.yaw : v.yaw + clamp(swing, -0.6, 0.6);
      const rate = Math.min(4.2, 0.8 + speed * 0.12) * clamp01((this.idle - 0.9) * 1.5);
      p.yaw = dampAngle(p.yaw, target, rate, dt);
      p.pitch = damp(p.pitch, -0.13 + v.pitch * -0.5, rate * 0.7, dt);
    }
    this.yaw = p.yaw;
    this.pitch = p.pitch;
    const fast = clamp01(speed / 45);
    if (p.firstPerson) {
      this.inside = false;
      const f = v.spec.hl * 0.12 + v.spec.cab;
      this.x = v.x + v.fx * f;
      this.y = v.y + v.spec.h + 0.35 + v.heave;
      this.z = v.z + v.fz * f;
      this.fov = this.baseFov + 4 + fast * 14;
      this.shaken(1);
      return;
    }
    this.px = damp(this.px, v.x, 30, dt);
    this.pz = damp(this.pz, v.z, 30, dt);
    this.py = damp(this.py, v.y, 10, dt);
    const s = Math.sin(this.yaw);
    const c = Math.cos(this.yaw);
    const cp = Math.cos(this.pitch);
    const top = this.py + v.spec.h + 0.55;
    const want = v.spec.hl + (p.wantAim ? 2.6 : 3.9) + fast * 1.6;
    let hit = want;
    for (const [u, w] of PROBES) {
      const h = sim.world.raycast(this.px - c * u, top + w, this.pz + s * u, -s * cp, -Math.sin(this.pitch), -c * cp, want + 0.3);
      if (h.kind !== 'none') hit = Math.min(hit, h.t - 0.3);
    }
    hit = Math.max(1.2, hit);
    this.dist = hit < this.dist ? hit : damp(this.dist, hit, 6, dt);
    this.x = this.px - s * cp * this.dist;
    this.y = top - Math.sin(this.pitch) * this.dist;
    this.z = this.pz - c * cp * this.dist;
    this.fov = this.baseFov + fast * 17 - (p.wantAim ? 8 : 0);
    this.shaken(1);
    if (speed > 34) this.y += Math.sin(this.t * 47) * 0.006 * (speed - 34) * 0.1;
  }

  private shaken(k: number): void {
    const q = this.sim.fx.trauma ** 2 * k * this.sim.settings.shake;
    this.roll = Math.sin(this.t * 31) * 0.045 * q;
    if (q <= 0.0004) return;
    this.yaw += Math.sin(this.t * 37.7) * 0.03 * q;
    this.pitch += Math.cos(this.t * 43.1) * 0.03 * q;
    this.x += Math.sin(this.t * 51.3) * 0.12 * q;
    this.y += Math.cos(this.t * 47.9) * 0.12 * q;
  }

  /** Unit view direction. */
  dir(): [number, number, number] {
    const cp = Math.cos(this.pitch);
    return [Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp];
  }
}

const PROBES = [[0, 0], [0.22, 0.14], [-0.22, 0.14], [0, -0.2]];
