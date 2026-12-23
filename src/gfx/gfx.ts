import * as THREE from 'three';
import { meshModel, type MeshOptions } from '../voxel/mesher';
import { VoxelModel } from '../voxel/model';
import { palettes } from '../voxel/palette';
import { VoxelBatch } from './batch';
import { createMaterials, createUniforms, MAX_LIGHTS, type Materials, type Uniforms } from './materials';

export interface QualityConfig {
  shadow: number;
  shadowDist: number;
  maxPixelRatio: number;
  draw: number;
  /** Distance in metres beyond which buildings use a coarser copy. Props switch a little sooner. */
  detail: number;
  lights: number;
  /** Multiplier for traffic, pedestrians and particles. */
  density: number;
}

export const QUALITY: Record<'low' | 'medium' | 'high', QualityConfig> = {
  low: { shadow: 0, shadowDist: 50, maxPixelRatio: 0.8, draw: 330, detail: 80, lights: 2, density: 0.55 },
  medium: { shadow: 1024, shadowDist: 62, maxPixelRatio: 1, draw: 520, detail: 130, lights: 4, density: 0.8 },
  high: { shadow: 2048, shadowDist: 88, maxPixelRatio: 1.5, draw: 760, detail: 220, lights: 6, density: 1 },
};

interface Light {
  x: number;
  y: number;
  z: number;
  r: number;
  cr: number;
  cg: number;
  cb: number;
  cone: number;
  dx: number;
  dy: number;
  dz: number;
  score: number;
}

const GLOW_CAP = 600;

/** Owns the WebGL renderer, the shared lighting uniforms and the per-frame light and sprite lists. */
export class Gfx {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly shadowScene = new THREE.Scene();
  /** Drawn on top of the world, for the first-person weapon. */
  readonly viewScene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(65, 1, 0.12, 1600);
  readonly viewCamera = new THREE.PerspectiveCamera(52, 1, 0.01, 10);
  readonly u: Uniforms;
  readonly mat: Materials;
  readonly cubes: VoxelBatch;
  readonly viewCubes: VoxelBatch;
  quality: QualityConfig = QUALITY.medium;
  /** Dynamic resolution factor, lowered when frames take too long. */
  scale = 1;
  stats = { calls: 0, tris: 0 };

  private readonly shadowCam = new THREE.OrthographicCamera(-60, 60, 60, -60, 1, 420);
  private shadowTarget: THREE.WebGLRenderTarget | null = null;
  private readonly planes = new Float32Array(24);
  private lights: Light[] = [];
  private lightN = 0;
  private glowN = 0;
  private readonly glowPos = new Float32Array(GLOW_CAP * 4);
  private readonly glowCol = new Float32Array(GLOW_CAP * 4);
  private readonly glowGeo: THREE.InstancedBufferGeometry;
  private readonly rain: THREE.Mesh;
  private paletteVersion = -1;
  private readonly pv = new THREE.Matrix4();
  private readonly tmp = new THREE.Vector3();
  private readonly cubeM = new Float32Array(16);

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
    this.renderer.autoClear = true;
    this.renderer.info.autoReset = false;
    this.scene.matrixAutoUpdate = false;
    this.shadowScene.matrixAutoUpdate = false;
    this.u = createUniforms();
    this.mat = createMaterials(this.u);

    const sky = new THREE.Mesh(new THREE.BufferGeometry(), this.mat.sky);
    sky.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    sky.frustumCulled = false;
    sky.renderOrder = 3000;
    this.scene.add(sky);

    const cube = new VoxelModel(1, 1, 1, new Uint8Array([1]));
    this.cubes = new VoxelBatch(meshModel(cube, { flat: true }), this.mat.cube, null, 1024);
    this.scene.add(this.cubes.mesh);
    this.viewCubes = new VoxelBatch(meshModel(cube, { flat: true }), this.mat.cube, null, 64);
    this.viewScene.add(this.viewCubes.mesh);

    this.glowGeo = new THREE.InstancedBufferGeometry();
    this.glowGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    this.glowGeo.setIndex([0, 1, 2, 0, 2, 3]);
    this.glowGeo.setAttribute('aPos', new THREE.InstancedBufferAttribute(this.glowPos, 4).setUsage(THREE.DynamicDrawUsage));
    this.glowGeo.setAttribute('aCol', new THREE.InstancedBufferAttribute(this.glowCol, 4).setUsage(THREE.DynamicDrawUsage));
    const glow = new THREE.Mesh(this.glowGeo, this.mat.glow);
    glow.frustumCulled = false;
    glow.renderOrder = 3100;
    this.scene.add(glow);

    const drops = 1500;
    const rainGeo = new THREE.InstancedBufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    rainGeo.setIndex([0, 1, 2, 0, 2, 3]);
    const seeds = new Float32Array(drops * 3);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    rainGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 3));
    rainGeo.instanceCount = drops;
    this.rain = new THREE.Mesh(rainGeo, this.mat.rain);
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 3200;
    this.rain.visible = false;
    this.scene.add(this.rain);
  }

  /** Meshes a model and registers it for drawing. */
  batch(model: VoxelModel, opts: MeshOptions & { cap?: number; shadow?: boolean; view?: boolean } = {}): VoxelBatch {
    const b = new VoxelBatch(meshModel(model, opts), this.mat.voxel, opts.shadow === false || opts.view ? null : this.mat.depth, opts.cap ?? 8);
    (opts.view ? this.viewScene : this.scene).add(b.mesh);
    if (b.shadow) this.shadowScene.add(b.shadow);
    return b;
  }

  setQuality(q: QualityConfig): void {
    this.quality = q;
    const size = q.shadow;
    if (this.shadowTarget && this.shadowTarget.width !== size) {
      this.shadowTarget.depthTexture?.dispose();
      this.shadowTarget.dispose();
      this.shadowTarget = null;
    }
    if (size > 0 && !this.shadowTarget) {
      const depth = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
      depth.compareFunction = THREE.LessEqualCompare;
      depth.magFilter = depth.minFilter = THREE.LinearFilter;
      this.shadowTarget = new THREE.WebGLRenderTarget(size, size, { depthTexture: depth, generateMipmaps: false });
      this.u.uShadow.value = depth;
    }
    this.u.uShadowCfg.value.set(size > 0 ? 1 : 0, 1 / Math.max(size, 1));
    this.resize();
  }

  resize(): void {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio) * this.scale);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = this.viewCamera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.viewCamera.updateProjectionMatrix();
  }

  /** Clears the per-frame lists and prepares the view frustum. Call once the camera is placed. */
  beginFrame(): void {
    this.lightN = 0;
    this.glowN = 0;
    this.cubes.begin();
    this.viewCubes.begin();
    this.camera.updateMatrixWorld();
    this.pv.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.u.uInvPV.value.copy(this.pv).invert();
    const e = this.pv.elements;
    const p = this.planes;
    for (let i = 0; i < 6; i++) {
      const row = i >> 1;
      const s = i & 1 ? -1 : 1;
      let a = e[3] + s * e[row];
      let b = e[7] + s * e[4 + row];
      let c = e[11] + s * e[8 + row];
      let d = e[15] + s * e[12 + row];
      const l = 1 / Math.sqrt(a * a + b * b + c * c);
      a *= l;
      b *= l;
      c *= l;
      d *= l;
      p[i * 4] = a;
      p[i * 4 + 1] = b;
      p[i * 4 + 2] = c;
      p[i * 4 + 3] = d;
    }
  }

  sphereVisible(x: number, y: number, z: number, r: number): boolean {
    const p = this.planes;
    for (let i = 0; i < 24; i += 4) if (p[i] * x + p[i + 1] * y + p[i + 2] * z + p[i + 3] < -r) return false;
    return true;
  }

  /** Point light, or a spotlight when cone (the cosine of its half angle) is given. */
  light(x: number, y: number, z: number, r: number, cr: number, cg: number, cb: number, cone = -1, dx = 0, dy = -1, dz = 0): void {
    let l = this.lights[this.lightN];
    if (!l) this.lights[this.lightN] = l = {} as Light;
    this.lightN++;
    const c = this.camera.position;
    const d = Math.sqrt((x - c.x) ** 2 + (y - c.y) ** 2 + (z - c.z) ** 2);
    l.x = x;
    l.y = y;
    l.z = z;
    l.r = r;
    l.cr = cr;
    l.cg = cg;
    l.cb = cb;
    l.cone = cone;
    l.dx = dx;
    l.dy = dy;
    l.dz = dz;
    l.score = d / (r * Math.sqrt(cr + cg + cb + 0.01));
  }

  glow(x: number, y: number, z: number, size: number, r: number, g: number, b: number, a: number): void {
    if (this.glowN >= GLOW_CAP) return;
    const o = this.glowN++ * 4;
    this.glowPos[o] = x;
    this.glowPos[o + 1] = y;
    this.glowPos[o + 2] = z;
    this.glowPos[o + 3] = size;
    this.glowCol[o] = r;
    this.glowCol[o + 1] = g;
    this.glowCol[o + 2] = b;
    this.glowCol[o + 3] = a;
  }

  /** Axis-aligned or yawed box centred on a point, coloured directly. */
  cube(x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw: number, r: number, g: number, b: number, e: number): void {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const m = this.cubeM;
    m[0] = c * sx;
    m[1] = 0;
    m[2] = -s * sx;
    m[3] = 0;
    m[4] = 0;
    m[5] = sy;
    m[6] = 0;
    m[7] = 0;
    m[8] = s * sz;
    m[9] = 0;
    m[10] = c * sz;
    m[11] = 0;
    m[12] = x - (m[0] + m[8]) * 0.5;
    m[13] = y - sy * 0.5;
    m[14] = z - (m[2] + m[10]) * 0.5;
    m[15] = 1;
    this.cubes.push(m, 0, r, g, b, e);
  }

  /** Box stretched between two points, for tracers and sparks. */
  beam(ax: number, ay: number, az: number, bx: number, by: number, bz: number, w: number, r: number, g: number, b: number, e: number, view = false): void {
    const m = this.cubeM;
    const zx = bx - ax;
    const zy = by - ay;
    const zz = bz - az;
    const l = Math.sqrt(zx * zx + zy * zy + zz * zz) || 1;
    // Any two axes perpendicular to the beam will do.
    let xx = zz;
    let xz = -zx;
    let xl = Math.sqrt(xx * xx + xz * xz);
    if (xl < 0.001) {
      xx = 1;
      xz = 0;
      xl = 1;
    }
    xx /= xl;
    xz /= xl;
    const yx = (zy * xz) / l;
    const yy = (zz * xx - zx * xz) / l;
    const yz = (-zy * xx) / l;
    m[0] = xx * w;
    m[1] = 0;
    m[2] = xz * w;
    m[3] = 0;
    m[4] = yx * w;
    m[5] = yy * w;
    m[6] = yz * w;
    m[7] = 0;
    m[8] = zx;
    m[9] = zy;
    m[10] = zz;
    m[11] = 0;
    m[12] = ax - (m[0] + m[4]) * 0.5;
    m[13] = ay - (m[1] + m[5]) * 0.5;
    m[14] = az - (m[2] + m[6]) * 0.5;
    m[15] = 1;
    (view ? this.viewCubes : this.cubes).push(m, 0, r, g, b, e);
  }

  /** Area around the focus point that casts shadows this frame. */
  placeShadow(fx: number, fy: number, fz: number): void {
    if (!this.shadowTarget) return;
    const half = this.quality.shadowDist;
    const cam = this.shadowCam;
    if (cam.right !== half) {
      cam.left = cam.bottom = -half;
      cam.right = cam.top = half;
      cam.updateProjectionMatrix();
    }
    const L = this.u.uSunDir.value;
    cam.up.set(0, 1, 0);
    if (Math.abs(L.y) > 0.98) cam.up.set(0, 0, 1);
    cam.position.set(L.x, L.y, L.z);
    cam.lookAt(0, 0, 0);
    // Snap to whole shadow texels so edges do not crawl while the camera moves.
    const texel = (half * 2) / this.shadowTarget.width;
    const right = this.tmp.set(1, 0, 0).applyQuaternion(cam.quaternion);
    const a = Math.round((right.x * fx + right.y * fy + right.z * fz) / texel) * texel;
    const rx = right.x;
    const ry = right.y;
    const rz = right.z;
    const up = this.tmp.set(0, 1, 0).applyQuaternion(cam.quaternion);
    const b = Math.round((up.x * fx + up.y * fy + up.z * fz) / texel) * texel;
    const c = L.x * fx + L.y * fy + L.z * fz + 220;
    cam.position.set(rx * a + up.x * b + L.x * c, ry * a + up.y * b + L.y * c, rz * a + up.z * b + L.z * c);
    cam.updateMatrixWorld();
    const m = this.u.uShadowMat.value;
    m.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    m.multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
  }

  /** Whether something this size can throw a shadow into the area around the focus point. */
  sphereShades(x: number, y: number, z: number, r: number): boolean {
    const e = this.shadowCam.matrixWorldInverse.elements;
    const half = this.quality.shadowDist + r;
    return Math.abs(e[0] * x + e[4] * y + e[8] * z + e[12]) < half && Math.abs(e[1] * x + e[5] * y + e[9] * z + e[13]) < half;
  }

  get shadowsOn(): boolean {
    return this.shadowTarget !== null;
  }

  setRain(amount: number): void {
    this.rain.visible = amount > 0.02;
    (this.rain.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.floor(1500 * amount * this.quality.density);
  }

  render(drawView: boolean): void {
    if (this.paletteVersion !== palettes.version) {
      this.paletteVersion = palettes.version;
      this.u.uPalette.value.needsUpdate = true;
    }
    this.cubes.end();
    this.viewCubes.end();
    this.flushLights();
    this.glowGeo.instanceCount = this.glowN;
    if (this.glowN > 0) {
      for (const k of ['aPos', 'aCol']) {
        const a = this.glowGeo.getAttribute(k) as THREE.InstancedBufferAttribute;
        a.clearUpdateRanges();
        a.addUpdateRange(0, this.glowN * 4);
        a.needsUpdate = true;
      }
    }
    const r = this.renderer;
    r.info.reset();
    r.autoClear = true;
    if (this.shadowTarget) {
      r.setRenderTarget(this.shadowTarget);
      r.render(this.shadowScene, this.shadowCam);
      r.setRenderTarget(null);
    }
    r.render(this.scene, this.camera);
    if (drawView) {
      this.viewCamera.position.copy(this.camera.position);
      this.viewCamera.quaternion.copy(this.camera.quaternion);
      r.autoClear = false;
      r.clearDepth();
      r.render(this.viewScene, this.viewCamera);
      r.autoClear = true;
    }
    this.stats.calls = r.info.render.calls;
    this.stats.tris = r.info.render.triangles;
  }

  private flushLights(): void {
    const max = Math.min(MAX_LIGHTS, this.quality.lights);
    const list = this.lights;
    // Partial selection sort: only the most relevant few lights are needed.
    const n = Math.min(this.lightN, max);
    for (let i = 0; i < n; i++) {
      let best = i;
      for (let j = i + 1; j < this.lightN; j++) if (list[j].score < list[best].score) best = j;
      const t = list[i];
      list[i] = list[best];
      list[best] = t;
      const l = list[i];
      const o = i * 4;
      this.u.uLP.value.set([l.x, l.y, l.z, l.r], o);
      this.u.uLC.value.set([l.cr, l.cg, l.cb, l.cone], o);
      this.u.uLD.value.set([l.dx, l.dy, l.dz, 0], o);
    }
    this.u.uLN.value = n;
  }
}
