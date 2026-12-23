import type { VoxelModel } from '../voxel/model';

/** 3x5 voxel lettering for signs. Each glyph is five rows of three bits, top row first. */
export const GLYPHS: Record<string, string> = {
  A: '25755', B: '65656', C: '34443', D: '65556', E: '74647', F: '74644', G: '34553', H: '55755', I: '72227',
  J: '11152', K: '55655', L: '44447', M: '57755', N: '65555', O: '25552', P: '65644', Q: '25573', R: '65655',
  S: '34216', T: '72222', U: '55557', V: '55552', W: '55775', X: '55255', Y: '55222', Z: '71247',
  '0': '75557', '1': '26227', '2': '61247', '3': '61216', '4': '55711', '5': '74616', '6': '34652', '7': '71222',
  '8': '25252', '9': '25316', '&': '25253', "'": '22000', '.': '00002', '-': '00700', '!': '22202', '/': '11244',
};

export function textWidth(s: string): number {
  return s.length * 4 - 1;
}

/**
 * Writes text on a plane facing +z (readable from the front), with the left edge at x and the bottom at y.
 * On the opposite side pass mirrored = true.
 */
export function drawText(m: VoxelModel, s: string, x: number, y: number, z: number, c: number, mirrored = false): void {
  const w = textWidth(s);
  for (let i = 0; i < s.length; i++) {
    const g = GLYPHS[s[i]];
    if (!g) continue;
    for (let r = 0; r < 5; r++) {
      const bits = Number(g[r]);
      for (let k = 0; k < 3; k++) {
        if (!(bits & (4 >> k))) continue;
        const u = i * 4 + k;
        m.set(mirrored ? x + w - 1 - u : x + u, y + 4 - r, z, c);
      }
    }
  }
}
