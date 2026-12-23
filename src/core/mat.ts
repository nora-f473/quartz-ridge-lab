/** Column-major 4x4 matrices with only the operations the character and vehicle rigs need. */
export type M4 = Float32Array;

export function m4(): M4 {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

/** Rotation yaw * pitch * roll. Positive pitch tips the forward axis (+z) down. */
function rot(o: M4, rx: number, ry: number, rz: number): void {
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);
  o[0] = cy * cz + sy * sx * sz;
  o[1] = cx * sz;
  o[2] = -sy * cz + cy * sx * sz;
  o[4] = -cy * sz + sy * sx * cz;
  o[5] = cx * cz;
  o[6] = sy * sz + cy * sx * cz;
  o[8] = sy * cx;
  o[9] = -sx;
  o[10] = cy * cx;
}

export function place(o: M4, x: number, y: number, z: number, rx: number, ry: number, rz: number): M4 {
  rot(o, rx, ry, rz);
  o[3] = o[7] = o[11] = 0;
  o[12] = x;
  o[13] = y;
  o[14] = z;
  o[15] = 1;
  return o;
}

const T = m4();

/** out = a * b. out must not be a or b. */
export function mul(out: M4, a: M4, b: M4): M4 {
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4];
    const b1 = b[c * 4 + 1];
    const b2 = b[c * 4 + 2];
    const b3 = b[c * 4 + 3];
    out[c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c * 4 + 3] = b3;
  }
  return out;
}

/** out = parent * translate * rotate. */
export function child(out: M4, parent: M4, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): M4 {
  place(T, x, y, z, rx, ry, rz);
  return mul(out, parent, T);
}

/** Limb hanging from a to b: its -y axis points at b, and +z stays close to the hint. */
export function limb(o: M4, ax: number, ay: number, az: number, bx: number, by: number, bz: number, hx: number, hy: number, hz: number): M4 {
  let yx = ax - bx;
  let yy = ay - by;
  let yz = az - bz;
  const yl = Math.sqrt(yx * yx + yy * yy + yz * yz) || 1;
  yx /= yl;
  yy /= yl;
  yz /= yl;
  const d = hx * yx + hy * yy + hz * yz;
  let zx = hx - yx * d;
  let zy = hy - yy * d;
  let zz = hz - yz * d;
  let zl = Math.sqrt(zx * zx + zy * zy + zz * zz);
  if (zl < 1e-4) {
    zx = yy;
    zy = -yx;
    zz = 0;
    zl = Math.sqrt(zx * zx + zy * zy) || 1;
  }
  zx /= zl;
  zy /= zl;
  zz /= zl;
  o[0] = yy * zz - yz * zy;
  o[1] = yz * zx - yx * zz;
  o[2] = yx * zy - yy * zx;
  o[3] = 0;
  o[4] = yx;
  o[5] = yy;
  o[6] = yz;
  o[7] = 0;
  o[8] = zx;
  o[9] = zy;
  o[10] = zz;
  o[11] = 0;
  o[12] = ax;
  o[13] = ay;
  o[14] = az;
  o[15] = 1;
  return o;
}

/** out = m * scale * translate(-pivot): turns a joint into an instance matrix for a voxel model. */
export function voxelMatrix(out: M4, m: M4, s: number, px: number, py: number, pz: number): M4 {
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) out[c * 4 + r] = m[c * 4 + r] * s;
  out[3] = out[7] = out[11] = 0;
  for (let r = 0; r < 3; r++) out[12 + r] = m[12 + r] - (out[r] * px + out[4 + r] * py + out[8 + r] * pz);
  out[15] = 1;
  return out;
}

export interface V3 {
  x: number;
  y: number;
  z: number;
}

export function v3(x = 0, y = 0, z = 0): V3 {
  return { x, y, z };
}

export function at(m: M4, x: number, y: number, z: number, out: V3): V3 {
  out.x = m[0] * x + m[4] * y + m[8] * z + m[12];
  out.y = m[1] * x + m[5] * y + m[9] * z + m[13];
  out.z = m[2] * x + m[6] * y + m[10] * z + m[14];
  return out;
}

/** Two-bone reach: puts the elbow for a hand at t, bending towards the pole. Clamps when out of reach. */
export function reach(s: V3, t: V3, a: number, b: number, px: number, py: number, pz: number, elbow: V3, hand: V3): void {
  let dx = t.x - s.x;
  let dy = t.y - s.y;
  let dz = t.z - s.z;
  let d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-4;
  const max = (a + b) * 0.999;
  dx /= d;
  dy /= d;
  dz /= d;
  if (d > max) d = max;
  hand.x = s.x + dx * d;
  hand.y = s.y + dy * d;
  hand.z = s.z + dz * d;
  const along = (a * a - b * b + d * d) / (2 * d);
  const out = Math.sqrt(Math.max(0, a * a - along * along));
  const k = px * dx + py * dy + pz * dz;
  let ox = px - dx * k;
  let oy = py - dy * k;
  let oz = pz - dz * k;
  const ol = Math.sqrt(ox * ox + oy * oy + oz * oz) || 1;
  ox /= ol;
  oy /= ol;
  oz /= ol;
  elbow.x = s.x + dx * along + ox * out;
  elbow.y = s.y + dy * along + oy * out;
  elbow.z = s.z + dz * along + oz * out;
}
