import { hash2 } from '../core/math';
import type { Actor } from '../game/actor';
import type { VoxelBatch } from '../gfx/batch';
import type { Gfx } from '../gfx/gfx';
import { meshModel } from '../voxel/mesher';
import { VoxelModel } from '../voxel/model';
import { C, palettes } from '../voxel/palette';
import { rayVoxels, type VoxelHit } from '../voxel/raycast';
import { BUILDING_SCALE, BUILDING_STEPS, type BuildingDef } from './buildings';
import { occlusionMap, Plan, TILE, WATER_Y, WORLD, baseHeight, type Placement } from './plan';
import { createProps, type Surface } from './props';

export interface StaticDef {
  id: string;
  model: VoxelModel;
  scale: number;
  surf: Surface;
  draw: number;
  solid: boolean;
  snap: number;
  chips: boolean;
  volatile: boolean;
  shadow: boolean;
  building: boolean;
  rows: number[];
  px: number;
  /** Voxel layers buried below ground level. */
  py: number;
  pz: number;
  /** Solid voxels when intact, used to decide when a prop falls apart. */
  mass: number;
  batch: VoxelBatch | null;
  lod: VoxelBatch | null;
}

export interface Static {
  id: number;
  def: StaticDef;
  x: number;
  y: number;
  z: number;
  rot: number;
  c: number;
  s: number;
  row: number;
  district: number;
  seed: number;
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  gone: boolean;
  /** Shared with the design until something breaks a piece off. */
  model: VoxelModel;
  own: VoxelBatch | null;
  dirty: boolean;
  hp: number;
  stamp: number;
  m: Float32Array;
  lm: Float32Array | null;
  lamp: number;
}

export interface RayHit {
  t: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  kind: 'none' | 'ground' | 'water' | 'static';
  st: Static | null;
  vx: number;
  vy: number;
  vz: number;
  color: number;
  surf: Surface;
}

export interface Debris {
  x: number;
  y: number;
  z: number;
  size: number;
  r: number;
  g: number;
  b: number;
}

/** A prop knocked off its base, moved by the effects system but drawn with its own kind. */
export interface Loose {
  def: StaticDef;
  row: number;
  district: number;
  seed: number;
  m: Float32Array;
}

const CELL = 16;
const GRID = Math.ceil(WORLD / CELL);
const DRAW_CELL = 64;
const DRAW_GRID = Math.ceil(WORLD / DRAW_CELL);
const LAMP_N = 480;
const COS = [1, 0, -1, 0];
const SIN = [0, 1, 0, -1];

/** Adds a stone base below ground so houses can stand on a slope. */
function withBase(def: BuildingDef, layers: number): BuildingDef {
  const a = def.model;
  const m = new VoxelModel(a.sx, a.sy + layers, a.sz);
  m.data.set(a.data, a.sx * a.sz * layers);
  for (let z = 0; z < a.sz; z++) for (let x = 0; x < a.sx; x++) if (a.get(x, 0, z)) m.box(x, 0, z, 1, layers, 1, C.stoneD);
  return { ...def, model: m };
}

const SUNK: Record<string, number> = { house1: 5, house2: 5, house3: 5, house4: 5, kiln: 5, radiohut: 6 };

/** The city as physical things: terrain, buildings and props, with collision, rays and damage. */
export class World {
  readonly defs = new Map<string, StaticDef>();
  readonly statics: Static[] = [];
  readonly loose: Loose[] = [];
  plan!: Plan;
  /** 1 where a person cannot walk. */
  blocked: Uint8Array = new Uint8Array(0);
  /** Electricity per district, 0-1. */
  readonly power = new Float32Array(8).fill(1);
  /** Called for each voxel knocked loose. */
  onDebris: (d: Debris) => void = () => {};
  /** Called when a prop is knocked off its base. */
  onSnap: (st: Static, vx: number, vz: number) => void = () => {};
  /** Called when a fuel drum or pump goes up, with whoever set it off. */
  onVolatile: (x: number, y: number, z: number, by: Actor | null) => void = () => {};

  private readonly grid: number[][] = [];
  private readonly drawCells: { ids: number[]; x: number; y: number; z: number; r: number; d: number; seen: boolean; shade: boolean }[] = [];
  private readonly order: number[] = [];
  private readonly lampCells: number[][] = [];
  private readonly lampDead = new Set<number>();
  private readonly dirty: Static[] = [];
  private readonly owned: Static[] = [];
  private query = 0;
  private gfx: Gfx | null = null;
  private lampTex: Uint8Array | null = null;
  private lampStale = false;
  private lampWait = 0;
  private readonly vh: VoxelHit = { t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, color: 0 };
  readonly hit: RayHit = { t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, kind: 'none', st: null, vx: 0, vy: 0, vz: 0, color: 0, surf: 'stone' };

  /** Builds everything. Yields between steps so the page can show progress. */
  *build(gfx: Gfx | null): Generator<string, void, void> {
    this.gfx = gfx;
    let n = 0;
    for (const step of BUILDING_STEPS) {
      let def = step();
      const sink = SUNK[def.id] ?? 0;
      if (sink) def = withBase(def, sink);
      const d: StaticDef = {
        id: def.id, model: def.model, scale: BUILDING_SCALE, surf: 'stone', draw: 900, solid: true, snap: Infinity, chips: false, volatile: false,
        shadow: true, building: true, rows: def.rows, px: def.model.sx / 2, py: sink, pz: def.model.sz / 2, mass: 0, batch: null, lod: null,
      };
      if (gfx) {
        d.batch = gfx.batch(def.model, { grounded: true });
        d.lod = gfx.batch(def.model.half(), { flat: true, shadow: false });
      }
      this.defs.set(d.id, d);
      if (++n % 4 === 0) yield 'Raising buildings';
    }
    for (const p of createProps()) {
      const d: StaticDef = {
        id: p.id, model: p.model, scale: p.scale, surf: p.surf, draw: p.draw, solid: p.solid, snap: p.snap ?? Infinity, chips: p.chips ?? false,
        volatile: p.volatile ?? false, shadow: p.shadow ?? true, building: false, rows: p.rows, px: p.model.sx / 2, py: 0, pz: p.pivotZ ?? p.model.sz / 2,
        mass: p.model.count(), batch: null, lod: null,
      };
      if (gfx) {
        d.batch = gfx.batch(p.model, { grounded: true });
        // Detailed props get a coarser copy for the distance, unless that would change their outline.
        const far = p.model.half();
        const kept = (far.count() * 8) / d.mass;
        if (d.batch.quads > 90 && kept > 0.8 && kept < 1.35) d.lod = gfx.batch(far, { flat: true, shadow: false });
      }
      this.defs.set(d.id, d);
    }
    yield 'Laying streets';
    const sizes = new Map([...this.defs].map(([id, d]) => [id, {
      wide: d.model.sx * d.scale, deep: d.model.sz * d.scale, tall: d.model.sy * d.scale, looks: d.rows.length,
    }]));
    this.plan = new Plan(sizes);
    yield 'Placing props';
    for (let i = 0; i < GRID * GRID; i++) this.grid.push([]);
    for (let i = 0; i < DRAW_GRID * DRAW_GRID; i++) this.drawCells.push({ ids: [], x: 0, y: 0, z: 0, r: 0, d: 0, seen: false, shade: false });
    for (const p of this.plan.placements) this.add(p);
    this.finishCells();
    this.blocked = this.walkMap();
    yield 'Wiring the grid';
  }

  /** Tiles covered by tall solid things, for ground shading. */
  occlusion(): Uint8Array {
    const solid = new Uint8Array(WORLD * WORLD);
    for (const st of this.statics) {
      if (!st.def.building && st.def.id !== 'container' && st.def.id !== 'tank') continue;
      this.eachColumn(st, 0.3, 1.4, (i) => (solid[i] = 1));
    }
    return occlusionMap(this.plan, solid);
  }

  add(p: Placement): Static {
    const def = this.defs.get(p.def);
    if (!def) throw new Error('Unknown design ' + p.def);
    const { model, scale } = def;
    const c = COS[p.rot];
    const s = SIN[p.rot];
    // Corners of the footprint, turned with the placement.
    const ax = -def.px * scale;
    const bx = (model.sx - def.px) * scale;
    const az = -def.pz * scale;
    const bz = (model.sz - def.pz) * scale;
    const wx0 = ax * c + az * s;
    const wx1 = bx * c + bz * s;
    const wz0 = -ax * s + az * c;
    const wz1 = -bx * s + bz * c;
    const st: Static = {
      id: this.statics.length, def, x: p.x, y: p.y, z: p.z, rot: p.rot, c, s, row: def.rows[p.look % def.rows.length], district: p.district, seed: p.seed,
      x0: p.x + Math.min(wx0, wx1), x1: p.x + Math.max(wx0, wx1), z0: p.z + Math.min(wz0, wz1), z1: p.z + Math.max(wz0, wz1), y0: p.y - def.py * scale, y1: p.y + (model.sy - def.py) * scale,
      gone: false, model, own: null, dirty: false, hp: def.volatile ? 45 : 100, stamp: 0, m: matrix(p.x, p.y, p.z, c, s, scale, def.px, def.py, def.pz), lm: null, lamp: p.lamp ?? -1,
    };
    if (def.building || def.lod) st.lm = matrix(p.x, p.y, p.z, c, s, scale * 2, def.px / 2, def.py / 2, def.pz / 2);
    this.statics.push(st);
    for (let z = cell(st.z0); z <= cell(st.z1); z++) for (let x = cell(st.x0); x <= cell(st.x1); x++) this.grid[x + z * GRID].push(st.id);
    const dc = Math.min(DRAW_GRID - 1, Math.floor(p.x / DRAW_CELL)) + Math.min(DRAW_GRID - 1, Math.floor(p.z / DRAW_CELL)) * DRAW_GRID;
    this.drawCells[dc].ids.push(st.id);
    return st;
  }

  private finishCells(): void {
    for (const cellInfo of this.drawCells) {
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      for (const id of cellInfo.ids) {
        const s = this.statics[id];
        x0 = Math.min(x0, s.x0);
        y0 = Math.min(y0, s.y0);
        z0 = Math.min(z0, s.z0);
        x1 = Math.max(x1, s.x1);
        y1 = Math.max(y1, s.y1);
        z1 = Math.max(z1, s.z1);
      }
      cellInfo.x = (x0 + x1) / 2;
      cellInfo.y = (y0 + y1) / 2;
      cellInfo.z = (z0 + z1) / 2;
      cellInfo.r = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2;
    }
    for (let i = 0; i < DRAW_GRID * DRAW_GRID; i++) this.lampCells.push([]);
    this.plan.lamps.forEach((l, i) => {
      if (l.post) this.lampCells[Math.floor(l.x / DRAW_CELL) + Math.floor(l.z / DRAW_CELL) * DRAW_GRID].push(i);
    });
  }

  /** Visits every ground tile under solid voxels between two heights above the base. */
  private eachColumn(st: Static, lo: number, hi: number, fn: (tile: number) => void): void {
    const { model, scale, px, py, pz } = st.def;
    const base = this.plan.surface(st.x, st.z);
    const l0 = Math.max(0, Math.floor((base + lo - st.y) / scale + py));
    const l1 = Math.min(model.sy - 1, Math.floor((base + hi - st.y) / scale + py));
    if (l1 < l0) return;
    for (let vz = 0; vz < model.sz; vz++) {
      for (let vx = 0; vx < model.sx; vx++) {
        let any = false;
        for (let vy = l0; vy <= l1 && !any; vy++) any = model.data[vx + model.sx * (vz + model.sz * vy)] !== 0;
        if (!any) continue;
        const lx = (vx + 0.5 - px) * scale;
        const lz = (vz + 0.5 - pz) * scale;
        const wx = Math.floor(st.x + lx * st.c + lz * st.s);
        const wz = Math.floor(st.z - lx * st.s + lz * st.c);
        if (wx >= 0 && wz >= 0 && wx < WORLD && wz < WORLD) fn(wx + wz * WORLD);
      }
    }
  }

  private walkMap(): Uint8Array {
    const out = new Uint8Array(WORLD * WORLD);
    for (let i = 0; i < out.length; i++) if (this.plan.tiles[i] === TILE.WATER) out[i] = 1;
    for (const st of this.statics) if (st.def.solid) this.eachColumn(st, 0.45, 1.5, (i) => (out[i] = 1));
    return out;
  }

  isBlocked(x: number, z: number): boolean {
    if (x < 0 || z < 0 || x >= WORLD || z >= WORLD) return true;
    return this.blocked[Math.floor(x) + Math.floor(z) * WORLD] === 1;
  }

  surface(x: number, z: number): number {
    return this.plan.surface(x, z);
  }

  inWater(x: number, y: number, z: number): boolean {
    return y < WATER_Y - 0.2 && this.plan.surface(x, z) < WATER_Y - 0.8;
  }

  /** True if any solid voxel overlaps the box. */
  boxHit(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
    const cx0 = cell(x0);
    const cx1 = cell(x1);
    const cz0 = cell(z0);
    const cz1 = cell(z1);
    for (let gz = cz0; gz <= cz1; gz++) {
      for (let gx = cx0; gx <= cx1; gx++) {
        const list = this.grid[gx + gz * GRID];
        for (let i = 0; i < list.length; i++) {
          const st = this.statics[list[i]];
          if (st.gone || !st.def.solid || x1 <= st.x0 || x0 >= st.x1 || z1 <= st.z0 || z0 >= st.z1 || y1 <= st.y0 || y0 >= st.y1) continue;
          if (voxelsInBox(st, x0, y0, z0, x1, y1, z1)) return true;
        }
      }
    }
    return false;
  }

  /** Highest thing to stand on under a footprint, looking down from just above y. */
  support(x: number, z: number, r: number, y: number, depth = 1.2): number {
    let best = this.plan.surface(x, z);
    const list = this.grid[cell(x) + cell(z) * GRID];
    for (let i = 0; i < list.length; i++) {
      const st = this.statics[list[i]];
      if (st.gone || !st.def.solid || x + r <= st.x0 || x - r >= st.x1 || z + r <= st.z0 || z - r >= st.z1 || y + 0.35 < st.y0 || y - depth > st.y1) continue;
      const { scale, px, py, pz } = st.def;
      const m = st.model;
      const dx = x - st.x;
      const dz = z - st.z;
      const lx = (dx * st.c - dz * st.s) / scale + px;
      const lz = (dx * st.s + dz * st.c) / scale + pz;
      const rr = r / scale;
      const vx0 = Math.max(0, Math.floor(lx - rr));
      const vx1 = Math.min(m.sx - 1, Math.floor(lx + rr));
      const vz0 = Math.max(0, Math.floor(lz - rr));
      const vz1 = Math.min(m.sz - 1, Math.floor(lz + rr));
      const top = Math.min(m.sy - 1, Math.floor((y + 0.35 - st.y) / scale + py) - 1);
      const low = Math.max(0, Math.floor((y - depth - st.y) / scale + py));
      scan: for (let vy = top; vy >= low; vy--) {
        const h = st.y + (vy + 1 - py) * scale;
        if (h <= best) break;
        for (let vz = vz0; vz <= vz1; vz++) {
          for (let vx = vx0; vx <= vx1; vx++) {
            if (m.data[vx + m.sx * (vz + m.sz * vy)]) {
              best = h;
              break scan;
            }
          }
        }
      }
    }
    return best;
  }

  /** Casts a ray against terrain and statics. The returned object is reused by the next call. */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, skipGround = false): RayHit {
    const h = this.hit;
    h.kind = 'none';
    h.st = null;
    h.t = max;
    if (!skipGround) this.rayGround(ox, oy, oz, dx, dy, dz, max);
    const q = ++this.query;
    // Walk the broad-phase grid along the ray.
    let gx = cell(ox);
    let gz = cell(oz);
    const sx = dx > 0 ? 1 : -1;
    const sz = dz > 0 ? 1 : -1;
    const ax = dx !== 0 ? Math.abs(CELL / dx) : Infinity;
    const az = dz !== 0 ? Math.abs(CELL / dz) : Infinity;
    let tx = dx !== 0 ? ((gx + (dx > 0 ? 1 : 0)) * CELL - ox) / dx : Infinity;
    let tz = dz !== 0 ? ((gz + (dz > 0 ? 1 : 0)) * CELL - oz) / dz : Infinity;
    let t = 0;
    while (t < h.t) {
      const list = this.grid[gx + gz * GRID];
      for (let i = 0; i < list.length; i++) {
        const st = this.statics[list[i]];
        if (st.stamp === q || st.gone || !st.def.solid) continue;
        st.stamp = q;
        this.rayStatic(st, ox, oy, oz, dx, dy, dz);
      }
      if (tx < tz) {
        t = tx;
        tx += ax;
        gx += sx;
        if (gx < 0 || gx >= GRID) break;
      } else {
        t = tz;
        tz += az;
        gz += sz;
        if (gz < 0 || gz >= GRID) break;
      }
    }
    if (h.kind !== 'none') {
      h.x = ox + dx * h.t;
      h.y = oy + dy * h.t;
      h.z = oz + dz * h.t;
    }
    return h;
  }

  /** True when nothing solid blocks the line between two points. */
  clear(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (l < 0.01) return true;
    return this.raycast(ax, ay, az, dx / l, dy / l, dz / l, l - 0.05).kind === 'none';
  }

  private rayStatic(st: Static, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): void {
    const h = this.hit;
    const { scale, px, py, pz } = st.def;
    const k = 1 / scale;
    const rx = ox - st.x;
    const rz = oz - st.z;
    const vh = this.vh;
    if (!rayVoxels(
      st.model,
      (rx * st.c - rz * st.s) * k + px, (oy - st.y) * k + py, (rx * st.s + rz * st.c) * k + pz,
      (dx * st.c - dz * st.s) * k, dy * k, (dx * st.s + dz * st.c) * k,
      h.t, vh,
    )) return;
    h.kind = 'static';
    h.t = vh.t;
    h.st = st;
    h.vx = vh.x;
    h.vy = vh.y;
    h.vz = vh.z;
    h.nx = vh.nx * st.c + vh.nz * st.s;
    h.ny = vh.ny;
    h.nz = -vh.nx * st.s + vh.nz * st.c;
    h.color = vh.color;
    h.surf = surfaceOf(st.def, st.row, vh.color);
  }

  private rayGround(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): void {
    const TOP = 15.6;
    let t = 0;
    if (oy > TOP) {
      if (dy >= 0) return;
      t = (oy - TOP) / -dy;
    }
    let prev = t;
    while (t < max) {
      t = Math.min(max, t + 1.5);
      const y = oy + dy * t;
      const g = this.plan.surface(ox + dx * t, oz + dz * t);
      if (y <= Math.max(g, WATER_Y)) {
        let lo = prev;
        let hi = t;
        for (let i = 0; i < 9; i++) {
          const mid = (lo + hi) / 2;
          const mg = Math.max(this.plan.surface(ox + dx * mid, oz + dz * mid), WATER_Y);
          if (oy + dy * mid <= mg) hi = mid;
          else lo = mid;
        }
        const h = this.hit;
        const gx = ox + dx * hi;
        const gz = oz + dz * hi;
        const tile = this.plan.tile(gx, gz);
        h.kind = this.plan.surface(gx, gz) < WATER_Y ? 'water' : 'ground';
        h.t = hi;
        h.nx = 0;
        h.ny = 1;
        h.nz = 0;
        h.surf = h.kind === 'water' ? 'water' : tile === TILE.GRASS || tile === TILE.DIRT || tile === TILE.SAND ? 'dirt' : 'stone';
        return;
      }
      if (dy >= 0 && y > TOP) return;
      prev = t;
    }
  }

  /** Statics whose bounds overlap a circle on the ground. */
  near(x: number, z: number, r: number, fn: (st: Static) => void): void {
    const q = ++this.query;
    for (let gz = cell(z - r); gz <= cell(z + r); gz++) {
      for (let gx = cell(x - r); gx <= cell(x + r); gx++) {
        for (const id of this.grid[gx + gz * GRID]) {
          const st = this.statics[id];
          if (st.stamp === q || st.gone) continue;
          st.stamp = q;
          if (x + r > st.x0 && x - r < st.x1 && z + r > st.z0 && z - r < st.z1) fn(st);
        }
      }
    }
  }

  /** Bullet damage at the last ray hit: chips small props and sets off fuel. */
  damageHit(h: RayHit, damage: number, by: Actor | null = null): void {
    const st = h.st;
    if (!st) return;
    if (st.def.volatile) {
      st.hp -= damage;
      if (st.hp <= 0) this.burst(st, by);
      return;
    }
    if (!st.def.chips) return;
    this.carve(st, h.x - h.nx * 0.02, h.y - h.ny * 0.02, h.z - h.nz * 0.02, st.def.scale * (damage > 60 ? 2.4 : damage > 30 ? 1.5 : 1.05), 5);
  }

  private burst(st: Static, by: Actor | null): void {
    if (st.gone) return;
    this.remove(st);
    this.onVolatile(st.x, (st.y0 + st.y1) / 2, st.z, by);
  }

  /** Blast: opens holes in buildings, shreds props and chains through fuel. */
  explode(x: number, y: number, z: number, r: number, by: Actor | null = null): void {
    const hit: Static[] = [];
    this.near(x, z, r * 1.6, (st) => hit.push(st));
    for (const st of hit) {
      if (st.gone || y + r * 1.6 < st.y0 || y - r * 1.6 > st.y1) continue;
      if (st.def.volatile) {
        st.hp = 0;
        this.burst(st, by);
      } else if (st.def.snap < 14 && Math.hypot(st.x - x, st.z - z) < r) {
        this.snap(st, (st.x - x) * 3, (st.z - z) * 3);
      } else if (!st.def.chips && !st.def.building && st.def.surf === 'leaf') {
        continue;
      } else {
        this.carve(st, x, y, z, st.def.building ? r * 0.55 : r * 0.6, st.def.building ? 34 : 12);
      }
    }
  }

  /** Removes voxels in a ragged sphere and reports some of them as debris. */
  carve(st: Static, x: number, y: number, z: number, r: number, maxDebris: number): number {
    const { scale, px, py, pz } = st.def;
    const m0 = st.model;
    const lx = ((x - st.x) * st.c - (z - st.z) * st.s) / scale + px;
    const lz = ((x - st.x) * st.s + (z - st.z) * st.c) / scale + pz;
    const ly = (y - st.y) / scale + py;
    const rr = r / scale;
    let cut = 0;
    let shown = 0;
    let m = m0;
    for (let vy = Math.max(0, Math.floor(ly - rr)); vy <= Math.min(m0.sy - 1, ly + rr); vy++) {
      for (let vz = Math.max(0, Math.floor(lz - rr)); vz <= Math.min(m0.sz - 1, lz + rr); vz++) {
        for (let vx = Math.max(0, Math.floor(lx - rr)); vx <= Math.min(m0.sx - 1, lx + rr); vx++) {
          const c = m.data[vx + m.sx * (vz + m.sz * vy)];
          if (!c) continue;
          const d = Math.hypot(vx + 0.5 - lx, vy + 0.5 - ly, vz + 0.5 - lz) / rr;
          if (d > 0.78 + 0.22 * hash2(vx * 13 + vy, vz * 7 + st.id)) continue;
          if (m === m0 && st.model === st.def.model) {
            m = m0.clone();
            st.model = m;
          }
          m.data[vx + m.sx * (vz + m.sz * vy)] = 0;
          cut++;
          if (shown < maxDebris && hash2(vx + cut, vz + vy * 3) < 0.6) {
            shown++;
            const wx = (vx + 0.5 - px) * scale;
            const wz = (vz + 0.5 - pz) * scale;
            const [cr, cg, cb] = palettes.read(st.row, c);
            this.onDebris({ x: st.x + wx * st.c + wz * st.s, y: st.y + (vy + 0.5 - py) * scale, z: st.z - wx * st.s + wz * st.c, size: Math.min(0.42, scale * 0.95), r: cr, g: cg, b: cb });
          }
        }
      }
    }
    if (cut === 0) return 0;
    if (!st.def.building && st.def.mass > 0 && st.model.count() < st.def.mass * 0.42) {
      this.shatter(st);
      return cut;
    }
    if (!st.dirty) {
      st.dirty = true;
      this.dirty.push(st);
    }
    return cut;
  }

  /** Breaks what is left of a prop into loose voxels. */
  shatter(st: Static): void {
    if (st.gone) return;
    const { scale, px, py, pz } = st.def;
    const m = st.model;
    const every = Math.max(1, Math.floor(m.count() / 26));
    let k = 0;
    for (let i = 0; i < m.data.length; i++) {
      const c = m.data[i];
      if (!c || k++ % every !== 0) continue;
      const vx = i % m.sx;
      const vz = Math.floor(i / m.sx) % m.sz;
      const vy = Math.floor(i / (m.sx * m.sz));
      const wx = (vx + 0.5 - px) * scale;
      const wz = (vz + 0.5 - pz) * scale;
      const [r, g, b] = palettes.read(st.row, c);
      this.onDebris({ x: st.x + wx * st.c + wz * st.s, y: st.y + (vy + 0.5 - py) * scale, z: st.z - wx * st.s + wz * st.c, size: Math.max(0.12, scale), r, g, b });
    }
    this.remove(st);
  }

  /** Knocks a prop off its base. */
  snap(st: Static, vx: number, vz: number, by: Actor | null = null): void {
    if (st.gone) return;
    if (st.def.volatile) {
      this.burst(st, by);
      return;
    }
    this.remove(st);
    this.onSnap(st, vx, vz);
  }

  remove(st: Static): void {
    st.gone = true;
    if (st.own) {
      st.own.dispose();
      st.own = null;
    }
    if (st.def.solid) this.eachColumn(st, 0.45, 1.5, (i) => (this.blocked[i] = 0));
    if (st.lamp >= 0) {
      this.lampDead.add(st.lamp);
      this.lampStale = true;
    }
  }

  setPower(district: number, on: number): void {
    if (this.power[district] === on) return;
    this.power[district] = on;
    this.lampStale = true;
    this.lampWait = 0;
  }

  /** Top-down map of all street and shop light, with terrain height in alpha. */
  bakeLamps(): Uint8Array {
    const n = LAMP_N;
    const k = WORLD / n;
    const acc = new Float32Array(n * n * 3);
    this.plan.lamps.forEach((l, i) => {
      const p = this.power[l.district];
      if (p <= 0 || this.lampDead.has(i)) return;
      const r = l.r;
      for (let z = Math.max(0, Math.floor((l.z - r) / k)); z <= Math.min(n - 1, (l.z + r) / k); z++) {
        for (let x = Math.max(0, Math.floor((l.x - r) / k)); x <= Math.min(n - 1, (l.x + r) / k); x++) {
          const d = Math.hypot((x + 0.5) * k - l.x, (z + 0.5) * k - l.z) / r;
          if (d >= 1) continue;
          const a = (1 - d) * (1 - d) * 1.5 * p;
          const o = (x + z * n) * 3;
          acc[o] += l.color[0] * a;
          acc[o + 1] += l.color[1] * a;
          acc[o + 2] += l.color[2] * a;
        }
      }
    });
    const out = this.lampTex ?? new Uint8Array(n * n * 4);
    for (let i = 0; i < n * n; i++) {
      out[i * 4] = Math.min(255, Math.sqrt(acc[i * 3] / 5) * 255);
      out[i * 4 + 1] = Math.min(255, Math.sqrt(acc[i * 3 + 1] / 5) * 255);
      out[i * 4 + 2] = Math.min(255, Math.sqrt(acc[i * 3 + 2] / 5) * 255);
      if (!this.lampTex) out[i * 4 + 3] = Math.max(0, Math.min(255, (baseHeight(((i % n) + 0.5) * k, (Math.floor(i / n) + 0.5) * k) / 32) * 255));
    }
    this.lampTex = out;
    return out;
  }

  /** Rebuilds broken meshes a few at a time and refreshes the light map when power changed. */
  update(dt: number, camX: number, camZ: number): boolean {
    for (let i = 0; i < 2 && this.dirty.length > 0; i++) {
      const st = this.dirty.shift() as Static;
      st.dirty = false;
      if (st.gone || !this.gfx) continue;
      if (st.own) {
        st.own.remesh(meshModel(st.model, { grounded: true }));
      } else {
        st.own = this.gfx.batch(st.model, { grounded: true, cap: 1 });
        this.owned.push(st);
      }
    }
    // Damaged props far away go back to new, so broken pieces never pile up.
    if (this.owned.length > 48) {
      const k = this.owned.findIndex((s) => s.gone || Math.hypot(s.x - camX, s.z - camZ) > 130);
      if (k >= 0) {
        const st = this.owned.splice(k, 1)[0];
        st.own?.dispose();
        st.own = null;
        if (!st.gone) st.model = st.def.model;
      }
    }
    this.lampWait -= dt;
    if (this.lampStale && this.lampWait <= 0) {
      this.lampStale = false;
      this.lampWait = 0.25;
      if (this.lampTex) {
        this.bakeLamps();
        return true;
      }
    }
    return false;
  }

  /** Queues everything visible from the camera, plus nearby shadow casters. */
  draw(gfx: Gfx, cx: number, cz: number, night: number): void {
    const far = gfx.quality.draw;
    const scale = far / 520;
    const { detail } = gfx.quality;
    const shades = gfx.shadowsOn;
    for (const d of this.defs.values()) {
      d.batch?.begin();
      d.lod?.begin();
    }
    for (const st of this.owned) st.own?.begin();
    // Near to far, so whatever is hidden behind something closer is never shaded.
    const order = this.order;
    order.length = 0;
    for (let i = 0; i < this.drawCells.length; i++) {
      const c = this.drawCells[i];
      if (c.ids.length === 0) continue;
      c.d = Math.hypot(c.x - cx, c.z - cz);
      c.seen = c.d - c.r < far && gfx.sphereVisible(c.x, c.y, c.z, c.r);
      c.shade = shades && gfx.sphereShades(c.x, c.y, c.z, c.r);
      if (c.seen || c.shade) order.push(i);
    }
    order.sort((a, b) => this.drawCells[a].d - this.drawCells[b].d);
    for (const i of order) {
      const c = this.drawCells[i];
      const { seen, shade } = c;
      const dc = c.d - c.r;
      for (let k = 0; k < c.ids.length; k++) {
        const st = this.statics[c.ids[k]];
        if (st.gone) continue;
        const d = st.def;
        const mx = (st.x0 + st.x1) / 2;
        const my = (st.y0 + st.y1) / 2;
        const mz = (st.z0 + st.z1) / 2;
        const r = Math.hypot(st.x1 - st.x0, st.y1 - st.y0, st.z1 - st.z0) / 2;
        const dist = Math.hypot(st.x - cx, st.z - cz);
        if (seen && dist < Math.min(far, d.draw * scale) && gfx.sphereVisible(mx, my, mz, r)) {
          const small = st.own === null && d.lod !== null && st.lm !== null && dist > (d.building ? detail : detail * 0.8);
          const b = small ? d.lod : st.own ?? d.batch;
          if (b) {
            const edge = Math.max(1, dist - r);
            if (b.n === 0 || edge < b.near) b.near = edge;
            b.push(small && st.lm ? st.lm : st.m, 0, st.row, st.district, st.seed, 0);
          }
        }
        if (shade && d.shadow && gfx.sphereShades(mx, my, mz, r)) (st.own ?? d.batch)?.pushShadow(st.m, 0);
      }
      if (seen && night > 0.05 && dc < 170) {
        for (const li of this.lampCells[i]) {
          const l = this.plan.lamps[li];
          const p = this.power[l.district];
          if (p <= 0 || this.lampDead.has(li) || Math.hypot(l.x - cx, l.z - cz) > 170) continue;
          gfx.glow(l.x, this.plan.surface(l.x, l.z) + 5.75, l.z, 1.5, l.color[0], l.color[1], l.color[2], 0.55 * night * p);
        }
      }
    }
    for (const l of this.loose) {
      if (!l.def.batch) continue;
      scaled(LOOSE, l.m, l.def);
      l.def.batch.push(LOOSE, 0, l.row, l.district, l.seed, 0);
      l.def.batch.pushShadow(LOOSE, 0);
    }
    for (const d of this.defs.values()) {
      d.batch?.end();
      d.lod?.end();
    }
    for (const st of this.owned) st.own?.end();
  }
}

const LOOSE = new Float32Array(16);

/** Rigid matrix to voxel space of a design, pivoting at its base. */
function scaled(out: Float32Array, m: Float32Array, d: StaticDef): void {
  const k = d.scale;
  for (let i = 0; i < 12; i++) out[i] = i % 4 === 3 ? 0 : m[i] * k;
  for (let i = 0; i < 3; i++) out[12 + i] = m[12 + i] - k * (m[i] * d.px + m[4 + i] * d.py + m[8 + i] * d.pz);
  out[15] = 1;
}

function cell(v: number): number {
  const c = Math.floor(v / CELL);
  return c < 0 ? 0 : c >= GRID ? GRID - 1 : c;
}

function matrix(x: number, y: number, z: number, c: number, s: number, k: number, px: number, py: number, pz: number): Float32Array {
  return new Float32Array([
    c * k, 0, -s * k, 0, 0, k, 0, 0, s * k, 0, c * k, 0,
    x - k * (c * px + s * pz), y - k * py, z - k * (-s * px + c * pz), 1,
  ]);
}

function voxelsInBox(st: Static, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
  const { scale, px, py, pz } = st.def;
  const m = st.model;
  const ax = (x0 - st.x) * st.c - (z0 - st.z) * st.s;
  const bx = (x1 - st.x) * st.c - (z1 - st.z) * st.s;
  const az = (x0 - st.x) * st.s + (z0 - st.z) * st.c;
  const bz = (x1 - st.x) * st.s + (z1 - st.z) * st.c;
  const e = 1e-4;
  const vx0 = Math.max(0, Math.floor(Math.min(ax, bx) / scale + px + e));
  const vx1 = Math.min(m.sx - 1, Math.floor(Math.max(ax, bx) / scale + px - e));
  const vz0 = Math.max(0, Math.floor(Math.min(az, bz) / scale + pz + e));
  const vz1 = Math.min(m.sz - 1, Math.floor(Math.max(az, bz) / scale + pz - e));
  const vy0 = Math.max(0, Math.floor((y0 - st.y) / scale + py + e));
  const vy1 = Math.min(m.sy - 1, Math.floor((y1 - st.y) / scale + py - e));
  for (let vy = vy0; vy <= vy1; vy++) {
    for (let vz = vz0; vz <= vz1; vz++) {
      const o = m.sx * (vz + m.sz * vy);
      for (let vx = vx0; vx <= vx1; vx++) if (m.data[o + vx]) return true;
    }
  }
  return false;
}

function surfaceOf(def: StaticDef, row: number, color: number): Surface {
  const cls = palettes.read(row, color)[3];
  if (cls === 1 || cls === 8 || cls === 11) return 'glass';
  if (cls === 9) return 'metal';
  return def.surf;
}
