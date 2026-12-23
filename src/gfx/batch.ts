import * as THREE from 'three';
import type { MeshData } from '../voxel/mesher';

let sharedIndex16: THREE.BufferAttribute | null = null;

function fillIndex(out: Uint16Array | Uint32Array): void {
  for (let q = 0, i = 0; i < out.length; q += 4, i += 6) {
    out[i] = q;
    out[i + 1] = q + 1;
    out[i + 2] = q + 2;
    out[i + 3] = q;
    out[i + 4] = q + 2;
    out[i + 5] = q + 3;
  }
}

/** Every mesh is a list of quads, so small ones can share a single index buffer. */
function quadIndex(quads: number): THREE.BufferAttribute {
  if (quads <= 16383) {
    if (!sharedIndex16) {
      const a = new Uint16Array(16383 * 6);
      fillIndex(a);
      sharedIndex16 = new THREE.BufferAttribute(a, 1);
    }
    return sharedIndex16;
  }
  const a = new Uint32Array(quads * 6);
  fillIndex(a);
  return new THREE.BufferAttribute(a, 1);
}

function toGeometry(mesh: MeshData): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const ib = new THREE.InterleavedBuffer(mesh.verts, 8);
  g.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0, false));
  g.setAttribute('aInfo', new THREE.InterleavedBufferAttribute(ib, 4, 4, false));
  g.setIndex(quadIndex(mesh.quads));
  g.setDrawRange(0, mesh.quads * 6);
  return g;
}

/** All instances of one voxel mesh, drawn together. The instance list is rebuilt each frame. */
export class VoxelBatch {
  readonly mesh: THREE.InstancedMesh;
  readonly shadow: THREE.InstancedMesh | null;
  quads: number;
  n = 0;
  sn = 0;
  /** Distance to the closest instance. Batches are drawn in this order. */
  near = 0;
  private cap: number;
  private mats: Float32Array;
  private inst: Float32Array;
  private smats: Float32Array;

  constructor(data: MeshData, material: THREE.Material, depth: THREE.Material | null, cap: number) {
    const geo = toGeometry(data);
    this.quads = data.quads;
    this.cap = cap;
    this.mesh = new THREE.InstancedMesh(geo, material, cap);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mats = this.mesh.instanceMatrix.array as Float32Array;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.inst = new Float32Array(cap * 4);
    geo.setAttribute('aInst', new THREE.InstancedBufferAttribute(this.inst, 4).setUsage(THREE.DynamicDrawUsage));
    if (depth) {
      this.shadow = new THREE.InstancedMesh(geo, depth, cap);
      this.shadow.frustumCulled = false;
      this.shadow.matrixAutoUpdate = false;
      this.smats = this.shadow.instanceMatrix.array as Float32Array;
      this.shadow.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    } else {
      this.shadow = null;
      this.smats = this.mats;
    }
  }

  begin(): void {
    this.n = 0;
    this.sn = 0;
    this.near = 0;
  }

  /** Adds one instance from 16 matrix values starting at m[o]. */
  push(m: ArrayLike<number>, o: number, a: number, b: number, c: number, d: number): void {
    if (this.n >= this.cap) this.grow();
    const k = this.n * 16;
    const t = this.mats;
    for (let i = 0; i < 16; i++) t[k + i] = m[o + i];
    const j = this.n * 4;
    this.inst[j] = a;
    this.inst[j + 1] = b;
    this.inst[j + 2] = c;
    this.inst[j + 3] = d;
    this.n++;
  }

  pushShadow(m: ArrayLike<number>, o: number): void {
    if (!this.shadow) return;
    if (this.sn >= this.cap) this.grow();
    const k = this.sn * 16;
    const t = this.smats;
    for (let i = 0; i < 16; i++) t[k + i] = m[o + i];
    this.sn++;
  }

  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    this.mesh.renderOrder = this.near;
    if (this.n > 0) {
      upload(this.mesh.instanceMatrix, this.n * 16);
      upload(this.mesh.geometry.getAttribute('aInst') as THREE.InstancedBufferAttribute, this.n * 4);
    }
    if (this.shadow) {
      this.shadow.count = this.sn;
      this.shadow.visible = this.sn > 0;
      if (this.sn > 0) upload(this.shadow.instanceMatrix, this.sn * 16);
    }
  }

  /** Swaps in a new mesh, for models that just lost some voxels. */
  remesh(data: MeshData): void {
    const old = this.mesh.geometry;
    const geo = toGeometry(data);
    geo.setAttribute('aInst', old.getAttribute('aInst'));
    this.mesh.geometry = geo;
    if (this.shadow) this.shadow.geometry = geo;
    this.quads = data.quads;
    old.deleteAttribute('aInst');
    old.setIndex(null);
    old.dispose();
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.shadow?.removeFromParent();
    this.mesh.geometry.setIndex(null);
    this.mesh.geometry.dispose();
    this.mesh.dispose();
    this.shadow?.dispose();
  }

  private grow(): void {
    this.cap *= 2;
    const mats = new Float32Array(this.cap * 16);
    mats.set(this.mats);
    this.mats = mats;
    this.mesh.instanceMatrix = new THREE.InstancedBufferAttribute(mats, 16).setUsage(THREE.DynamicDrawUsage);
    const inst = new Float32Array(this.cap * 4);
    inst.set(this.inst);
    this.inst = inst;
    this.mesh.geometry.setAttribute('aInst', new THREE.InstancedBufferAttribute(inst, 4).setUsage(THREE.DynamicDrawUsage));
    if (this.shadow) {
      const smats = new Float32Array(this.cap * 16);
      smats.set(this.smats);
      this.smats = smats;
      this.shadow.instanceMatrix = new THREE.InstancedBufferAttribute(smats, 16).setUsage(THREE.DynamicDrawUsage);
    } else {
      this.smats = mats;
    }
  }
}

function upload(a: THREE.BufferAttribute, count: number): void {
  a.clearUpdateRanges();
  a.addUpdateRange(0, count);
  a.needsUpdate = true;
}

/** Writes translation * yaw * uniform scale * translation(-pivot). */
export function yawMatrix(
  out: Float32Array | number[], o: number,
  x: number, y: number, z: number, yaw: number, scale: number,
  px: number, py: number, pz: number,
): void {
  const c = Math.cos(yaw) * scale;
  const s = Math.sin(yaw) * scale;
  out[o] = c;
  out[o + 1] = 0;
  out[o + 2] = -s;
  out[o + 3] = 0;
  out[o + 4] = 0;
  out[o + 5] = scale;
  out[o + 6] = 0;
  out[o + 7] = 0;
  out[o + 8] = s;
  out[o + 9] = 0;
  out[o + 10] = c;
  out[o + 11] = 0;
  out[o + 12] = x - (c * px + s * pz);
  out[o + 13] = y - scale * py;
  out[o + 14] = z - (-s * px + c * pz);
  out[o + 15] = 1;
}

/** Moves a matrix so that the given local point lands on its origin. */
export function applyPivot(m: number[] | Float32Array, px: number, py: number, pz: number): void {
  m[12] -= m[0] * px + m[4] * py + m[8] * pz;
  m[13] -= m[1] * px + m[5] * py + m[9] * pz;
  m[14] -= m[2] * px + m[6] * py + m[10] * pz;
}
