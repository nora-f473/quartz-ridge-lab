import { describe, expect, it } from 'vitest';
import { MISSIONS } from '../src/game/missions';
import { Bot, findStairs, newGame } from './bot';

const DT = 1 / 60;

function play(picks: number[], from = 0, difficulty: 'easy' | 'normal' = 'normal'): { ending: string | null; retries: number; log: string[] } {
  const g = newGame();
  g.sim.settings.difficulty = difficulty;
  const bot = new Bot(g);
  bot.picks = picks;
  // Starting late in the story: carry what earlier missions hand out.
  if (from > 0) for (const id of ['wrench', 'kestrel', 'hornet', 'dockhand', 'warden'] as const) g.sim.player.give(id, 160);
  const log: string[] = [];
  for (let m = from; m < MISSIONS.length; m++) {
    const before = bot.retries;
    g.story.next = m;
    g.story.begin(m);
    let t = 0;
    let stage = -1;
    const marks: string[] = [];
    while (g.story.mission && t < 1500) {
      if (g.story.stage !== stage) {
        stage = g.story.stage;
        marks.push(g.story.mission.stages[stage].name + '@' + Math.round(t));
      }
      g.sim.step(DT, bot.input());
      g.sky.update(DT);
      t += DT;
    }
    const p = g.sim.player.a;
    log.push(MISSIONS[m].title.padEnd(16) + ' ' + Math.round(t) + 's retries ' + (bot.retries - before) + ' hp ' + Math.round(p.hp) + ' $' + g.sim.player.money + '  ' + marks.join(' > '));
    if (g.story.mission) {
      log.push('STUCK at (' + p.x.toFixed(1) + ',' + p.y.toFixed(1) + ',' + p.z.toFixed(1) + ') goal ' + JSON.stringify({ ...g.story.goal, foes: g.story.goal.foes.map((n) => [Math.round(n.a.x), Math.round(n.a.z), n.mode, Math.round(n.a.hp), n.a.riding]), car: g.story.goal.car ? [g.story.goal.car.spec.id, Math.round(g.story.goal.car.x), Math.round(g.story.goal.car.z), Math.round(g.story.goal.car.hp)] : null }) + ' in car ' + (g.sim.player.car?.spec.id ?? 'no'));
      break;
    }
  }
  return { ending: g.story.ending, retries: bot.retries, log };
}

describe('story', () => {
  it('has a way up to the office', () => {
    const path = findStairs(newGame());
    console.log('stairs', path.length, JSON.stringify(path[0]), JSON.stringify(path[path.length - 1]));
    expect(path.length).toBeGreaterThan(4);
  });

  it('can be finished with the light ending', { timeout: 280000 }, () => {
    const r = play([0, 0]);
    for (const l of r.log) console.log(l);
    expect(r.ending).toBe('light');
  });

  it('can be finished with the dark ending', { timeout: 280000 }, () => {
    const r = play([1, 1], 6);
    for (const l of r.log) console.log(l);
    expect(r.ending).toBe('dark');
  });
});
