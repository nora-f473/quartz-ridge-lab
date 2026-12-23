import { hash2 } from '../core/math';
import { VoxelModel } from '../voxel/model';
import { C, GLOW, S, palettes, type RowSpec } from '../voxel/palette';
import { drawText, textWidth } from './font';

export type Surface = 'stone' | 'metal' | 'wood' | 'leaf' | 'glass' | 'dirt' | 'flesh' | 'water';

export interface PropDef {
  id: string;
  model: VoxelModel;
  /** Metres per voxel. */
  scale: number;
  surf: Surface;
  /** Distance in metres at which it stops being drawn. */
  draw: number;
  solid: boolean;
  /** Cars going faster than this (m/s) knock it over. */
  snap?: number;
  /** Bullets can chip voxels off. */
  chips?: boolean;
  /** Blows up when shot enough. */
  volatile?: boolean;
  shadow?: boolean;
  /** Depth of the point it stands on, for posts with a long arm. Defaults to the middle. */
  pivotZ?: number;
  rows: number[];
}

type Opts = Partial<Omit<PropDef, 'id' | 'model' | 'scale' | 'rows'>> & { rows?: RowSpec[] };

function prop(id: string, model: VoxelModel, scale: number, o: Opts = {}): PropDef {
  return {
    id,
    model,
    scale,
    surf: o.surf ?? 'metal',
    draw: o.draw ?? 150,
    solid: o.solid ?? true,
    snap: o.snap,
    chips: o.chips ?? scale <= 0.25,
    volatile: o.volatile,
    shadow: o.shadow ?? true,
    pivotZ: o.pivotZ,
    rows: (o.rows ?? [{}]).map((r) => palettes.row(r)),
  };
}

function box(w: number, h: number, d: number): VoxelModel {
  return new VoxelModel(w, h, d);
}

/** Leafy blob with ragged edges. */
function foliage(m: VoxelModel, cx: number, cy: number, cz: number, rx: number, ry: number, seed: number, cols: number[]): void {
  for (let y = Math.floor(cy - ry); y <= cy + ry; y++) {
    for (let z = Math.floor(cz - rx); z <= cz + rx; z++) {
      for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        const dz = (z + 0.5 - cz) / rx;
        const n = hash2(x * 7 + seed, y * 131 + z * 17);
        if (dx * dx + dy * dy + dz * dz > 0.72 + n * 0.34) continue;
        m.set(x, y, z, dy > 0.25 ? cols[2] : dy < -0.35 ? cols[0] : cols[n > 0.8 ? 2 : 1]);
      }
    }
  }
}

function lamp(): VoxelModel {
  const m = box(3, 27, 10);
  m.box(0, 0, 0, 3, 1, 3, C.iron).box(1, 1, 1, 1, 24, 1, C.iron).box(1, 24, 1, 1, 1, 8, C.iron);
  m.box(0, 24, 6, 3, 1, 4, C.iron).box(0, 23, 6, 3, 1, 4, C.lamp);
  return m;
}

function signal(): VoxelModel {
  const m = box(3, 24, 20);
  m.box(0, 0, 0, 3, 1, 3, C.coal).box(1, 1, 1, 1, 22, 1, C.coal).box(1, 22, 1, 1, 1, 18, C.coal);
  m.box(0, 17, 17, 3, 6, 2, C.black).box(0, 10, 1, 3, 5, 2, C.black);
  return m;
}

function powerPole(): VoxelModel {
  const m = box(13, 38, 3);
  m.box(6, 0, 1, 1, 38, 1, C.woodD).box(0, 33, 1, 13, 1, 1, C.woodD).box(2, 29, 1, 9, 1, 1, C.woodD);
  for (const x of [0, 4, 8, 12]) m.box(x, 34, 1, 1, 1, 1, C.verdigris);
  for (const x of [2, 10]) m.box(x, 30, 1, 1, 1, 1, C.verdigris);
  m.box(5, 23, 2, 3, 4, 1, C.steel);
  return m;
}

function tree(kind: number): VoxelModel {
  if (kind === 2) {
    // Tall narrow poplar.
    const m = box(7, 18, 7);
    m.box(3, 0, 3, 1, 6, 1, C.woodD);
    foliage(m, 3.5, 11, 3.5, 2.8, 7, 5, [C.leafD, C.leaf, C.leafL]);
    return m;
  }
  const m = box(12, 14, 12);
  m.box(5, 0, 5, 1, 7, 1, C.woodD).box(5, 5, 5, 3, 1, 1, C.woodD);
  if (kind === 0) foliage(m, 6, 9, 6, 5, 4.2, 11, [C.leafD, C.leaf, C.leafL]);
  else {
    foliage(m, 6, 9.4, 6, 4.4, 4.4, 23, [C.leafA, C.leafY, C.leafY]);
    m.recolor((v, x, y, z) => (v === C.leafY && hash2(x * 5 + y, z * 9 + y * 31) > 0.72 ? C.leafA : v));
  }
  return m;
}

function palm(): VoxelModel {
  const m = box(21, 32, 21);
  for (let y = 0; y < 26; y++) m.box(10 + Math.floor((y * y) / 260), y, 10, 1, 1, 1, y % 4 === 3 ? C.woodD : C.wood);
  const top = 12;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    for (let i = 0; i < 9; i++) {
      const y = 27 + Math.round(1.6 * Math.sin(i * 0.5) - i * i * 0.075);
      m.set(Math.round(top + Math.cos(a) * i), y, Math.round(10 + Math.sin(a) * i), i % 3 ? C.leaf : C.leafD);
    }
  }
  m.box(11, 25, 9, 3, 1, 3, C.woodD);
  return m;
}

function container(open: boolean): VoxelModel {
  const m = box(10, 11, 40);
  m.box(0, 0, 0, 10, 11, 40, S.PAINT);
  if (open) m.box(1, 1, 1, 8, 9, 39, 0);
  for (let z = 1; z < 40; z += 2) m.box(0, 1, z, 1, 9, 1, S.PAINT2).box(9, 1, z, 1, 9, 1, S.PAINT2);
  for (const y of [0, 10]) for (const x of [0, 9]) m.box(x, y, 0, 1, 1, 40, C.rustD);
  if (open) {
    m.box(1, 1, 0, 8, 9, 1, S.PAINT2);
    m.box(1, 0, 1, 8, 1, 39, C.woodD);
  } else {
    for (const x of [2, 7]) m.box(x, 1, 39, 1, 9, 1, C.steel);
  }
  return m;
}

function crate(n: number): VoxelModel {
  const m = box(n, n, n);
  m.box(0, 0, 0, n, n, n, C.woodL);
  m.recolor((c, x, y, z) => {
    const e = (v: number): boolean => v === 0 || v === n - 1;
    const edges = (e(x) ? 1 : 0) + (e(y) ? 1 : 0) + (e(z) ? 1 : 0);
    return edges >= 2 ? C.wood : y % 3 === 2 ? C.wood : c;
  });
  return m;
}

function barrel(volatile: boolean): VoxelModel {
  const m = box(6, 9, 6);
  m.cyl(3, 3, 3, 0, 9, volatile ? C.red : C.teal);
  m.cyl(3, 3, 3, 2, 1, C.iron).cyl(3, 3, 3, 6, 1, C.iron).cyl(3, 3, 2, 8, 1, C.steel);
  if (volatile) m.recolor((c, _x, y) => (y === 4 && c === C.red ? C.yellow : c));
  return m;
}

function fence(): VoxelModel {
  const m = box(16, 10, 1);
  for (const x of [0, 8]) m.box(x, 0, 0, 1, 10, 1, C.steel);
  m.box(0, 9, 0, 16, 1, 1, C.steel);
  for (const y of [1, 3, 5, 7]) m.box(0, y, 0, 16, 1, 1, C.silver);
  return m;
}

function transformer(): VoxelModel {
  const m = box(12, 18, 10);
  m.box(1, 0, 1, 10, 1, 8, C.concreteD).box(2, 1, 2, 8, 9, 6, C.verdigris);
  for (let x = 2; x < 10; x += 2) m.box(x, 2, 1, 1, 7, 1, C.slate).box(x, 2, 8, 1, 7, 1, C.slate);
  for (const x of [3, 6, 9]) {
    m.box(x - 1, 10, 4, 1, 5, 1, C.brickO).box(x - 1, 11, 4, 1, 1, 1, C.white).box(x - 1, 13, 4, 1, 1, 1, C.white).box(x - 1, 15, 4, 1, 1, 1, C.copper);
  }
  m.box(4, 5, 8, 3, 2, 1, C.yellow);
  return m;
}

/** Coil tower feeding Roke's suit in the last fight. */
function coil(): VoxelModel {
  const m = box(12, 34, 12);
  m.cyl(6, 6, 6, 0, 2, C.concreteD).cyl(6, 6, 4.6, 2, 3, C.iron).cyl(6, 6, 2.6, 5, 24, C.copper);
  for (let y = 6; y < 28; y += 3) m.cyl(6, 6, 3.6, y, 1, C.copper);
  for (let y = 7; y < 28; y += 6) m.cyl(6, 6, 3.9, y, 1, C.glowC);
  m.ellipsoid(6, 31, 6, 4.4, 3, 4.4, C.steel).box(5, 33, 5, 2, 1, 2, C.glowC);
  return m;
}

function gantry(): VoxelModel {
  const m = box(40, 92, 120);
  for (const x of [4, 32]) {
    for (const z of [30, 58]) m.box(x, 0, z, 3, 60, 3, S.PAINT);
    m.box(x, 0, 30, 3, 3, 31, S.PAINT).box(x, 26, 30, 3, 2, 31, S.PAINT).box(x, 58, 6, 3, 4, 112, S.PAINT);
    for (let k = 0; k < 24; k++) m.box(x + 1, 28 + k, 33 + k, 1, 2, 1, C.steel);
  }
  for (let z = 8; z < 118; z += 12) m.box(4, 60, z, 31, 1, 2, C.steel);
  m.box(4, 58, 30, 31, 3, 3, S.PAINT).box(4, 58, 58, 31, 3, 3, S.PAINT);
  for (const x of [6, 33]) m.box(x, 62, 44, 1, 28, 1, S.PAINT);
  for (let k = 0; k < 56; k++) m.set(6, 90 - Math.floor(k / 2), 44 + k, C.steel), m.set(33, 90 - Math.floor(k / 2), 44 + k, C.steel);
  m.box(6, 89, 44, 28, 1, 1, S.PAINT).box(14, 52, 74, 12, 6, 8, C.white).box(15, 53, 82, 10, 3, 1, C.glass).box(19, 30, 78, 1, 22, 1, C.coal).box(15, 28, 74, 10, 2, 9, C.yellow);
  m.box(19, 90, 44, 2, 1, 1, C.glowR);
  return m;
}

function cargoShip(): VoxelModel {
  const m = box(34, 48, 200);
  for (let z = 0; z < 200; z++) {
    const bow = z > 165 ? (z - 165) / 35 : 0;
    const stern = z < 10 ? (10 - z) / 22 : 0;
    const half = Math.max(1, Math.round(16 * (1 - bow * bow) * (1 - stern * 0.4)));
    m.box(17 - half, 0, z, half * 2, 5, 1, C.redD).box(17 - half, 5, z, half * 2, 11, 1, S.PAINT);
    if (half > 3) m.box(17 - half + 1, 16, z, half * 2 - 2, 1, 1, C.rust).box(17 - half, 16, z, 1, 2, 1, C.white).box(17 + half - 1, 16, z, 1, 2, 1, C.white);
  }
  const cols = [C.blue, C.redD, C.teal, C.orange, C.concreteL, C.green, C.navy];
  for (let z = 44; z < 160; z += 25) {
    for (let x = 3; x < 30; x += 6) {
      const n = 1 + Math.floor(hash2(x, z) * 4);
      for (let k = 0; k < n; k++) m.box(x, 17 + k * 5, z, 5, 5, 24, cols[Math.floor(hash2(x + k * 9, z) * cols.length)]);
    }
  }
  m.box(4, 17, 10, 26, 18, 22, C.white).box(2, 35, 14, 30, 6, 12, C.white).box(3, 37, 26, 28, 2, 1, C.window).box(12, 41, 12, 8, 7, 7, S.PAINT);
  for (let y = 20; y < 34; y += 5) m.box(6, y, 32, 22, 2, 1, C.window).box(3, y, 13, 1, 2, 16, C.window).box(30, y, 13, 1, 2, 16, C.window);
  return m;
}

function ferry(): VoxelModel {
  const m = box(22, 30, 72);
  for (let z = 0; z < 72; z++) {
    const e = Math.max(0, Math.abs(z - 35.5) - 26) / 10;
    const half = Math.max(2, Math.round(10.5 * (1 - e * e)));
    m.box(11 - half, 0, z, half * 2, 3, 1, C.navy).box(11 - half, 3, z, half * 2, 4, 1, C.white);
  }
  m.box(2, 7, 10, 18, 7, 52, C.cream).box(3, 9, 9, 16, 3, 54, C.glassL).box(1, 14, 8, 20, 1, 56, C.white).box(4, 15, 26, 14, 6, 18, C.cream).box(5, 17, 25, 12, 3, 20, C.glassL).box(3, 21, 24, 16, 1, 22, C.white);
  m.box(8, 22, 30, 6, 7, 8, C.orange).box(8, 27, 30, 6, 1, 8, C.black);
  for (let z = 12; z < 62; z += 6) m.box(1, 9, z, 1, 3, 3, C.window).box(20, 9, z, 1, 3, 3, C.window);
  return m;
}

function boat(): VoxelModel {
  const m = box(12, 20, 32);
  for (let z = 0; z < 32; z++) {
    const bow = z > 20 ? (z - 20) / 12 : 0;
    const half = Math.max(1, Math.round(5.5 * (1 - bow * bow)));
    m.box(6 - half, 0, z, half * 2, 4, 1, S.PAINT).box(6 - half, 4, z, half * 2, 1, 1, S.PAINT2);
    if (half > 2) m.box(6 - half + 1, 4, z, half * 2 - 2, 1, 1, C.wood);
  }
  m.box(3, 5, 6, 6, 6, 8, C.white).box(4, 8, 14, 4, 2, 1, C.window).box(2, 11, 5, 8, 1, 10, S.PAINT2).box(5, 12, 8, 1, 8, 1, C.woodD);
  return m;
}

function stall(): VoxelModel {
  const m = box(14, 12, 10);
  for (const x of [0, 13]) for (const z of [0, 9]) m.box(x, 0, z, 1, 10, 1, C.wood);
  m.box(1, 3, 2, 12, 1, 7, C.woodD).box(1, 0, 2, 12, 3, 1, C.wood);
  for (let x = 0; x < 14; x++) {
    const c = x % 4 < 2 ? S.AWN1 : S.AWN2;
    m.box(x, 11, 2, 1, 1, 6, c).box(x, 10, 0, 1, 1, 10, c).box(x, 11, 0, 1, 1, 2, 0).box(x, 9, 9, 1, 1, 1, c);
  }
  const goods = [C.orange, C.red, C.leafL, C.yellow, C.purple, C.green];
  for (let x = 1; x < 13; x += 2) m.box(x, 4, 4, 2, 1 + (x % 3 === 0 ? 1 : 0), 4, goods[(x * 5) % goods.length]);
  m.box(6, 9, 5, 1, 1, 1, C.neonO);
  return m;
}

function billboard(line1: string, line2: string): VoxelModel {
  const w = Math.max(textWidth(line1), textWidth(line2)) + 6;
  const m = box(w, 34, 4);
  for (const x of [Math.floor(w * 0.2), Math.floor(w * 0.8)]) m.box(x, 0, 1, 2, 18, 2, C.iron);
  m.box(0, 16, 1, w, 18, 1, S.PAINT).walls(0, 16, 1, w, 1, 1, C.iron).box(0, 16, 2, w, 1, 2, C.steel);
  for (let x = 3; x < w; x += 8) m.box(x, 17, 3, 2, 1, 1, C.neonW);
  drawText(m, line1, Math.floor((w - textWidth(line1)) / 2), 26, 2, S.SIGN);
  drawText(m, line2, Math.floor((w - textWidth(line2)) / 2), 19, 2, S.SIGN2);
  return m;
}

function mast(): VoxelModel {
  const m = box(20, 220, 20);
  for (let y = 0; y < 210; y++) {
    const r = Math.max(1, Math.round(9 - y * 0.042));
    const c = Math.floor(y / 22) % 2 ? C.white : C.red;
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) m.set(10 + a * r - (a > 0 ? 1 : 0), y, 10 + b * r - (b > 0 ? 1 : 0), c);
    if (y % 9 === 0) m.walls(10 - r, y, 10 - r, r * 2, 1, r * 2, c);
  }
  m.box(9, 210, 9, 2, 8, 2, C.steel).box(9, 218, 9, 2, 2, 2, C.glowR).box(8, 110, 8, 4, 1, 4, C.glowR);
  return m;
}

function bench(): VoxelModel {
  const m = box(14, 7, 5);
  for (const x of [1, 11]) m.box(x, 0, 1, 2, 3, 3, C.iron);
  m.box(0, 3, 0, 14, 1, 5, C.wood).box(0, 5, 0, 14, 2, 1, C.wood);
  m.box(1, 4, 0, 1, 1, 1, C.iron).box(12, 4, 0, 1, 1, 1, C.iron);
  return m;
}

function busStop(): VoxelModel {
  const m = box(18, 11, 7);
  m.box(0, 0, 0, 1, 10, 1, C.slate).box(17, 0, 0, 1, 10, 1, C.slate).box(0, 0, 6, 1, 10, 1, C.slate).box(17, 0, 6, 1, 10, 1, C.slate);
  m.box(1, 2, 0, 16, 7, 1, C.glassL).box(0, 10, 0, 18, 1, 7, C.slate).box(3, 2, 1, 12, 1, 2, C.wood).box(0, 2, 1, 1, 6, 5, C.neonW);
  return m;
}

function dumpster(): VoxelModel {
  const m = box(16, 10, 9);
  m.box(0, 1, 0, 16, 7, 9, C.green).box(1, 7, 1, 14, 1, 7, C.black).box(0, 8, 0, 16, 1, 8, C.coal).box(1, 0, 1, 2, 1, 2, C.black).box(13, 0, 6, 2, 1, 2, C.black).box(0, 4, 0, 16, 1, 9, C.leafD);
  return m;
}

function barrier(): VoxelModel {
  const m = box(18, 7, 5);
  m.box(0, 0, 0, 18, 2, 5, C.concreteL).box(0, 2, 1, 18, 5, 3, C.concreteL);
  for (let x = 0; x < 18; x += 6) m.box(x, 4, 1, 3, 1, 3, C.hivizO);
  return m;
}

function spool(): VoxelModel {
  const m = box(6, 12, 12);
  for (const x of [0, 5]) for (let y = 0; y < 12; y++) for (let z = 0; z < 12; z++) if ((y - 5.5) ** 2 + (z - 5.5) ** 2 <= 36) m.set(x, y, z, C.wood);
  for (let x = 1; x < 5; x++) for (let y = 0; y < 12; y++) for (let z = 0; z < 12; z++) if ((y - 5.5) ** 2 + (z - 5.5) ** 2 <= 17) m.set(x, y, z, x % 2 ? C.copper : C.rust);
  return m;
}

function pump(): VoxelModel {
  const m = box(6, 13, 4);
  m.box(0, 0, 0, 6, 12, 4, C.red).box(1, 7, 0, 4, 3, 1, C.glowW).box(1, 7, 3, 4, 3, 1, C.glowW).box(0, 12, 0, 6, 1, 4, C.white).box(5, 3, 1, 1, 5, 2, C.black);
  return m;
}

function fountain(): VoxelModel {
  const m = box(24, 12, 24);
  m.cyl(12, 12, 12, 0, 2, C.stone).cyl(12, 12, 10.5, 1, 1, C.water).cyl(12, 12, 3, 1, 5, C.stone).cyl(12, 12, 5, 6, 1, C.stone).cyl(12, 12, 4, 7, 1, C.water).box(11, 7, 11, 2, 5, 2, C.copper);
  return m;
}

function bandstand(): VoxelModel {
  const m = box(24, 20, 24);
  m.cyl(12, 12, 12, 0, 2, C.stone).cyl(12, 12, 11, 1, 1, C.wood);
  for (let k = 0; k < 8; k++) m.box(Math.round(12 + Math.cos((k / 8) * Math.PI * 2) * 9.5 - 0.5), 2, Math.round(12 + Math.sin((k / 8) * Math.PI * 2) * 9.5 - 0.5), 1, 10, 1, C.white);
  for (let k = 0; k < 7; k++) m.cyl(12, 12, 12 - k * 1.7, 12 + k, 1, k % 2 ? C.verdigris : C.teal);
  m.box(11, 11, 11, 2, 1, 2, C.lamp);
  return m;
}

function beachHut(): VoxelModel {
  const m = box(12, 14, 12);
  m.box(1, 0, 1, 10, 9, 10, S.PAINT);
  for (let x = 1; x < 11; x += 2) m.box(x, 0, 1, 1, 9, 10, S.PAINT2);
  for (let k = 0; k < 6; k++) m.box(k, 9 + Math.min(k, 4), 0, 12 - k * 2, 1, 12, C.white);
  m.box(4, 0, 10, 4, 7, 1, C.white);
  return m;
}

function parasol(): VoxelModel {
  const m = box(12, 12, 12);
  m.box(5, 0, 5, 1, 10, 1, C.woodL);
  for (let k = 0; k < 3; k++) {
    for (let z = 0; z < 12; z++) for (let x = 0; x < 12; x++) if ((x - 5.5) ** 2 + (z - 5.5) ** 2 < (6 - k * 1.8) ** 2) m.set(x, 8 + k, z, (x < 6) === (z < 6) ? S.AWN1 : S.AWN2);
  }
  return m;
}

function hydrant(): VoxelModel {
  const m = box(4, 7, 4);
  m.box(1, 0, 1, 2, 6, 2, C.red).box(0, 0, 0, 4, 1, 4, C.redD).box(0, 3, 1, 4, 1, 2, C.red).box(1, 3, 0, 2, 1, 4, C.red).box(1, 6, 1, 2, 1, 2, C.redD);
  return m;
}

function bin(): VoxelModel {
  const m = box(5, 8, 5);
  m.box(0, 0, 0, 5, 7, 5, C.leafD).box(0, 6, 0, 5, 1, 5, C.black).box(1, 7, 1, 3, 1, 3, C.black);
  return m;
}

function newsbox(): VoxelModel {
  const m = box(5, 9, 4);
  m.box(0, 0, 0, 1, 3, 4, C.iron).box(4, 0, 0, 1, 3, 4, C.iron).box(0, 3, 0, 5, 6, 4, S.PAINT).box(1, 5, 3, 3, 3, 1, C.white);
  return m;
}

function cone(): VoxelModel {
  const m = box(4, 6, 4);
  m.box(0, 0, 0, 4, 1, 4, C.black).box(1, 1, 1, 2, 5, 2, C.hivizO).box(1, 3, 1, 2, 1, 2, C.white);
  return m;
}

function lanternPost(): VoxelModel {
  const m = box(5, 22, 5);
  m.box(2, 0, 2, 1, 18, 1, C.redD).box(0, 16, 2, 5, 1, 1, C.redD).box(0, 12, 1, 2, 3, 3, C.neonO).box(3, 12, 1, 2, 3, 3, C.neonR).box(1, 18, 1, 3, 1, 3, C.redD).box(2, 19, 2, 1, 2, 1, C.yellow);
  return m;
}

function bush(): VoxelModel {
  const m = box(6, 3, 6);
  foliage(m, 3, 1, 3, 3, 2.2, 3, [C.leafD, C.leaf, C.leafL]);
  return m;
}

function tank(): VoxelModel {
  const m = box(24, 20, 24);
  m.cyl(12, 12, 12, 0, 18, C.concreteL).cyl(12, 12, 12, 8, 1, C.copper).cyl(12, 12, 10, 18, 1, C.concrete).box(11, 0, 23, 2, 18, 1, C.iron);
  return m;
}

function gatehouse(): VoxelModel {
  const m = box(14, 14, 14);
  m.box(1, 0, 1, 12, 11, 12, S.WALL).box(2, 5, 12, 10, 4, 1, C.window).box(12, 5, 2, 1, 4, 10, C.window).box(1, 5, 2, 1, 4, 10, C.window).box(0, 11, 0, 14, 2, 14, C.copper);
  return m;
}

function pallet(): VoxelModel {
  const m = box(10, 9, 10);
  for (let x = 0; x < 10; x += 3) m.box(x, 0, 0, 1, 1, 10, C.wood);
  m.box(0, 1, 0, 10, 1, 10, C.woodL).box(1, 2, 1, 8, 6, 8, C.tarp).box(1, 5, 1, 8, 1, 8, C.woodD);
  return m;
}

const N = GLOW.NEON;
const PAINTS: RowSpec[] = [
  { [S.PAINT]: 0x2f5f9e, [S.PAINT2]: 0x264d80 },
  { [S.PAINT]: 0x9c3a2a, [S.PAINT2]: 0x7f2e21 },
  { [S.PAINT]: 0x2e7f7c, [S.PAINT2]: 0x256664 },
  { [S.PAINT]: 0xc9772b, [S.PAINT2]: 0xa66022 },
  { [S.PAINT]: 0x5f7a45, [S.PAINT2]: 0x4c6237 },
  { [S.PAINT]: 0xb5b1a7, [S.PAINT2]: 0x96928a },
];
const AWNINGS: RowSpec[] = [
  { [S.AWN1]: 0xb8362b, [S.AWN2]: 0xf1e3c8 },
  { [S.AWN1]: 0x1f7f78, [S.AWN2]: 0xf1e3c8 },
  { [S.AWN1]: 0xd98a2b, [S.AWN2]: 0x5a3a2a },
  { [S.AWN1]: 0x3b5fa0, [S.AWN2]: 0xf0e0cc },
];
const BOARDS: RowSpec[] = [
  { [S.PAINT]: 0x12323a, [S.SIGN]: [0x7fe9ff, N], [S.SIGN2]: [0xfff1dc, N] },
  { [S.PAINT]: 0x3b1712, [S.SIGN]: [0xffb04a, N], [S.SIGN2]: [0xfff1dc, N] },
  { [S.PAINT]: 0x2a1d3c, [S.SIGN]: [0xff7ab8, N], [S.SIGN2]: [0xffe2b0, N] },
];

export function createProps(): PropDef[] {
  const street: Opts = { snap: 5 };
  return [
    prop('lamp', lamp(), 0.25, { draw: 280, snap: 9, pivotZ: 1.5 }),
    prop('signal', signal(), 0.25, { draw: 240, snap: 11, pivotZ: 1.5 }),
    prop('powerpole', powerPole(), 0.25, { draw: 260, surf: 'wood', snap: 16 }),
    prop('tree1', tree(0), 0.5, { draw: 380, surf: 'leaf', chips: false }),
    prop('tree2', tree(1), 0.5, { draw: 380, surf: 'leaf', chips: false }),
    prop('tree3', tree(2), 0.5, { draw: 380, surf: 'leaf', chips: false }),
    prop('palm', palm(), 0.3, { draw: 340, surf: 'leaf', chips: false }),
    prop('bush', bush(), 0.4, { draw: 130, surf: 'leaf', solid: false, chips: false }),
    prop('bench', bench(), 0.125, { draw: 110, surf: 'wood', ...street }),
    prop('bin', bin(), 0.14, { draw: 110, ...street, snap: 3 }),
    prop('hydrant', hydrant(), 0.14, { draw: 100, ...street, snap: 4 }),
    prop('newsbox', newsbox(), 0.13, { draw: 100, ...street, snap: 3, rows: PAINTS }),
    prop('cone', cone(), 0.125, { draw: 90, solid: false, snap: 1 }),
    prop('busstop', busStop(), 0.25, { draw: 170, snap: 9 }),
    prop('dumpster', dumpster(), 0.14, { draw: 120, snap: 12 }),
    prop('barrier', barrier(), 0.125, { draw: 150, surf: 'stone' }),
    prop('crate', crate(8), 0.135, { draw: 130, surf: 'wood', snap: 6 }),
    prop('bigcrate', crate(12), 0.135, { draw: 170, surf: 'wood', snap: 11 }),
    prop('barrel', barrel(false), 0.115, { draw: 120, snap: 4 }),
    prop('fuel', barrel(true), 0.115, { draw: 130, snap: 4, volatile: true }),
    prop('pallet', pallet(), 0.13, { draw: 120, surf: 'wood', snap: 7 }),
    prop('spool', spool(), 0.13, { draw: 140, surf: 'wood', snap: 8 }),
    prop('fence', fence(), 0.25, { draw: 210, snap: 11 }),
    prop('container', container(false), 0.25, { draw: 420, rows: PAINTS }),
    prop('containeropen', container(true), 0.25, { draw: 420, rows: PAINTS }),
    prop('transformer', transformer(), 0.25, { draw: 260 }),
    prop('coil', coil(), 0.25, { draw: 400, chips: false }),
    prop('gantry', gantry(), 0.5, { draw: 760, chips: false, rows: [{ [S.PAINT]: 0xc9772b }, { [S.PAINT]: 0x2e7f7c }] }),
    prop('ship', cargoShip(), 0.5, { draw: 800, chips: false, rows: [{ [S.PAINT]: 0x22324f }] }),
    prop('ferry', ferry(), 0.5, { draw: 700, chips: false }),
    prop('boat', boat(), 0.3, { draw: 320, surf: 'wood', chips: false, rows: [{ [S.PAINT]: 0x2e7f7c, [S.PAINT2]: 0xe8e5dc }, { [S.PAINT]: 0xb8362b, [S.PAINT2]: 0xe2a82c }, { [S.PAINT]: 0x2f5f9e, [S.PAINT2]: 0xe8e5dc }] }),
    prop('stall', stall(), 0.25, { draw: 200, surf: 'wood', rows: AWNINGS, snap: 9 }),
    prop('board1', billboard('HALDEN P&L', 'LIGHT YOU CAN TRUST'), 0.25, { draw: 380, rows: BOARDS, chips: false }),
    prop('board2', billboard('NIGHT DESK 88.1', 'STAY UP WITH US'), 0.25, { draw: 380, rows: BOARDS, chips: false }),
    prop('board3', billboard('SALTGATE', 'THE SEA IS FREE'), 0.25, { draw: 380, rows: BOARDS, chips: false }),
    prop('mast', mast(), 0.25, { draw: 900, chips: false }),
    prop('pump', pump(), 0.15, { draw: 130, volatile: true, snap: 6 }),
    prop('fountain', fountain(), 0.4, { draw: 200, surf: 'stone', chips: false }),
    prop('bandstand', bandstand(), 0.4, { draw: 260, surf: 'stone', chips: false }),
    prop('beachhut', beachHut(), 0.25, { draw: 240, surf: 'wood', rows: PAINTS }),
    prop('parasol', parasol(), 0.22, { draw: 200, surf: 'wood', solid: false, rows: AWNINGS }),
    prop('lanternpost', lanternPost(), 0.25, { draw: 200, snap: 7 }),
    prop('tank', tank(), 0.5, { draw: 420, surf: 'stone', chips: false }),
    prop('gatehouse', gatehouse(), 0.3, { draw: 260, surf: 'stone', rows: [{ [S.WALL]: 0x4e565c }] }),
  ];
}
