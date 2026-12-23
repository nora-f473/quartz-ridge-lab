import { Rng } from '../core/math';
import { VoxelModel } from '../voxel/model';
import { C, GLOW, S, palettes, type RowSpec } from '../voxel/palette';

/** Extra palette slots used only by people. */
const LIP = 193;
const HAND = 194;

/** Metres per body voxel. */
export const BODY = 0.054;

export interface PartDef {
  model: VoxelModel;
  px: number;
  py: number;
  pz: number;
}

export type HeadId = 'short' | 'bob' | 'long' | 'bun' | 'bald' | 'beanie' | 'cap' | 'police' | 'helmet' | 'curly' | 'slick' | 'hat';
export type TorsoId = 'tee' | 'jacket' | 'line' | 'suit' | 'vest' | 'coverall' | 'hoodie' | 'coat' | 'plate';

export interface Look {
  head: HeadId;
  torso: TorsoId;
  bare: boolean;
  shorts: boolean;
  row: number;
  seed: number;
}

function head(id: HeadId): PartDef {
  const m = new VoxelModel(10, 13, 11);
  // Skull is 6 wide, 7 tall, 6 deep, centred on x = 5, z = 5.
  m.box(4, 0, 4, 2, 1, 3, S.SKIN).box(2, 1, 2, 6, 7, 6, S.SKIN).box(1, 4, 4, 1, 2, 2, S.SKIN).box(8, 4, 4, 1, 2, 2, S.SKIN);
  m.box(3, 4, 7, 1, 1, 1, S.EYES).box(6, 4, 7, 1, 1, 1, S.EYES).box(4, 2, 7, 2, 1, 1, LIP);
  m.box(3, 5, 7, 1, 1, 1, S.HAIR).box(6, 5, 7, 1, 1, 1, S.HAIR);
  const cap = (y: number, c: number): VoxelModel => m.box(1, y, 1, 8, 1, 8, c).box(2, y + 1, 2, 6, 1, 6, c);
  switch (id) {
    case 'short':
      m.box(2, 8, 2, 6, 1, 6, S.HAIR).box(2, 7, 7, 6, 1, 1, S.HAIR).box(2, 3, 1, 6, 5, 1, S.HAIR).box(1, 6, 2, 1, 2, 5, S.HAIR).box(8, 6, 2, 1, 2, 5, S.HAIR);
      break;
    case 'slick':
      m.box(2, 8, 1, 6, 1, 7, S.HAIR).box(3, 9, 2, 4, 1, 5, S.HAIR).box(2, 3, 1, 6, 5, 1, S.HAIR).box(1, 5, 2, 1, 3, 4, S.HAIR).box(8, 5, 2, 1, 3, 4, S.HAIR);
      break;
    case 'bob':
      // Mara: dark bob with one copper streak from the temple.
      m.box(1, 8, 1, 8, 1, 7, S.HAIR).box(2, 9, 2, 6, 1, 5, S.HAIR).box(1, 1, 1, 8, 7, 1, S.HAIR).box(1, 2, 2, 1, 6, 4, S.HAIR).box(8, 2, 2, 1, 6, 4, S.HAIR).box(1, 6, 6, 1, 2, 2, S.HAIR).box(8, 6, 6, 1, 2, 2, S.HAIR).box(2, 7, 8, 4, 1, 1, S.HAIR);
      m.box(6, 7, 8, 2, 1, 1, S.GEAR2).box(7, 8, 3, 1, 2, 5, S.GEAR2).box(8, 3, 5, 1, 5, 1, S.GEAR2);
      break;
    case 'long':
      m.box(1, 8, 1, 8, 1, 7, S.HAIR).box(1, 0, 0, 8, 8, 2, S.HAIR).box(1, 1, 2, 1, 7, 4, S.HAIR).box(8, 1, 2, 1, 7, 4, S.HAIR).box(2, 7, 8, 3, 1, 1, S.HAIR);
      break;
    case 'bun':
      m.box(2, 8, 1, 6, 1, 7, S.HAIR).box(1, 5, 2, 1, 3, 5, S.HAIR).box(8, 5, 2, 1, 3, 5, S.HAIR).box(2, 3, 1, 6, 5, 1, S.HAIR).box(3, 8, 0, 4, 3, 3, S.HAIR).box(4, 11, 1, 2, 1, 1, S.HAIR);
      break;
    case 'curly':
      m.ellipsoid(5, 7.6, 4.6, 4.9, 4.4, 4.7, S.HAIR).box(2, 1, 6, 6, 6, 2, S.SKIN).box(3, 4, 7, 1, 1, 1, S.EYES).box(6, 4, 7, 1, 1, 1, S.EYES).box(4, 2, 7, 2, 1, 1, LIP);
      m.box(0, 3, 4, 1, 3, 3, S.GEAR2).box(9, 3, 4, 1, 3, 3, S.GEAR2).box(0, 6, 4, 1, 5, 1, S.GEAR2).box(9, 6, 4, 1, 5, 1, S.GEAR2).box(1, 11, 4, 8, 1, 1, S.GEAR2);
      break;
    case 'beanie':
      cap(7, S.GEAR).box(1, 6, 1, 8, 1, 8, S.GEAR2).box(2, 1, 7, 6, 2, 2, S.HAIR).box(1, 1, 3, 1, 4, 4, S.HAIR).box(8, 1, 3, 1, 4, 4, S.HAIR).box(4, 2, 8, 2, 1, 1, LIP).box(3, 9, 3, 4, 1, 4, S.GEAR);
      break;
    case 'cap':
      cap(7, S.GEAR).box(2, 7, 9, 6, 1, 2, S.GEAR2).box(2, 3, 1, 6, 4, 1, S.HAIR);
      break;
    case 'police':
      m.box(1, 7, 1, 8, 1, 8, C.black).box(0, 8, 0, 10, 2, 10, S.GEAR).box(2, 7, 9, 6, 1, 1, C.black).box(4, 8, 10, 2, 1, 1, C.brass).box(2, 4, 1, 6, 3, 1, S.HAIR);
      break;
    case 'helmet':
      m.box(1, 3, 1, 8, 6, 7, S.GEAR).box(2, 9, 2, 6, 1, 6, S.GEAR).box(2, 4, 8, 6, 2, 1, S.GEAR2).box(2, 1, 7, 6, 2, 1, C.black).box(2, 6, 8, 6, 2, 1, S.GEAR).box(3, 2, 7, 4, 2, 2, C.black);
      break;
    case 'hat':
      m.box(0, 7, 0, 10, 1, 10, S.GEAR).box(2, 8, 2, 6, 3, 6, S.GEAR).box(2, 8, 2, 6, 1, 6, S.GEAR2).box(2, 3, 1, 6, 4, 1, S.HAIR).box(3, 3, 7, 4, 1, 1, S.HAIR);
      break;
    case 'bald':
      m.box(2, 1, 7, 6, 2, 1, S.HAIR).box(4, 2, 7, 2, 1, 1, LIP).box(3, 8, 3, 4, 1, 4, S.SKIN);
      break;
  }
  return { model: m, px: 5, py: 1, pz: 5 };
}

function torso(id: TorsoId): PartDef {
  const m = new VoxelModel(12, 17, 9);
  // Hips at y = 4, shoulders at y = 15. Body is 8 wide and 5 deep around x = 6, z = 4.5.
  m.box(2, 4, 2, 8, 3, 5, S.PANTS).box(2, 6, 2, 8, 1, 5, C.black).box(5, 6, 7, 2, 1, 1, C.brass);
  m.box(2, 7, 2, 8, 9, 5, S.SHIRT).box(5, 15, 3, 2, 1, 3, S.SKIN);
  switch (id) {
    case 'tee':
      m.box(3, 11, 6, 6, 2, 1, S.SHIRT2);
      break;
    case 'jacket':
      m.box(5, 7, 6, 2, 9, 1, S.SHIRT2).box(2, 7, 2, 8, 1, 5, S.GEAR).box(3, 15, 6, 2, 1, 1, S.GEAR).box(7, 15, 6, 2, 1, 1, S.GEAR).box(2, 15, 2, 8, 1, 1, S.GEAR);
      break;
    case 'line':
      // Lineworker's jacket: two reflective bands and a tool loop.
      m.box(2, 9, 2, 8, 1, 5, S.GEAR).box(2, 12, 2, 8, 1, 5, S.GEAR).box(5, 7, 6, 2, 9, 1, S.SHIRT2).box(2, 15, 2, 8, 1, 1, S.GEAR2).box(3, 15, 6, 2, 1, 1, S.GEAR2).box(7, 15, 6, 2, 1, 1, S.GEAR2);
      m.box(1, 5, 3, 1, 3, 2, C.woodD).box(10, 4, 4, 1, 3, 1, C.copper).box(7, 13, 7, 2, 1, 1, C.white);
      break;
    case 'suit':
      m.box(4, 11, 6, 4, 5, 1, C.white).box(5, 9, 6, 2, 2, 1, C.white).box(5, 9, 7, 1, 6, 1, S.GEAR).box(3, 13, 7, 1, 2, 1, S.SHIRT).box(8, 13, 7, 1, 2, 1, S.SHIRT).box(8, 12, 7, 1, 1, 1, S.GEAR);
      break;
    case 'vest':
      m.box(2, 9, 1, 8, 6, 7, S.GEAR).box(3, 9, 8, 2, 2, 1, S.GEAR2).box(7, 9, 8, 2, 2, 1, S.GEAR2).box(7, 13, 8, 2, 1, 1, C.white).box(1, 6, 3, 1, 2, 3, C.black).box(10, 6, 3, 1, 2, 3, C.black);
      break;
    case 'plate':
      m.box(1, 8, 1, 10, 8, 7, S.GEAR).box(2, 9, 8, 8, 5, 1, S.GEAR2).box(5, 10, 8, 2, 3, 1, C.glowC).box(3, 9, 0, 6, 6, 1, S.GEAR2).box(4, 10, 0, 1, 4, 1, C.glowC).box(7, 10, 0, 1, 4, 1, C.glowC);
      break;
    case 'coverall':
      m.box(2, 4, 2, 8, 3, 5, S.SHIRT).box(5, 5, 6, 2, 10, 1, S.SHIRT2).box(3, 12, 7, 2, 1, 1, C.white).box(2, 6, 2, 8, 1, 5, S.GEAR);
      break;
    case 'hoodie':
      m.box(3, 13, 1, 6, 3, 2, S.SHIRT).box(3, 8, 7, 6, 2, 1, S.SHIRT2).box(4, 12, 7, 1, 3, 1, C.white).box(7, 12, 7, 1, 3, 1, C.white);
      break;
    case 'coat':
      m.box(2, 0, 1, 8, 7, 1, S.SHIRT).box(2, 1, 6, 3, 6, 1, S.SHIRT).box(7, 1, 6, 3, 6, 1, S.SHIRT).box(1, 1, 2, 1, 7, 4, S.SHIRT).box(10, 1, 2, 1, 7, 4, S.SHIRT).box(5, 8, 6, 2, 8, 1, S.SHIRT2);
      m.box(3, 14, 6, 6, 2, 2, S.GEAR).box(3, 9, 7, 2, 4, 1, S.GEAR).box(3, 14, 1, 6, 2, 1, S.GEAR);
      break;
  }
  return { model: m, px: 6, py: 4, pz: 4.5 };
}

function upperArm(plate: boolean): PartDef {
  const m = new VoxelModel(5, 8, 5);
  m.box(1, 0, 1, 3, 7, 3, S.SHIRT);
  if (plate) m.box(0, 4, 0, 5, 4, 5, S.GEAR);
  return { model: m, px: 2.5, py: 6, pz: 2.5 };
}

function foreArm(bare: boolean): PartDef {
  const m = new VoxelModel(3, 7, 3);
  m.box(0, 2, 0, 3, 5, 3, bare ? S.SKIN : S.SHIRT).box(0, 0, 0, 3, 2, 3, HAND);
  if (!bare) m.box(0, 2, 0, 3, 1, 3, S.SHIRT2);
  return { model: m, px: 1.5, py: 6.4, pz: 1.5 };
}

function thigh(): PartDef {
  const m = new VoxelModel(4, 7, 4);
  m.box(0, 0, 0, 4, 7, 4, S.PANTS);
  return { model: m, px: 2, py: 6.4, pz: 2 };
}

function shin(shorts: boolean): PartDef {
  const m = new VoxelModel(4, 8, 6);
  m.box(0, 2, 0, 4, 6, 4, shorts ? S.SKIN : S.PANTS).box(0, 0, 0, 4, 2, 6, S.SHOES).box(0, 2, 0, 4, 1, 5, S.SHOES);
  return { model: m, px: 2, py: 7.4, pz: 2.4 };
}

export function buildParts(): Map<string, PartDef> {
  const out = new Map<string, PartDef>();
  for (const id of ['short', 'bob', 'long', 'bun', 'bald', 'beanie', 'cap', 'police', 'helmet', 'curly', 'slick', 'hat'] as HeadId[]) out.set('h:' + id, head(id));
  for (const id of ['tee', 'jacket', 'line', 'suit', 'vest', 'coverall', 'hoodie', 'coat', 'plate'] as TorsoId[]) out.set('t:' + id, torso(id));
  out.set('arm', upperArm(false));
  out.set('armP', upperArm(true));
  out.set('fore', foreArm(false));
  out.set('foreB', foreArm(true));
  out.set('thigh', thigh());
  out.set('shin', shin(false));
  out.set('shinB', shin(true));
  return out;
}

const SKINS = [0xe0b08a, 0xc68e6a, 0xa8734f, 0x8a5a3c, 0x6a432c, 0xd9a27c];
const HAIRS = [0x1f1a18, 0x3a2a20, 0x5c3f29, 0x8a5a32, 0xb08a52, 0x7a7672, 0x2a2430];

function person(p: { skin: number; hair: number; shirt: number; shirt2: number; pants: number; shoes: number; gear?: number | [number, number]; gear2?: number | [number, number]; hand?: number }): number {
  const lip = (((p.skin >> 16) & 255) * 0.78) << 16 | (((p.skin >> 8) & 255) * 0.62) << 8 | ((p.skin & 255) * 0.62);
  const spec: RowSpec = {
    [S.SKIN]: p.skin, [S.HAIR]: p.hair, [S.SHIRT]: p.shirt, [S.SHIRT2]: p.shirt2, [S.PANTS]: p.pants, [S.SHOES]: p.shoes,
    [S.EYES]: 0x1a1614, [S.GEAR]: p.gear ?? 0x2a2c30, [S.GEAR2]: p.gear2 ?? 0x45484d, [LIP]: lip, [HAND]: p.hand ?? p.skin,
  };
  return palettes.row(spec);
}

const look = (h: HeadId, t: TorsoId, row: number, bare = false, shorts = false): Look => ({ head: h, torso: t, bare, shorts, row, seed: 0.37 });

/** The named cast. */
export const CAST = {
  mara: look('bob', 'line', person({ skin: 0xb98560, hair: 0x1c191b, shirt: 0x4a5340, shirt2: 0xc9bda2, pants: 0x2b3442, shoes: 0x4b3324, gear: 0xf0a030, gear2: 0xb8713d })),
  teo: look('beanie', 'coverall', person({ skin: 0x9a6846, hair: 0x231a16, shirt: 0x2e6f70, shirt2: 0x24585a, pants: 0x2e6f70, shoes: 0x2a2523, gear: 0xc9772b, gear2: 0x9c5a20 }), true),
  crane: look('bun', 'coat', person({ skin: 0xd8b294, hair: 0xb9b6b2, shirt: 0x2b2d36, shirt2: 0x8b2a26, pants: 0x23242b, shoes: 0x1b1a1c, gear: 0x9c2f2a, gear2: 0x6d211e, hand: 0x35231f })),
  june: look('curly', 'jacket', person({ skin: 0x7a4c32, hair: 0x231712, shirt: 0xc99a2e, shirt2: 0x2e3b44, pants: 0x3a4a63, shoes: 0xd9d2c4, gear: 0xa87c20, gear2: 0xd8492f })),
  halden: look('slick', 'suit', person({ skin: 0xe2bfa2, hair: 0xc9c9c6, shirt: 0x23272e, shirt2: 0x1a1d22, pants: 0x20242a, shoes: 0x141416, gear: 0xb8713d })),
  sallow: look('hat', 'coat', person({ skin: 0xcfa488, hair: 0x6a5a4c, shirt: 0x8a7350, shirt2: 0x4a4238, pants: 0x3b352d, shoes: 0x2a211b, gear: 0x6d5a3e, gear2: 0x33291d })),
  roke: look('bald', 'plate', person({ skin: 0xb98a6c, hair: 0x5a5048, shirt: 0x2a2e33, shirt2: 0x1c1f22, pants: 0x25292d, shoes: 0x121315, gear: 0x3a4046, gear2: 0x23272b, hand: 0x1a1c1f })),
  vance: look('slick', 'suit', person({ skin: 0xd9a884, hair: 0x2c1e18, shirt: 0x5b3a7a, shirt2: 0x432a5c, pants: 0x4b3068, shoes: 0x1b1518, gear: 0xe2a82c })),
  abel: look('short', 'coverall', person({ skin: 0x6a432c, hair: 0x4a4542, shirt: 0x5a6a78, shirt2: 0x43515d, pants: 0x5a6a78, shoes: 0x2a2523, gear: 0x2f3a43 })),
} satisfies Record<string, Look>;

export type CastId = keyof typeof CAST;

function many<T>(n: number, fn: (r: Rng) => T): T[] {
  const r = new Rng(4242 + n * 17);
  return Array.from({ length: n }, () => fn(r));
}

/** Looks for each group of unnamed people. */
export const CROWDS = {
  civil: many(26, (r): Look => {
    const h = r.pick<HeadId>(['short', 'short', 'long', 'bun', 'cap', 'curly', 'slick', 'beanie', 'bald', 'hat']);
    const t = r.pick<TorsoId>(['tee', 'tee', 'jacket', 'hoodie', 'suit', 'coat', 'jacket']);
    const c = r.pick([0xb8483a, 0x3f7f86, 0xd9a441, 0x5a6b8c, 0x7f9a5a, 0xe0d6c2, 0x6a4a6e, 0x2f3b46, 0xc97a4a, 0x8fb0b8]);
    return {
      head: h, torso: t, bare: t === 'tee', shorts: t === 'tee' && r.chance(0.4), seed: r.next(),
      row: person({ skin: r.pick(SKINS), hair: r.pick(HAIRS), shirt: c, shirt2: r.pick([0xe8e0d0, 0x2a2c30, 0xc9bda2, 0x5a4a3c]), pants: r.pick([0x2b3442, 0x3b3530, 0x5a5348, 0x23262b, 0x6d6353]), shoes: r.pick([0x2a2523, 0xd9d2c4, 0x5a3a26]), gear: r.pick([0x8b2a26, 0x2e6f70, 0x4a4f58, 0xc9772b]), gear2: r.pick([0x33291d, 0xd8d0c0, 0x2a2c30]) }),
    };
  }),
  /** Tollmen: the crew squeezing Tallow Row. Ochre and black. */
  tollmen: many(6, (r): Look => ({
    head: r.pick<HeadId>(['bald', 'beanie', 'cap', 'short']), torso: r.pick<TorsoId>(['jacket', 'hoodie', 'jacket']), bare: false, shorts: false, seed: r.next(),
    row: person({ skin: r.pick(SKINS), hair: r.pick(HAIRS), shirt: r.pick([0x2b2a2a, 0x3a3028]), shirt2: 0xc98a1e, pants: 0x2a2c30, shoes: 0x1b1a1c, gear: 0xc98a1e, gear2: 0x1f1d1b }),
  })),
  /** Crane's dockers. Teal and red scarves. */
  dockers: many(6, (r): Look => ({
    head: r.pick<HeadId>(['beanie', 'short', 'cap', 'bald']), torso: r.pick<TorsoId>(['coverall', 'jacket', 'vest']), bare: r.chance(0.4), shorts: false, seed: r.next(),
    row: person({ skin: r.pick(SKINS), hair: r.pick(HAIRS), shirt: r.pick([0x3a5a60, 0x4a5a5c]), shirt2: 0x9c2f2a, pants: 0x33373c, shoes: 0x3a2a20, gear: 0x9c2f2a, gear2: 0x23272b }),
  })),
  guards: many(5, (r): Look => ({
    head: r.pick<HeadId>(['cap', 'helmet', 'helmet']), torso: 'vest', bare: false, shorts: false, seed: r.next(),
    row: person({ skin: r.pick(SKINS), hair: 0x231a16, shirt: 0x3a4046, shirt2: 0x2a2e33, pants: 0x2c3036, shoes: 0x151618, gear: 0x24282d, gear2: 0xb8713d, hand: 0x1a1c1f }),
  })),
  police: many(5, (r): Look => ({
    head: 'police', torso: 'vest', bare: false, shorts: false, seed: r.next(),
    row: person({ skin: r.pick(SKINS), hair: r.pick(HAIRS), shirt: 0x2f4a6e, shirt2: 0x23384f, pants: 0x1f2a3a, shoes: 0x141518, gear: 0x1c2735, gear2: 0x33475f }),
  })),
  tactical: many(3, (r): Look => ({
    head: 'helmet', torso: 'vest', bare: false, shorts: false, seed: r.next(),
    row: person({ skin: r.pick(SKINS), hair: 0x1f1a18, shirt: 0x2a3340, shirt2: 0x1c232d, pants: 0x232a35, shoes: 0x101114, gear: 0x171c24, gear2: [0x3f9cff, GLOW.GLASS], hand: 0x15171a }),
  })),
};

export type CrowdId = keyof typeof CROWDS;
