import { Rng, clamp01, hash2, smooth } from '../core/math';

/** The map is a square of one-metre tiles. x grows east, z grows south, y is up. */
export const WORLD = 960;
export const WATER_Y = -1.4;
export const CURB = 0.15;
const SEA_FLOOR = -6;

export const TILE = {
  WATER: 0, ROAD: 1, WALK: 2, LOT: 3, GRASS: 4, DIRT: 5, SAND: 6, PLAZA: 7, DOCK: 8, GRAVEL: 9, COBBLE: 10, METAL: 11,
} as const;

export const TILE_COLORS = [
  0x1d3a44, 0x3d3e42, 0x908c84, 0x74716b, 0x5e7748, 0x7b6348, 0xd3bd90, 0xa49d8f, 0x827d72, 0x86827b, 0x8c7c6a, 0x5a6066,
  0x000000, 0x000000, 0x000000, 0x000000,
];

export const DISTRICT = { TALLOW: 0, MERIDIAN: 1, LANTERN: 2, SLIPS: 3, KILN: 4, SALTGATE: 5, BREAKER: 6, GRID: 7 } as const;
export const DISTRICT_NAMES = ['Tallow Row', 'Meridian', 'Lantern Market', 'The Slips', 'Kiln Hill', 'Saltgate', 'Breaker Island', 'Calder Harbor'];

/** Road centre lines and widths. */
export const VX = [96, 188, 280, 376, 472, 564, 656];
export const VW = [12, 12, 16, 12, 16, 12, 12];
export const HZ = [96, 184, 272, 364, 456, 548, 640, 728];
export const HW = [12, 12, 16, 12, 16, 12, 12, 12];

const T = DISTRICT.TALLOW;
const M = DISTRICT.MERIDIAN;
const L = DISTRICT.LANTERN;
const D = DISTRICT.SLIPS;
const K = DISTRICT.KILN;
const G = DISTRICT.SALTGATE;

const DISTRICT_MAP = [
  [K, K, K, M, L, L],
  [K, K, M, M, L, L],
  [K, T, M, M, L, L],
  [T, T, M, M, M, L],
  [T, T, M, M, M, D],
  [G, T, T, D, D, D],
  [G, G, D, D, D, D],
];

export interface Placement {
  def: string;
  x: number;
  y: number;
  z: number;
  /** Quarter turns. 0 faces south (+z), 1 east, 2 north, 3 west. */
  rot: number;
  /** Which of the design's colour schemes to use. */
  look: number;
  district: number;
  seed: number;
  /** Street light this post carries, if any. */
  lamp?: number;
}

export interface Block {
  i: number;
  j: number;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  district: number;
  kind: string;
}

export interface RoadNode {
  id: number;
  x: number;
  z: number;
  /** Half widths of the junction. */
  hx: number;
  hz: number;
  /** Neighbours to the north, east, south and west, or -1. */
  links: [number, number, number, number];
}

export interface Lamp {
  x: number;
  z: number;
  r: number;
  color: [number, number, number];
  district: number;
  /** Has a visible lamp head on a post. */
  post?: boolean;
}

export interface Signal {
  x: number;
  z: number;
  node: number;
  /** Direction of the traffic it controls: 0 north, 1 east, 2 south, 3 west. */
  dir: number;
}

export interface Spot {
  x: number;
  z: number;
  yaw: number;
}

export interface FootNode {
  x: number;
  z: number;
  links: number[];
  /** For each link, the road node and axis being crossed, or -1 for plain pavement. */
  cross: number[];
}

/** Unit steps for directions 0 north, 1 east, 2 south, 3 west. */
export const DIR_X = [0, 1, 0, -1];
export const DIR_Z = [-1, 0, 1, 0];

/** Terrain before kerbs: Kiln Hill, the bridge arch and the beaches. */
export function baseHeight(x: number, z: number): number {
  let h = 0;
  const dx = x - 140;
  const dz = z - 140;
  const d2 = dx * dx + dz * dz;
  if (d2 < 57600) h = 7.5 * (1 + Math.cos((Math.PI * Math.sqrt(d2)) / 240));
  if (x > 680 && x < 776 && z > 250 && z < 294) h += 3 * Math.sin((Math.PI * (x - 680)) / 96);
  const west = x < 78 && z > 536 ? smooth(78, 38, x) : 0;
  const south = z > 744 && x < 184 ? smooth(744, 794, z) : 0;
  const beach = Math.max(west, south);
  return beach > 0 ? h - 3.6 * beach : h;
}

interface Size {
  wide: number;
  deep: number;
  tall: number;
  looks: number;
}

/** Builds the whole city from one seed. Pure data: no rendering and no randomness between runs. */
export class Plan {
  readonly tiles = new Uint8Array(WORLD * WORLD);
  readonly marks = new Uint8Array(WORLD * WORLD);
  readonly blocks: Block[] = [];
  readonly nodes: RoadNode[] = [];
  readonly foot: FootNode[] = [];
  readonly placements: Placement[] = [];
  readonly lamps: Lamp[] = [];
  readonly signals: Signal[] = [];
  readonly parking: Spot[] = [];
  /** Pairs of cable end points: x, y, z, x, y, z. */
  readonly wires: number[] = [];
  readonly places: Record<string, Spot> = {};
  readonly cutsX = new Set<number>();
  readonly cutsZ = new Set<number>();
  private readonly rng = new Rng(20611);

  constructor(private readonly sizes: Map<string, Size>) {
    this.land();
    this.roads();
    this.makeBlocks();
    this.footways();
    for (const b of this.blocks) this.fill(b);
    for (const b of this.blocks) this.furniture(b);
    this.waterfront();
    this.island();
    this.signalsAndMarks();
    this.kerbParking();
  }

  tile(x: number, z: number): number {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    if (ix < 0 || iz < 0 || ix >= WORLD || iz >= WORLD) return TILE.WATER;
    return this.tiles[ix + iz * WORLD];
  }

  /** Height of whatever you would stand on, ignoring buildings. */
  surface(x: number, z: number): number {
    const t = this.tile(x, z);
    if (t === TILE.WATER) return SEA_FLOOR;
    return baseHeight(x, z) + (t === TILE.ROAD ? 0 : CURB);
  }

  districtAt(x: number, z: number): number {
    if (x > 690 && z < 400) return DISTRICT.BREAKER;
    if (z > 734) return x < 184 ? G : D;
    let i = 0;
    while (i < 5 && x > VX[i + 1]) i++;
    let j = 0;
    while (j < 6 && z > HZ[j + 1]) j++;
    return DISTRICT_MAP[j][i];
  }

  block(i: number, j: number): Block {
    const b = this.blocks.find((q) => q.i === i && q.j === j);
    if (!b) throw new Error('No block ' + i + ',' + j);
    return b;
  }

  private rect(x0: number, z0: number, x1: number, z1: number, t: number): void {
    for (let z = Math.max(0, z0); z < Math.min(WORLD, z1); z++) this.tiles.fill(t, z * WORLD + Math.max(0, x0), z * WORLD + Math.min(WORLD, x1));
  }

  /** A rectangle whose edges must also be edges of the ground mesh. */
  private hardRect(x0: number, z0: number, x1: number, z1: number, t: number): void {
    this.rect(x0, z0, x1, z1, t);
    this.cutsX.add(x0).add(x1);
    this.cutsZ.add(z0).add(z1);
  }

  private land(): void {
    const land: [number, number, number, number, number][] = [
      [76, 76, 678, 744, TILE.WALK],
      [184, 734, 696, 804, TILE.DOCK],
      [36, 536, 76, 744, TILE.SAND],
      [36, 744, 184, 800, TILE.SAND],
      [776, 176, 920, 376, TILE.GRAVEL],
      [678, 262, 776, 282, TILE.WALK],
      [678, 372, 700, 556, TILE.PLAZA],
      [696, 760, 756, 776, TILE.DOCK],
      [752, 750, 782, 786, TILE.DOCK],
      // Rocky edges, so the coast is not one straight wall.
      [60, 110, 76, 230, TILE.GRASS], [66, 260, 76, 380, TILE.GRASS], [120, 58, 250, 76, TILE.GRASS], [300, 66, 420, 76, TILE.GRASS],
      [500, 62, 610, 76, TILE.GRASS], [678, 110, 694, 200, TILE.GRASS], [678, 590, 692, 734, TILE.DOCK],
    ];
    for (const r of land) this.hardRect(...r);
  }

  private hasV(i: number, j: number): boolean {
    return !(i === 3 && (j === 4 || j === 6));
  }

  private roads(): void {
    for (let i = 0; i < VX.length; i++) {
      const x0 = VX[i] - VW[i] / 2;
      const x1 = VX[i] + VW[i] / 2;
      this.cutsX.add(x0).add(x1);
      for (let j = 0; j < HZ.length - 1; j++) {
        if (this.hasV(i, j)) this.rect(x0, HZ[j] - HW[j] / 2, x1, HZ[j + 1] + HW[j + 1] / 2, TILE.ROAD);
      }
    }
    for (let j = 0; j < HZ.length; j++) {
      const z0 = HZ[j] - HW[j] / 2;
      const z1 = HZ[j] + HW[j] / 2;
      this.cutsZ.add(z0).add(z1);
      this.rect(VX[0] - 6, z0, VX[6] + 6, z1, TILE.ROAD);
    }
    this.hardRect(656, 264, 806, 280, TILE.ROAD);
    this.hardRect(806, 262, 824, 282, TILE.ROAD);
    for (let j = 0; j < HZ.length; j++) {
      for (let i = 0; i < VX.length; i++) {
        const id = j * VX.length + i;
        this.nodes.push({
          id,
          x: VX[i],
          z: HZ[j],
          hx: VW[i] / 2,
          hz: HW[j] / 2,
          links: [
            j > 0 && this.hasV(i, j - 1) ? id - VX.length : -1,
            i < VX.length - 1 ? id + 1 : -1,
            j < HZ.length - 1 && this.hasV(i, j) ? id + VX.length : -1,
            i > 0 ? id - 1 : -1,
          ],
        });
      }
    }
  }

  private makeBlocks(): void {
    const kinds: Record<string, string> = {
      '0,0': 'radio', '3,0': 'depot', '3,2': 'halden', '4,3': 'police', '5,3': 'square', '2,4': 'park', '1,4': 'hospital',
      '1,3': 'garage', '2,6': 'yard', '4,6': 'coldstore', '1,1': 'subA', '0,4': 'subB', '5,5': 'subC', '2,3': 'hardware',
      '0,5': 'gas', '4,5': 'gas',
    };
    for (let j = 0; j < 7; j++) {
      for (let i = 0; i < 6; i++) {
        if ((j === 4 || j === 6) && i === 3) continue;
        const wide = (j === 4 || j === 6) && i === 2 ? 1 : 0;
        const b: Block = {
          i,
          j,
          x0: VX[i] + VW[i] / 2,
          z0: HZ[j] + HW[j] / 2,
          x1: VX[i + 1 + wide] - VW[i + 1 + wide] / 2,
          z1: HZ[j + 1] - HW[j + 1] / 2,
          district: DISTRICT_MAP[j][i],
          kind: kinds[i + ',' + j] ?? 'plain',
        };
        this.blocks.push(b);
        this.rect(b.x0, b.z0, b.x1, b.z1, TILE.WALK);
        const green = b.district === K || b.district === G || b.district === T;
        this.rect(b.x0 + 4, b.z0 + 4, b.x1 - 4, b.z1 - 4, green ? TILE.GRASS : TILE.LOT);
      }
    }
  }

  /** Pavement network: four corners per junction, linked along blocks and across roads. */
  private footways(): void {
    for (const n of this.nodes) {
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        this.foot.push({ x: n.x + sx * (n.hx + 2), z: n.z + sz * (n.hz + 2), links: [], cross: [] });
      }
    }
    const join = (a: number, b: number, cross: number): void => {
      this.foot[a].links.push(b);
      this.foot[a].cross.push(cross);
      this.foot[b].links.push(a);
      this.foot[b].cross.push(cross);
    };
    for (const n of this.nodes) {
      const o = n.id * 4;
      // Crossing the north or south arm means crossing north-south traffic, coded as node * 2.
      join(o, o + 1, n.links[0] >= 0 ? n.id * 2 : -1);
      join(o + 1, o + 2, n.links[1] >= 0 ? n.id * 2 + 1 : -1);
      join(o + 2, o + 3, n.links[2] >= 0 ? n.id * 2 : -1);
      join(o + 3, o, n.links[3] >= 0 ? n.id * 2 + 1 : -1);
      if (n.links[1] >= 0) {
        const e = n.links[1] * 4;
        join(o + 1, e, -1);
        join(o + 2, e + 3, -1);
      }
      if (n.links[2] >= 0) {
        const s = n.links[2] * 4;
        join(o + 3, s, -1);
        join(o + 2, s + 1, -1);
      }
    }
  }

  private put(def: string, x: number, z: number, rot = 0, o: { y?: number; look?: number; district?: number } = {}): Placement {
    const size = this.sizes.get(def);
    if (!size) throw new Error('Unknown design ' + def);
    const p: Placement = {
      def,
      x,
      z,
      y: o.y ?? this.surface(x, z),
      rot: ((rot % 4) + 4) % 4,
      look: o.look ?? this.rng.int(0, size.looks - 1),
      district: o.district ?? this.districtAt(x, z),
      seed: this.rng.next(),
    };
    this.placements.push(p);
    return p;
  }

  private size(def: string): Size {
    const s = this.sizes.get(def);
    if (!s) throw new Error('Unknown design ' + def);
    return s;
  }

  /** Places a building with its front on a line. Returns its depth. */
  private front(def: string, side: number, along: number, line: number): number {
    const s = this.size(def);
    const half = s.deep / 2;
    // Sides: 0 south, 1 east, 2 north, 3 west; the front faces that way.
    const x = side === 0 || side === 2 ? along : side === 1 ? line - half : line + half;
    const z = side === 1 || side === 3 ? along : side === 0 ? line - half : line + half;
    const fx = side === 1 ? line - 1 : side === 3 ? line + 1 : along;
    const fz = side === 0 ? line - 1 : side === 2 ? line + 1 : along;
    const p = this.put(def, x, z, side, { y: this.surface(fx, fz) });
    this.shopLight(def, p, side, along, line);
    return s.deep;
  }

  private shopLight(def: string, p: Placement, side: number, along: number, line: number): void {
    const lit = def.startsWith('shop') || def === 'hardware' || def === 'row3' || def === 'row5' || def === 'row6';
    const office = def.startsWith('tower');
    if (!lit && !office) return;
    const w = this.size(def).wide;
    const neon: [number, number, number][] = [[0.25, 0.85, 0.9], [1, 0.35, 0.62], [1, 0.3, 0.2], [1, 0.66, 0.25]];
    const n = Math.max(1, Math.round(w / 9));
    for (let k = 0; k < n; k++) {
      const a = along - w / 2 + ((k + 0.5) * w) / n;
      const c: [number, number, number] = office ? [0.5, 0.56, 0.62] : k % 2 === 0 ? [0.95, 0.6, 0.3] : neon[Math.floor(hash2(p.x | 0, k + (p.z | 0)) * 4)];
      const out = side === 0 || side === 1 ? 1.5 : -1.5;
      this.lamps.push({
        x: side % 2 === 0 ? a : line + out,
        z: side % 2 === 0 ? line + out : a,
        r: office ? 7 : 8,
        color: c,
        district: p.district,
      });
    }
  }

  /** Fills one side of a block with buildings and returns how deep they reach. */
  private rowOf(side: number, a0: number, a1: number, line: number, pool: string[], gap: number, maxDeep = 26): number {
    const list: string[] = [];
    let used = 0;
    for (let guard = 0; guard < 20; guard++) {
      const left = a1 - a0 - used;
      const fits = pool.filter((id) => this.size(id).wide <= left && this.size(id).deep <= maxDeep && id !== list[list.length - 1]);
      if (fits.length === 0) break;
      const id = this.rng.pick(fits);
      list.push(id);
      used += this.size(id).wide + gap;
    }
    if (list.length === 0) return 0;
    const slack = (a1 - a0 - (used - gap)) / (list.length + 1);
    let at = a0 + slack;
    let deep = 0;
    for (const id of list) {
      const w = this.size(id).wide;
      deep = Math.max(deep, this.front(id, side, at + w / 2, line));
      at += w + gap + slack;
    }
    return deep;
  }

  private pool(district: number): { ids: string[]; gap: number } {
    if (district === T) return { ids: ['row1', 'row2', 'row3', 'row4', 'row5', 'row6'], gap: 0 };
    if (district === M) return { ids: ['tower1', 'tower2', 'tower3', 'tower4', 'tower5', 'tower6', 'tower7'], gap: 3 };
    if (district === L) return { ids: ['shop1', 'shop2', 'shop3', 'shop4', 'shop5'], gap: 0 };
    if (district === D) return { ids: ['shed1', 'shed2', 'shed3', 'shed4'], gap: 5 };
    if (district === K) return { ids: ['house1', 'house2', 'house3', 'house4'], gap: 4 };
    return { ids: ['house2', 'shop5', 'row6', 'house4'], gap: 5 };
  }

  /** Buildings around the edge of a rectangle and a yard in the middle. */
  private perimeter(x0: number, z0: number, x1: number, z1: number, district: number, sides = [true, true, true, true]): void {
    const { ids, gap } = this.pool(district);
    const south = sides[0] ? this.rowOf(0, x0, x1, z1, ids, gap) : 0;
    const north = sides[2] ? this.rowOf(2, x0, x1, z0, ids, gap) : 0;
    const a0 = z0 + north + (north ? 3 : 0);
    const a1 = z1 - south - (south ? 3 : 0);
    const maxDeep = (x1 - x0) / 2 - 3;
    const west = sides[3] && a1 - a0 > 10 ? this.rowOf(3, a0, a1, x0, ids, gap, maxDeep) : 0;
    const east = sides[1] && a1 - a0 > 10 ? this.rowOf(1, a0, a1, x1, ids, gap, maxDeep) : 0;
    this.yardProps(x0 + west + 2, a0, x1 - east - 2, a1, district);
  }

  private yardProps(x0: number, z0: number, x1: number, z1: number, district: number): void {
    const w = x1 - x0;
    const d = z1 - z0;
    if (w < 5 || d < 5) return;
    const r = this.rng;
    const n = Math.floor((w * d) / 70);
    const green = district === T || district === K || district === G;
    const list = green ? ['tree1', 'tree2', 'bush', 'tree1', 'bin', 'bench'] : district === D ? ['pallet', 'spool', 'barrel', 'crate', 'bigcrate', 'dumpster', 'fuel'] : ['dumpster', 'crate', 'tree3', 'bin', 'pallet', 'dumpster'];
    const taken: [number, number][] = [];
    for (let k = 0; k < n; k++) {
      const x = r.range(x0 + 2.5, x1 - 2.5);
      const z = r.range(z0 + 2.5, z1 - 2.5);
      if (taken.some(([a, b]) => Math.abs(a - x) + Math.abs(b - z) < 5)) continue;
      taken.push([x, z]);
      this.put(r.pick(list), x, z, r.int(0, 3));
    }
  }

  /** Fence line with an optional opening, in four-metre panels. */
  private fence(x0: number, z0: number, x1: number, z1: number, openAt = -1, openW = 8): void {
    const alongX = z0 === z1;
    const len = alongX ? x1 - x0 : z1 - z0;
    for (let t = 2; t <= len - 2 + 0.01; t += 4) {
      const at = (alongX ? x0 : z0) + t;
      if (openAt >= 0 && Math.abs(at - openAt) < openW / 2 + 1.5) continue;
      if (alongX) this.put('fence', at, z0, 0);
      else this.put('fence', x0, at, 1);
    }
  }

  private place(name: string, x: number, z: number, yaw = 0): void {
    this.places[name] = { x, z, yaw };
  }

  private substation(name: string, x0: number, z0: number, side: 0 | 3, district: number): void {
    const x1 = x0 + 26;
    const z1 = z0 + 20;
    this.rect(x0, z0, x1, z1, TILE.GRAVEL);
    this.fence(x0, z0, x1, z0);
    this.fence(x0, z1, x1, z1, side === 0 ? x0 + 13 : -1, 7);
    this.fence(x0, z0, x0, z1, side === 3 ? z0 + 10 : -1, 7);
    this.fence(x1, z0, x1, z1);
    for (const dx of [6, 13, 20]) this.put('transformer', x0 + dx, z0 + 4.5, 0, { district });
    if (side === 0) {
      this.put('transformer', x0 + 5, z0 + 13, 1, { district });
      this.put('spool', x0 + 21, z0 + 14, 0);
      this.place(name, x0 + 13, z0 + 11, Math.PI);
    } else {
      this.put('transformer', x0 + 20, z0 + 14, 0, { district });
      this.put('spool', x0 + 22, z0 + 10, 1);
      this.place(name, x0 + 11, z0 + 11, Math.PI / 2);
    }
    this.lamps.push({ x: x0 + 13, z: z0 + 10, r: 15, color: [0.7, 0.85, 1], district });
  }

  private fill(b: Block): void {
    const x0 = b.x0 + 4;
    const z0 = b.z0 + 4;
    const x1 = b.x1 - 4;
    const z1 = b.z1 - 4;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const r = this.rng;
    switch (b.kind) {
      case 'radio': {
        this.rect(cx - 3, cz + 6, cx + 3, z1 + 4, TILE.GRAVEL);
        this.put('mast', cx, cz - 10, 0);
        this.put('radiohut', cx, cz + 9, 0, { y: this.surface(cx, cz + 15) });
        this.place('radio', cx, cz + 20, Math.PI);
        this.fence(cx - 12, cz - 22, cx + 12, cz - 22);
        this.fence(cx - 12, cz - 22, cx - 12, cz + 2);
        this.fence(cx + 12, cz - 22, cx + 12, cz + 2);
        this.fence(cx - 12, cz + 2, cx + 12, cz + 2, cx + 6, 6);
        for (let k = 0; k < 34; k++) {
          const x = r.range(x0 + 2, x1 - 2);
          const z = r.range(z0 + 2, z1 - 2);
          if (Math.abs(x - cx) < 17 && z > cz - 26) continue;
          this.put(r.pick(['tree1', 'tree2', 'tree3', 'bush']), x, z, r.int(0, 3));
        }
        this.lamps.push({ x: cx, z: cz + 18, r: 13, color: [1, 0.45, 0.35], district: b.district });
        break;
      }
      case 'depot': {
        this.rect(x0, z0, x1, z1, TILE.LOT);
        this.put('depot', cx, z0 + 9, 0);
        this.fence(x0, z0, x0, z1);
        this.fence(x1, z0, x1, z1);
        this.fence(x0, z1, x1, z1, cx, 12);
        for (const [dx, dz, id] of [[-30, 26, 'transformer'], [-30, 34, 'spool'], [-26, 34, 'spool'], [30, 28, 'pallet'], [30, 32, 'pallet'], [-14, 40, 'barrier'], [14, 40, 'barrier'], [-20, 52, 'bigcrate'], [-17, 52, 'crate'], [20, 52, 'bigcrate'], [26, 54, 'fuel'], [-28, 56, 'dumpster'], [9, 30, 'bigcrate'], [-9, 33, 'pallet']] as [number, number, string][]) this.put(id, cx + dx, z0 + dz, r.int(0, 1) * 2);
        this.place('depotGate', cx, z1 + 2, Math.PI);
        this.place('depotVan', cx + 24, z0 + 44, 0);
        this.place('depotYard', cx, z0 + 40, Math.PI);
        for (const dx of [-24, 0, 24]) this.lamps.push({ x: cx + dx, z: z0 + 36, r: 17, color: [0.75, 0.88, 1], district: DISTRICT.GRID });
        break;
      }
      case 'halden': {
        this.rect(x0, z0, x1, z1, TILE.PLAZA);
        this.put('halden', cx, cz - 4, 0, { district: DISTRICT.GRID });
        for (const dx of [-26, 26]) this.put('fountain', cx + dx, z1 - 10, 0);
        for (let k = 0; k < 8; k++) this.put('tree3', x0 + 4 + k * 9.6, z0 + 4, 0);
        for (let k = 0; k < 6; k++) {
          this.put('tree3', x0 + 4, z0 + 14 + k * 9, 0);
          this.put('tree3', x1 - 4, z0 + 14 + k * 9, 0);
        }
        for (const dx of [-12, 12]) this.put('bench', cx + dx, z1 - 5, 2);
        this.place('halden', cx, z1 - 6, 0);
        for (const [dx, dz] of [[0, 22], [-24, 22], [24, 22], [-24, -24], [24, -24]]) this.lamps.push({ x: cx + dx, z: cz + dz, r: 17, color: [0.55, 0.85, 1], district: DISTRICT.GRID });
        break;
      }
      case 'police': {
        this.put('police', cx, z0 + 14, 0);
        this.place('police', cx, z0 + 33, 0);
        for (let k = 0; k < 5; k++) this.put('barrier', x0 + 8 + k * 14, z1 - 3, 0);
        for (const dx of [-22, 0, 22]) this.lamps.push({ x: cx + dx, z: z0 + 40, r: 16, color: [0.6, 0.75, 1], district: b.district });
        this.place('policeLot', cx - 20, z0 + 48, 0);
        break;
      }
      case 'square': {
        this.rect(x0, z0, x1, z1, TILE.COBBLE);
        this.rowOf(0, x0, x1, z0 + 19, ['shop1', 'shop2', 'shop3', 'shop5'], 0);
        for (let gz = 0; gz < 4; gz++) {
          for (let gx = 0; gx < 8; gx++) {
            if (gx === 3 || gx === 4 || r.chance(0.12)) continue;
            this.put('stall', x0 + 8 + gx * 8, z0 + 31 + gz * 9.5, gz % 2 === 0 ? 0 : 2);
          }
        }
        const posts: [number, number][] = [];
        for (let gz = 0; gz < 3; gz++) {
          for (const px of [x0 + 2, x0 + 24, x0 + 46, x1 - 2]) {
            const pz = z0 + 26 + gz * 18.5;
            this.put('lanternpost', px, pz, 0);
            this.lamps.push({ x: px, z: pz, r: 12, color: [1, 0.5, 0.24], district: b.district });
            posts.push([px, pz]);
          }
        }
        for (let k = 0; k < posts.length; k++) {
          if (k % 4 < 3) this.wires.push(posts[k][0], this.surface(...posts[k]) + 5, posts[k][1], posts[k + 1][0], this.surface(...posts[k + 1]) + 5, posts[k + 1][1]);
          if (k < 8) this.wires.push(posts[k][0], this.surface(...posts[k]) + 5, posts[k][1], posts[k + 4][0], this.surface(...posts[k + 4]) + 5, posts[k + 4][1]);
        }
        this.place('square', cx, cz + 8, 0);
        break;
      }
      case 'park': {
        this.rect(x0, z0, x1, z1, TILE.GRASS);
        this.rect(x0, cz - 2, x1, cz + 2, TILE.PLAZA);
        this.rect(cx - 2, z0, cx + 2, z1, TILE.PLAZA);
        this.rect(cx - 13, cz - 13, cx + 13, cz + 13, TILE.PLAZA);
        this.put('bandstand', cx, cz, 0);
        for (const s of [-1, 1]) {
          this.put('fountain', cx + s * 46, cz, 0);
          this.rect(cx + s * 46 - 8, cz - 8, cx + s * 46 + 8, cz + 8, TILE.PLAZA);
          for (let k = 0; k < 5; k++) {
            this.put('bench', cx + s * (18 + k * 12), cz - 3.4, 0);
            this.put('bench', cx + s * (24 + k * 11), cz + 3.4, 2);
          }
          for (let k = 0; k < 4; k++) this.lamps.push({ x: cx + s * (16 + k * 18), z: cz, r: 11, color: [1, 0.78, 0.5], district: b.district });
          for (let k = 0; k < 4; k++) this.put('lamp', cx + s * (16 + k * 18), cz + 3.2, 2);
        }
        for (let k = 0; k < 110; k++) {
          const x = r.range(x0 + 2, x1 - 2);
          const z = r.range(z0 + 2, z1 - 2);
          if (Math.abs(z - cz) < 5 || Math.abs(x - cx) < 5 || Math.hypot(x - cx, z - cz) < 18 || Math.hypot(Math.abs(x - cx) - 46, z - cz) < 13) continue;
          this.put(r.pick(['tree1', 'tree1', 'tree2', 'tree3', 'bush', 'bush']), x, z, r.int(0, 3));
        }
        this.place('park', cx, cz + 15, Math.PI);
        break;
      }
      case 'hospital': {
        this.rect(x0, z0, x1, z1, TILE.LOT);
        this.put('hospital', cx, z0 + 16, 0);
        for (let k = 0; k < 7; k++) this.put(k % 2 ? 'tree1' : 'tree3', x0 + 5 + k * 10, z1 - 4, 0);
        for (const dx of [-24, 24]) this.put('bench', cx + dx, z0 + 36, 0);
        for (const dx of [-20, 0, 20]) this.lamps.push({ x: cx + dx, z: z0 + 36, r: 16, color: [0.75, 1, 0.92], district: b.district });
        this.place('hospital', cx, z0 + 40, 0);
        break;
      }
      case 'garage': {
        const gx = x0 + 14;
        this.rect(x0, z1 - 32, x0 + 32, z1, TILE.LOT);
        this.put('garage', gx, z1 - 18.5, 0);
        this.place('garage', gx - 3, z1 - 4, 0);
        this.place('garageBay', gx - 6.4, z1 - 18, 0);
        this.place('garageDoor', gx + 5.2, z1 - 7.6, Math.PI);
        this.put('fuel', gx - 11.4, z1 - 8, 0);
        this.put('spool', gx - 11.2, z1 - 4, 0);
        this.put('pallet', gx + 11, z1 - 7, 0);
        this.put('crate', gx + 11.2, z1 - 5.2, 0);
        this.lamps.push({ x: gx - 3, z: z1 - 6, r: 13, color: [1, 0.72, 0.35], district: b.district });
        this.lamps.push({ x: gx - 3, z: z1 - 18, r: 9, color: [1, 0.85, 0.6], district: b.district });
        this.rowOf(0, x0 + 32, x1, z1, this.pool(T).ids, 0);
        this.rowOf(2, x0, x1, z0, this.pool(T).ids, 0);
        this.yardProps(x0 + 2, z0 + 19, x1 - 2, z1 - 34, T);
        break;
      }
      case 'hardware': {
        const w = this.size('hardware').wide;
        this.front('hardware', 0, x0 + w / 2, z1);
        this.place('shop', x0 + w / 2, z1 + 1.6, Math.PI);
        this.rowOf(0, x0 + w + 3, x1, z1, this.pool(M).ids, 3);
        this.rowOf(2, x0, x1, z0, this.pool(M).ids, 3);
        this.yardProps(x0 + 2, z0 + 26, x1 - 2, z1 - 26, M);
        break;
      }
      case 'yard':
        this.containerYard(x0, z0, x1, z1);
        break;
      case 'coldstore': {
        this.rect(x0, z0, x1, z1, TILE.DOCK);
        const bz = z0 + 26;
        this.put('coldstore', cx, bz, 0);
        this.place('coldstore', cx, z1 - 5, Math.PI);
        this.place('coldstoreIn', cx, bz + 14, Math.PI);
        this.place('craneDesk', cx - 0.5, bz - 15.4, 0);
        for (const [dx, dz, id] of [
          [-20, 10, 'bigcrate'], [-18, 10, 'crate'], [-19, 6, 'pallet'], [-8, 12, 'pallet'], [-6, 12, 'pallet'], [6, 11, 'bigcrate'], [8, 9, 'crate'],
          [18, 12, 'pallet'], [20, 10, 'bigcrate'], [-12, 0, 'bigcrate'], [-10, 0, 'bigcrate'], [2, 1, 'spool'], [5, 1, 'spool'], [14, 0, 'bigcrate'],
          [16, 2, 'crate'], [-22, -4, 'pallet'], [22, -5, 'pallet'], [-4, -5, 'bigcrate'], [8, -6, 'crate'], [10, -6, 'bigcrate'], [24, 3, 'fuel'], [-25, 4, 'fuel'], [0, 7, 'fuel'],
        ] as [number, number, string][]) this.put(id, cx + dx, bz + dz, r.int(0, 3));
        for (const [dx, dz, id] of [[-30, 60, 'container'], [31, 58, 'container'], [-14, 58, 'bigcrate'], [-11, 58, 'crate'], [12, 57, 'pallet'], [15, 57, 'pallet'], [2, 60, 'barrier'], [-6, 63, 'barrier'], [20, 61, 'fuel']] as [number, number, string][]) this.put(id, cx + dx, z0 + dz, id === 'container' ? 0 : r.int(0, 1) * 2);
        for (const dx of [-24, 0, 24]) this.lamps.push({ x: cx + dx, z: z1 - 14, r: 16, color: [1, 0.7, 0.4], district: b.district });
        for (const dx of [-22, -7, 7, 22]) for (const dz of [-6, 10]) this.lamps.push({ x: cx + dx, z: bz + dz, r: 13, color: [0.85, 0.9, 0.95], district: b.district });
        break;
      }
      case 'subA':
        this.perimeter(x0 + 28, z0, x1, z1, b.district);
        this.rowOf(2, x0, x0 + 26, z0, this.pool(b.district).ids, 3);
        this.substation('subA', x0, z1 - 20, 0, b.district);
        break;
      case 'subB':
        this.perimeter(x0, z0, x1, z1 - 24, b.district, [false, true, true, true]);
        this.substation('subB', x0, z1 - 20, 0, b.district);
        this.rowOf(0, x0 + 29, x1, z1, this.pool(b.district).ids, 0);
        break;
      case 'subC':
        this.perimeter(x0, z0 + 24, x1, z1, b.district, [true, true, false, true]);
        this.substation('subC', x0, z0, 3, b.district);
        this.put('shed4', x1 - 12, z0 + 9, 2);
        break;
      case 'gas': {
        const gx = x1 - 15;
        const gz = z0 + 12;
        this.rect(x1 - 30, z0, x1, z0 + 26, TILE.LOT);
        this.put('gascanopy', gx, gz, 0);
        for (const dx of [-4.5, 4.5]) for (const dz of [-1.6, 1.6]) this.put('pump', gx + dx, gz + dz, 0);
        this.lamps.push({ x: gx, z: gz, r: 14, color: [1, 0.92, 0.78], district: b.district });
        this.place(b.i === 0 ? 'gasWest' : 'gasEast', gx, gz + 9, 0);
        this.perimeter(x0, z0 + 28, x1, z1, b.district, [true, true, false, true]);
        this.rowOf(2, x0, x1 - 32, z0, this.pool(b.district).ids, 4);
        break;
      }
      default:
        this.perimeter(x0, z0, x1, z1, b.district);
        if (b.district === K) this.put('kiln', cx + r.range(-4, 4), cz + r.range(-3, 3), r.int(0, 3));
    }
  }

  /** Container stacks in three bands with lanes between them, and a clear middle for the first gunfight. */
  private containerYard(x0: number, z0: number, x1: number, z1: number): void {
    const r = this.rng;
    this.rect(x0, z0, x1, z1, TILE.DOCK);
    this.fence(x0, z0, x1, z0, x0 + 40, 12);
    this.fence(x0, z1, x1, z1, x1 - 40, 12);
    this.fence(x0, z0, x0, z1);
    this.fence(x1, z0, x1, z1);
    const mid = (x0 + x1) / 2;
    for (const z of [z0 + 14, z0 + 34, z0 + 54]) {
      let x = x0 + 7;
      while (x < x1 - 6) {
        const run = r.int(3, 5);
        for (let k = 0; k < run && x < x1 - 6; k++, x += 2.7) {
          const inLane = Math.abs(x - (x0 + 40)) < 8 && z < z0 + 20;
          const outLane = Math.abs(x - (x1 - 40)) < 8 && z > z0 + 50;
          if (Math.abs(x - mid) < 13 || inLane || outLane || r.chance(0.12)) continue;
          const high = r.int(1, 3);
          for (let y = 0; y < high; y++) this.put(y === 0 && r.chance(0.14) ? 'containeropen' : 'container', x, z, 0, { y: this.surface(x, z) + y * 2.75 });
        }
        x += r.pick([4.5, 6, 7.5]);
      }
    }
    for (const [dx, dz, id] of [
      [-9, 12, 'bigcrate'], [-7, 12, 'crate'], [8, 14, 'pallet'], [10, 14, 'pallet'], [-10, 30, 'barrier'], [9, 32, 'barrier'], [-4, 44, 'bigcrate'], [-2, 44, 'crate'],
      [6, 48, 'spool'], [-9, 54, 'pallet'], [10, 56, 'fuel'], [-11, 22, 'fuel'], [11, 24, 'barrel'], [12, 25, 'barrel'], [2, 20, 'bigcrate'], [0, 58, 'barrier'],
    ] as [number, number, string][]) this.put(id, mid + dx, z0 + dz, r.int(0, 1) * 2);
    this.place('yardGate', x0 + 40, z0 - 2, 0);
    this.place('yardMid', mid, z0 + 36, Math.PI);
    this.place('yardTruck', mid + 2, z0 + 33, Math.PI / 2);
    for (const dx of [-60, -30, 0, 30, 60]) for (const dz of [24, 44]) this.lamps.push({ x: mid + dx, z: z0 + dz, r: 17, color: [1, 0.66, 0.34], district: D });
  }

  private furniture(b: Block): void {
    const r = this.rng;
    const warm: [number, number, number] = [1, 0.62, 0.28];
    const cool: [number, number, number] = [0.86, 0.88, 0.95];
    const color = b.district === M ? cool : b.district === L ? ([1, 0.74, 0.46] as [number, number, number]) : warm;
    const poles = b.district === T || b.district === K || b.district === D;
    const sides: [number, number, number, number, number][] = [
      [0, b.x0, b.x1, b.z1, 1],
      [1, b.z0, b.z1, b.x1, 1],
      [2, b.x0, b.x1, b.z0, -1],
      [3, b.z0, b.z1, b.x0, -1],
    ];
    for (const [side, a0, a1, line, out] of sides) {
      const at = (t: number, inset: number): [number, number] => (side % 2 === 0 ? [t, line - out * inset] : [line - out * inset, t]);
      const n = Math.max(1, Math.round((a1 - a0 - 16) / 22));
      const step = (a1 - a0 - 16) / n;
      let prev: [number, number, number] | null = null;
      for (let k = 0; k <= n; k++) {
        const t = a0 + 8 + k * step;
        const [x, z] = at(t, 0.6);
        const [lx, lz] = at(t, -1.02);
        this.put('lamp', x, z, side).lamp = this.lamps.length;
        this.lamps.push({ x: lx, z: lz, r: 12, color, district: b.district, post: true });
        if (k === n) break;
        const m = t + step / 2;
        if (poles && side >= 2) {
          const [px, pz] = at(m, 0.7);
          const y = this.surface(px, pz);
          this.put('powerpole', px, pz, side % 2 === 0 ? 1 : 0);
          if (prev) {
            for (const o of [-1.5, -0.5, 0.5, 1.5]) {
              const ox = side % 2 === 0 ? 0 : o;
              const oz = side % 2 === 0 ? o : 0;
              this.wires.push(prev[0] + ox, prev[1] + 8.7, prev[2] + oz, px + ox, y + 8.7, pz + oz);
            }
          }
          prev = [px, y, pz];
        } else if (b.district !== D) {
          const [px, pz] = at(m, 1.1);
          this.put(b.district === G ? 'palm' : b.district === M ? 'tree3' : r.pick(['tree1', 'tree2']), px, pz, r.int(0, 3));
          this.tiles[Math.floor(px) + Math.floor(pz) * WORLD] = TILE.DIRT;
        }
        // Small street furniture sits by the kerb or against the building line, clear of the walking path.
        const [qx, qz] = at(m + r.range(3, 5) * r.pick([-1, 1]), r.chance(0.5) ? 0.7 : 3.6);
        if (r.chance(0.62)) this.put(r.pick(['bench', 'bin', 'hydrant', 'newsbox', 'bin']), qx, qz, side);
      }
      if (r.chance(0.3) && b.district !== K) {
        const [px, pz] = at(a0 + (a1 - a0) * 0.5 + 5, 3.2);
        this.put('busstop', px, pz, side);
      }
    }
  }

  private waterfront(): void {
    const r = this.rng;
    this.put('terminal', 232, 758, 2);
    this.place('start', 232, 742, Math.PI);
    this.lamps.push({ x: 232, z: 745, r: 16, color: [1, 0.8, 0.55], district: D });
    this.put('ferry', 238, 812, 1, { y: -2.5 });
    this.put('ship', 500, 819, 1, { y: -3.2, look: 0 });
    this.put('gantry', 440, 797, 0, { look: 0 });
    this.put('gantry', 530, 797, 0, { look: 1 });
    for (let x = 290; x < 690; x += 32) {
      const [, z] = [x, 770];
      if (r.chance(0.75)) {
        const high = r.int(1, 3);
        for (let k = 0; k < 4; k++) for (let y = 0; y < high; y++) if (r.chance(0.85)) this.put('container', x + k * 2.7, z - 6, 0, { y: CURB + y * 2.75 });
      }
      this.put(r.pick(['pallet', 'spool', 'bigcrate', 'barrel']), x + 16, 752, r.int(0, 3));
      this.lamps.push({ x: x + 16, z: 748, r: 15, color: [1, 0.66, 0.34], district: D });
      this.put('lamp', x + 16, 740, 0);
    }
    for (const [x, z, rot] of [[210, 809, 1], [290, 810, 1], [330, 811, 3], [686, 640, 0], [706, 420, 0], [707, 460, 2], [706, 505, 0]] as [number, number, number][]) this.put('boat', x + (z < 700 ? 8 : 0), z, rot, { y: -2 });
    this.put('lighthouse', 767, 768, 0);
    this.place('lighthouse', 767, 779, 0);
    this.lamps.push({ x: 767, z: 777, r: 16, color: [1, 0.85, 0.5], district: DISTRICT.GRID });
    // East promenade by the market.
    for (let z = 378; z < 552; z += 14) {
      this.put('palm', 682, z, r.int(0, 3));
      this.put('bench', 694, z + 6, 1);
      this.lamps.push({ x: 690, z: z + 4, r: 11, color: [1, 0.74, 0.46], district: L });
    }
    // Saltgate beach.
    for (let k = 0; k < 9; k++) this.put('beachhut', 70, 552 + k * 9, 3);
    for (let k = 0; k < 46; k++) {
      const south = k % 2 === 0;
      const x = south ? r.range(44, 178) : r.range(50, 66);
      const z = south ? r.range(750, 768) : r.range(640, 736);
      this.put(r.pick(['parasol', 'parasol', 'palm', 'bench', 'palm']), x, z, r.int(0, 3));
    }
    this.place('beach', 120, 752, Math.PI);
    this.put('board3', 140, 742, 2, { look: 0 });
    this.put('board1', 684, 700, 3, { look: 0 });
    this.put('board2', 64, 300, 1, { look: 1 });
    this.put('board1', 540, 69, 0, { look: 0 });
  }

  /** Halden's island: gate, switchyard with three coils, turbine hall and control hall. */
  private island(): void {
    const isle = { district: DISTRICT.BREAKER };
    const grid = { district: DISTRICT.GRID };
    this.rect(824, 240, 884, 304, TILE.METAL);
    this.rect(806, 262, 882, 282, TILE.LOT);
    this.rect(806, 262, 824, 282, TILE.ROAD);
    this.fence(806, 184, 806, 368, 272, 16);
    this.fence(806, 184, 914, 184);
    this.fence(806, 368, 914, 368);
    this.put('gatehouse', 811, 257, 3, isle);
    this.put('turbine', 862, 212, 0, grid);
    this.put('control', 899, 272, 3, grid);
    for (const [x, z] of [[834, 252], [834, 292], [864, 272]]) this.put('coil', x, z, 0, grid);
    for (const [x, z] of [[828, 324], [850, 330], [874, 324], [896, 332]]) this.put('tank', x, z, 0, isle);
    for (const [x, z, id, rot] of [
      [846, 246, 'transformer', 0], [854, 246, 'transformer', 0], [846, 298, 'transformer', 2], [854, 298, 'transformer', 2], [872, 254, 'transformer', 1], [872, 290, 'transformer', 1],
      [822, 262, 'barrier', 1], [822, 284, 'barrier', 1], [840, 268, 'barrier', 1], [840, 276, 'barrier', 1], [850, 262, 'bigcrate', 0], [850, 282, 'bigcrate', 0],
      [856, 260, 'pallet', 0], [856, 284, 'pallet', 0], [828, 272, 'spool', 1], [816, 244, 'container', 0], [816, 302, 'container', 0], [876, 262, 'barrier', 1], [876, 282, 'barrier', 1],
      [844, 258, 'fuel', 0], [844, 288, 'fuel', 0], [860, 292, 'fuel', 0],
    ] as [number, number, string, number][]) this.put(id, x, z, rot, isle);
    this.place('islandGate', 798, 272, Math.PI / 2);
    this.place('switchyard', 848, 272, Math.PI / 2);
    this.place('controlDoor', 880, 272, Math.PI / 2);
    this.place('masterSwitch', 899, 272, Math.PI / 2);
    this.place('bridgeWest', 684, 272, Math.PI / 2);
    for (const [x, z] of [[812, 272], [834, 252], [834, 292], [864, 272], [850, 246], [850, 298], [880, 262], [880, 282]]) this.lamps.push({ x, z, r: 17, color: [0.6, 0.86, 1], ...grid });
    for (const [x, z] of [[896, 266], [896, 278], [904, 272]]) this.lamps.push({ x, z, r: 12, color: [0.8, 0.92, 1], ...grid });
    for (let x = 684; x < 776; x += 18) {
      this.put('lamp', x, 263, 0, isle);
      this.put('lamp', x, 281, 2, isle);
      this.lamps.push({ x, z: 266, r: 11, color: [0.8, 0.88, 1], ...isle }, { x, z: 278, r: 11, color: [0.8, 0.88, 1], ...isle });
    }
  }

  private mark(x: number, z: number, bits: number): void {
    this.marks[Math.floor(x) + Math.floor(z) * WORLD] |= bits;
  }

  private signalsAndMarks(): void {
    const YELLOW = 16;
    const DASH = 32;
    for (const n of this.nodes) {
      const arms = n.links.filter((l) => l >= 0).length;
      for (let d = 0; d < 4; d++) {
        const to = n.links[d];
        if (to < 0) continue;
        const b = this.nodes[to];
        const vertical = d === 0 || d === 2;
        const w = vertical ? n.hx : n.hz;
        // Lane lines, drawn once per road from its northern or western end.
        if (d === 1 || d === 2) {
          const c = vertical ? n.x : n.z;
          const from = (vertical ? n.z + n.hz : n.x + n.hx) + 6;
          const end = (vertical ? b.z - b.hz : b.x - b.hx) - 6;
          for (let t = from; t < end; t++) {
            const set = (o: number, bits: number): void => (vertical ? this.mark(c + o, t, bits) : this.mark(t, c + o, bits));
            const lo = vertical ? 1 : 4;
            const hi = vertical ? 2 : 8;
            set(-1, hi | YELLOW);
            set(0, lo | YELLOW);
            if (w > 6) {
              set(-5, hi | DASH);
              set(-4, lo | DASH);
              set(3, hi | DASH);
              set(4, lo | DASH);
            }
          }
        }
        // Zebra crossing and stop line on this arm.
        const edge = vertical ? n.hz : n.hx;
        const sgn = d === 0 || d === 3 ? -1 : 1;
        for (let a = -w; a < w; a++) {
          for (let k = 1; k < 4; k++) {
            const t = sgn > 0 ? edge + k : -edge - k - 1;
            if (vertical) this.mark(n.x + a, n.z + t, 64);
            else this.mark(n.x + t, n.z + a, 128);
          }
        }
        if (arms > 2) {
          // Traffic towards the junction keeps right.
          const travel = (d + 2) % 4;
          const rx = -DIR_Z[travel];
          const rz = DIR_X[travel];
          for (let a = 0; a < w; a++) {
            const t = sgn > 0 ? edge + 5 : -edge - 6;
            const lat = vertical ? (rx > 0 ? a : -a - 1) : rz > 0 ? a : -a - 1;
            if (vertical) this.mark(n.x + lat, n.z + t, sgn > 0 ? 4 : 8);
            else this.mark(n.x + t, n.z + lat, sgn > 0 ? 1 : 2);
          }
          const px = n.x + rx * (n.hx + 0.9) + (vertical ? 0 : DIR_X[d] * (n.hx + 0.9));
          const pz = n.z + rz * (n.hz + 0.9) + (vertical ? DIR_Z[d] * (n.hz + 0.9) : 0);
          // The arm reaches left over the lanes.
          const armDir = vertical ? (rx > 0 ? 3 : 1) : rz > 0 ? 2 : 0;
          this.put('signal', px, pz, armDir);
          this.signals.push({ x: px, z: pz, node: n.id, dir: travel });
        }
      }
    }
  }

  private kerbParking(): void {
    const r = this.rng;
    for (const n of this.nodes) {
      for (const d of [1, 2]) {
        const to = n.links[d];
        if (to < 0) continue;
        const b = this.nodes[to];
        const vertical = d === 2;
        if ((vertical ? n.hx : n.hz) > 6) continue;
        const from = (vertical ? n.z + n.hz : n.x + n.hx) + 11;
        const end = (vertical ? b.z - b.hz : b.x - b.hx) - 11;
        for (let t = from; t < end; t += 7) {
          for (const side of [-1, 1]) {
            if (!r.chance(0.34)) continue;
            // Right-hand traffic: cars on the east side of a north-south road face north.
            if (vertical) this.parking.push({ x: n.x + side * 4.8, z: t, yaw: side > 0 ? Math.PI : 0 });
            else this.parking.push({ x: t, z: n.z + side * 4.8, yaw: side > 0 ? Math.PI / 2 : -Math.PI / 2 });
          }
        }
      }
    }
  }
}

/** Ambient shading (red) and shore distance (green) for the ground and water shaders. */
export function occlusionMap(plan: Plan, solid: Uint8Array): Uint8Array {
  const n = WORLD;
  const a = new Float32Array(n * n);
  const s = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) {
    a[i] = solid[i] ? 1 : 0;
    s[i] = plan.tiles[i] === TILE.WATER ? 0 : 1;
  }
  blur(a, n, 2);
  blur(s, n, 9);
  const out = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    out[i * 4] = Math.round(255 * clamp01(1.12 - a[i] * 1.25));
    out[i * 4 + 1] = Math.round(255 * clamp01(s[i] * 2));
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** Two passes of a running box blur in each direction. */
function blur(a: Float32Array, n: number, r: number): void {
  const line = new Float32Array(n);
  const k = 1 / (2 * r + 1);
  for (let pass = 0; pass < 2; pass++) {
    for (let axis = 0; axis < 2; axis++) {
      const step = axis === 0 ? 1 : n;
      const jump = axis === 0 ? n : 1;
      for (let j = 0; j < n; j++) {
        const o = j * jump;
        let sum = 0;
        for (let i = -r; i <= r; i++) sum += a[o + Math.min(n - 1, Math.max(0, i)) * step];
        for (let i = 0; i < n; i++) {
          line[i] = sum * k;
          sum += a[o + Math.min(n - 1, i + r + 1) * step] - a[o + Math.max(0, i - r) * step];
        }
        for (let i = 0; i < n; i++) a[o + i * step] = line[i];
      }
    }
  }
}
