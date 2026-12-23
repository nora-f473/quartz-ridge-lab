import * as THREE from 'three';
import common from './shaders/common.glsl?raw';
import voxelVert from './shaders/voxel.vert?raw';
import voxelFrag from './shaders/voxel.frag?raw';
import depthVert from './shaders/depth.vert?raw';
import depthFrag from './shaders/depth.frag?raw';
import groundVert from './shaders/ground.vert?raw';
import groundFrag from './shaders/ground.frag?raw';
import waterVert from './shaders/water.vert?raw';
import waterFrag from './shaders/water.frag?raw';
import skyVert from './shaders/sky.vert?raw';
import skyFrag from './shaders/sky.frag?raw';
import glowVert from './shaders/glow.vert?raw';
import glowFrag from './shaders/glow.frag?raw';
import rainVert from './shaders/rain.vert?raw';
import rainFrag from './shaders/rain.frag?raw';
import linesVert from './shaders/lines.vert?raw';
import linesFrag from './shaders/lines.frag?raw';
import { PALETTE_COLS, PALETTE_ROWS, palettes } from '../voxel/palette';

export const MAX_LIGHTS = 6;
export const DISTRICTS = 8;

function dataTexture(data: Uint8Array, w: number, h: number, format: THREE.PixelFormat, linear: boolean): THREE.DataTexture {
  const t = new THREE.DataTexture(data as Uint8Array<ArrayBuffer>, w, h, format, THREE.UnsignedByteType);
  t.magFilter = t.minFilter = linear ? THREE.LinearFilter : THREE.NearestFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

export { dataTexture };

/** One set of uniforms shared by every material, so lighting is updated in a single place. */
export function createUniforms() {
  const blank = dataTexture(new Uint8Array(4), 1, 1, THREE.RGBAFormat, true);
  return {
    uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
    uSunCol: { value: new THREE.Vector3(2.6, 2.3, 1.9) },
    uAmbTop: { value: new THREE.Vector3(0.4, 0.5, 0.6) },
    uAmbBot: { value: new THREE.Vector3(0.2, 0.18, 0.16) },
    uSkyTop: { value: new THREE.Vector3(0.1, 0.25, 0.5) },
    uSkyHor: { value: new THREE.Vector3(0.6, 0.7, 0.75) },
    uGlowCol: { value: new THREE.Vector3(0.6, 0.4, 0.2) },
    uSunPos: { value: new THREE.Vector3(0, 1, 0) },
    uMoonPos: { value: new THREE.Vector3(0, -1, 0) },
    uCloud: { value: 0.3 },
    uFog: { value: 0.0016 },
    uNight: { value: 0 },
    uTime: { value: 0 },
    uExposure: { value: 0.85 },
    uWet: { value: 0 },
    uFlash: { value: 0 },
    uPower: { value: new Float32Array(DISTRICTS).fill(1) },
    uPalette: { value: dataTexture(palettes.data, PALETTE_COLS, PALETTE_ROWS, THREE.RGBAFormat, false) },
    uShadowMat: { value: new THREE.Matrix4() },
    uShadow: { value: null as THREE.Texture | null },
    uShadowCfg: { value: new THREE.Vector2(0, 1 / 1024) },
    uLamp: { value: blank },
    uOcc: { value: blank },
    uTiles: { value: blank },
    uTileCol: { value: new Float32Array(48) },
    uWorld: { value: 960 },
    uInvPV: { value: new THREE.Matrix4() },
    uLN: { value: 0 },
    uLP: { value: new Float32Array(MAX_LIGHTS * 4) },
    uLC: { value: new Float32Array(MAX_LIGHTS * 4) },
    uLD: { value: new Float32Array(MAX_LIGHTS * 4) },
  };
}

export type Uniforms = ReturnType<typeof createUniforms>;

export function createMaterials(u: Uniforms) {
  const make = (vertexShader: string, fragmentShader: string, extra: THREE.ShaderMaterialParameters = {}): THREE.RawShaderMaterial =>
    new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader,
      fragmentShader,
      uniforms: u as unknown as Record<string, THREE.IUniform>,
      ...extra,
    });
  const glowBlend: THREE.ShaderMaterialParameters = {
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
  };
  return {
    voxel: make(voxelVert, common + voxelFrag),
    cube: make(voxelVert, common + voxelFrag, { defines: { DIRECT: 1 } }),
    // Both sides, so hairline gaps between merged faces cannot leak light.
    depth: make(depthVert, depthFrag, { colorWrite: false, side: THREE.DoubleSide }),
    ground: make(groundVert, common + groundFrag),
    water: make(waterVert, common + waterFrag),
    sky: make(skyVert, common + skyFrag, { depthWrite: false, depthFunc: THREE.LessEqualDepth }),
    glow: make(glowVert, glowFrag, glowBlend),
    rain: make(rainVert, rainFrag, { transparent: true, depthWrite: false, side: THREE.DoubleSide }),
    lines: make(linesVert, common + linesFrag),
  };
}

export type Materials = ReturnType<typeof createMaterials>;
