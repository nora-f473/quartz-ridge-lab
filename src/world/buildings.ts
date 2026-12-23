import { Rng } from '../core/math';
import { VoxelModel } from '../voxel/model';
import { C, GLOW, S, palettes, type RowSpec } from '../voxel/palette';
import { drawText, textWidth } from './font';

/** Buildings use half-metre voxels. Sizes in this file are in voxels unless a name says metres. */
export const BUILDING_SCALE = 0.5;

export interface BuildingDef {
  id: string;
  model: VoxelModel;
  /** Footprint in metres, along the street and away from it. */
  wide: number;
  deep: number;
  rows: number[];
}

const N = GLOW.NEON;

/** A building body with room around it for signs, sills and steps, addressed by facade. */
class Shell {
  readonly m: VoxelModel;

  constructor(readonly w: number, readonly h: number, readonly d: number, readonly mg = 2, top = 12) {
    this.m = new VoxelModel(w + mg * 2, h + top, d + mg * 2);
  }

  /** Solid body between two heights, optionally pulled in from every side. */
  body(y: number, h: number, inset = 0, wall: number = S.WALL, core: number = S.CORE): this {
    const g = this.mg + inset;
    const w = this.w - inset * 2;
    const d = this.d - inset * 2;
    this.m.box(g, y, g, w, h, d, core);
    this.m.walls(g, y, g, w, h, d, wall);
    return this;
  }

  /** Length of a side: 0 front (+z), 1 right (+x), 2 back, 3 left. */
  len(side: number): number {
    return side % 2 === 0 ? this.w : this.d;
  }

  /** Box in facade space: u along the wall, dep into it. Negative dep sticks out. */
  f(side: number, u: number, y: number, dep: number, w: number, h: number, t: number, c: number): this {
    const g = this.mg;
    if (side === 0) this.m.box(g + u, y, g + this.d - dep - t, w, h, t, c);
    else if (side === 1) this.m.box(g + this.w - dep - t, y, g + this.d - u - w, t, h, w, c);
    else if (side === 2) this.m.box(g + this.w - u - w, y, g + dep, w, h, t, c);
    else this.m.box(g + dep, y, g + u, t, h, w, c);
    return this;
  }

  /** Recessed window with a sill and lintel. */
  win(side: number, u: number, y: number, w: number, h: number, inset = 0, trim = true, glass: number = C.window): void {
    this.f(side, u, y, inset, w, h, 1, 0);
    this.f(side, u, y, inset + 1, w, h, 1, glass);
    if (trim) {
      this.f(side, u, y - 1, inset - 1, w, 1, 1, S.TRIM);
      this.f(side, u, y + h, inset, w, 1, 1, S.TRIM);
    }
  }

  /** Evenly spaced row of windows between two edges. */
  row(side: number, u0: number, u1: number, y: number, bay: number, w: number, h: number, inset = 0, trim = true, glass: number = C.window): void {
    const n = Math.max(1, Math.floor((u1 - u0) / bay));
    const start = u0 + Math.floor((u1 - u0 - n * bay) / 2) + Math.floor((bay - w) / 2);
    for (let i = 0; i < n; i++) this.win(side, start + i * bay, y, w, h, inset, trim, glass);
  }

  roof(y: number, inset = 0, parapet = 2, c: number = S.ROOF): void {
    const g = this.mg + inset;
    const w = this.w - inset * 2;
    const d = this.d - inset * 2;
    this.m.box(g, y - 1, g, w, 1, d, c);
    if (parapet > 0) {
      this.m.walls(g, y - 1, g, w, parapet + 1, d, S.WALL);
      this.m.walls(g, y + parapet, g, w, 1, d, S.TRIM);
    }
  }

  cornice(y: number, inset = 0): void {
    const g = this.mg + inset - 1;
    this.m.walls(g, y, g, this.w - inset * 2 + 2, 1, this.d - inset * 2 + 2, S.TRIM);
  }

  text(side: 0 | 2, s: string, y: number, dep: number, c: number): void {
    const u = Math.floor((this.w - textWidth(s)) / 2);
    const g = this.mg;
    if (side === 0) drawText(this.m, s, g + u, y, g + this.d - 1 - dep, c);
    else drawText(this.m, s, g + this.w - u - textWidth(s), y, g + dep, c, true);
  }

  done(id: string, rows: RowSpec[]): BuildingDef {
    return {
      id,
      model: this.m,
      wide: this.m.sx * BUILDING_SCALE,
      deep: this.m.sz * BUILDING_SCALE,
      rows: rows.map((r) => palettes.row(r)),
    };
  }
}

function waterTank(m: VoxelModel, x: number, y: number, z: number): void {
  for (const [a, b] of [[0, 0], [4, 0], [0, 4], [4, 4]]) m.box(x + a, y, z + b, 1, 4, 1, C.iron);
  m.box(x, y + 4, z, 5, 1, 5, C.iron);
  m.cyl(x + 2.5, z + 2.5, 2.6, y + 5, 5, C.wood);
  m.cyl(x + 2.5, z + 2.5, 2.6, y + 7, 1, C.woodD);
  m.cyl(x + 2.5, z + 2.5, 1.7, y + 10, 1, C.rustD);
}

function rooftop(m: VoxelModel, r: Rng, x: number, y: number, z: number, w: number, d: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const kind = r.int(0, 3);
    const px = x + r.int(1, Math.max(1, w - 8));
    const pz = z + r.int(1, Math.max(1, d - 8));
    if (kind === 0) {
      m.box(px, y, pz, 4, 2, 3, C.silver);
      m.box(px + 1, y + 2, pz + 1, 2, 1, 1, C.iron);
    } else if (kind === 1) {
      m.box(px, y, pz, 5, 4, 5, S.WALL2);
      m.box(px + 1, y, pz + 4, 2, 3, 1, S.DOOR);
      m.box(px, y + 4, pz, 5, 1, 5, S.ROOF);
    } else if (kind === 2) {
      m.box(px, y, pz, 1, 7, 1, C.iron);
      m.box(px - 1, y + 5, pz, 3, 1, 1, C.iron);
    } else {
      m.box(px, y, pz, 3, 1, 5, C.glassL);
    }
  }
}

const BRICKS: RowSpec[] = [
  { [S.WALL]: 0x8d4635, [S.WALL2]: 0x6f382c, [S.CORE]: 0x5a3128, [S.TRIM]: 0xc7b79c, [S.ROOF]: 0x3c3a3a, [S.DOOR]: 0x2f5f56, [S.AWN1]: 0x2e7f7c, [S.AWN2]: 0xe0d7c0, [S.SIGN]: [0xffb04a, N] },
  { [S.WALL]: 0xa8623f, [S.WALL2]: 0x86492f, [S.CORE]: 0x5f3a29, [S.TRIM]: 0xe0d2b4, [S.ROOF]: 0x45403c, [S.DOOR]: 0x7c231d, [S.AWN1]: 0xb8362b, [S.AWN2]: 0xe8dfca, [S.SIGN]: [0xff6a4a, N] },
  { [S.WALL]: 0x6a3a33, [S.WALL2]: 0x4f2b27, [S.CORE]: 0x3f2623, [S.TRIM]: 0x9c8f7c, [S.ROOF]: 0x33363a, [S.DOOR]: 0xb8862f, [S.AWN1]: 0xc98a2e, [S.AWN2]: 0x3a3430, [S.SIGN]: [0x5fe0d8, N] },
  { [S.WALL]: 0xb7a88a, [S.WALL2]: 0x93866c, [S.CORE]: 0x6d6350, [S.TRIM]: 0x5f5546, [S.ROOF]: 0x4a4641, [S.DOOR]: 0x30475c, [S.AWN1]: 0x3f6b86, [S.AWN2]: 0xe2dcc8, [S.SIGN]: [0xffd27a, N] },
];

/** Tallow Row: narrow brick houses with steps, cornices and iron fire escapes. */
function rowhouse(id: string, w: number, d: number, floors: number, o: { shop?: boolean; escape?: boolean; tank?: boolean; bay: number }, seed: number): BuildingDef {
  const r = new Rng(seed);
  const gf = 8;
  const fh = 6;
  const h = gf + (floors - 1) * fh + 1;
  const s = new Shell(w, h, d, 3, 14);
  s.body(0, h);
  for (let side = 0; side < 4; side++) s.f(side, 0, 0, 0, s.len(side), 2, 1, S.WALL2);
  for (const side of [0, 2]) for (let k = 1; k < floors; k++) s.row(side, 1, w - 1, gf + (k - 1) * fh + 2, o.bay, 2, 3);
  for (const side of [1, 3]) for (let k = 1; k < floors; k++) s.row(side, 4, d - 4, gf + (k - 1) * fh + 2, 9, 2, 3, 0, false);
  if (o.shop) {
    s.f(0, 2, 1, 0, w - 4, 5, 1, 0).f(0, 2, 1, 1, w - 4, 5, 1, C.glassL);
    s.f(0, 2, 1, 0, w - 4, 1, 1, S.DOOR);
    const door = Math.floor(w / 2) - 1;
    s.f(0, door, 0, 0, 3, 6, 1, 0).f(0, door, 0, 1, 3, 6, 1, S.DOOR).f(0, door + 1, 2, 1, 1, 3, 1, C.window);
    for (let u = 1; u < w - 1; u++) s.f(0, u, 6, -2, 1, 1, 2, u % 4 < 2 ? S.AWN1 : S.AWN2).f(0, u, 5, -3, 1, 1, 1, u % 4 < 2 ? S.AWN1 : S.AWN2);
    s.f(0, 3, 7, -1, w - 6, 1, 1, S.SIGN);
  } else {
    const door = w > 18 ? Math.floor(w / 2) - 1 : 2;
    s.f(0, door, 1, 0, 2, 5, 1, 0).f(0, door, 1, 1, 2, 5, 1, S.DOOR).f(0, door - 1, 6, -1, 4, 1, 1, S.TRIM);
    s.f(0, door - 1, 0, -1, 4, 1, 1, C.stone).f(0, door - 1, 0, -2, 4, 1, 1, C.stone);
    for (let u = door + 4; u + 2 < w - 1; u += o.bay) s.win(0, u, 3, 2, 3);
    if (door > 6) for (let u = door - 5; u > 1; u -= o.bay) s.win(0, u, 3, 2, 3);
  }
  s.f(2, Math.floor(w / 2), 0, 0, 2, 5, 1, S.DOOR);
  if (o.escape) {
    const u = w - 9;
    for (let k = 1; k < floors; k++) {
      const y = gf + (k - 1) * fh;
      s.f(0, u, y, -2, 7, 1, 2, C.iron).f(0, u, y + 2, -2, 7, 1, 1, C.iron);
      s.f(0, u, y + 1, -2, 1, 1, 1, C.iron).f(0, u + 6, y + 1, -2, 1, 1, 1, C.iron);
      if (k < floors - 1) for (let q = 0; q < fh; q++) s.f(0, u + 1 + Math.floor(q * 0.8), y + q + 1, -1, 1, 1, 1, C.iron);
    }
  }
  s.cornice(h - 1);
  s.roof(h, 0, 1);
  if (o.tank) waterTank(s.m, 6, h, 6);
  rooftop(s.m, r, 5, h, o.tank ? 14 : 5, w - 4, d - (o.tank ? 16 : 6), 2);
  s.m.box(3 + w - 4, h, 6, 2, 5, 3, S.WALL2);
  s.m.box(3 + w - 4, h + 5, 6, 2, 1, 3, C.black);
  return s.done(id, BRICKS);
}

const PLASTERS: RowSpec[] = [
  { [S.WALL]: 0xcf7f52, [S.WALL2]: 0x9d5a3b, [S.CORE]: 0x6d4938, [S.TRIM]: 0xf0e2c6, [S.ROOF]: 0x55463c, [S.DOOR]: 0x275a5a, [S.AWN1]: 0x1f7f78, [S.AWN2]: 0xf1e3c8, [S.SIGN]: [0x3fe0e8, N], [S.SIGN2]: [0xff9a2e, N] },
  { [S.WALL]: 0x4f8f88, [S.WALL2]: 0x35645f, [S.CORE]: 0x40504c, [S.TRIM]: 0xe9dcc0, [S.ROOF]: 0x3f4442, [S.DOOR]: 0x8a3a2b, [S.AWN1]: 0xd2542f, [S.AWN2]: 0xf3dfb8, [S.SIGN]: [0xff5aa8, N], [S.SIGN2]: [0xffd24a, N] },
  { [S.WALL]: 0xd9b45c, [S.WALL2]: 0xa58440, [S.CORE]: 0x6a5836, [S.TRIM]: 0x5b3a2c, [S.ROOF]: 0x4b4038, [S.DOOR]: 0x2f4f6e, [S.AWN1]: 0x8f2f3a, [S.AWN2]: 0xf5e6c4, [S.SIGN]: [0xff4433, N], [S.SIGN2]: [0x7dff7a, N] },
  { [S.WALL]: 0x8b6f8f, [S.WALL2]: 0x5f4b66, [S.CORE]: 0x4a4050, [S.TRIM]: 0xead9c6, [S.ROOF]: 0x3b3944, [S.DOOR]: 0xb8772b, [S.AWN1]: 0x3b5fa0, [S.AWN2]: 0xf0e0cc, [S.SIGN]: [0xffb03a, N], [S.SIGN2]: [0x3fe0e8, N] },
];

/** Lantern Market: painted shophouses with striped awnings and stacked neon. */
function shophouse(id: string, w: number, d: number, floors: number, o: { blade?: number; board?: string; balcony?: boolean }, seed: number): BuildingDef {
  const r = new Rng(seed);
  const gf = 9;
  const fh = 6;
  const h = gf + (floors - 1) * fh + 1;
  const s = new Shell(w, h, d, 4, 16);
  s.body(0, h);
  // Open-fronted shops with lit back walls.
  const shops = Math.max(1, Math.round(w / 12));
  const sw = Math.floor(w / shops);
  for (let i = 0; i < shops; i++) {
    const u = i * sw + 1;
    s.f(0, u, 0, 0, sw - 2, 6, 3, 0);
    s.f(0, u, 0, 3, sw - 2, 6, 1, i % 2 ? C.glassL : C.window);
    s.f(0, u, 0, 1, Math.floor(sw / 2) - 1, 2, 1, S.WALL2);
    s.f(0, u + 1, 2, 1, Math.floor(sw / 2) - 3, 1, 1, i % 2 ? C.orange : C.leafL);
    for (let k = 0; k < sw - 1; k++) {
      const c = k % 4 < 2 ? S.AWN1 : S.AWN2;
      s.f(0, u + k - 1, 7, -2, 1, 1, 2, c).f(0, u + k - 1, 6, -4, 1, 1, 2, c);
    }
    s.f(0, u + 1, 8, -1, sw - 4, 2, 1, i % 2 ? S.SIGN2 : S.SIGN);
  }
  for (let k = 1; k < floors; k++) {
    const y = gf + (k - 1) * fh + 2;
    s.row(0, 1, w - 1, y, 6, 3, 3);
    s.row(2, 1, w - 1, y, 7, 2, 3, 0, false);
    s.row(1, 3, d - 3, y, 9, 2, 3, 0, false);
    s.row(3, 3, d - 3, y, 9, 2, 3, 0, false);
    if (o.balcony && k % 2 === 1) {
      s.f(0, 2, y - 2, -2, w - 4, 1, 2, S.TRIM).f(0, 2, y, -2, w - 4, 1, 1, C.iron);
      for (let u = 2; u < w - 2; u += 3) s.f(0, u, y - 1, -2, 1, 1, 1, C.iron);
    }
  }
  if (o.blade) {
    const bh = Math.min(h - gf - 3, o.blade);
    s.f(0, w - 4, gf + 2, -4, 1, bh, 4, C.black);
    for (let k = 0; k + 3 <= bh - 1; k += 4) s.f(0, w - 5, gf + 3 + k, -4, 3, 3, 3, k % 8 === 0 ? S.SIGN : S.SIGN2);
  }
  s.cornice(h - 1);
  s.roof(h, 0, 1);
  if (o.board) {
    const bw = textWidth(o.board) + 4;
    const x = 4 + Math.floor((w - bw) / 2);
    s.m.box(x + 1, h, 4 + d - 6, 1, 3, 1, C.iron).box(x + bw - 2, h, 4 + d - 6, 1, 3, 1, C.iron);
    s.m.box(x, h + 3, 4 + d - 6, bw, 9, 1, C.black);
    drawText(s.m, o.board, x + 2, h + 5, 4 + d - 5, S.SIGN);
  }
  rooftop(s.m, r, 6, h, 5, w - 6, d - 12, 3);
  return s.done(id, PLASTERS);
}

const OFFICES: RowSpec[] = [
  { [S.WALL]: 0x7c858c, [S.WALL2]: 0x565e66, [S.CORE]: 0x5b5d5f, [S.TRIM]: 0xb9bfc3, [S.ROOF]: 0x4a4e52, [S.DOOR]: 0x2b3238, [S.SIGN]: [0x6fd8ff, N], [S.SIGN2]: [0xfff1dc, N] },
  { [S.WALL]: 0xa58d6e, [S.WALL2]: 0x75614a, [S.CORE]: 0x6a5d4d, [S.TRIM]: 0xd9c6a2, [S.ROOF]: 0x4d463d, [S.DOOR]: 0x3a2f25, [S.SIGN]: [0xffb24d, N], [S.SIGN2]: [0xfff1dc, N] },
  { [S.WALL]: 0x4c6470, [S.WALL2]: 0x33444e, [S.CORE]: 0x4a5055, [S.TRIM]: 0x93a9b3, [S.ROOF]: 0x3a4247, [S.DOOR]: 0x20292e, [S.SIGN]: [0x7dffd0, N], [S.SIGN2]: [0xfff1dc, N] },
  { [S.WALL]: 0xb7b3aa, [S.WALL2]: 0x86837c, [S.CORE]: 0x73716c, [S.TRIM]: 0xe4e0d6, [S.ROOF]: 0x57554f, [S.DOOR]: 0x32302d, [S.SIGN]: [0xff7a5a, N], [S.SIGN2]: [0xfff1dc, N] },
];

/** Meridian: office towers. Floors are single strips of glass that the shader splits into rooms. */
function tower(id: string, w: number, d: number, floors: number, o: { style: 'ribbon' | 'fin' | 'deco' | 'slab'; sets?: [number, number][]; crown?: boolean; mast?: number }, seed: number): BuildingDef {
  const r = new Rng(seed);
  const lobby = 12;
  const fh = 7;
  const h = lobby + floors * fh;
  const s = new Shell(w, h, d, 2, Math.min(24, 254 - h));
  let inset = 0;
  // Lobby: tall glass between columns.
  s.body(0, lobby, 0, S.WALL2);
  for (let side = 0; side < 4; side++) {
    const n = s.len(side);
    for (let u = 2; u + 6 <= n - 2; u += 8) s.f(side, u, 1, 0, 6, 8, 1, 0).f(side, u, 1, 1, 6, 8, 1, C.glassL);
    s.f(side, 0, lobby - 1, -1, n, 1, 1, S.TRIM);
  }
  const mid = Math.floor(w / 2);
  s.f(0, mid - 4, 0, 0, 8, 7, 2, 0).f(0, mid - 4, 0, 2, 8, 7, 1, C.glassL).f(0, mid - 5, 7, -2, 10, 1, 2, S.TRIM).f(0, mid - 4, 8, -1, 8, 1, 1, S.SIGN);
  for (let k = 0; k < floors; k++) {
    for (const [at, by] of o.sets ?? []) {
      if (at === k) {
        s.roof(lobby + k * fh, inset, 0);
        rooftop(s.m, r, 4 + inset, lobby + k * fh, 4 + inset, by, by, 0);
        inset += by;
      }
    }
    const y = lobby + k * fh;
    s.body(y, fh, inset);
    for (let side = 0; side < 4; side++) {
      const n = s.len(side);
      if (o.style === 'slab' && side % 2 === 1) {
        s.f(side, inset, y, inset, n - inset * 2, fh, 1, S.WALL2);
        s.f(side, Math.floor(n / 2) - 2, y + 2, inset, 4, 4, 1, C.window);
      } else if (o.style === 'deco') {
        for (let u = inset + 3; u + 3 <= n - inset - 3; u += 6) s.f(side, u, y + 1, inset, 3, 5, 1, C.window);
      } else {
        s.f(side, inset + 2, y + 2, inset, n - inset * 2 - 4, 5, 1, C.curtain);
        s.f(side, inset, y, inset, 2, fh, 1, S.WALL2).f(side, n - inset - 2, y, inset, 2, fh, 1, S.WALL2);
      }
    }
  }
  if (o.style === 'fin') {
    for (let side = 0; side < 4; side++) for (let u = 8; u < s.len(side) - 6; u += 12) s.f(side, u, lobby, -1, 1, h - lobby, 1, S.TRIM);
  }
  s.roof(h, inset, 2);
  const g = 2 + inset;
  const rw = w - inset * 2;
  const rd = d - inset * 2;
  s.m.box(g + 5, h, g + 5, rw - 10, 5, rd - 10, S.WALL2);
  s.m.box(g + 5, h + 5, g + 5, rw - 10, 1, rd - 10, S.ROOF);
  if (o.crown) {
    const cy = Math.min(h + 3, s.m.sy - 2);
    s.m.walls(g, cy, g, rw, 1, rd, S.SIGN);
  }
  if (o.mast) {
    const x = g + Math.floor(rw / 2);
    const z = g + Math.floor(rd / 2);
    s.m.box(x, h + 6, z, 1, o.mast, 1, C.steel);
    s.m.set(x, Math.min(h + 6 + o.mast, s.m.sy - 1), z, C.glowR);
  }
  return s.done(id, OFFICES);
}

const SHEDS: RowSpec[] = [
  { [S.WALL]: 0x5f7f86, [S.WALL2]: 0x527076, [S.CORE]: 0x4b4f50, [S.TRIM]: 0xc9c3b2, [S.ROOF]: 0x5d6366, [S.DOOR]: 0xc97a2c, [S.SIGN]: [0xffb24d, N] },
  { [S.WALL]: 0x9a5f3f, [S.WALL2]: 0x885236, [S.CORE]: 0x544038, [S.TRIM]: 0xd8ccb4, [S.ROOF]: 0x6a5b52, [S.DOOR]: 0x31596a, [S.SIGN]: [0x6fe0ff, N] },
  { [S.WALL]: 0x8d9089, [S.WALL2]: 0x7d807a, [S.CORE]: 0x5a5b57, [S.TRIM]: 0x4d4f4b, [S.ROOF]: 0x575a57, [S.DOOR]: 0x8c2f26, [S.SIGN]: [0xffd27a, N] },
];

/** The Slips: corrugated sheds with roller doors and saw-tooth roof lights. */
function shed(id: string, w: number, d: number, h: number, o: { saw?: boolean; doors: number }, seed: number): BuildingDef {
  const r = new Rng(seed);
  const s = new Shell(w, h, d, 2, 12);
  s.body(0, h);
  for (let side = 0; side < 4; side++) {
    for (let u = 0; u < s.len(side); u += 4) s.f(side, u, 2, 0, 2, h - 2, 1, S.WALL2);
    s.f(side, 0, 0, 0, s.len(side), 2, 1, C.concreteD);
    s.f(side, 3, h - 4, 0, s.len(side) - 6, 2, 1, C.curtain);
    s.f(side, 0, h - 1, 0, s.len(side), 1, 1, S.TRIM);
  }
  const step = Math.floor(w / o.doors);
  for (let i = 0; i < o.doors; i++) {
    const u = i * step + Math.floor((step - 9) / 2);
    s.f(0, u - 1, 0, -1, 1, 9, 1, C.yellow).f(0, u + 9, 0, -1, 1, 9, 1, C.yellow).f(0, u - 1, 9, -1, 11, 1, 1, C.iron);
    for (let y = 0; y < 9; y++) s.f(0, u, y, 0, 9, 1, 1, y % 3 === 0 ? C.iron : S.DOOR);
    s.f(0, u + 3, 10, -1, 3, 1, 1, C.neonW);
  }
  s.f(2, 4, 0, 0, 3, 5, 1, S.DOOR);
  if (o.saw) {
    for (let z = 0; z + 8 <= d; z += 8) {
      for (let k = 0; k < 5; k++) s.m.box(2, h + k, 2 + z + k, w, 1, 8 - k, S.ROOF);
      s.m.box(3, h + 1, 2 + z + 7, w - 2, 3, 1, C.curtain);
    }
  } else {
    const rise = Math.min(8, Math.floor(w / 6));
    for (let k = 0; k < rise; k++) s.m.box(2 + k * 2, h + k, 2, w - k * 4, 1, d, S.ROOF);
    for (let i = 0; i < 3; i++) s.m.box(2 + Math.floor(w / 2) - 2, h + rise, 6 + i * Math.floor(d / 3), 4, 2, 4, C.silver);
  }
  if (r.chance(0.5)) s.m.box(2 + w - 5, h, 5, 2, 11, 2, C.rust);
  return s.done(id, SHEDS);
}

const HOUSES: RowSpec[] = [
  { [S.WALL]: 0xd8cbb0, [S.WALL2]: 0xa3937a, [S.CORE]: 0x7c6f5c, [S.TRIM]: 0x6b4a34, [S.ROOF]: 0x9a4a34, [S.DOOR]: 0x35656a, [S.AWN1]: 0x9a4a34, [S.AWN2]: 0xe8dcc4 },
  { [S.WALL]: 0x9fb0a0, [S.WALL2]: 0x74836f, [S.CORE]: 0x5f6a5c, [S.TRIM]: 0xeee6d2, [S.ROOF]: 0x4a5058, [S.DOOR]: 0xa8452f, [S.AWN1]: 0x4a5058, [S.AWN2]: 0xe8dcc4 },
  { [S.WALL]: 0xc98f62, [S.WALL2]: 0x96664a, [S.CORE]: 0x6d4f3d, [S.TRIM]: 0xf0e4cc, [S.ROOF]: 0x5b3b33, [S.DOOR]: 0x2f4c3c, [S.AWN1]: 0x5b3b33, [S.AWN2]: 0xe8dcc4 },
  { [S.WALL]: 0x8fa3b0, [S.WALL2]: 0x66798a, [S.CORE]: 0x58646e, [S.TRIM]: 0xf2ede0, [S.ROOF]: 0x7b3f35, [S.DOOR]: 0xc9942e, [S.AWN1]: 0x7b3f35, [S.AWN2]: 0xe8dcc4 },
];

/** Kiln Hill: pitched-roof houses with porches. */
function house(id: string, w: number, d: number, floors: number, porch: boolean): BuildingDef {
  const h = floors * 6 + 1;
  const s = new Shell(w, h, d, 4, Math.floor(d / 2) + 7);
  s.body(0, h);
  for (let side = 0; side < 4; side++) s.f(side, 0, 0, 0, s.len(side), 1, 1, C.stone);
  for (let k = 0; k < floors; k++) {
    for (const side of [0, 1, 2, 3]) {
      if (k === 0 && side === 0) continue;
      s.row(side, 1, s.len(side) - 1, k * 6 + 2, 7, 3, 3);
    }
  }
  const door = Math.floor(w / 2) - 1;
  s.f(0, door, 0, 0, 2, 5, 1, 0).f(0, door, 0, 1, 2, 5, 1, S.DOOR);
  s.win(0, 2, 2, 3, 3);
  s.win(0, w - 5, 2, 3, 3);
  if (porch) {
    s.f(0, 1, 0, -3, w - 2, 1, 3, C.wood);
    for (const u of [1, door - 2, door + 3, w - 2]) s.f(0, u, 1, -3, 1, 5, 1, S.TRIM);
    s.f(0, 0, 6, -4, w, 1, 4, S.ROOF);
  }
  // Pitched roof running along the street.
  const g = 4;
  for (let k = 0; k <= Math.floor(d / 2); k++) {
    s.m.box(g - 1, h + k, g - 2 + k + 1, w + 2, 1, d + 2 - k * 2, S.ROOF);
    if (k > 0 && k < Math.floor(d / 2)) s.m.box(g, h + k, g + k + 1, w, 1, d - k * 2 - 2, S.WALL);
  }
  s.m.box(g + 3, h, g + 3, 2, Math.floor(d / 2) + 4, 2, C.brickD);
  return s.done(id, HOUSES);
}

/** Bottle kiln: the brick chimneys that gave Kiln Hill its name. */
function kiln(): BuildingDef {
  const m = new VoxelModel(26, 40, 26);
  for (let y = 0; y < 38; y++) {
    const t = y / 38;
    const r = 11.5 - 6.8 * t * t * (3 - 2 * t);
    m.cyl(13, 13, r, y, 1, y % 9 === 8 ? S.TRIM : S.WALL);
    if (y > 30) m.cyl(13, 13, r - 1.5, y, 1, 0);
  }
  m.box(11, 0, 20, 4, 6, 6, 0).box(11, 0, 19, 4, 6, 1, C.black).box(12, 0, 19, 2, 2, 1, C.glowO);
  return { id: 'kiln', model: m, wide: 13, deep: 13, rows: BRICKS.map((r) => palettes.row(r)) };
}

/** Halden Power & Light: the tower that never goes dark. */
function haldenTower(): BuildingDef {
  const w = 68;
  const fh = 8;
  const s = new Shell(w, 200, w, 3, 50);
  const tiers: [number, number, number][] = [[14, 10, 0], [94, 8, 7], [158, 5, 14]];
  s.body(0, 14, 0, S.WALL2);
  for (let side = 0; side < 4; side++) {
    for (let u = 3; u + 7 <= w - 3; u += 9) s.f(side, u, 1, 0, 7, 10, 1, 0).f(side, u, 1, 1, 7, 10, 1, C.glassL);
    s.f(side, 0, 13, -1, w, 1, 1, C.copper);
  }
  for (const [y0, floors, inset] of tiers) {
    for (let k = 0; k < floors; k++) {
      const y = y0 + k * fh;
      s.body(y, fh, inset);
      for (let side = 0; side < 4; side++) {
        s.f(side, inset + 3, y + 2, inset, w - inset * 2 - 6, 6, 1, C.curtain);
        s.f(side, inset, y, inset, 3, fh, 1, S.WALL2).f(side, w - inset - 3, y, inset, 3, fh, 1, S.WALL2);
      }
    }
    const top = y0 + floors * fh;
    s.m.box(3 + inset, top, 3 + inset, w - inset * 2, 1, w - inset * 2, C.copper);
    for (let side = 0; side < 4; side++) {
      s.f(side, inset + 1, y0, inset - 1, 1, floors * fh, 1, S.SIGN).f(side, w - inset - 2, y0, inset - 1, 1, floors * fh, 1, S.SIGN);
    }
  }
  // Lightning bolt on all four sides of the upper tier.
  const bolt = ['0000110', '0001100', '0011000', '0111110', '0001100', '0011000', '0110000', '0100000'];
  for (let side = 0; side < 4; side++) {
    for (let r = 0; r < bolt.length; r++) {
      for (let k = 0; k < 7; k++) if (bolt[r][k] === '1') s.f(side, 24 + k * 3, 194 - r * 4, 13, 3, 4, 1, S.SIGN);
    }
  }
  const top = 199;
  s.m.box(27, top, 27, 20, 8, 20, S.WALL2).box(26, top + 8, 26, 22, 1, 22, C.copper);
  for (const [x, z] of [[30, 30], [43, 30], [30, 43], [43, 43]]) s.m.box(x, top + 9, z, 1, 14, 1, C.steel);
  s.m.box(36, top + 9, 36, 2, 34, 2, C.steel).box(36, top + 43, 36, 2, 2, 2, C.glowR);
  s.text(0, 'HALDEN', 7, -1, S.SIGN2);
  return s.done('halden', [{ [S.WALL]: 0x3a3f45, [S.WALL2]: 0x24282d, [S.CORE]: 0x44474a, [S.TRIM]: 0xb8713d, [S.ROOF]: 0x2b2f33, [S.DOOR]: 0x16191c, [S.SIGN]: [0x7fe9ff, N], [S.SIGN2]: [0xfff1dc, N] }]);
}

function hospital(): BuildingDef {
  const w = 88;
  const d = 48;
  const s = new Shell(w, 50, d, 3, 14);
  s.body(0, 50);
  for (let k = 0; k < 6; k++) {
    const y = 8 + k * 7;
    for (let side = 0; side < 4; side++) {
      s.row(side, 2, s.len(side) - 2, y + 2, 6, 4, 3, 0, false);
      s.f(side, 0, y, -1, s.len(side), 1, 1, S.TRIM);
    }
  }
  for (let u = 3; u + 7 < w; u += 9) s.f(0, u, 1, 0, 7, 6, 1, 0).f(0, u, 1, 1, 7, 6, 1, C.glassL);
  s.f(0, 34, 0, 0, 20, 7, 4, 0).f(0, 34, 0, 4, 20, 7, 1, C.glassL).f(0, 32, 7, -3, 24, 1, 6, S.TRIM);
  s.roof(50, 0, 1);
  s.m.box(3 + 60, 50, 12, 22, 1, 22, C.concreteD).box(3 + 66, 51, 18, 2, 1, 10, C.white).box(3 + 74, 51, 18, 2, 1, 10, C.white).box(3 + 68, 51, 22, 6, 1, 2, C.white);
  s.m.box(10, 50, 12, 14, 6, 14, S.WALL2);
  s.m.box(24, 51, 3 + d - 2, 45, 9, 1, C.navy);
  s.text(0, "ST ODILE'S", 53, 0, S.SIGN);
  return s.done('hospital', [{ [S.WALL]: 0xd6d9d2, [S.WALL2]: 0x5b8f8b, [S.CORE]: 0x8d908a, [S.TRIM]: 0x7fb0aa, [S.ROOF]: 0x6a6f6c, [S.DOOR]: 0x3b6663, [S.SIGN]: [0x8dffd8, N] }]);
}

function policeHq(): BuildingDef {
  const w = 76;
  const d = 40;
  const s = new Shell(w, 34, d, 3, 14);
  s.body(0, 34);
  for (let k = 0; k < 3; k++) for (let side = 0; side < 4; side++) s.f(side, 3, 11 + k * 8, 0, s.len(side) - 6, 4, 1, C.curtain);
  for (let side = 0; side < 4; side++) for (let u = 0; u < s.len(side); u += 9) s.f(side, u, 0, -1, 2, 34, 1, S.WALL2);
  s.f(0, 30, 0, 0, 16, 7, 2, 0).f(0, 30, 0, 2, 16, 7, 1, C.glassL).f(0, 28, 7, -3, 20, 2, 3, S.WALL2).f(0, 29, 7, -3, 18, 1, 1, S.SIGN);
  s.roof(34, 0, 2);
  s.m.box(24, 36, 3 + d - 3, 34, 9, 1, S.WALL2);
  s.text(0, 'POLICE', 38, 1, S.SIGN2);
  s.m.box(12, 34, 12, 12, 5, 12, S.WALL2).box(60, 34, 14, 1, 12, 1, C.steel);
  return s.done('police', [{ [S.WALL]: 0x8b8f92, [S.WALL2]: 0x5c6165, [S.CORE]: 0x66686a, [S.TRIM]: 0xaab0b3, [S.ROOF]: 0x4b4f52, [S.DOOR]: 0x23303f, [S.SIGN]: [0x5f9cff, N], [S.SIGN2]: [0xdfeaff, N] }]);
}

/** Teo's garage: two open bays deep enough to park in, with a room above. */
function garage(): BuildingDef {
  const w = 44;
  const d = 32;
  const s = new Shell(w, 21, d, 3, 14);
  s.body(0, 21);
  s.m.box(3 + 2, 0, 3 + 2, 27, 9, d - 2, 0);
  s.m.box(3 + 16, 0, 3 + 2, 1, 9, 6, S.WALL2);
  for (let x = 6; x < 31; x += 8) s.m.box(3 + x, 8, 8, 2, 1, 20, C.neonW);
  s.m.box(5, 0, 5, 26, 1, 1, C.iron).box(5, 1, 5, 26, 2, 2, C.woodD).box(8, 3, 5, 3, 2, 1, C.red).box(16, 3, 5, 4, 1, 2, C.steel).box(24, 3, 5, 3, 3, 1, C.teal);
  s.f(0, 2, 9, -1, 27, 2, 1, C.iron);
  s.f(0, 32, 0, 0, 3, 6, 1, 0).f(0, 32, 0, 1, 3, 6, 1, S.DOOR);
  s.win(0, 37, 2, 4, 3);
  for (const side of [0, 2]) s.row(side, 2, w - 2, 14, 7, 3, 3);
  for (const side of [1, 3]) s.row(side, 3, d - 3, 14, 9, 2, 3);
  s.cornice(20);
  s.roof(21, 0, 1);
  s.m.box(8, 21, 3 + d - 4, 1, 3, 1, C.iron).box(30, 21, 3 + d - 4, 1, 3, 1, C.iron).box(5, 24, 3 + d - 4, 29, 9, 1, C.black);
  drawText(s.m, "TEO'S", 10, 26, 3 + d - 3, S.SIGN);
  waterTank(s.m, 36, 21, 8);
  return s.done('garage', [{ [S.WALL]: 0x94503a, [S.WALL2]: 0x6d3a2c, [S.CORE]: 0x5a3128, [S.TRIM]: 0xd9c7a3, [S.ROOF]: 0x3b3a3a, [S.DOOR]: 0x2e7f7c, [S.SIGN]: [0xffb03a, N] }]);
}

/** Crane & Daughters cold store: a hollow hall with a mezzanine office, for fighting inside. */
function coldStore(): BuildingDef {
  const w = 116;
  const d = 84;
  const h = 22;
  const s = new Shell(w, h, d, 3, 12);
  const m = s.m;
  m.walls(3, 0, 3, w, h, d, S.WALL, 2);
  for (let side = 0; side < 4; side++) {
    for (let u = 0; u < s.len(side); u += 4) s.f(side, u, 2, 0, 2, h - 2, 1, S.WALL2);
    s.f(side, 4, h - 5, 0, s.len(side) - 8, 3, 2, C.curtain);
    s.f(side, 0, 0, 0, s.len(side), 2, 1, C.concreteD);
  }
  m.box(3, h, 3, w, 1, d, S.ROOF);
  for (let x = 14; x < w - 6; x += 22) m.box(3 + x, h, 12, 8, 1, d - 18, C.glassL);
  // Way in: two loading doors at the front, one at each side.
  s.f(0, 14, 0, 0, 12, 10, 2, 0).f(0, 90, 0, 0, 12, 10, 2, 0).f(0, 14, 10, -1, 12, 1, 1, C.yellow).f(0, 90, 10, -1, 12, 1, 1, C.yellow);
  s.f(1, 34, 0, 0, 8, 7, 2, 0).f(3, 34, 0, 0, 8, 7, 2, 0);
  for (let x = 26; x < w - 10; x += 32) for (let z = 20; z < d - 8; z += 22) m.box(3 + x, 0, 3 + z, 2, h, 2, C.iron);
  for (let x = 12; x < w; x += 24) m.box(3 + x, h - 2, 12, 1, 1, d - 20, S.SIGN);
  // Mezzanine across the back with stairs on the left and Crane's glass office in the middle.
  m.box(5, 8, 5, w - 4, 1, 18, C.woodD);
  m.box(5, 9, 22, w - 4, 1, 1, C.iron).box(5, 11, 22, w - 4, 1, 1, C.iron);
  for (let x = 6; x < w; x += 6) m.box(3 + x, 10, 22, 1, 1, 1, C.iron);
  for (let k = 0; k < 9; k++) m.box(8, k, 41 - k * 2, 8, 1, 2, C.steel);
  // Top step runs on to meet the landing.
  m.box(8, 8, 23, 8, 1, 2, C.steel);
  m.box(8, 9, 22, 8, 3, 1, 0);
  for (const x of [20, 60, 100]) m.box(x, 0, 21, 2, 8, 2, C.iron);
  m.box(48, 9, 5, 26, 7, 1, S.TRIM).box(48, 9, 16, 26, 7, 1, C.glass).box(48, 9, 5, 1, 7, 12, C.glass).box(73, 9, 5, 1, 7, 12, C.glass).box(48, 16, 5, 26, 1, 12, C.woodD);
  m.box(58, 9, 16, 5, 5, 1, 0).box(56, 9, 8, 9, 2, 3, C.wood).box(59, 11, 9, 2, 1, 1, C.glowO);
  m.box(20, h + 1, 3 + d - 6, 1, 2, 1, C.iron).box(96, h + 1, 3 + d - 6, 1, 2, 1, C.iron).box(14, h + 2, 3 + d - 6, 90, 9, 1, C.black);
  drawText(m, 'CRANE & DAUGHTERS', 26, h + 4, 3 + d - 5, S.SIGN);
  return s.done('coldstore', [{ [S.WALL]: 0x5b7c80, [S.WALL2]: 0x4d6b6f, [S.CORE]: 0x4c4f50, [S.TRIM]: 0xc9c3b2, [S.ROOF]: 0x51585a, [S.DOOR]: 0xc97a2c, [S.SIGN]: [0xffe2b0, N] }]);
}

/** Breaker Island control hall: Halden's switch room, open at the front. */
function controlHall(): BuildingDef {
  const w = 72;
  const d = 48;
  const h = 24;
  const s = new Shell(w, h, d, 3, 14);
  const m = s.m;
  m.walls(3, 0, 3, w, h, d, S.WALL, 2);
  for (let side = 0; side < 4; side++) {
    for (let u = 0; u < s.len(side); u += 12) s.f(side, u, 0, -1, 3, h, 1, S.WALL2);
    s.f(side, 4, h - 7, 0, s.len(side) - 8, 4, 2, C.curtain);
  }
  m.box(3, h, 3, w, 1, d, S.ROOF);
  s.f(0, 28, 0, -1, 16, 11, 3, 0).f(0, 27, 11, -2, 18, 2, 2, C.copper).f(0, 30, 13, -1, 12, 1, 1, S.SIGN);
  // Banks of dials along three walls and the master switch on a dais.
  for (let x = 8; x < w - 4; x += 8) {
    m.box(x, 0, 5, 6, 9, 2, S.WALL2).box(x + 1, 6, 7, 4, 2, 1, C.glowG).box(x + 1, 3, 7, 1, 1, 1, C.glowR).box(x + 3, 3, 7, 1, 1, 1, C.glowY);
  }
  for (let z = 14; z < d - 10; z += 8) {
    m.box(5, 0, z, 2, 8, 6, S.WALL2).box(7, 5, z + 1, 1, 2, 4, C.glowC);
    m.box(w - 1, 0, z, 2, 8, 6, S.WALL2).box(w - 2, 5, z + 1, 1, 2, 4, C.glowC);
  }
  m.box(30, 0, 12, 18, 1, 10, C.copper).box(37, 1, 14, 4, 2, 3, C.iron).box(38, 3, 15, 2, 3, 1, C.red);
  for (let x = 14; x < w - 6; x += 16) m.box(3 + x, h - 2, 10, 1, 1, d - 16, S.SIGN2);
  m.box(22, h + 1, 3 + d - 5, 34, 9, 1, S.WALL2);
  drawText(m, 'BREAKER', 26, h + 3, 3 + d - 4, S.SIGN);
  return s.done('control', [{ [S.WALL]: 0x4e565c, [S.WALL2]: 0x353b40, [S.CORE]: 0x45484a, [S.TRIM]: 0xb8713d, [S.ROOF]: 0x31363a, [S.DOOR]: 0x20262a, [S.SIGN]: [0x7fe9ff, N], [S.SIGN2]: [0xcfeeff, N] }]);
}

/** Turbine hall with two cooling stacks. */
function turbineHall(): BuildingDef {
  const w = 120;
  const d = 56;
  const s = new Shell(w, 34, d, 2, 74);
  s.body(0, 34);
  for (let side = 0; side < 4; side++) {
    for (let u = 4; u + 6 < s.len(side); u += 12) s.f(side, u, 6, 0, 6, 20, 1, 0).f(side, u, 6, 1, 6, 20, 1, C.curtain);
    s.f(side, 0, 33, -1, s.len(side), 1, 1, S.TRIM);
  }
  for (let k = 0; k < 7; k++) s.m.box(2, 34 + k, 2 + k * 3, w, 1, d - k * 6, S.ROOF);
  for (const x of [30, 92]) {
    for (let y = 0; y < 66; y++) {
      const r = 10.5 - 3.4 * Math.sin((Math.min(y, 52) / 52) * 1.7);
      s.m.cyl(x, 28, r, 40 + y, 1, y % 16 > 12 ? C.redD : C.concreteL);
      if (y > 50) s.m.cyl(x, 28, r - 1.6, 40 + y, 1, 0);
    }
  }
  return s.done('turbine', [{ [S.WALL]: 0x7a4a3a, [S.WALL2]: 0x5b372c, [S.CORE]: 0x4c3a34, [S.TRIM]: 0xb8713d, [S.ROOF]: 0x3b3f42, [S.DOOR]: 0x222629 }]);
}

function depotOffice(): BuildingDef {
  const w = 60;
  const d = 28;
  const s = new Shell(w, 22, d, 3, 12);
  s.body(0, 22);
  for (let k = 0; k < 3; k++) for (let side = 0; side < 4; side++) s.f(side, 2, 2 + k * 7, 0, s.len(side) - 4, 4, 1, C.curtain);
  s.f(0, 26, 0, 0, 6, 6, 1, 0).f(0, 26, 0, 1, 6, 6, 1, S.DOOR).f(0, 24, 6, -2, 10, 1, 2, S.TRIM);
  s.roof(22, 0, 1);
  s.m.box(12, 23, 3 + d - 3, 42, 9, 1, S.WALL2);
  s.text(0, 'HALDEN P&L', 25, 1, S.SIGN);
  return s.done('depot', [{ [S.WALL]: 0x6e767b, [S.WALL2]: 0x3a4045, [S.CORE]: 0x5b5d5f, [S.TRIM]: 0xb8713d, [S.ROOF]: 0x43484c, [S.DOOR]: 0x23282c, [S.SIGN]: [0x7fe9ff, N] }]);
}

function terminal(): BuildingDef {
  const w = 60;
  const d = 28;
  const s = new Shell(w, 13, d, 3, 16);
  s.body(0, 13);
  for (let side = 0; side < 4; side++) s.row(side, 2, s.len(side) - 2, 3, 8, 6, 6, 0, false, C.glassL);
  s.f(0, 26, 0, 0, 8, 9, 2, 0).f(0, 26, 0, 2, 8, 9, 1, C.glassL);
  for (let k = 0; k < 6; k++) s.m.box(1 + k, 13 + k, 1 + k, w + 4 - k * 2, 1, d + 4 - k * 2, S.ROOF);
  s.m.box(29, 19, 13, 8, 7, 8, S.WALL).box(28, 26, 12, 10, 1, 10, S.ROOF).box(31, 21, 21, 4, 4, 1, C.neonW);
  s.m.box(10, 13, 3 + d, 47, 7, 1, C.navy);
  drawText(s.m, 'PORT CALDER', 12, 14, 3 + d + 1, S.SIGN);
  return s.done('terminal', [{ [S.WALL]: 0xc4b596, [S.WALL2]: 0x927f63, [S.CORE]: 0x6d6350, [S.TRIM]: 0x4f7a78, [S.ROOF]: 0x4f7a78, [S.DOOR]: 0x35656a, [S.SIGN]: [0xffe2b0, N] }]);
}

function lighthouse(): BuildingDef {
  const m = new VoxelModel(28, 62, 28);
  m.cyl(14, 14, 13, 0, 3, C.stoneD).cyl(14, 14, 11, 3, 1, C.stone);
  for (let y = 4; y < 46; y++) m.cyl(14, 14, 8.4 - (y - 4) * 0.085, y, 1, Math.floor((y - 4) / 8) % 2 ? S.WALL2 : S.WALL);
  m.cyl(14, 14, 7.6, 46, 1, C.iron).cyl(14, 14, 3.6, 47, 7, C.glassL).cyl(14, 14, 1.8, 48, 5, C.glowY).cyl(14, 14, 5, 54, 1, S.WALL2);
  m.cyl(14, 14, 3.4, 55, 2, S.WALL2).cyl(14, 14, 1.6, 57, 2, S.WALL2).box(13, 59, 13, 1, 3, 1, C.iron);
  m.box(12, 4, 20, 4, 5, 4, 0).box(12, 4, 19, 4, 5, 1, C.woodD);
  return { id: 'lighthouse', model: m, wide: 14, deep: 14, rows: [palettes.row({ [S.WALL]: 0xe6e0d0, [S.WALL2]: 0x2f6f73 })] };
}

function radioHut(): BuildingDef {
  const w = 24;
  const d = 18;
  const s = new Shell(w, 9, d, 3, 14);
  s.body(0, 9);
  s.win(0, 3, 3, 6, 3);
  s.f(0, 14, 0, 0, 2, 5, 1, 0).f(0, 14, 0, 1, 2, 5, 1, S.DOOR);
  s.row(1, 2, d - 2, 3, 7, 3, 3);
  s.row(3, 2, d - 2, 3, 7, 3, 3);
  s.roof(9, 0, 0);
  s.m.box(3, 10, 3 + d - 2, 24, 7, 1, C.black);
  drawText(s.m, '88.1', 8, 11, 3 + d - 1, S.SIGN);
  return s.done('radiohut', [{ [S.WALL]: 0xb9a37f, [S.WALL2]: 0x8a7658, [S.CORE]: 0x6d6350, [S.TRIM]: 0x6b4a34, [S.ROOF]: 0x43484c, [S.DOOR]: 0xa8452f, [S.SIGN]: [0xff5a48, N] }]);
}

/** Hardware shop that sells more than hardware. */
function hardware(): BuildingDef {
  const def = shophouse('hardware', 34, 28, 3, { balcony: true }, 77);
  const m = def.model;
  m.box(6, 9, 4 + 28 + 1, 30, 9, 1, C.black);
  drawText(m, 'BRACK', 11, 11, 4 + 28 + 2, C.neonR);
  return def;
}

function gasCanopy(): BuildingDef {
  const m = new VoxelModel(36, 14, 24);
  for (const [x, z] of [[6, 6], [28, 6], [6, 16], [28, 16]]) m.box(x, 0, z, 2, 10, 2, C.white);
  m.box(1, 10, 1, 34, 2, 22, S.WALL).walls(0, 10, 0, 36, 2, 24, S.SIGN2).box(4, 9, 4, 28, 1, 16, C.white);
  for (let x = 8; x < 30; x += 9) m.box(x, 9, 8, 4, 1, 8, C.neonW);
  return { id: 'gascanopy', model: m, wide: 18, deep: 12, rows: [palettes.row({ [S.WALL]: 0xd8d2c2, [S.SIGN2]: [0xff8a2e, N] })] };
}

/** Every building design, as separate steps so loading can show progress. */
export const BUILDING_STEPS: (() => BuildingDef)[] = [
  () => rowhouse('row1', 18, 28, 3, { bay: 5 }, 1),
  () => rowhouse('row2', 16, 28, 4, { bay: 5, tank: true }, 2),
  () => rowhouse('row3', 24, 30, 3, { bay: 6, shop: true }, 3),
  () => rowhouse('row4', 22, 30, 5, { bay: 5, escape: true, tank: true }, 4),
  () => rowhouse('row5', 28, 32, 4, { bay: 6, escape: true, shop: true }, 5),
  () => rowhouse('row6', 20, 26, 2, { bay: 6, shop: true }, 6),
  () => shophouse('shop1', 24, 26, 3, { blade: 14 }, 11),
  () => shophouse('shop2', 34, 28, 4, { blade: 18, board: 'NOODLES', balcony: true }, 12),
  () => shophouse('shop3', 22, 26, 5, { blade: 22, balcony: true }, 13),
  () => shophouse('shop4', 40, 30, 3, { board: 'LANTERN', balcony: true }, 14),
  () => shophouse('shop5', 26, 28, 2, { board: 'BAKERY' }, 15),
  () => tower('tower1', 44, 44, 16, { style: 'ribbon', crown: true }, 21),
  () => tower('tower2', 48, 40, 24, { style: 'ribbon', sets: [[14, 5]], mast: 14, crown: true }, 22),
  () => tower('tower3', 52, 48, 12, { style: 'fin' }, 23),
  () => tower('tower4', 44, 44, 20, { style: 'deco', sets: [[9, 5], [15, 5]], mast: 12 }, 24),
  () => tower('tower5', 60, 34, 14, { style: 'slab', crown: true }, 25),
  () => tower('tower6', 40, 40, 30, { style: 'ribbon', sets: [[22, 4]], crown: true, mast: 10 }, 26),
  () => tower('tower7', 44, 36, 8, { style: 'deco' }, 27),
  () => shed('shed1', 52, 44, 17, { saw: true, doors: 3 }, 31),
  () => shed('shed2', 40, 48, 15, { doors: 2 }, 32),
  () => shed('shed3', 64, 40, 19, { doors: 4 }, 33),
  () => shed('shed4', 32, 32, 13, { doors: 1 }, 34),
  () => house('house1', 22, 18, 2, true),
  () => house('house2', 26, 20, 1, true),
  () => house('house3', 18, 18, 2, false),
  () => house('house4', 28, 18, 2, true),
  () => kiln(),
  () => haldenTower(),
  () => hospital(),
  () => policeHq(),
  () => garage(),
  () => coldStore(),
  () => controlHall(),
  () => turbineHall(),
  () => depotOffice(),
  () => terminal(),
  () => lighthouse(),
  () => radioHut(),
  () => hardware(),
  () => gasCanopy(),
];
