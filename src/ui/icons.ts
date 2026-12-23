import { gunModel, type WeaponId } from '../game/guns';
import { wheelModel, type CarSpec } from '../game/cars';
import type { VoxelModel } from '../voxel/model';
import { palettes } from '../voxel/palette';

/** Paints a model as seen from its side, front to the right, one pixel per voxel. */
function paint(img: ImageData, m: VoxelModel, row: number, oz: number, oy: number): void {
  for (let y = 0; y < m.sy; y++) for (let z = 0; z < m.sz; z++) {
    let c = 0;
    let depth = 0;
    for (let x = 0; x < m.sx; x++) {
      c = m.get(x, y, z);
      if (c) {
        depth = x / m.sx;
        break;
      }
    }
    if (!c) continue;
    const px = z + oz;
    const py = img.height - 1 - (y + oy);
    if (px < 0 || py < 0 || px >= img.width || py >= img.height) continue;
    const [r, g, b] = palettes.read(row, c);
    // Lit from above: edges with nothing over them catch the light, deeper voxels fall away.
    let top = true;
    for (let x = 0; x < m.sx && top; x++) if (m.get(x, y + 1, z)) top = false;
    const k = (top ? 1.28 : 1) * (1 - depth * 0.45);
    const o = (px + py * img.width) * 4;
    img.data[o] = Math.min(255, r * k + 14);
    img.data[o + 1] = Math.min(255, g * k + 14);
    img.data[o + 2] = Math.min(255, b * k + 14);
    img.data[o + 3] = 255;
  }
}

function finish(img: ImageData): HTMLCanvasElement {
  // Trim to what was drawn so icons can be centred.
  let x0 = img.width;
  let y0 = img.height;
  let x1 = 0;
  let y1 = 0;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (img.data[(x + y * img.width) * 4 + 3]) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x + 1);
    y1 = Math.max(y1, y + 1);
  }
  const c = document.createElement('canvas');
  c.width = Math.max(1, x1 - x0);
  c.height = Math.max(1, y1 - y0);
  c.getContext('2d')?.putImageData(img, -x0, -y0);
  return c;
}

const guns = new Map<WeaponId, HTMLCanvasElement>();

export function gunIcon(id: WeaponId): HTMLCanvasElement {
  let c = guns.get(id);
  if (!c) {
    const m = gunModel(id);
    const img = new ImageData(m.body.sz + 4, m.body.sy + 4);
    if (m.mag) paint(img, m.mag, 0, 2, 2);
    paint(img, m.body, 0, 2, 2);
    if (m.slide) paint(img, m.slide, 0, 2, 2);
    guns.set(id, (c = finish(img)));
  }
  return c;
}

const cars = new Map<string, HTMLCanvasElement>();

export function carIcon(spec: CarSpec, row: number): HTMLCanvasElement {
  const key = spec.id + row;
  let c = cars.get(key);
  if (!c) {
    const img = new ImageData(spec.model.sz + 4, spec.model.sy + 6);
    paint(img, spec.model, row, 2, 4);
    const w = wheelModel();
    for (const z of [spec.wf, spec.wr]) paint(img, w, 0, Math.round(z - 3) + 2, 1);
    cars.set(key, (c = finish(img)));
  }
  return c;
}

/** Draws a canvas centred in a box, scaled up in whole voxels' worth of pixels where it fits. */
export function fit(g: CanvasRenderingContext2D, c: HTMLCanvasElement, x: number, y: number, w: number, h: number, alpha = 1): void {
  const s = Math.min(w / c.width, h / c.height);
  const old = g.globalAlpha;
  g.globalAlpha = old * alpha;
  g.imageSmoothingEnabled = s < 1;
  g.drawImage(c, Math.round(x + (w - c.width * s) / 2), Math.round(y + (h - c.height * s) / 2), Math.round(c.width * s), Math.round(c.height * s));
  g.imageSmoothingEnabled = true;
  g.globalAlpha = old;
}
