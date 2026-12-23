/**
 * Every voxel stores one palette column (1-255). Each instance picks a palette row, so one mesh can be
 * drawn in many colour schemes without extra geometry. Columns 1-159 are the same in every row; columns
 * from 160 are slots each row fills in, such as wall colour, car paint or shirt.
 */

/** How a colour behaves under light. Stored in the palette's alpha channel. */
export const GLOW = {
  NONE: 0,
  /** Glass that lights up at random at night while its district has power. */
  WINDOW: 1,
  /** Mains-powered sign. */
  NEON: 2,
  HEAD: 3,
  TAIL: 4,
  SIREN_A: 5,
  SIREN_B: 6,
  /** Glows whatever the time or power. */
  ALWAYS: 7,
  GLASS: 8,
  METAL: 9,
  /** Street lamp head. */
  LAMP: 10,
  /** Long strips of office glass, split into rooms by the shader. */
  CURTAIN: 11,
} as const;

type Entry = readonly [hex: number, glow?: number];

const M = GLOW.METAL;

const COMMON = {
  black: [0x15171a],
  coal: [0x25282c],
  slate: [0x3b4148],
  iron: [0x42484f, M],
  steel: [0x737c85, M],
  silver: [0xaab2b9, M],
  chrome: [0xd3dade, M],
  white: [0xe8e5dc],
  cream: [0xd9cdb0],
  concrete: [0x8f8c85],
  concreteD: [0x6c6a66],
  concreteL: [0xb5b1a7],
  plaster: [0xc4b69a],
  brickR: [0x8d4635],
  brickD: [0x64332a],
  brickO: [0xab6440],
  mortar: [0xa3937f],
  wood: [0x8b633e],
  woodD: [0x5c3f29],
  woodL: [0xb88d5b],
  leaf: [0x4d7a3b],
  leafD: [0x365b30],
  leafL: [0x73984a],
  leafY: [0xa3923f],
  leafA: [0xb27434],
  soil: [0x5b4633],
  sand: [0xcdb78a],
  rubber: [0x1b1b1e],
  rust: [0x8f4c2b],
  rustD: [0x643421],
  copper: [0xb8713d, M],
  verdigris: [0x5b9484],
  red: [0xb8362b],
  redD: [0x7c231d],
  orange: [0xd9772b],
  yellow: [0xe2a82c],
  green: [0x3f8a4d],
  teal: [0x2e7f7c],
  blue: [0x2f5f9e],
  navy: [0x22324f],
  purple: [0x67447f],
  pink: [0xc9688a],
  glass: [0x24323b, GLOW.GLASS],
  glassL: [0x4d6772, GLOW.GLASS],
  window: [0x2a3841, GLOW.WINDOW],
  curtain: [0x2b3d49, GLOW.CURTAIN],
  lamp: [0xffd39a, GLOW.LAMP],
  lampCool: [0xd5ecff, GLOW.LAMP],
  head: [0xfff3d6, GLOW.HEAD],
  tail: [0xc2231c, GLOW.TAIL],
  sirenA: [0xff2a20, GLOW.SIREN_A],
  sirenB: [0x2a6bff, GLOW.SIREN_B],
  neonO: [0xff9a2e, GLOW.NEON],
  neonC: [0x3fe0e8, GLOW.NEON],
  neonP: [0xff5aa8, GLOW.NEON],
  neonG: [0x7dff7a, GLOW.NEON],
  neonR: [0xff4433, GLOW.NEON],
  neonW: [0xfff1dc, GLOW.NEON],
  glowO: [0xffa030, GLOW.ALWAYS],
  glowY: [0xffe07a, GLOW.ALWAYS],
  glowR: [0xff3a22, GLOW.ALWAYS],
  glowC: [0x66f0ff, GLOW.ALWAYS],
  glowW: [0xffffff, GLOW.ALWAYS],
  glowG: [0x66ff88, GLOW.ALWAYS],
  gun: [0x2b2e33, M],
  gunD: [0x1a1c1f, M],
  gunL: [0x50565d, M],
  polymer: [0x26282a],
  polymerL: [0x3c3f42],
  olive: [0x545a3c],
  tan: [0xa48a62],
  brass: [0xc99a3f, M],
  blood: [0x7a1713],
  skinA: [0xc68e6a],
  skinB: [0x8a5a3c],
  smoke: [0x55575a],
  smokeD: [0x2e2f31],
  smokeL: [0x9b9d9f],
  ash: [0x1f1d1c],
  hiviz: [0xf0c020],
  hivizO: [0xf07a26],
  tarp: [0x3f6b86],
  water: [0x2d5c6b],
  stone: [0x77736b],
  stoneD: [0x57534d],
  roofTile: [0x9a4a34],
  roofSlate: [0x4a5058],
  roofGreen: [0x55695a],
  gravel: [0x7d7870],
} as const satisfies Record<string, Entry>;

export type ColorName = keyof typeof COMMON;

/** Column index of every shared colour. */
export const C = {} as Record<ColorName, number>;
const commonEntries: Entry[] = [[0]];
for (const key of Object.keys(COMMON) as ColorName[]) {
  C[key] = commonEntries.length;
  commonEntries.push(COMMON[key]);
}

/** Slots that each palette row fills in. */
export const S = {
  WALL: 160,
  WALL2: 161,
  WALL3: 162,
  TRIM: 163,
  ROOF: 164,
  DOOR: 165,
  AWN1: 166,
  AWN2: 167,
  SIGN: 168,
  SIGN2: 169,
  CORE: 170,
  PAINT: 176,
  PAINT2: 177,
  PAINT3: 178,
  SKIN: 184,
  HAIR: 185,
  SHIRT: 186,
  SHIRT2: 187,
  PANTS: 188,
  SHOES: 189,
  EYES: 190,
  GEAR: 191,
  GEAR2: 192,
} as const;

export const PALETTE_COLS = 256;
export const PALETTE_ROWS = 512;

export type RowSpec = Partial<Record<number, Entry | number>>;

/** Shared palette texture data. Row 0 holds the shared colours with neutral slots. */
export class PaletteBook {
  readonly data = new Uint8Array(PALETTE_COLS * PALETTE_ROWS * 4);
  version = 0;
  private rows = 0;
  private readonly cache = new Map<string, number>();

  constructor() {
    this.row({});
  }

  /** Returns the row for these slot colours, creating it the first time. */
  row(spec: RowSpec): number {
    const key = Object.entries(spec)
      .map(([k, v]) => k + ':' + (typeof v === 'number' ? v : (v ?? []).join('/')))
      .join(',');
    const known = this.cache.get(key);
    if (known !== undefined) return known;
    if (this.rows >= PALETTE_ROWS) throw new Error('Out of palette rows');
    const row = this.rows++;
    for (let i = 1; i < commonEntries.length; i++) this.write(row, i, commonEntries[i]);
    for (let i = 160; i < 200; i++) this.write(row, i, [0x8f8c85]);
    for (const [k, v] of Object.entries(spec)) {
      if (v !== undefined) this.write(row, Number(k), typeof v === 'number' ? [v] : v);
    }
    this.cache.set(key, row);
    this.version++;
    return row;
  }

  get rowCount(): number {
    return this.rows;
  }

  /** Colour of one column in one row, as 0-255 channels plus the glow class. */
  read(row: number, col: number): [number, number, number, number] {
    const o = (row * PALETTE_COLS + col) * 4;
    return [this.data[o], this.data[o + 1], this.data[o + 2], this.data[o + 3]];
  }

  private write(row: number, col: number, e: Entry): void {
    const o = (row * PALETTE_COLS + col) * 4;
    this.data[o] = (e[0] >> 16) & 255;
    this.data[o + 1] = (e[0] >> 8) & 255;
    this.data[o + 2] = e[0] & 255;
    this.data[o + 3] = e[1] ?? 0;
  }
}

export const palettes = new PaletteBook();
