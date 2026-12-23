import { VoxelModel } from '../voxel/model';
import { C, S, palettes, type RowSpec } from '../voxel/palette';
import { drawText } from '../world/font';

export type CarId = 'moth' | 'marlin' | 'vesper' | 'ox' | 'drayman' | 'cab' | 'patrol' | 'bulwark' | 'lineman' | 'courier';

/** Metres per vehicle voxel. */
export const CAR_SCALE = 0.13;

export interface CarSpec {
  id: CarId;
  name: string;
  /** Tonnes. */
  mass: number;
  /** m/s^2 and m/s. */
  accel: number;
  top: number;
  brake: number;
  /** Sideways hold in g. */
  grip: number;
  hp: number;
  /** How often it turns up in traffic, 0 for never. */
  common: number;
  seats: number;
  rows: number[];
  model: VoxelModel;
  /** Wheel positions in voxels: half track, front and rear z, radius. */
  track: number;
  wf: number;
  wr: number;
  /** Half sizes in metres and height. */
  hw: number;
  hl: number;
  h: number;
  /** How far forward of the middle the front seats are, in metres. */
  cab: number;
}

interface Shape {
  l: number;
  w: number;
  /** Top of the bodywork, top of the roof. */
  belt: number;
  roof: number;
  low: number;
  /** Cabin start and end along z at the belt line, and how fast each end slopes in. */
  cr: number;
  cf: number;
  rr: number;
  rf: number;
  wf: number;
  wr: number;
}

function shell(s: Shape, sy: number): VoxelModel {
  const m = new VoxelModel(s.w + 2, sy, s.l);
  const x0 = 1;
  m.box(x0 + 2, s.low - 1, 2, s.w - 4, 1, s.l - 4, C.black);
  for (let y = s.low; y <= s.belt; y++) {
    const tuck = y === s.low || y === s.belt ? 1 : 0;
    m.box(x0, y, tuck, s.w, 1, s.l - tuck * 2, y === s.low ? S.PAINT2 : S.PAINT);
    for (const z of [tuck, s.l - 1 - tuck]) for (const x of [x0, x0 + s.w - 1]) m.set(x, y, z, 0);
  }
  for (let y = s.belt + 1; y <= s.roof; y++) {
    const k = y - s.belt - 1;
    const z0 = s.cr + Math.round(k * s.rr);
    const z1 = s.cf - Math.round(k * s.rf);
    if (y === s.roof) {
      m.box(x0 + 1, y, z0, s.w - 2, 1, z1 - z0, S.PAINT);
      continue;
    }
    m.box(x0 + 1, y, z0, s.w - 2, 1, z1 - z0, C.glass);
    // Pillars at the corners and between the doors.
    for (const x of [x0 + 1, x0 + s.w - 2]) for (const z of [z0, z1 - 1, Math.floor((z0 + z1) / 2)]) m.set(x, y, z, S.PAINT);
  }
  arches(m, s.w, s.wf, s.wr, 2.6);
  // Lamps, grille, bumpers and plates.
  const f = s.l - 1;
  const ly = Math.min(s.belt - 1, s.low + 2);
  m.box(x0 + 1, ly, f, 3, 1, 1, C.head).box(x0 + s.w - 4, ly, f, 3, 1, 1, C.head).box(x0 + 4, ly - 1, f, s.w - 8, 2, 1, C.black).box(x0 + 1, s.low, f - 1, s.w - 2, 1, 2, C.coal);
  m.box(x0 + 1, ly, 0, 3, 1, 1, C.tail).box(x0 + s.w - 4, ly, 0, 3, 1, 1, C.tail).box(x0 + 5, ly - 1, 0, s.w - 10, 1, 1, C.white).box(x0 + 1, s.low, 0, s.w - 2, 1, 2, C.coal);
  for (const x of [x0, x0 + s.w - 1]) m.set(x, s.belt - 1, Math.floor((s.cr + s.cf) / 2) - 3, C.chrome);
  m.box(0, s.belt + 1, s.cf - 3, 1, 1, 1, S.PAINT).box(s.w + 1, s.belt + 1, s.cf - 3, 1, 1, 1, S.PAINT);
  return m;
}

function arches(m: VoxelModel, w: number, wf: number, wr: number, r: number): void {
  for (const wz of [wf, wr]) {
    for (let y = 0; y < 8; y++) for (let z = Math.floor(wz - 5); z <= wz + 5; z++) {
      const d = Math.hypot(z + 0.5 - wz, y + 0.5 - r);
      for (let k = 1; k <= 3; k++) for (const x of [k, w + 1 - k]) {
        if (d < r + 0.95) m.set(x, y, z, 0);
        else if (d < r + 1.75 && k === 1 && m.get(x, y, z)) m.set(x, y, z, C.coal);
      }
    }
  }
}

const PAINTS: number[][] = [
  [0xb5352c, 0x7c231d], [0x2e6f86, 0x204f60], [0xd9d4c6, 0x9d988c], [0x2a2d31, 0x1a1c1f], [0xd98a2b, 0x9c5f1c], [0x5d7f4a, 0x415a33], [0x7d8890, 0x575f66], [0x4a3f6e, 0x332b4d], [0xc9b48a, 0x8f7f60],
];
const paints = (list: number[][]): number[] => list.map(([a, b]) => palettes.row({ [S.PAINT]: a, [S.PAINT2]: b, [S.PAINT3]: 0xe8e5dc }));
const one = (r: RowSpec): number[] => [palettes.row(r)];

function moth(): VoxelModel {
  const m = shell({ l: 28, w: 13, belt: 6, roof: 11, low: 2, cr: 2, cf: 21, rr: 0.5, rf: 1, wf: 22.5, wr: 5.5 }, 13);
  m.box(4, 12, 8, 1, 1, 8, C.iron).box(10, 12, 8, 1, 1, 8, C.iron);
  return m;
}

const SEDAN: Shape = { l: 34, w: 14, belt: 6, roof: 10, low: 2, cr: 6, cf: 25, rr: 1.2, rf: 1.6, wf: 27, wr: 7 };

function marlin(): VoxelModel {
  const m = shell(SEDAN, 12);
  m.box(1, 5, 6, 1, 1, 20, S.PAINT2).box(14, 5, 6, 1, 1, 20, S.PAINT2);
  return m;
}

function vesper(): VoxelModel {
  const m = shell({ l: 35, w: 15, belt: 5, roof: 8, low: 2, cr: 5, cf: 22, rr: 2.2, rf: 2.4, wf: 28, wr: 6.5 }, 11);
  m.recolor((c, x) => (c === S.PAINT && (x === 7 || x === 9) ? S.PAINT3 : c));
  m.box(2, 6, 0, 1, 2, 2, C.coal).box(14, 6, 0, 1, 2, 2, C.coal).box(1, 8, 0, 15, 1, 3, S.PAINT).box(6, 6, 27, 5, 1, 4, C.coal);
  m.box(1, 4, 24, 1, 1, 3, C.black).box(15, 4, 24, 1, 1, 3, C.black).box(5, 2, 0, 2, 1, 1, C.chrome).box(10, 2, 0, 2, 1, 1, C.chrome);
  return m;
}

function ox(): VoxelModel {
  const m = shell({ l: 40, w: 15, belt: 8, roof: 13, low: 3, cr: 18, cf: 31, rr: 0.2, rf: 1.1, wf: 33, wr: 8 }, 15);
  m.box(3, 5, 1, 11, 4, 16, 0).box(3, 4, 1, 11, 1, 16, C.woodD).box(1, 9, 1, 1, 1, 16, C.iron).box(15, 9, 1, 1, 1, 16, C.iron).box(2, 14, 20, 13, 1, 1, C.iron);
  for (const x of [3, 6, 10, 13]) m.set(x, 14, 21, C.lamp);
  return m;
}

function van(paint2: boolean): VoxelModel {
  const w = 16;
  const l = 42;
  const m = new VoxelModel(w + 2, 20, l);
  m.box(3, 2, 2, w - 4, 1, l - 4, C.black).box(1, 3, 0, w, 14, 32, S.PAINT).box(1, 3, 32, w, 7, 9, S.PAINT).box(1, 3, 0, w, 1, l - 1, S.PAINT2);
  for (let k = 0; k < 6; k++) m.box(2, 10 + k, 32, w - 2, 1, 7 - k, C.glass).box(2, 10 + k, 32 + 6 - k, 1, 1, 1, S.PAINT).box(w - 1, 10 + k, 32 + 6 - k, 1, 1, 1, S.PAINT);
  m.box(1, 10, 32, 1, 5, 1, S.PAINT).box(w, 10, 32, 1, 5, 1, S.PAINT).box(2, 16, 30, w - 2, 1, 4, S.PAINT);
  arches(m, w, 35, 8, 2.9);
  m.box(2, 5, 40, 3, 2, 1, C.head).box(w - 3, 5, 40, 3, 2, 1, C.head).box(6, 4, 40, 6, 3, 1, C.black).box(1, 3, 40, w, 1, 1, C.coal);
  m.box(1, 5, 0, 1, 3, 1, C.tail).box(w, 5, 0, 1, 3, 1, C.tail).box(8, 4, 0, 2, 12, 1, S.PAINT2).box(6, 8, 0, 1, 2, 1, C.chrome).box(11, 8, 0, 1, 2, 1, C.chrome);
  m.box(0, 10, 34, 1, 3, 1, C.black).box(w + 1, 10, 34, 1, 3, 1, C.black);
  if (paint2) m.box(1, 9, 1, 1, 2, 30, S.PAINT3).box(w, 9, 1, 1, 2, 30, S.PAINT3);
  return m;
}

function cab(): VoxelModel {
  const m = marlin();
  for (let z = 5; z < 27; z++) for (const x of [1, 14]) if (m.get(x, 4, z)) m.set(x, 4, z, z % 2 ? C.black : C.white);
  m.box(5, 11, 13, 6, 1, 3, C.neonO);
  return m;
}

function patrol(): VoxelModel {
  const m = marlin();
  m.box(4, 11, 14, 4, 1, 2, C.sirenA).box(8, 11, 14, 4, 1, 2, C.sirenB).box(4, 3, 33, 1, 3, 1, C.steel).box(11, 3, 33, 1, 3, 1, C.steel);
  for (let z = 9; z < 25; z++) for (const x of [1, 14]) for (const y of [3, 4, 5]) if (m.get(x, y, z)) m.set(x, y, z, S.PAINT3);
  return m;
}

function bulwark(): VoxelModel {
  const w = 18;
  const l = 48;
  const m = new VoxelModel(w + 2, 23, l);
  m.box(3, 3, 2, w - 4, 1, l - 4, C.black).box(1, 4, 0, w, 14, 34, S.PAINT).box(1, 4, 34, w, 8, 13, S.PAINT).box(2, 18, 1, w - 2, 1, 32, S.PAINT2);
  for (let k = 0; k < 6; k++) m.box(2, 12 + k, 34, w - 2, 1, 5 - Math.floor(k / 2), k > 0 && k < 5 ? C.glass : S.PAINT);
  m.box(1, 13, 26, 1, 3, 5, C.glass).box(w, 13, 26, 1, 3, 5, C.glass).box(1, 10, 2, 1, 2, 20, S.PAINT3).box(w, 10, 2, 1, 2, 20, S.PAINT3);
  arches(m, w, 40, 9, 3.6);
  m.box(1, 5, 46, w, 3, 2, C.steel).box(2, 9, 46, 3, 2, 1, C.head).box(w - 3, 9, 46, 3, 2, 1, C.head).box(1, 7, 0, 2, 2, 1, C.tail).box(w - 1, 7, 0, 2, 2, 1, C.tail).box(9, 6, 0, 2, 11, 1, C.black);
  m.box(5, 19, 28, 5, 1, 2, C.sirenA).box(10, 19, 28, 5, 1, 2, C.sirenB).cyl(10, 12, 3, 19, 1, C.iron);
  return m;
}

/** Halden bucket truck: the one Mara knows by heart. */
function lineman(): VoxelModel {
  const w = 16;
  const l = 48;
  const m = new VoxelModel(w + 2, 26, l);
  m.box(3, 3, 2, w - 4, 1, l - 4, C.black).box(1, 4, 0, w, 7, 30, S.PAINT).box(1, 4, 31, w, 7, 15, S.PAINT).box(1, 5, 0, w, 1, l - 2, S.PAINT2).box(1, 11, 2, w, 1, 27, C.steel);
  for (let k = 0; k < 6; k++) m.box(2, 11 + k, 31, w - 2, 1, 11 - k, C.glass).box(2, 11 + k, 41 - k, 1, 1, 1, S.PAINT).box(w - 1, 11 + k, 41 - k, 1, 1, 1, S.PAINT).box(2, 11 + k, 31, 1, 1, 1, S.PAINT).box(w - 1, 11 + k, 31, 1, 1, 1, S.PAINT);
  m.box(2, 17, 31, w - 2, 1, 6, S.PAINT).box(6, 18, 33, 6, 1, 2, C.lamp);
  for (const z of [3, 12, 21]) m.box(1, 7, z, 1, 3, 7, S.PAINT3).box(w, 7, z, 1, 3, 7, S.PAINT3);
  arches(m, w, 39, 9, 3.3);
  // Folded boom and bucket.
  m.box(7, 12, 5, 4, 4, 4, C.iron).box(8, 16, 5, 2, 2, 34, S.PAINT3).box(8, 18, 9, 2, 2, 30, S.PAINT3).box(6, 14, 0, 6, 7, 6, C.white).box(7, 16, 1, 4, 5, 4, 0).box(6, 17, 0, 6, 1, 6, S.PAINT2);
  m.box(2, 6, 46, 3, 2, 1, C.head).box(w - 3, 6, 46, 3, 2, 1, C.head).box(6, 5, 46, 6, 4, 1, C.black).box(1, 4, 45, w, 1, 3, C.coal).box(1, 6, 0, 2, 2, 1, C.tail).box(w - 1, 6, 0, 2, 2, 1, C.tail);
  return m;
}

function courier(): VoxelModel {
  const m = van(true);
  drawText(m, 'P&L', 4, 11, 0, C.neonC, true);
  return m;
}

function spec(id: CarId, name: string, model: VoxelModel, rows: number[], n: Omit<CarSpec, 'id' | 'name' | 'model' | 'rows' | 'hw' | 'hl' | 'h' | 'track' | 'cab'> & { w: number; h: number; cab?: number }): CarSpec {
  const { w, h, cab, ...rest } = n;
  return { ...rest, id, name, model, rows, track: w / 2 - 0.9, hw: (w / 2) * CAR_SCALE, hl: (model.sz / 2) * CAR_SCALE, h: h * CAR_SCALE, cab: cab ?? 0 };
}

export function buildCars(): Record<CarId, CarSpec> {
  return {
    moth: spec('moth', 'Moth', moth(), paints(PAINTS.slice(0, 7)), { mass: 0.95, accel: 7.4, top: 36, brake: 17, grip: 1.05, hp: 650, common: 3, seats: 2, w: 13, h: 12, wf: 22.5, wr: 5.5 }),
    marlin: spec('marlin', 'Marlin', marlin(), paints(PAINTS), { mass: 1.35, accel: 8.6, top: 41, brake: 17, grip: 1, hp: 800, common: 4, seats: 4, w: 14, h: 11, wf: 27, wr: 7 }),
    vesper: spec('vesper', 'Vesper GT', vesper(), paints([[0xc9772b, 0x8f5320], [0x1f6f73, 0x144b4e], [0xc7c2b4, 0x8a867a], [0x8f1f2c, 0x5e141d], [0x24282d, 0x16181b]]), { mass: 1.2, accel: 13.5, top: 57, brake: 23, grip: 1.3, hp: 720, common: 0.8, seats: 2, w: 15, h: 9, wf: 28, wr: 6.5 }),
    ox: spec('ox', 'Ox', ox(), paints([PAINTS[0], PAINTS[2], PAINTS[5], PAINTS[8], PAINTS[1]]), { mass: 1.9, accel: 8, top: 38, brake: 15, grip: 0.95, hp: 1100, common: 2, seats: 2, w: 15, h: 14, wf: 33, wr: 8, cab: 0.6 }),
    drayman: spec('drayman', 'Drayman', van(false), paints([PAINTS[2], PAINTS[6], PAINTS[4], PAINTS[1]]), { mass: 2.4, accel: 6, top: 32, brake: 13, grip: 0.85, hp: 1200, common: 1.6, seats: 2, w: 16, h: 17, wf: 35, wr: 8, cab: 1.5 }),
    cab: spec('cab', 'Kite Cab', cab(), one({ [S.PAINT]: 0xe0b02e, [S.PAINT2]: 0xa87f1c }), { mass: 1.4, accel: 9.2, top: 43, brake: 18, grip: 1.05, hp: 850, common: 1.8, seats: 4, w: 14, h: 11, wf: 27, wr: 7 }),
    patrol: spec('patrol', 'Patrol Marlin', patrol(), one({ [S.PAINT]: 0x22324f, [S.PAINT2]: 0x161f31, [S.PAINT3]: 0xe6e4dc }), { mass: 1.5, accel: 11.6, top: 50, brake: 21, grip: 1.18, hp: 1000, common: 0, seats: 4, w: 14, h: 11, wf: 27, wr: 7 }),
    bulwark: spec('bulwark', 'Bulwark', bulwark(), one({ [S.PAINT]: 0x2b323b, [S.PAINT2]: 0x1b2027, [S.PAINT3]: 0xe6e4dc }), { mass: 4.2, accel: 8, top: 40, brake: 15, grip: 0.95, hp: 2600, common: 0, seats: 6, w: 18, h: 19, wf: 40, wr: 9, cab: 1.5 }),
    lineman: spec('lineman', 'Lineman', lineman(), one({ [S.PAINT]: 0xe6e2d4, [S.PAINT2]: 0xb8713d, [S.PAINT3]: 0xe8a927 }), { mass: 3.2, accel: 8.2, top: 37, brake: 15, grip: 0.98, hp: 2000, common: 0.35, seats: 2, w: 16, h: 19, wf: 39, wr: 9, cab: 1.5 }),
    courier: spec('courier', 'Halden Courier', courier(), one({ [S.PAINT]: 0x2b3036, [S.PAINT2]: 0x1b1e22, [S.PAINT3]: 0xb8713d }), { mass: 2.4, accel: 8.4, top: 38, brake: 15, grip: 0.95, hp: 1500, common: 0.25, seats: 2, w: 16, h: 17, wf: 35, wr: 8, cab: 1.5 }),
  };
}

export function wheelModel(): VoxelModel {
  const m = new VoxelModel(3, 6, 6);
  for (let y = 0; y < 6; y++) for (let z = 0; z < 6; z++) {
    const d = Math.hypot(y - 2.5, z - 2.5);
    if (d > 3.05) continue;
    m.box(0, y, z, 3, 1, 1, C.rubber);
    if (d < 1.9) m.set(0, y, z, C.steel), m.set(2, y, z, C.steel);
    if (d < 0.8) m.set(0, y, z, C.coal), m.set(2, y, z, C.coal);
  }
  return m;
}

/** Police helicopter body and rotor. */
export function heliModels(): { body: VoxelModel; rotor: VoxelModel } {
  const b = new VoxelModel(16, 20, 60);
  b.ellipsoid(8, 9, 42, 6.6, 6, 13, S.PAINT).box(6, 9, 4, 4, 3, 28, S.PAINT).box(7, 9, 0, 2, 9, 6, S.PAINT).box(3, 15, 1, 10, 1, 4, S.PAINT2);
  b.recolor((c, x, y, z) => (c === S.PAINT && z > 44 && y > 7 && y < 13 ? C.glass : c === S.PAINT && z > 34 && z < 43 && (x < 3 || x > 12) && y > 8 && y < 13 ? C.glass : c === S.PAINT && y === 7 ? S.PAINT3 : c));
  b.box(3, 0, 28, 1, 1, 26, C.iron).box(12, 0, 28, 1, 1, 26, C.iron);
  for (const z of [34, 46]) b.box(3, 1, z, 1, 3, 1, C.iron).box(12, 1, z, 1, 3, 1, C.iron);
  b.box(7, 14, 38, 2, 4, 2, C.steel).box(6, 2, 50, 4, 2, 3, C.lamp).box(7, 4, 30, 2, 1, 1, C.sirenA).box(7, 12, 2, 2, 1, 1, C.sirenB);
  const r = new VoxelModel(90, 1, 90);
  r.box(0, 0, 43, 90, 1, 3, C.coal).box(43, 0, 0, 3, 1, 90, C.coal).box(0, 0, 43, 4, 1, 3, C.yellow).box(86, 0, 43, 4, 1, 3, C.yellow);
  return { body: b, rotor: r };
}

export const HELI_ROW = (): number => palettes.row({ [S.PAINT]: 0x22324f, [S.PAINT2]: 0x161f31, [S.PAINT3]: 0xe6e4dc });
