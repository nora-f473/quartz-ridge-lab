/** A dense block of voxels. Zero is empty; any other value is a palette column. */
export class VoxelModel {
  readonly data: Uint8Array;

  constructor(
    readonly sx: number,
    readonly sy: number,
    readonly sz: number,
    data?: Uint8Array,
  ) {
    if (sx > 255 || sy > 255 || sz > 255) throw new Error('Voxel models are limited to 255 per axis');
    this.data = data ?? new Uint8Array(sx * sy * sz);
  }

  index(x: number, y: number, z: number): number {
    return x + this.sx * (z + this.sz * y);
  }

  get(x: number, y: number, z: number): number {
    if (x < 0 || y < 0 || z < 0 || x >= this.sx || y >= this.sy || z >= this.sz) return 0;
    return this.data[x + this.sx * (z + this.sz * y)];
  }

  set(x: number, y: number, z: number, c: number): void {
    if (x < 0 || y < 0 || z < 0 || x >= this.sx || y >= this.sy || z >= this.sz) return;
    this.data[x + this.sx * (z + this.sz * y)] = c;
  }

  /** Fills a box given its corner and size. Parts outside the model are ignored. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, c: number): this {
    const x0 = Math.max(0, x);
    const x1 = Math.min(this.sx, x + w);
    const y1 = Math.min(this.sy, y + h);
    const z1 = Math.min(this.sz, z + d);
    if (x1 <= x0) return this;
    for (let yy = Math.max(0, y); yy < y1; yy++) {
      for (let zz = Math.max(0, z); zz < z1; zz++) {
        const o = this.sx * (zz + this.sz * yy);
        this.data.fill(c, o + x0, o + x1);
      }
    }
    return this;
  }

  /** Four walls with an open top and bottom. */
  walls(x: number, y: number, z: number, w: number, h: number, d: number, c: number, t = 1): this {
    this.box(x, y, z, w, h, t, c);
    this.box(x, y, z + d - t, w, h, t, c);
    this.box(x, y, z, t, h, d, c);
    this.box(x + w - t, y, z, t, h, d, c);
    return this;
  }

  /** Vertical cylinder centred on (cx, cz), which may be fractional. */
  cyl(cx: number, cz: number, r: number, y: number, h: number, c: number): this {
    for (let z = Math.floor(cz - r); z <= Math.ceil(cz + r); z++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        const dx = x + 0.5 - cx;
        const dz = z + 0.5 - cz;
        if (dx * dx + dz * dz <= r * r) for (let yy = y; yy < y + h; yy++) this.set(x, yy, z, c);
      }
    }
    return this;
  }

  ellipsoid(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, c: number): this {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let z = Math.floor(cz - rz); z <= Math.ceil(cz + rz); z++) {
        for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
          const dx = (x + 0.5 - cx) / rx;
          const dy = (y + 0.5 - cy) / ry;
          const dz = (z + 0.5 - cz) / rz;
          if (dx * dx + dy * dy + dz * dz <= 1) this.set(x, y, z, c);
        }
      }
    }
    return this;
  }

  /** Repaints existing voxels. Return the same colour to leave one unchanged. */
  recolor(fn: (c: number, x: number, y: number, z: number) => number): this {
    let i = 0;
    for (let y = 0; y < this.sy; y++) {
      for (let z = 0; z < this.sz; z++) {
        for (let x = 0; x < this.sx; x++, i++) {
          const c = this.data[i];
          if (c) this.data[i] = fn(c, x, y, z);
        }
      }
    }
    return this;
  }

  /** Copies another model in, skipping its empty voxels. */
  stamp(m: VoxelModel, ox: number, oy: number, oz: number): this {
    for (let y = 0; y < m.sy; y++) {
      for (let z = 0; z < m.sz; z++) {
        for (let x = 0; x < m.sx; x++) {
          const c = m.data[m.index(x, y, z)];
          if (c) this.set(ox + x, oy + y, oz + z, c);
        }
      }
    }
    return this;
  }

  clone(): VoxelModel {
    return new VoxelModel(this.sx, this.sy, this.sz, this.data.slice());
  }

  count(): number {
    let n = 0;
    for (let i = 0; i < this.data.length; i++) if (this.data[i]) n++;
    return n;
  }

  /** Half-resolution copy used for distant buildings. Each cell takes its most common colour. */
  half(): VoxelModel {
    const out = new VoxelModel(Math.ceil(this.sx / 2), Math.ceil(this.sy / 2), Math.ceil(this.sz / 2));
    const seen = new Uint8Array(8);
    for (let y = 0; y < out.sy; y++) {
      for (let z = 0; z < out.sz; z++) {
        for (let x = 0; x < out.sx; x++) {
          let n = 0;
          for (let k = 0; k < 8; k++) {
            const c = this.get(x * 2 + (k & 1), y * 2 + ((k >> 1) & 1), z * 2 + (k >> 2));
            if (c) seen[n++] = c;
          }
          if (n < 3) continue;
          let best = 0;
          let bestN = 0;
          for (let a = 0; a < n; a++) {
            let same = 0;
            for (let b = 0; b < n; b++) if (seen[b] === seen[a]) same++;
            if (same > bestN) {
              bestN = same;
              best = seen[a];
            }
          }
          out.data[out.index(x, y, z)] = best;
        }
      }
    }
    return out;
  }
}
