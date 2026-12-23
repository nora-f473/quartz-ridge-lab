import { dist2 } from '../core/math';
import type { Pt } from '../game/nav';
import type { Sim } from '../game/sim';
import { TILE, WORLD } from '../world/plan';
import type { World } from '../world/world';

/** Map inks, by tile: a night-blue survey sheet with pale streets. */
const INK: Record<number, [number, number, number]> = {
  [TILE.WATER]: [13, 27, 39],
  [TILE.ROAD]: [126, 116, 98],
  [TILE.WALK]: [58, 60, 66],
  [TILE.LOT]: [44, 47, 54],
  [TILE.GRASS]: [40, 60, 50],
  [TILE.DIRT]: [58, 52, 48],
  [TILE.SAND]: [92, 84, 66],
  [TILE.PLAZA]: [70, 69, 72],
  [TILE.DOCK]: [62, 60, 60],
  [TILE.GRAVEL]: [56, 57, 60],
  [TILE.COBBLE]: [104, 92, 78],
  [TILE.METAL]: [66, 74, 82],
};

/** The city drawn once at a pixel per metre, plus the route to wherever the player is headed. */
export class CityMap {
  readonly sheet: HTMLCanvasElement;
  /** Set by clicking the full map. */
  pin: Pt | null = null;
  route: Pt[] = [];
  private age = 9;
  private tx = 0;
  private tz = 0;

  constructor(world: World) {
    this.sheet = document.createElement('canvas');
    this.sheet.width = this.sheet.height = WORLD;
    const g = this.sheet.getContext('2d') as CanvasRenderingContext2D;
    const img = g.createImageData(WORLD, WORLD);
    const { tiles } = world.plan;
    for (let i = 0; i < tiles.length; i++) {
      const c = INK[tiles[i]] ?? INK[TILE.LOT];
      const x = i % WORLD;
      let k = 1;
      // A light coastline makes the shape of the city easy to pick out.
      if (tiles[i] === TILE.WATER && ((x > 0 && tiles[i - 1] !== TILE.WATER) || (x < WORLD - 1 && tiles[i + 1] !== TILE.WATER) || (tiles[i - WORLD] ?? 0) !== TILE.WATER || (tiles[i + WORLD] ?? 0) !== TILE.WATER)) k = 3.4;
      img.data[i * 4] = c[0] * k;
      img.data[i * 4 + 1] = c[1] * k;
      img.data[i * 4 + 2] = c[2] * k;
      img.data[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    for (const s of world.statics) {
      if (!s.def.building) continue;
      const w = s.x1 - s.x0;
      const h = s.z1 - s.z0;
      const tall = Math.min(1, (s.y1 - s.y0) / 60);
      g.fillStyle = 'rgb(' + Math.round(74 + tall * 46) + ',' + Math.round(76 + tall * 44) + ',' + Math.round(86 + tall * 44) + ')';
      g.fillRect(s.x0 + 0.5, s.z0 + 0.5, w - 1, h - 1);
    }
  }

  /** Refreshes the suggested route a couple of times a second. */
  update(dt: number, sim: Sim, x: number | null, z: number): void {
    this.age += dt;
    if (x === null) {
      this.route = [];
      this.age = 9;
      return;
    }
    const { a } = sim.player;
    const moved = Math.hypot(x - this.tx, z - this.tz) > 6;
    if (this.age < (moved ? 0.2 : 0.7)) return;
    this.age = 0;
    this.tx = x;
    this.tz = z;
    this.route = dist2(a.x, a.z, x, z) > 34 ? sim.nav.drive(a.x, a.z, x, z) : [];
    if (this.route.length) this.route.unshift({ x: a.x, z: a.z });
  }

  /** Metres left along the route, or as the crow flies when there is none. */
  distance(sim: Sim, x: number, z: number): number {
    const { a } = sim.player;
    if (this.route.length < 2) return dist2(a.x, a.z, x, z);
    let d = 0;
    for (let i = 1; i < this.route.length; i++) d += dist2(this.route[i - 1].x, this.route[i - 1].z, this.route[i].x, this.route[i].z);
    return d;
  }

  trace(g: CanvasRenderingContext2D): void {
    g.beginPath();
    this.route.forEach((p, i) => (i ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z)));
  }
}
