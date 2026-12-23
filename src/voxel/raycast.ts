import type { VoxelModel } from './model';

export interface VoxelHit {
  t: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  color: number;
}

/**
 * Steps a ray through a model one voxel at a time. Origin and direction are in voxel space; t keeps the
 * caller's units, so pass the world direction divided by the voxel size to get t in metres.
 */
export function rayVoxels(
  m: VoxelModel,
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  max: number,
  out: VoxelHit,
): boolean {
  let t0 = 0;
  let t1 = max;
  let axis = -1;
  const ix = 1 / dx;
  const iy = 1 / dy;
  const iz = 1 / dz;
  if (dx !== 0) {
    const a = (dx > 0 ? -ox : m.sx - ox) * ix;
    const b = (dx > 0 ? m.sx - ox : -ox) * ix;
    if (a > t0) {
      t0 = a;
      axis = 0;
    }
    if (b < t1) t1 = b;
  } else if (ox < 0 || ox >= m.sx) return false;
  if (dy !== 0) {
    const a = (dy > 0 ? -oy : m.sy - oy) * iy;
    const b = (dy > 0 ? m.sy - oy : -oy) * iy;
    if (a > t0) {
      t0 = a;
      axis = 1;
    }
    if (b < t1) t1 = b;
  } else if (oy < 0 || oy >= m.sy) return false;
  if (dz !== 0) {
    const a = (dz > 0 ? -oz : m.sz - oz) * iz;
    const b = (dz > 0 ? m.sz - oz : -oz) * iz;
    if (a > t0) {
      t0 = a;
      axis = 2;
    }
    if (b < t1) t1 = b;
  } else if (oz < 0 || oz >= m.sz) return false;
  if (t0 > t1) return false;

  let x = Math.min(m.sx - 1, Math.max(0, Math.floor(ox + dx * t0 + (axis === 0 ? Math.sign(dx) * 1e-4 : 0))));
  let y = Math.min(m.sy - 1, Math.max(0, Math.floor(oy + dy * t0 + (axis === 1 ? Math.sign(dy) * 1e-4 : 0))));
  let z = Math.min(m.sz - 1, Math.max(0, Math.floor(oz + dz * t0 + (axis === 2 ? Math.sign(dz) * 1e-4 : 0))));
  const sx = dx > 0 ? 1 : -1;
  const sy = dy > 0 ? 1 : -1;
  const sz = dz > 0 ? 1 : -1;
  const ax = dx !== 0 ? Math.abs(ix) : Infinity;
  const ay = dy !== 0 ? Math.abs(iy) : Infinity;
  const az = dz !== 0 ? Math.abs(iz) : Infinity;
  let tx = dx !== 0 ? ((dx > 0 ? x + 1 : x) - ox) * ix : Infinity;
  let ty = dy !== 0 ? ((dy > 0 ? y + 1 : y) - oy) * iy : Infinity;
  let tz = dz !== 0 ? ((dz > 0 ? z + 1 : z) - oz) * iz : Infinity;
  let t = t0;
  const data = m.data;
  for (;;) {
    const c = data[x + m.sx * (z + m.sz * y)];
    if (c !== 0) {
      out.t = t;
      out.x = x;
      out.y = y;
      out.z = z;
      out.color = c;
      out.nx = axis === 0 ? -sx : 0;
      out.ny = axis === 1 ? -sy : 0;
      out.nz = axis === 2 ? -sz : 0;
      if (axis < 0) out.ny = 1;
      return true;
    }
    if (tx < ty && tx < tz) {
      x += sx;
      if (x < 0 || x >= m.sx) return false;
      t = tx;
      tx += ax;
      axis = 0;
    } else if (ty < tz) {
      y += sy;
      if (y < 0 || y >= m.sy) return false;
      t = ty;
      ty += ay;
      axis = 1;
    } else {
      z += sz;
      if (z < 0 || z >= m.sz) return false;
      t = tz;
      tz += az;
      axis = 2;
    }
    if (t > max) return false;
  }
}
