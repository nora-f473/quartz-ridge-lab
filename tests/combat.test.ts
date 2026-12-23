import { beforeAll, describe, expect, it } from 'vitest';
import { WEAPON_ORDER, WEAPONS, type WeaponId } from '../src/game/guns';
import { CROWDS } from '../src/game/looks';
import { NO_INPUT, Sim, type Input } from '../src/game/sim';
import { World } from '../src/world/world';

const DT = 1 / 60;
let world: World;

beforeAll(() => {
  world = new World();
  for (const step of world.build(null)) void step;
});

function fresh(x = 332, z = 660, yaw = 0): Sim {
  const sim = new Sim(world);
  sim.player.place(x, z, yaw);
  return sim;
}

/** Turns the camera so the crosshair sits on a point. */
function look(sim: Sim, x: number, y: number, z: number): void {
  const c = sim.cam;
  const p = sim.player;
  p.yaw = Math.atan2(x - c.x, z - c.z);
  p.pitch = Math.atan2(y - c.y, Math.hypot(x - c.x, z - c.z));
}

function run(sim: Sim, seconds: number, make: (t: number) => Partial<Input>): void {
  for (let i = 0; i < seconds * 60; i++) sim.step(DT, { ...NO_INPUT, ...make(i / 60) });
}

describe('guns', () => {
  it.each(WEAPON_ORDER)('%s hurts a target in front of it', (id: WeaponId) => {
    const sim = fresh();
    const d = WEAPONS[id];
    const far = d.hold === 'melee' ? 1.5 : 9;
    const foe = sim.fighter(CROWDS.tollmen[0], 'gang', 332, 660 + far, Math.PI, 'kestrel', 400);
    foe.mode = 'hold';
    sim.player.give(id, 60);
    sim.player.hold(id);
    let shots = 0;
    let last = 9;
    run(sim, 6, (t) => {
      look(sim, foe.a.x, foe.a.chestY, foe.a.z);
      const s = sim.player.a.since;
      if (s < last) shots++;
      last = s;
      return { aim: t > 0.1, fire: t > 0.7, firePress: t > 0.7 && Math.floor(t * 60) % 6 === 0 };
    });
    console.log(d.name.padEnd(18), 'foe hp', Math.round(foe.a.hp), 'shots', shots);
    expect(foe.a.hp).toBeLessThan(400);
  });

  it('reloads and stops at the magazine size', () => {
    const sim = fresh();
    sim.player.give('warden', 90);
    sim.player.hold('warden');
    const g = sim.player.guns.get('warden');
    if (!g) throw new Error('no gun');
    g.clip = 3;
    run(sim, 3, (t) => ({ reload: t === 0 }));
    expect(g.clip).toBe(30);
    expect(g.reserve).toBe(33);
  });
});

describe('fights', () => {
  it('lets a careful player beat four gang members, who do fight back', () => {
    let wins = 0;
    let hurt = 0;
    for (let round = 0; round < 6; round++) {
      const sim = fresh(332, 652, 0);
      const p = sim.player;
      p.give('warden', 200);
      p.hold('warden');
      const foes = [[326, 676], [334, 680], [342, 674], [330, 690]].map(([x, z], i) => sim.fighter(CROWDS.tollmen[i], 'gang', x, z, Math.PI, i % 2 ? 'hornet' : 'kestrel'));
      let lowest = 100;
      run(sim, 45, (t) => {
        lowest = Math.min(lowest, p.a.hp);
        const alive = foes.filter((f) => !f.a.dead).sort((a, b) => Math.hypot(a.a.x - p.a.x, a.a.z - p.a.z) - Math.hypot(b.a.x - p.a.x, b.a.z - p.a.z));
        const f = alive.find((n) => world.clear(sim.cam.x, sim.cam.y, sim.cam.z, n.a.x, n.a.chestY, n.a.z)) ?? alive[0];
        if (!f || p.a.dead) return {};
        look(sim, f.a.x, f.a.chestY, f.a.z);
        const on = p.target.foe;
        return { aim: true, fire: on && t % 0.8 < 0.4, firePress: on && t % 0.8 < 0.02, mx: Math.sin(t * 1.4), reload: (p.a.gun?.clip ?? 0) < 5, mz: on ? 0 : 0.7 };
      });
      const left = foes.filter((f) => !f.a.dead).length;
      console.log('round', round, 'foes left', left, 'player hp', Math.round(p.a.hp), 'lowest', Math.round(lowest));
      if (left === 0 && !p.a.dead) wins++;
      hurt += 100 - lowest;
    }
    expect(wins).toBeGreaterThanOrEqual(4);
    expect(hurt).toBeGreaterThan(30);
  });
});

describe('blasts', () => {
  it('throws people, wrecks cars and chains through them', () => {
    const sim = fresh(300, 640, 0);
    const near = sim.fighter(CROWDS.tollmen[1], 'gang', 332, 662, 0, 'kestrel');
    near.mode = 'hold';
    const car = sim.car('marlin', 334, 660, 0, 0);
    car.hp = 200;
    sim.combat.blast(332, 1, 660, 5.6, 170, sim.player.a);
    run(sim, 2, () => ({}));
    expect(near.a.dead).toBe(true);
    expect(car.dead).toBe(true);
    for (const v of near.a.rag?.p ?? []) expect(Number.isFinite(v)).toBe(true);
  });
});

describe('vehicles and people', () => {
  it('lets the player get in, drive off and get out', () => {
    const sim = fresh(280, 210, 0);
    const car = sim.car('marlin', 283, 210, 0, 0);
    run(sim, 1.2, (t) => ({ enter: t === 0 }));
    expect(sim.player.car).toBe(car);
    run(sim, 3, () => ({ mz: 1 }));
    expect(car.z).toBeGreaterThan(225);
    run(sim, 2, () => ({ mz: -1, jumpHeld: true }));
    run(sim, 0.5, (t) => ({ enter: t === 0 }));
    expect(sim.player.car).toBe(null);
    expect(sim.player.a.riding).toBe(false);
    expect(car.gap(sim.player.a.x, sim.player.a.z)).toBeGreaterThan(-0.05);
  });

  it('knocks people down at speed', () => {
    const sim = fresh(280, 200, 0);
    const car = sim.car('marlin', 283, 200, 0, 0);
    sim.player.sit(car);
    const who = sim.person(CROWDS.civil[0], 'civil', 283, 240);
    run(sim, 5, () => ({ mz: 1 }));
    expect(who.dead || who.hp < 100).toBe(true);
  });
});
