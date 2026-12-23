import * as THREE from 'three';
import type { Gfx } from '../gfx/gfx';
import { dataTexture } from '../gfx/materials';
import { buildGround, buildWires } from './ground';
import { TILE_COLORS, WATER_Y, WORLD } from './plan';
import type { World } from './world';

/** Terrain, water and cable meshes, plus the lookup textures the ground shader needs. */
export class Scenery {
  private readonly chunks: { mesh: THREE.Mesh; x: number; y: number; z: number; r: number }[] = [];
  private readonly lampTex: THREE.DataTexture;

  constructor(private readonly gfx: Gfx, world: World) {
    const plan = world.plan;
    for (const c of buildGround(plan)) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(c.pos, 3));
      g.setAttribute('aNor', new THREE.BufferAttribute(c.nor, 4));
      g.setAttribute('aMid', new THREE.BufferAttribute(c.mid, 2));
      const n = c.pos.length / 12;
      const index = new Uint32Array(n * 6);
      for (let q = 0; q < n; q++) index.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], q * 6);
      g.setIndex(new THREE.BufferAttribute(index, 1));
      const mesh = new THREE.Mesh(g, gfx.mat.ground);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      // After the buildings and props, which cover much of it.
      mesh.renderOrder = 2000;
      gfx.scene.add(mesh);
      this.chunks.push({ mesh, x: c.x, y: c.y, z: c.z, r: c.r });
    }

    const water = new THREE.BufferGeometry();
    const far = 2600;
    const rings = [-far, 0, WORLD, WORLD + far];
    const pos: number[] = [];
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
      pos.push(rings[i], WATER_Y, rings[j], rings[i], WATER_Y, rings[j + 1], rings[i + 1], WATER_Y, rings[j + 1]);
      pos.push(rings[i], WATER_Y, rings[j], rings[i + 1], WATER_Y, rings[j + 1], rings[i + 1], WATER_Y, rings[j]);
    }
    water.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    const sea = new THREE.Mesh(water, gfx.mat.water);
    sea.frustumCulled = false;
    sea.renderOrder = 2100;
    gfx.scene.add(sea);

    const wires = new THREE.BufferGeometry();
    wires.setAttribute('position', new THREE.BufferAttribute(buildWires(plan), 3));
    const lines = new THREE.LineSegments(wires, gfx.mat.lines);
    lines.frustumCulled = false;
    lines.renderOrder = 2200;
    gfx.scene.add(lines);

    const tiles = new Uint8Array(WORLD * WORLD * 4);
    for (let i = 0; i < WORLD * WORLD; i++) {
      tiles[i * 4] = plan.tiles[i];
      tiles[i * 4 + 1] = plan.marks[i];
      tiles[i * 4 + 3] = 255;
    }
    gfx.u.uTiles.value = dataTexture(tiles, WORLD, WORLD, THREE.RGBAFormat, false);
    gfx.u.uOcc.value = dataTexture(world.occlusion(), WORLD, WORLD, THREE.RGBAFormat, true);
    this.lampTex = dataTexture(world.bakeLamps(), 480, 480, THREE.RGBAFormat, true);
    gfx.u.uLamp.value = this.lampTex;
    gfx.u.uWorld.value = WORLD;
    TILE_COLORS.forEach((hex, i) => {
      for (let k = 0; k < 3; k++) gfx.u.uTileCol.value[i * 3 + k] = Math.pow(((hex >> (16 - k * 8)) & 255) / 255, 2.2);
    });
  }

  lampsChanged(): void {
    this.lampTex.needsUpdate = true;
  }

  cull(): void {
    const c = this.gfx.camera.position;
    for (const k of this.chunks) k.mesh.visible = Math.hypot(k.x - c.x, k.z - c.z) - k.r < 1100 && this.gfx.sphereVisible(k.x, k.y, k.z, k.r);
  }
}
