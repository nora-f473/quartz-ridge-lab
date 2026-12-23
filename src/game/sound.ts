import type { WeaponId } from './guns';

export type Sfx =
  | WeaponId | 'swing' | 'thud' | 'clang' | 'dry' | 'reloadOut' | 'reloadIn' | 'rack' | 'shell' | 'hitStone' | 'hitMetal' | 'hitWood' | 'hitGlass' | 'hitDirt' | 'hitFlesh'
  | 'hitWater' | 'whiz' | 'blast' | 'crash' | 'snap' | 'zap' | 'burst' | 'step' | 'splash' | 'horn' | 'door' | 'pickup' | 'cash' | 'heatUp' | 'heatDown' | 'mark' | 'markHead'
  | 'markKill' | 'ui' | 'uiBack' | 'goal' | 'pass' | 'fail' | 'powerUp' | 'powerDown' | 'thunder' | 'scream' | 'fuse' | 'spray' | 'swap' | 'land' | 'roll' | 'tick' | 'coil';

/** What the simulation needs from the audio system. Tests run without one. */
export interface Sound {
  at(id: Sfx, x: number, y: number, z: number, gain?: number, rate?: number): void;
  flat(id: Sfx, gain?: number, rate?: number): void;
}

export const SILENT: Sound = { at: () => undefined, flat: () => undefined };
