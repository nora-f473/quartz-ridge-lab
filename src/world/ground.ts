import { CURB, TILE, WATER_Y, WORLD, baseHeight, type Plan } from './plan';

export interface GroundChunk {
  pos: Float32Array;
  nor: Float32Array;
  /** Centre of each vertex's quad. */
  mid: Float32Array;
  x: number;
  y: number;
  z: number;
  r: number;
}

const CHUNK = 160;
const SEA = -6;

/** Splits a sorted list of edges so no gap is wider than eight metres. */
function subdivide(cuts: Iterable<number>): number[] {
  const list = [...new Set([0, WORLD, ...cuts])].filter((v) => v >= 0 && v <= WORLD).sort((a, b) => a - b);
  const out: number[] = [];
  for (let i = 0; i < list.length - 1; i++) {
    const n = Math.max(1, Math.ceil((list[i + 1] - list[i]) / 8));
    for (let k = 0; k < n; k++) out.push(list[i] + ((list[i + 1] - list[i]) * k) / n);
  }
  out.push(WORLD);
  return out;
}

/**
 * Streets, pavements and sea walls as one mesh. Every kerb and coast line falls on a grid line, so
 * neighbouring quads always share corners and no cracks show.
 */
export function buildGround(plan: Plan): GroundChunk[] {
  const xs = subdivide(plan.cutsX);
  const zs = subdivide(plan.cutsZ);
  const nx = xs.length - 1;
  const nz = zs.length - 1;
  const chunks = new Map<number, { pos: number[]; nor: number[] }>();
  const kinds = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const t = plan.tile((xs[i] + xs[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2);
    kinds[i + j * nx] = t === TILE.WATER ? 0 : t === TILE.ROAD ? 1 : 2;
  }
  // Heights are read just inside each cell, so both sides of a step keep their own level. Cells that
  // meet at the same level share one exact height, or hairline gaps would show between them.
  const levels = new Map<number, number[]>();
  const height = (i: number, j: number, x: number, z: number): number => {
    const k = kinds[i + j * nx];
    if (k === 0) return SEA;
    const cx = (xs[i] + xs[i + 1]) / 2;
    const cz = (zs[j] + zs[j + 1]) / 2;
    const h = baseHeight(x + (cx - x) * 0.002, z + (cz - z) * 0.002) + (k === 1 ? 0 : CURB);
    const key = (x < cx ? i : i + 1) + (z < cz ? j : j + 1) * (nx + 1);
    let list = levels.get(key);
    if (!list) levels.set(key, (list = []));
    for (const l of list) if (Math.abs(l - h) < 0.03) return l;
    list.push(h);
    return h;
  };
  const target = (x: number, z: number): { pos: number[]; nor: number[] } => {
    const key = Math.floor(x / CHUNK) + Math.floor(z / CHUNK) * 100;
    let c = chunks.get(key);
    if (!c) chunks.set(key, (c = { pos: [], nor: [] }));
    return c;
  };
  const quad = (c: { pos: number[]; nor: number[] }, p: number[], n: [number, number, number], kind: number): void => {
    c.pos.push(...p);
    for (let k = 0; k < 4; k++) c.nor.push(n[0], n[1], n[2], kind);
  };
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x0 = xs[i];
      const x1 = xs[i + 1];
      const z0 = zs[j];
      const z1 = zs[j + 1];
      const c = target((x0 + x1) / 2, (z0 + z1) / 2);
      if (kinds[i + j * nx] !== 0) {
        const a = height(i, j, x0, z0);
        const b = height(i, j, x1, z0);
        const d = height(i, j, x1, z1);
        const e = height(i, j, x0, z1);
        const sx = (a + e - b - d) / 2 / (x1 - x0);
        const sz = (a + b - d - e) / 2 / (z1 - z0);
        const l = 1 / Math.hypot(sx, 1, sz);
        quad(c, [x0, a, z0, x0, e, z1, x1, d, z1, x1, b, z0], [sx * l, l, sz * l], 0);
      }
      if (i + 1 < nx) {
        const a0 = height(i, j, x1, z0);
        const a1 = height(i, j, x1, z1);
        const b0 = height(i + 1, j, x1, z0);
        const b1 = height(i + 1, j, x1, z1);
        const diff = Math.max(Math.abs(a0 - b0), Math.abs(a1 - b1));
        if (diff > 0.02) {
          const kind = diff > 0.3 ? 2 : 1;
          if (a0 + a1 > b0 + b1) quad(c, [x1, b0, z0, x1, a0, z0, x1, a1, z1, x1, b1, z1], [1, 0, 0], kind);
          else quad(c, [x1, a0, z0, x1, a1, z1, x1, b1, z1, x1, b0, z0], [-1, 0, 0], kind);
        }
      }
      if (j + 1 < nz) {
        const a0 = height(i, j, x0, z1);
        const a1 = height(i, j, x1, z1);
        const b0 = height(i, j + 1, x0, z1);
        const b1 = height(i, j + 1, x1, z1);
        const diff = Math.max(Math.abs(a0 - b0), Math.abs(a1 - b1));
        if (diff > 0.02) {
          const kind = diff > 0.3 ? 2 : 1;
          if (a0 + a1 > b0 + b1) quad(c, [x0, b0, z1, x1, b1, z1, x1, a1, z1, x0, a0, z1], [0, 0, 1], kind);
          else quad(c, [x0, a0, z1, x0, b0, z1, x1, b1, z1, x1, a1, z1], [0, 0, -1], kind);
        }
      }
    }
  }
  const out: GroundChunk[] = [];
  for (const { pos, nor } of chunks.values()) {
    if (pos.length === 0) continue;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let k = 0; k < pos.length; k += 3) {
      x0 = Math.min(x0, pos[k]);
      x1 = Math.max(x1, pos[k]);
      y0 = Math.min(y0, pos[k + 1]);
      y1 = Math.max(y1, pos[k + 1]);
      z0 = Math.min(z0, pos[k + 2]);
      z1 = Math.max(z1, pos[k + 2]);
    }
    const mid = new Float32Array((pos.length / 3) * 2);
    for (let q = 0; q < pos.length / 12; q++) {
      const o = q * 12;
      for (let k = 0; k < 4; k++) {
        mid[q * 8 + k * 2] = (pos[o] + pos[o + 3] + pos[o + 6] + pos[o + 9]) / 4;
        mid[q * 8 + k * 2 + 1] = (pos[o + 2] + pos[o + 5] + pos[o + 8] + pos[o + 11]) / 4;
      }
    }
    out.push({ pos: new Float32Array(pos), nor: new Float32Array(nor), mid, x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 });
  }
  return out;
}

/** Overhead cables as sagging line segments. */
export function buildWires(plan: Plan): Float32Array {
  const w = plan.wires;
  const out: number[] = [];
  const steps = 6;
  for (let i = 0; i < w.length; i += 6) {
    const len = Math.hypot(w[i + 3] - w[i], w[i + 5] - w[i + 2]);
    const sag = len * 0.028;
    let px = w[i];
    let py = w[i + 1];
    let pz = w[i + 2];
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const x = w[i] + (w[i + 3] - w[i]) * t;
      const y = w[i + 1] + (w[i + 4] - w[i + 1]) * t - sag * 4 * t * (1 - t);
      const z = w[i + 2] + (w[i + 5] - w[i + 2]) * t;
      out.push(px, py, pz, x, y, z);
      px = x;
      py = y;
      pz = z;
    }
  }
  return new Float32Array(out);
}

export { WATER_Y };
