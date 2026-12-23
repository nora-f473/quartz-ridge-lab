import type { GunState } from './game/actor';
import { UPGRADES, WEAPONS, type UpgradeId, type WeaponId } from './game/guns';

export interface Save {
  v: 1;
  /** Next story mission. */
  next: number;
  /** Checkpoint to come back to, or -1 when roaming the city. */
  mission: number;
  stage: number;
  money: number;
  armor: number;
  guns: GunState[];
  held: WeaponId | null;
  forgave: boolean | null;
  ending: 'light' | 'dark' | null;
  fuses: number[];
  seen: string[];
  stats: Record<string, number>;
  hour: number;
}

export interface Prefs {
  quality: 'auto' | 'low' | 'medium' | 'high';
  difficulty: 'easy' | 'normal' | 'hard';
  sens: number;
  invert: boolean;
  fov: number;
  shake: number;
  master: number;
  music: number;
  fps: boolean;
  station: number;
}

export const PREFS: Prefs = { quality: 'auto', difficulty: 'normal', sens: 1, invert: false, fov: 66, shake: 1, master: 0.8, music: 0.7, fps: false, station: 0 };

const KEY = 'harbor-dark';

// Private windows and some embedded pages refuse storage; the game then simply forgets.
function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(KEY + key) ?? 'null');
  } catch {
    return null;
  }
}

function write(key: string, v: unknown): boolean {
  try {
    localStorage.setItem(KEY + key, JSON.stringify(v));
    return true;
  } catch {
    return false;
  }
}

const num = (v: unknown, lo: number, hi: number, or: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Reads a save, repairing anything out of range so that an old or edited one can never break the game. */
export function repair(raw: unknown, missions: number): Save | null {
  if (typeof raw !== 'object' || raw === null || (raw as Save).v !== 1) return null;
  const r = raw as Partial<Save>;
  const guns: GunState[] = [];
  for (const g of list(r.guns) as Partial<GunState>[]) {
    if (!g || typeof g.id !== 'string' || !(g.id in WEAPONS) || guns.some((o) => o.id === g.id)) continue;
    const d = WEAPONS[g.id];
    const up = list(g.up).filter((u, i, all): u is UpgradeId => typeof u === 'string' && u in UPGRADES && all.indexOf(u) === i);
    guns.push({ id: g.id, clip: Math.floor(num(g.clip, 0, up.includes('mag') ? Math.ceil(d.mag * 1.5) : d.mag, d.mag)), reserve: Math.floor(num(g.reserve, 0, d.max, 0)), up });
  }
  const stats: Record<string, number> = {};
  if (r.stats && typeof r.stats === 'object') for (const [k, v] of Object.entries(r.stats)) stats[k] = num(v, 0, 1e9, 0);
  const next = Math.floor(num(r.next, 0, missions, 0));
  return {
    v: 1,
    next,
    mission: Math.floor(num(r.mission, -1, Math.min(next, missions - 1), -1)),
    stage: Math.floor(num(r.stage, 0, 20, 0)),
    money: Math.floor(num(r.money, 0, 9999999, 40)),
    armor: num(r.armor, 0, 100, 0),
    guns,
    held: typeof r.held === 'string' && guns.some((g) => g.id === r.held) ? r.held : null,
    forgave: typeof r.forgave === 'boolean' ? r.forgave : null,
    ending: r.ending === 'light' || r.ending === 'dark' ? r.ending : null,
    fuses: [...new Set(list(r.fuses).filter((n): n is number => Number.isInteger(n)))],
    seen: list(r.seen).filter((s): s is string => typeof s === 'string'),
    stats,
    hour: num(r.hour, 0, 24, 9),
  };
}

export const loadSave = (missions: number): Save | null => repair(read(':save'), missions);
export const storeSave = (s: Save): boolean => write(':save', s);

export function clearSave(): void {
  write(':save', null);
}

export function loadPrefs(): Prefs {
  const r = (read(':prefs') ?? {}) as Partial<Prefs>;
  const p = { ...PREFS };
  if (r.quality === 'auto' || r.quality === 'low' || r.quality === 'medium' || r.quality === 'high') p.quality = r.quality;
  if (r.difficulty === 'easy' || r.difficulty === 'normal' || r.difficulty === 'hard') p.difficulty = r.difficulty;
  p.sens = num(r.sens, 0.2, 3, p.sens);
  p.fov = num(r.fov, 55, 95, p.fov);
  p.shake = num(r.shake, 0, 1, p.shake);
  p.master = num(r.master, 0, 1, p.master);
  p.music = num(r.music, 0, 1, p.music);
  p.station = Math.floor(num(r.station, 0, 3, 0));
  p.invert = r.invert === true;
  p.fps = r.fps === true;
  return p;
}

export const storePrefs = (p: Prefs): boolean => write(':prefs', p);
