import { describe, expect, it } from 'vitest';
import { Extras, FUSES } from '../src/game/extras';
import { MISSIONS } from '../src/game/missions';
import type { Mission } from '../src/game/story';
import { repair } from '../src/save';
import { Bot, newGame, type Game } from './bot';

const DT = 1 / 60;

function arm(g: Game): void {
  for (const id of ['wrench', 'kestrel', 'hornet', 'dockhand', 'warden'] as const) g.sim.player.give(id, 200);
}

/** Plays until a condition holds, through the same inputs a person has. */
function until(g: Game, bot: Bot, done: () => boolean, limit: number): number {
  let t = 0;
  while (!done() && t < limit) {
    g.sim.step(DT, bot.input());
    g.sky.update(DT);
    t += DT;
  }
  return t;
}

describe('saves', () => {
  it('repairs damaged ones instead of breaking', () => {
    expect(repair(null, 8)).toBeNull();
    expect(repair('x', 8)).toBeNull();
    expect(repair({ v: 2 }, 8)).toBeNull();
    const s = repair({ v: 1, next: 99, mission: 40, stage: -3, money: Number.NaN, armor: 900, guns: [{ id: 'kestrel', clip: 900, reserve: -4, up: ['mag', 'mag', 'laser'] }, { id: 'cannon' }, null, { id: 'kestrel' }], held: 'cannon', fuses: [1, 1, 'a', 3], seen: [1, 'car'], stats: { kills: 'many', driven: 12 }, hour: 80 }, 8);
    expect(s).toMatchObject({ next: 8, mission: 7, stage: 0, money: 40, armor: 100, held: null, fuses: [1, 3], seen: ['car'], hour: 24 });
    expect(s?.guns).toEqual([{ id: 'kestrel', clip: 23, reserve: 0, up: ['mag'] }]);
    expect(s?.stats).toEqual({ kills: 0, driven: 12 });
  });
});

describe('checkpoints', () => {
  const all = MISSIONS.flatMap((m, i) => m.stages.map((_, s) => [m.title, i, s] as const));
  it.each(all)('%s can be picked up from checkpoint %i.%i', { timeout: 120000 }, (_, i, s) => {
    const g = newGame();
    g.sim.settings.difficulty = 'easy';
    arm(g);
    g.story.next = i;
    g.story.begin(i, s);
    const m = MISSIONS[i];
    const bot = new Bot(g);
    bot.picks = [0, 0];
    // Reaching the next stage, or the end, shows that nothing was missing.
    until(g, bot, () => g.story.mission !== m || g.story.stage > s, 900);
    expect(g.story.mission !== m || g.story.stage > s).toBe(true);
  });
});

describe('extras', () => {
  it('hides every fuse somewhere that can be walked to', () => {
    const g = newGame();
    const x = new Extras(g.sim, g.story, g.police, g.sky);
    x.scatter();
    const fuses = g.sim.pickups.filter((k) => k.kind === 'fuse');
    expect(fuses).toHaveLength(FUSES.length);
    for (const f of fuses) {
      const road = g.sim.nav.road(f.x, f.z);
      const from = f.x > 700 ? { x: f.x, z: f.z } : road;
      expect(g.sim.nav.path(from.x, from.z, f.x, f.z, 60000), 'fuse ' + f.index + ' at ' + f.x + ',' + f.z).not.toBeNull();
      expect(Math.abs(f.y - g.world.surface(f.x, f.z)), 'fuse ' + f.index + ' height').toBeLessThan(1.2);
    }
    for (const f of fuses) g.sim.player.take(f);
    expect(x.found.size).toBe(FUSES.length);
    expect(g.sim.player.guns.has('arclance')).toBe(true);
    x.scatter();
    expect(g.sim.pickups.some((k) => k.kind === 'fuse')).toBe(false);
  });

  const job = (make: (x: Extras) => Mission, limit: number): { won: number; retries: number; t: number; pay: number } => {
    const g = newGame();
    arm(g);
    const x = new Extras(g.sim, g.story, g.police, g.sky);
    g.story.next = 6;
    let won = 0;
    g.story.onMission = () => won++;
    const before = g.sim.player.money;
    g.story.take(make(x));
    const bot = new Bot(g);
    const t = until(g, bot, () => won > 0, limit);
    expect(g.story.next).toBe(6);
    return { won, retries: bot.retries, t: Math.round(t), pay: g.sim.player.money - before };
  };

  it('has courier runs that can be finished in time', { timeout: 200000 }, () => {
    for (let i = 0; i < 4; i++) {
      const r = job((x) => x.courier(), 900);
      console.log('courier', JSON.stringify(r));
      expect(r.won).toBe(1);
      expect(r.pay).toBeGreaterThan(200);
    }
  });

  it('has listener tips that can be cleared', { timeout: 200000 }, () => {
    for (let i = 0; i < 4; i++) {
      const r = job((x) => x.tip(), 900);
      console.log('tip', JSON.stringify(r));
      expect(r.won).toBe(1);
    }
  });
});
