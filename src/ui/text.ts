import { GLYPHS } from '../world/font';

/** Characters the HUD needs that shop signs do not. Seven rows instead of five start one row higher. */
const EXTRA: Record<string, string> = {
  '0': '75557', '1': '26227', '2': '71747', '3': '71717', '4': '55711', '5': '74717', '6': '74757', '7': '71111', '8': '75757', '9': '75717',
  $: '2747172', ':': '02020', '+': '02720', '%': '51245', '?': '61202', ',': '00024', '(': '24442', ')': '21112', '#': '57575', x: '00525',
};

type Run = [x: number, y: number, w: number];
const runs = new Map<string, Run[]>();

function glyph(ch: string): Run[] {
  const known = runs.get(ch);
  if (known) return known;
  const g = EXTRA[ch] ?? GLYPHS[ch] ?? GLYPHS[ch.toUpperCase()];
  const out: Run[] = [];
  const up = g && g.length > 5 ? 1 : 0;
  if (g) for (let y = 0; y < g.length; y++) {
    const bits = Number(g[y]);
    let from = -1;
    for (let x = 0; x <= 3; x++) {
      const on = x < 3 && (bits & (4 >> x)) !== 0;
      if (on && from < 0) from = x;
      if (!on && from >= 0) {
        out.push([from, y - up, x - from]);
        from = -1;
      }
    }
  }
  runs.set(ch, out);
  return out;
}

export function pixelWidth(s: string, size: number): number {
  return Math.max(0, s.length * 4 - 1) * size;
}

/** Writes voxel lettering with its top edge at y. align is 0 for left, 0.5 for centred and 1 for right. */
export function pixels(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string, align = 0, shadow = 0.55): void {
  const px = Math.max(1, Math.round(size));
  const left = Math.round(x - pixelWidth(s, px) * align);
  const top = Math.round(y);
  for (let pass = shadow > 0 ? 0 : 1; pass < 2; pass++) {
    g.fillStyle = pass === 0 ? 'rgba(6,8,12,' + shadow + ')' : color;
    const o = pass === 0 ? Math.max(1, Math.round(px * 0.6)) : 0;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === ' ') continue;
      const ox = left + i * 4 * px + o;
      for (const [rx, ry, w] of glyph(s[i])) g.fillRect(ox + rx * px, top + ry * px + o, w * px, px);
    }
  }
}

export const FONT = '"Segoe UI", "Helvetica Neue", Arial, system-ui, sans-serif';

/** Breaks a line of body text so that no row is wider than max. The context's font must already be set. */
export function wrap(g: CanvasRenderingContext2D, s: string, max: number): string[] {
  const out: string[] = [];
  let row = '';
  for (const word of s.split(' ')) {
    const next = row ? row + ' ' + word : word;
    if (row && g.measureText(next).width > max) {
      out.push(row);
      row = word;
    } else row = next;
  }
  if (row) out.push(row);
  return out;
}

/** Traces a rectangle with its corners cut off, the shape every panel shares. */
export function chamfer(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: number): void {
  g.beginPath();
  g.moveTo(x + c, y);
  g.lineTo(x + w - c, y);
  g.lineTo(x + w, y + c);
  g.lineTo(x + w, y + h - c);
  g.lineTo(x + w - c, y + h);
  g.lineTo(x + c, y + h);
  g.lineTo(x, y + h - c);
  g.lineTo(x, y + c);
  g.closePath();
}
