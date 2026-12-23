import { palettes, GLOW } from './palette';
import type { VoxelModel } from './model';

export interface MeshData {
  /** 8 bytes per vertex: x, y, z, 0, colour, normal | ao << 3, quad random, 0. */
  verts: Uint8Array;
  quads: number;
}

export interface MeshOptions {
  /** The model stands on the ground: skip its underside and darken where it meets the floor. */
  grounded?: boolean;
  /** Skip corner shading, for tiny or distant models. */
  flat?: boolean;
}

/** Per-corner shading level (0 dark - 3 open) from the three neighbours in front of a face. */
function corner(a: number, b: number, c: number): number {
  return a && b ? 0 : 3 - (a ? 1 : 0) - (b ? 1 : 0) - (c ? 1 : 0);
}

let glassCols: Uint8Array | null = null;

/** Glass gets even shading, so every window stays one quad and lights up as one. */
function glassColumns(): Uint8Array {
  if (!glassCols) {
    glassCols = new Uint8Array(256);
    for (let c = 1; c < 256; c++) {
      const g = palettes.read(0, c)[3];
      if (g === GLOW.WINDOW || g === GLOW.CURTAIN || g === GLOW.GLASS) glassCols[c] = 1;
    }
  }
  return glassCols;
}

/**
 * Greedy mesher: merges neighbouring faces with the same colour and shading into large quads, so a
 * whole building costs a few hundred quads instead of tens of thousands of cubes.
 */
export function meshModel(m: VoxelModel, opts: MeshOptions = {}): MeshData {
  const dims = [m.sx, m.sy, m.sz];
  const stride = [1, m.sx * m.sz, m.sx];
  const data = m.data;
  const glass = glassColumns();
  let out = new Uint8Array(4096);
  let len = 0;
  let quads = 0;

  for (let d = 0; d < 3; d++) {
    const u = (d + 1) % 3;
    const v = (d + 2) % 3;
    const du = dims[u];
    const dv = dims[v];
    const sd = stride[d];
    const su = stride[u];
    const sv = stride[v];
    const mask = new Uint32Array(du * dv);
    // Faces look into the neighbouring layer; anything outside the model is open, except the floor.
    const floorU = opts.grounded === true && u === 1;
    const floorV = opts.grounded === true && v === 1;

    for (let side = 0; side < 2; side++) {
      const s = side === 0 ? 1 : -1;
      for (let i = 0; i < dims[d]; i++) {
        if (opts.grounded && d === 1 && s === -1 && i === 0) continue;
        const next = i + s;
        const inside = next >= 0 && next < dims[d];
        let any = false;
        let n = 0;
        for (let b = 0; b < dv; b++) {
          let p = i * sd + b * sv;
          for (let a = 0; a < du; a++, n++, p += su) {
            const c = data[p];
            if (c === 0) {
              mask[n] = 0;
              continue;
            }
            const q = p + s * sd;
            if (inside && data[q] !== 0) {
              mask[n] = 0;
              continue;
            }
            any = true;
            let ao = 0xff;
            if (glass[c]) {
              ao = 0xaa;
            } else if (!opts.flat) {
              const a0 = a > 0;
              const a1 = a < du - 1;
              const b0 = b > 0;
              const b1 = b < dv - 1;
              let l = 0;
              let r = 0;
              let dn = 0;
              let up = 0;
              let ld = 0;
              let rd = 0;
              let lu = 0;
              let ru = 0;
              if (inside) {
                if (a0) l = data[q - su];
                if (a1) r = data[q + su];
                if (b0) dn = data[q - sv];
                if (b1) up = data[q + sv];
                if (a0 && b0) ld = data[q - su - sv];
                if (a1 && b0) rd = data[q + su - sv];
                if (a0 && b1) lu = data[q - su + sv];
                if (a1 && b1) ru = data[q + su + sv];
              }
              if (floorU && !a0) l = ld = lu = 1;
              if (floorV && !b0) dn = ld = rd = 1;
              ao = corner(l, dn, ld) | (corner(r, dn, rd) << 2) | (corner(r, up, ru) << 4) | (corner(l, up, lu) << 6);
            }
            mask[n] = c | (ao << 8) | 0x10000;
          }
        }
        if (!any) continue;

        n = 0;
        for (let b = 0; b < dv; b++) {
          for (let a = 0; a < du; ) {
            const key = mask[n];
            if (key === 0) {
              a++;
              n++;
              continue;
            }
            const ao = (key >> 8) & 255;
            const a00 = ao & 3;
            const a10 = (ao >> 2) & 3;
            const a11 = (ao >> 4) & 3;
            const a01 = (ao >> 6) & 3;
            // Only merge along directions where the shading does not change.
            let w = 1;
            if (a00 === a10 && a01 === a11) while (a + w < du && mask[n + w] === key) w++;
            let h = 1;
            if (a00 === a01 && a10 === a11) {
              grow: while (b + h < dv) {
                const o = n + h * du;
                for (let k = 0; k < w; k++) if (mask[o + k] !== key) break grow;
                h++;
              }
            }
            for (let y = 0; y < h; y++) mask.fill(0, n + y * du, n + y * du + w);

            if (len + 32 > out.length) {
              const bigger = new Uint8Array(out.length * 2);
              bigger.set(out);
              out = bigger;
            }
            const plane = s > 0 ? i + 1 : i;
            const normal = d * 2 + side;
            const rnd = (Math.imul(i * 31 + a * 17 + b * 101 + normal * 7, 2654435761) >>> 24) & 255;
            // Corner order: (a,b), (a+w,b), (a+w,b+h), (a,b+h), reversed for faces pointing backwards.
            // Starting one corner later flips the diagonal, which keeps corner shading symmetrical.
            const flip = a00 + a11 > a10 + a01 ? 0 : 1;
            for (let k = 0; k < 4; k++) {
              const kk = (k + flip) & 3;
              const j = s > 0 ? kk : (4 - kk) & 3;
              const pu = a + (j === 1 || j === 2 ? w : 0);
              const pv = b + (j >= 2 ? h : 0);
              out[len + d] = plane;
              out[len + u] = pu;
              out[len + v] = pv;
              out[len + 4] = key & 255;
              out[len + 5] = normal | (((ao >> (j * 2)) & 3) << 3);
              out[len + 6] = rnd;
              len += 8;
            }
            quads++;
            a += w;
            n += w;
          }
        }
      }
    }
  }
  return { verts: out.slice(0, len), quads };
}
