import { VoxelModel } from '../voxel/model';
import { C } from '../voxel/palette';

export type WeaponId = 'wrench' | 'kestrel' | 'magistrate' | 'hornet' | 'dockhand' | 'warden' | 'longlight' | 'breaker' | 'arclance';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  blurb: string;
  /** Number key that selects it. */
  slot: number;
  hold: 'melee' | 'pistol' | 'long';
  damage: number;
  /** Damage multiplier for head hits. */
  head: number;
  rpm: number;
  auto: boolean;
  pellets: number;
  /** Cone half-angle in degrees from the hip and when aiming. */
  hip: number;
  ads: number;
  /** Extra spread per shot, its limit, and how fast it settles (degrees). */
  bloom: number;
  bloomMax: number;
  settle: number;
  /** Camera climb per shot in degrees, and the sideways pattern it follows. */
  climb: number;
  sway: number[];
  /** Full damage up to near metres, falling to the floor share at far metres. */
  near: number;
  far: number;
  floor: number;
  mag: number;
  max: number;
  reload: number;
  /** Loads one round at a time and can be interrupted by firing. */
  single?: boolean;
  fov: number;
  /** Movement speed multiplier while held. */
  move: number;
  price: number;
  ammoPrice: number;
  ammo: number;
  /** Push applied to whoever is hit. */
  force: number;
  blast?: number;
  arc?: boolean;
  scope?: boolean;
  /** How far a miss pattern matters to the crosshair. */
  tracer: [number, number, number];
}

const SHOT: [number, number, number] = [1, 0.78, 0.42];

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  wrench: {
    id: 'wrench', name: "Lineman's Wrench", blurb: 'Two kilos of drop-forged opinion.', slot: 1, hold: 'melee',
    damage: 48, head: 1.4, rpm: 130, auto: true, pellets: 1, hip: 0, ads: 0, bloom: 0, bloomMax: 0, settle: 1, climb: 0, sway: [0],
    near: 2.1, far: 2.1, floor: 1, mag: 1, max: 0, reload: 0, fov: 60, move: 1, price: 0, ammoPrice: 0, ammo: 0, force: 5, tracer: SHOT,
  },
  kestrel: {
    id: 'kestrel', name: 'Kestrel 9', blurb: 'Light, quick, honest. Accurate if you let it settle.', slot: 2, hold: 'pistol',
    damage: 27, head: 2.6, rpm: 430, auto: false, pellets: 1, hip: 1.5, ads: 0.35, bloom: 0.75, bloomMax: 4, settle: 9, climb: 1.15, sway: [0.2, -0.25, 0.3, -0.15],
    near: 22, far: 60, floor: 0.5, mag: 15, max: 180, reload: 1.25, fov: 50, move: 1, price: 350, ammoPrice: 40, ammo: 45, force: 2.2, tracer: SHOT,
  },
  magistrate: {
    id: 'magistrate', name: 'Magistrate .44', blurb: 'Six verdicts. No appeals.', slot: 3, hold: 'pistol',
    damage: 82, head: 2.5, rpm: 165, auto: false, pellets: 1, hip: 1.9, ads: 0.2, bloom: 2.6, bloomMax: 6, settle: 7, climb: 4.2, sway: [0.5, -0.6, 0.3],
    near: 32, far: 85, floor: 0.6, mag: 6, max: 60, reload: 2.1, fov: 47, move: 0.98, price: 1200, ammoPrice: 70, ammo: 18, force: 6.5, tracer: SHOT,
  },
  hornet: {
    id: 'hornet', name: 'Hornet SMG', blurb: 'Nine hundred a minute. Bring friends, or make fewer enemies.', slot: 4, hold: 'long',
    damage: 18, head: 2, rpm: 900, auto: true, pellets: 1, hip: 2.3, ads: 0.95, bloom: 0.34, bloomMax: 4.2, settle: 11, climb: 0.62, sway: [0.15, 0.25, -0.1, -0.3, 0.2, 0.3, -0.25],
    near: 16, far: 48, floor: 0.4, mag: 32, max: 320, reload: 1.7, fov: 52, move: 0.96, price: 1500, ammoPrice: 60, ammo: 96, force: 1.7, tracer: SHOT,
  },
  dockhand: {
    id: 'dockhand', name: 'Dockhand 12', blurb: 'Clears a gangway in one pull.', slot: 5, hold: 'long',
    damage: 15, head: 1.6, rpm: 78, auto: false, pellets: 9, hip: 4.1, ads: 3, bloom: 1.5, bloomMax: 3, settle: 5, climb: 4.6, sway: [0.6, -0.5],
    near: 10, far: 32, floor: 0.22, mag: 7, max: 70, reload: 0.5, single: true, fov: 54, move: 0.93, price: 1800, ammoPrice: 60, ammo: 21, force: 3.4, tracer: SHOT,
  },
  warden: {
    id: 'warden', name: 'Warden AR', blurb: 'Halden security issue. Climbs right, then left. Learn it.', slot: 6, hold: 'long',
    damage: 31, head: 2.3, rpm: 660, auto: true, pellets: 1, hip: 2.2, ads: 0.32, bloom: 0.36, bloomMax: 3.4, settle: 9, climb: 0.86, sway: [0.05, 0.1, 0.28, 0.34, 0.3, 0.1, -0.2, -0.36, -0.38, -0.3, -0.05, 0.2],
    near: 42, far: 120, floor: 0.6, mag: 30, max: 300, reload: 2.05, fov: 44, move: 0.92, price: 3200, ammoPrice: 90, ammo: 90, force: 2.8, tracer: SHOT,
  },
  longlight: {
    id: 'longlight', name: 'Longlight', blurb: 'For when you would rather not discuss it up close.', slot: 7, hold: 'long',
    damage: 135, head: 2.4, rpm: 46, auto: false, pellets: 1, hip: 5.2, ads: 0.02, bloom: 3, bloomMax: 6, settle: 4, climb: 5.2, sway: [0.6, -0.4],
    near: 160, far: 320, floor: 0.8, mag: 5, max: 50, reload: 2.7, fov: 15, move: 0.86, price: 4800, ammoPrice: 110, ammo: 15, force: 8, scope: true, tracer: [1, 0.92, 0.75],
  },
  breaker: {
    id: 'breaker', name: 'Breaker 40', blurb: 'Opens walls. Knocking is optional.', slot: 8, hold: 'long',
    damage: 170, head: 1, rpm: 92, auto: false, pellets: 1, hip: 1.4, ads: 0.5, bloom: 1, bloomMax: 3, settle: 5, climb: 3.4, sway: [0.4, -0.4],
    near: 200, far: 200, floor: 1, mag: 6, max: 36, reload: 2.9, fov: 52, move: 0.84, price: 7500, ammoPrice: 260, ammo: 6, force: 14, blast: 5.6, tracer: SHOT,
  },
  arclance: {
    id: 'arclance', name: 'Arc Lance', blurb: 'Line work, weaponised. Jumps between anyone standing too close.', slot: 9, hold: 'long',
    damage: 74, head: 1.2, rpm: 125, auto: true, pellets: 1, hip: 0.6, ads: 0.2, bloom: 0.5, bloomMax: 2, settle: 7, climb: 1.7, sway: [0.4, -0.5, 0.2],
    near: 45, far: 46, floor: 0.7, mag: 12, max: 96, reload: 2.3, fov: 50, move: 0.9, price: 9000, ammoPrice: 220, ammo: 24, force: 4, arc: true, tracer: [0.4, 0.95, 1],
  },
};

export const WEAPON_ORDER = Object.keys(WEAPONS) as WeaponId[];

/** Upgrades sold at Brack's, one of each per gun. */
export const UPGRADES = {
  barrel: { name: 'Match barrel', blurb: '+18% damage', price: 0.6 },
  comp: { name: 'Compensator', blurb: '-35% climb and spread growth', price: 0.4 },
  mag: { name: 'Extended magazine', blurb: '+50% rounds before reloading', price: 0.5 },
} as const;
export type UpgradeId = keyof typeof UPGRADES;

/** Metres per gun voxel. */
export const GUN_SCALE = 0.0125;

export interface GunModel {
  body: VoxelModel;
  /** Slide, bolt or pump. Moves by travel metres along the barrel. */
  slide: VoxelModel | null;
  travel: number;
  mag: VoxelModel | null;
  /** Only draw the magazine while it is out of the gun. */
  magInside: boolean;
  /** Where the right hand holds it; also the model's origin. */
  grip: [number, number, number];
  fore: [number, number, number];
  muzzle: [number, number, number];
  eject: [number, number, number];
  /** Magazine well, used as the target for the left hand while reloading. */
  well: [number, number, number];
  /** Height of the sight line. */
  sight: number;
}

function cylZ(m: VoxelModel, cx: number, cy: number, r: number, z: number, d: number, c: number): void {
  for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
    if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) m.box(x, y, z, 1, 1, d, c);
  }
}

const BUILD: Record<WeaponId, () => GunModel> = {
  wrench: () => {
    const b = new VoxelModel(5, 9, 44);
    b.box(1, 3, 2, 3, 3, 30, C.steel).box(2, 3, 4, 1, 3, 26, C.iron).box(1, 3, 0, 3, 3, 12, C.hivizO).box(1, 3, 3, 3, 3, 1, C.black).box(1, 3, 7, 3, 3, 1, C.black);
    b.box(0, 1, 32, 5, 7, 6, C.steel).box(0, 6, 38, 5, 3, 6, C.copper).box(0, 0, 38, 5, 3, 5, C.copper).box(1, 3, 34, 3, 2, 3, C.iron);
    return { body: b, slide: null, travel: 0, mag: null, magInside: true, grip: [2.5, 4.5, 6], fore: [2.5, 4.5, 14], muzzle: [2.5, 4.5, 42], eject: [0, 0, 0], well: [2.5, 4.5, 14], sight: 9 };
  },
  kestrel: () => {
    const b = new VoxelModel(3, 13, 18);
    for (let y = 0; y < 7; y++) b.box(0, y, 1 + Math.floor(y / 3), 3, 1, 5, C.polymer);
    for (let y = 1; y < 6; y += 2) b.box(0, y, 2 + Math.floor(y / 3), 1, 1, 3, C.polymerL).box(2, y, 2 + Math.floor(y / 3), 1, 1, 3, C.polymerL);
    b.box(0, 7, 2, 3, 2, 13, C.gunD).box(1, 4, 7, 1, 1, 5, C.gunD).box(1, 5, 11, 1, 2, 1, C.gunD).box(1, 5, 8, 1, 2, 1, C.steel).box(0, 7, 12, 3, 1, 3, C.polymerL).box(1, 10, 15, 1, 1, 2, C.coal);
    const s = new VoxelModel(3, 13, 18);
    s.box(0, 9, 1, 3, 3, 15, C.gun).box(0, 10, 8, 1, 2, 4, C.silver).box(1, 12, 14, 1, 1, 1, C.glowO).box(0, 12, 2, 1, 1, 1, C.black).box(2, 12, 2, 1, 1, 1, C.black).box(1, 10, 15, 1, 1, 1, 0);
    for (const z of [2, 4]) s.box(0, 9, z, 1, 3, 1, C.gunL).box(2, 9, z, 1, 3, 1, C.gunL);
    const m = new VoxelModel(3, 13, 18);
    m.box(0, 0, 1, 3, 8, 4, C.gunL).box(0, 0, 1, 3, 1, 5, C.polymer).box(1, 8, 2, 1, 1, 3, C.brass);
    return { body: b, slide: s, travel: 0.042, mag: m, magInside: true, grip: [1.5, 5, 4], fore: [2.6, 3.4, 5.5], muzzle: [1.5, 10.5, 17], eject: [0, 11, 10], well: [1.5, 0, 3], sight: 12.4 };
  },
  magistrate: () => {
    const b = new VoxelModel(5, 16, 28);
    for (let y = 0; y < 7; y++) b.box(1, y, 1 + Math.floor(y * 0.6), 3, 1, 5, y % 3 === 1 ? C.woodD : C.wood);
    b.box(1, 7, 4, 3, 6, 3, C.steel).box(1, 7, 12, 3, 6, 2, C.steel).box(1, 12, 4, 3, 1, 10, C.steel).box(1, 6, 4, 3, 1, 10, C.steel);
    b.box(1, 10, 14, 3, 3, 13, C.silver).box(2, 8, 14, 1, 2, 11, C.steel).box(2, 11, 26, 1, 1, 1, C.black).box(2, 13, 14, 1, 1, 12, C.steel).box(2, 14, 24, 1, 1, 2, C.glowO);
    b.box(2, 12, 2, 1, 3, 2, C.iron).box(2, 3, 9, 1, 1, 5, C.steel).box(2, 4, 13, 1, 2, 1, C.steel).box(2, 4, 10, 1, 2, 1, C.iron);
    const m = new VoxelModel(5, 16, 28);
    cylZ(m, 2.5, 9.5, 2.5, 7, 5, C.gunL);
    m.box(0, 9, 8, 1, 1, 3, C.gunD).box(4, 9, 8, 1, 1, 3, C.gunD).box(2, 11, 8, 1, 1, 3, C.gunD).box(1, 8, 7, 1, 1, 1, C.brass).box(3, 8, 7, 1, 1, 1, C.brass).box(2, 10, 7, 1, 1, 1, C.brass);
    return { body: b, slide: null, travel: 0, mag: m, magInside: false, grip: [2.5, 5, 5], fore: [3.6, 3.6, 6.5], muzzle: [2.5, 11.5, 28], eject: [0, 9, 9], well: [2.5, 8, 8], sight: 14.4 };
  },
  hornet: () => {
    const b = new VoxelModel(5, 26, 48);
    b.box(1, 12, 9, 3, 5, 24, C.gun).box(1, 17, 12, 3, 1, 18, C.gunD).box(1, 13, 33, 3, 3, 6, C.gunL).box(2, 14, 39, 1, 1, 6, C.gunD);
    for (let z = 34; z < 39; z += 2) b.box(0, 13, z, 5, 3, 1, C.gunD);
    for (let y = 4; y < 12; y++) b.box(1, y, 10 + Math.floor(y / 4), 3, 1, 5, C.polymer);
    b.box(2, 8, 17, 1, 1, 4, C.gunD).box(2, 9, 16, 1, 3, 1, C.steel).box(1, 9, 20, 3, 3, 6, C.gunD).box(1, 6, 29, 3, 6, 3, C.polymerL).box(1, 12, 9, 3, 1, 24, C.hivizO);
    b.box(1, 15, 0, 1, 1, 9, C.steel).box(3, 15, 0, 1, 1, 9, C.steel).box(1, 9, 0, 3, 7, 1, C.steel).box(1, 9, 0, 3, 2, 2, C.polymer);
    b.box(1, 18, 13, 1, 2, 1, C.black).box(3, 18, 13, 1, 2, 1, C.black).box(2, 18, 31, 1, 2, 1, C.black).box(2, 20, 31, 1, 1, 1, C.glowG);
    const s = new VoxelModel(5, 26, 48);
    s.box(0, 14, 22, 1, 1, 3, C.silver).box(4, 14, 24, 1, 1, 2, C.steel);
    const m = new VoxelModel(5, 26, 48);
    m.box(1, 0, 20, 3, 11, 5, C.gunD).box(1, 0, 20, 3, 1, 5, C.gunL).box(2, 11, 21, 1, 1, 3, C.brass);
    for (let y = 2; y < 9; y += 2) m.box(1, y, 21, 1, 1, 3, C.gunL).box(3, y, 21, 1, 1, 3, C.gunL);
    return { body: b, slide: s, travel: 0.07, mag: m, magInside: false, grip: [2.5, 8, 13], fore: [2.5, 8.5, 30.5], muzzle: [2.5, 14.5, 45], eject: [0, 14, 24], well: [2.5, 6, 22], sight: 20.4 };
  },
  dockhand: () => {
    const b = new VoxelModel(5, 18, 78);
    for (let z = 0; z < 20; z++) b.box(1, 2 + Math.floor(z * 0.3), z, 3, 7 - Math.floor(z * 0.14), 1, z % 7 === 6 ? C.woodD : C.wood);
    b.box(1, 1, 0, 3, 9, 2, C.black).box(1, 8, 20, 3, 6, 16, C.steel).box(0, 10, 26, 1, 2, 6, C.gunD).box(1, 5, 18, 3, 4, 5, C.wood);
    b.box(2, 5, 24, 1, 1, 5, C.gunD).box(2, 6, 25, 1, 2, 1, C.silver).box(2, 6, 28, 1, 2, 1, C.gunD);
    b.box(1, 11, 36, 3, 3, 40, C.gunL).box(2, 12, 75, 1, 1, 1, C.black).box(1, 8, 36, 3, 3, 30, C.gunD).box(2, 14, 38, 1, 1, 36, C.gunD).box(2, 15, 73, 1, 1, 2, C.brass);
    const s = new VoxelModel(5, 18, 78);
    s.box(0, 7, 46, 5, 4, 15, C.wood);
    for (let z = 47; z < 61; z += 2) s.box(0, 7, z, 5, 4, 1, C.woodD);
    const m = new VoxelModel(5, 18, 78);
    m.box(1, 6, 26, 2, 2, 5, C.redD).box(1, 6, 26, 2, 2, 1, C.brass);
    return { body: b, slide: s, travel: 0.13, mag: m, magInside: true, grip: [2.5, 7, 20], fore: [2.5, 7.5, 53], muzzle: [2.5, 12.5, 77], eject: [0, 11, 29], well: [2.5, 6, 29], sight: 15.6 };
  },
  warden: () => {
    const b = new VoxelModel(5, 30, 76);
    b.box(1, 14, 18, 3, 6, 22, C.gun).box(1, 20, 16, 3, 1, 42, C.gunD).box(0, 14, 40, 5, 5, 18, C.tan).box(1, 15, 58, 3, 3, 5, C.gunD).box(2, 16, 63, 1, 1, 9, C.gunL).box(1, 15, 70, 3, 3, 4, C.gunD);
    for (let z = 42; z < 57; z += 4) b.box(0, 16, z, 1, 1, 2, C.black).box(4, 16, z, 1, 1, 2, C.black).box(2, 14, z, 1, 1, 2, C.black);
    b.box(1, 15, 6, 3, 4, 12, C.gunD).box(1, 9, 0, 3, 11, 5, C.tan).box(1, 11, 5, 3, 2, 6, C.tan).box(1, 9, 0, 3, 11, 1, C.black);
    for (let y = 6; y < 14; y++) b.box(1, y, 19 + Math.floor(y / 4), 3, 1, 5, C.polymer);
    b.box(2, 10, 26, 1, 1, 5, C.gunD).box(2, 11, 26, 1, 2, 1, C.steel).box(1, 12, 31, 3, 2, 7, C.gunD).box(1, 17, 26, 3, 1, 3, C.hivizO);
    // Reflex sight: a frame with a floating dot.
    b.box(1, 21, 28, 3, 1, 7, C.black).box(0, 22, 32, 1, 4, 2, C.black).box(4, 22, 32, 1, 4, 2, C.black).box(0, 26, 32, 5, 1, 2, C.black).box(2, 24, 33, 1, 1, 1, C.glowR).box(2, 21, 56, 1, 2, 1, C.black);
    b.box(1, 11, 48, 3, 3, 3, C.polymer).box(1, 6, 48, 3, 5, 3, C.polymer);
    const s = new VoxelModel(5, 30, 76);
    s.box(0, 17, 30, 1, 2, 5, C.silver).box(4, 18, 22, 1, 1, 2, C.steel);
    const m = new VoxelModel(5, 30, 76);
    for (let y = 0; y < 13; y++) m.box(1, y, 31 + Math.round((12 - y) * (12 - y) * 0.03), 3, 1, 6, y % 3 === 1 ? C.gunL : C.gunD);
    m.box(1, 0, 35, 3, 1, 7, C.tan).box(2, 13, 32, 1, 1, 4, C.brass);
    return { body: b, slide: s, travel: 0.06, mag: m, magInside: false, grip: [2.5, 10, 22], fore: [2.5, 12, 49.5], muzzle: [2.5, 16.5, 75], eject: [0, 18, 32], well: [2.5, 7, 34], sight: 24.5 };
  },
  longlight: () => {
    const b = new VoxelModel(7, 28, 104);
    for (let z = 0; z < 26; z++) b.box(2, 4 + Math.floor(z * 0.18), z, 3, 9 - Math.floor(z * 0.12), 1, z % 9 === 8 ? C.woodD : C.wood);
    b.box(2, 3, 0, 3, 11, 2, C.black).box(2, 12, 6, 3, 3, 12, C.woodL).box(2, 8, 26, 3, 3, 30, C.wood).box(2, 11, 24, 3, 4, 30, C.gunD).box(2, 5, 24, 3, 5, 5, C.wood);
    b.box(3, 6, 30, 1, 1, 5, C.gunD).box(3, 7, 31, 1, 2, 1, C.steel).box(3, 12, 54, 1, 2, 42, C.gunL).box(2, 11, 54, 3, 3, 8, C.gun).box(2, 11, 94, 3, 4, 6, C.gunD).box(2, 12, 96, 3, 1, 1, C.black).box(2, 12, 98, 3, 1, 1, C.black);
    b.box(3, 15, 30, 1, 2, 2, C.black).box(3, 15, 46, 1, 2, 2, C.black);
    cylZ(b, 3.5, 19.5, 2.4, 26, 28, C.coal);
    cylZ(b, 3.5, 19.5, 3.4, 50, 8, C.coal);
    cylZ(b, 3.5, 19.5, 3, 22, 6, C.coal);
    cylZ(b, 3.5, 19.5, 2.4, 57, 1, C.glassL);
    cylZ(b, 3.5, 19.5, 2, 22, 1, C.glowC);
    b.box(3, 23, 38, 1, 2, 3, C.copper).box(1, 6, 64, 1, 5, 2, C.steel).box(5, 6, 64, 1, 5, 2, C.steel).box(1, 10, 58, 5, 1, 8, C.steel);
    const s = new VoxelModel(7, 28, 104);
    s.box(0, 13, 34, 2, 1, 1, C.chrome).box(0, 11, 34, 1, 2, 1, C.chrome).box(2, 13, 34, 1, 1, 10, C.silver);
    const m = new VoxelModel(7, 28, 104);
    m.box(2, 2, 36, 3, 7, 7, C.gunD).box(2, 2, 36, 3, 1, 7, C.copper);
    return { body: b, slide: s, travel: 0.09, mag: m, magInside: false, grip: [3.5, 7.5, 26], fore: [3.5, 7.8, 54], muzzle: [3.5, 13, 101], eject: [0, 14, 40], well: [3.5, 4, 39], sight: 19.5 };
  },
  breaker: () => {
    const b = new VoxelModel(9, 28, 66);
    b.box(3, 14, 0, 3, 5, 14, C.gunD).box(3, 8, 0, 3, 11, 3, C.black).box(3, 12, 14, 3, 6, 8, C.olive).box(3, 18, 12, 3, 2, 26, C.gunD);
    for (let y = 4; y < 13; y++) b.box(3, y, 13 + Math.floor(y / 4), 3, 1, 5, C.polymer);
    b.box(4, 9, 20, 1, 1, 5, C.gunD).box(4, 10, 20, 1, 2, 1, C.steel);
    cylZ(b, 4.5, 14.5, 3.3, 36, 24, C.olive);
    cylZ(b, 4.5, 14.5, 3.6, 58, 4, C.gunD);
    cylZ(b, 4.5, 14.5, 2, 61, 1, C.black);
    b.box(3, 8, 42, 3, 4, 3, C.polymer).box(3, 4, 42, 3, 4, 3, C.polymer).box(4, 20, 34, 1, 4, 1, C.black).box(3, 23, 34, 3, 1, 1, C.glowO).box(3, 15, 38, 1, 1, 18, C.yellow);
    const m = new VoxelModel(9, 28, 66);
    cylZ(m, 4.5, 14.5, 4.5, 23, 12, C.gunL);
    for (const [x, y] of [[4, 18], [1, 16], [7, 16], [1, 12], [7, 12], [4, 10]]) m.box(x, y, 22, 1, 1, 14, C.brass);
    return { body: b, slide: null, travel: 0, mag: m, magInside: false, grip: [4.5, 8.5, 16], fore: [4.5, 7, 43.5], muzzle: [4.5, 14.5, 62], eject: [0, 14, 28], well: [4.5, 10, 28], sight: 23.4 };
  },
  arclance: () => {
    const b = new VoxelModel(9, 26, 92);
    b.box(3, 10, 0, 3, 5, 16, C.hiviz).box(3, 10, 5, 3, 5, 2, C.black).box(3, 10, 11, 3, 5, 2, C.black).box(3, 6, 0, 3, 10, 3, C.black);
    for (let y = 3; y < 10; y++) b.box(3, y, 14 + Math.floor(y / 4), 3, 1, 5, C.polymer);
    b.box(2, 9, 16, 5, 7, 22, C.gunL).box(3, 16, 18, 3, 1, 18, C.glowC).box(4, 6, 21, 1, 1, 5, C.gunD).box(4, 7, 22, 1, 2, 1, C.steel);
    b.box(4, 11, 38, 1, 3, 42, C.woodD).box(3, 12, 38, 3, 1, 42, C.woodD);
    for (let z = 40; z < 76; z += 6) {
      cylZ(b, 4.5, 12.5, 3, z, 2, C.copper);
      b.box(4, 15, z + 3, 1, 1, 1, C.glowC);
    }
    b.box(2, 8, 38, 5, 2, 16, C.hiviz).box(1, 9, 78, 7, 1, 2, C.steel).box(1, 15, 78, 7, 1, 2, C.steel).box(3, 11, 78, 3, 3, 3, C.copper);
    for (const [x, y] of [[1, 9], [7, 9], [1, 15], [7, 15]]) b.box(x, y, 78, 1, 1, 11, C.steel).box(x, y, 88, 1, 1, 2, C.glowC);
    b.box(4, 17, 30, 1, 3, 1, C.black).box(4, 16, 70, 1, 3, 1, C.black);
    const m = new VoxelModel(9, 26, 92);
    m.box(2, 1, 28, 5, 8, 8, C.gunD).box(2, 3, 29, 5, 4, 6, C.glowC).box(2, 1, 28, 5, 1, 8, C.copper);
    return { body: b, slide: null, travel: 0, mag: m, magInside: false, grip: [4.5, 7.5, 17], fore: [4.5, 8, 46], muzzle: [4.5, 12.5, 90], eject: [0, 12, 30], well: [4.5, 4, 32], sight: 19.2 };
  },
};

const cache = new Map<WeaponId, GunModel>();

export function gunModel(id: WeaponId): GunModel {
  let g = cache.get(id);
  if (!g) cache.set(id, (g = BUILD[id]()));
  return g;
}

/** Offset in metres from the grip to a point given in gun voxels. */
export function gunPoint(g: GunModel, p: [number, number, number]): [number, number, number] {
  return [(p[0] - g.grip[0]) * GUN_SCALE, (p[1] - g.grip[1]) * GUN_SCALE, (p[2] - g.grip[2]) * GUN_SCALE];
}

export interface GunMotion {
  /** 0 forward, 1 fully back. */
  slide: number;
  /** Magazine offset in metres and whether it is visible at all. */
  mx: number;
  my: number;
  mz: number;
  mag: boolean;
  /** Extra tilt of the whole gun. */
  pitch: number;
  roll: number;
  drop: number;
  /** Left hand: 0 on the fore grip, 1 at the magazine, 2 at the belt, 3 on the slide. */
  hand: number;
  handT: number;
}

const bump = (t: number, a: number, b: number): number => (t <= a || t >= b ? 0 : Math.sin(((t - a) / (b - a)) * Math.PI));
const ramp = (t: number, a: number, b: number): number => (t <= a ? 0 : t >= b ? 1 : (t - a) / (b - a));

/**
 * Moving parts for this instant. reload runs 0-1 through a reload (0 when idle); since is seconds since
 * the last shot, which drives the slide, pump or bolt.
 */
export function gunMotion(def: WeaponDef, reload: number, since: number, empty: boolean, out: GunMotion): GunMotion {
  out.slide = 0;
  out.mx = out.my = out.mz = 0;
  out.mag = true;
  out.pitch = out.roll = out.drop = 0;
  out.hand = 0;
  out.handT = 0;
  const cycle = 60 / def.rpm;
  if (def.id === 'dockhand') {
    // Pump after each shot, once the kick has passed.
    out.slide = bump(since, 0.16, 0.56);
    out.hand = 0;
  } else if (def.id === 'longlight') {
    out.slide = bump(since, 0.35, 1.05);
    out.roll = -0.12 * bump(since, 0.3, 1.1);
  } else if (def.id === 'breaker' || def.id === 'magistrate') {
    out.slide = 0;
  } else {
    out.slide = since < Math.min(0.09, cycle) ? 1 - since / Math.min(0.09, cycle) : 0;
    if (empty && reload <= 0) out.slide = 1;
  }
  if (reload <= 0) return out;

  if (def.single) {
    // One shell per pass: belt to loading port.
    out.pitch = -0.16;
    out.roll = 0.55;
    out.drop = 0.02;
    out.hand = reload < 0.5 ? 2 : 1;
    out.handT = reload < 0.5 ? ramp(reload, 0, 0.4) : ramp(reload, 0.5, 0.85);
    out.mag = false;
    return out;
  }
  const s = Math.sin(Math.min(1, ramp(reload, 0, 0.16)) * (Math.PI / 2)) * (1 - ramp(reload, 0.84, 1));
  out.pitch = -0.22 * s;
  out.roll = 0.42 * s;
  out.drop = 0.035 * s;
  if (def.id === 'magistrate') {
    const o = ramp(reload, 0.08, 0.2) * (1 - ramp(reload, 0.82, 0.92));
    out.mx = 0.045 * o;
    out.my = -0.01 * o;
    out.hand = reload < 0.4 ? 2 : 1;
    out.handT = reload < 0.4 ? ramp(reload, 0.15, 0.36) : ramp(reload, 0.42, 0.6);
    return out;
  }
  if (reload < 0.18) {
    out.hand = 1;
    out.handT = ramp(reload, 0, 0.16);
  } else if (reload < 0.42) {
    // Old magazine drops clear.
    const t = ramp(reload, 0.18, 0.4);
    out.my = -t * t * 0.42;
    out.mz = -t * 0.05;
    out.hand = 2;
    out.handT = t;
    out.mag = t < 0.95;
  } else if (reload < 0.7) {
    const t = ramp(reload, 0.42, 0.66);
    out.my = -(1 - t) * 0.3;
    out.mx = (1 - t) * 0.12;
    out.mz = -(1 - t) * 0.12;
    out.hand = 1;
    out.handT = t;
    out.pitch -= 0.12 * bump(reload, 0.62, 0.72);
  } else {
    const t = ramp(reload, 0.72, 0.82);
    out.hand = 3;
    out.handT = t * (1 - ramp(reload, 0.92, 1));
    out.slide = Math.max(empty ? 1 - ramp(reload, 0.88, 0.92) : 0, bump(reload, 0.8, 0.93));
  }
  if (empty && reload < 0.86) out.slide = Math.max(out.slide, def.id === 'kestrel' ? 1 : 0);
  return out;
}

export const newMotion = (): GunMotion => ({ slide: 0, mx: 0, my: 0, mz: 0, mag: true, pitch: 0, roll: 0, drop: 0, hand: 0, handT: 0 });
