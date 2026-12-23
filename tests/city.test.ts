import { beforeAll, describe, expect, it } from 'vitest';
import { Crowd } from '../src/game/crowd';
import { Police } from '../src/game/police';
import { NO_INPUT, Sim, type Input } from '../src/game/sim';
import { Traffic } from '../src/game/traffic';
import { World } from '../src/world/world';

const DT = 1 / 60;
let world: World;

beforeAll(() => {
  world = new World();
  for (const step of world.build(null)) void step;
});

function city(x: number, z: number, yaw = 0): { sim: Sim; traffic: Traffic; crowd: Crowd; police: Police } {
  const sim = new Sim(world);
  const traffic = new Traffic(sim);
  const crowd = new Crowd(sim, traffic.lights);
  const police = new Police(sim);
  sim.systems.push(traffic, crowd, police);
  sim.player.place(x, z, yaw);
  return { sim, traffic, crowd, police };
}

function run(sim: Sim, seconds: number, make: (t: number) => Partial<Input> = () => ({}), each: (t: number) => void = () => undefined): void {
  for (let i = 0; i < seconds * 60; i++) {
    sim.step(DT, { ...NO_INPUT, ...make(i / 60) });
    each(i / 60);
  }
}

describe('city life', () => {
  it('keeps traffic flowing and people walking for four minutes', () => {
    const { sim, traffic, crowd } = city(288, 540);
    let crashes = 0;
    const crash = sim.carHooks.crash;
    sim.carHooks.crash = (v, x, y, z, dv, into) => {
      if (dv > 3) crashes++;
      crash(v, x, y, z, dv, into);
    };
    let moving = 0;
    let total = 0;
    let jam = 0;
    let hurt = 0;
    let peak = 0;
    const t0 = performance.now();
    run(sim, 240, () => ({}), (t) => {
      if (t < 10) return;
      for (const c of traffic.cruisers) {
        total++;
        if (Math.abs(c.pilot.v.speed) > 1) moving++;
        jam = Math.max(jam, c.pilot.jam);
      }
      peak = Math.max(peak, crowd.walkers.length);
    });
    hurt = sim.actors.filter((a) => a.dead).length;
    const ms = (performance.now() - t0) / (240 * 60);
    console.log('cars', traffic.cruisers.length, 'moving', (moving / total).toFixed(2), 'longest jam', jam.toFixed(1), 'crashes', crashes, 'walkers', crowd.walkers.length, 'peak', peak, 'dead', hurt, 'ms/step', ms.toFixed(3));
    expect(traffic.cruisers.length).toBeGreaterThan(8);
    expect(moving / total).toBeGreaterThan(0.45);
    expect(crowd.walkers.length).toBeGreaterThan(8);
    expect(hurt).toBeLessThan(4);
    expect(crashes).toBeLessThan(25);
  });
});

describe('police', () => {
  it('arrive, arrest someone who stands still at low heat', () => {
    const { sim, police } = city(288, 540);
    let busted = 0;
    police.onArrest = () => void busted++;
    run(sim, 3);
    police.raise(1);
    let first = -1;
    run(sim, 60, () => ({}), (t) => {
      if (first < 0 && police.units.some((u) => u.out.length > 0)) first = t;
      if (busted === 0) police.raise(1);
    });
    console.log('on scene after', first.toFixed(1), 's, arrests', busted);
    expect(first).toBeGreaterThan(0);
    expect(busted).toBeGreaterThan(0);
  });

  it('shoot at higher heat, and give up once out of sight long enough', () => {
    const { sim, police } = city(288, 540);
    run(sim, 3);
    police.raise(3);
    let low = 100;
    run(sim, 60, () => ({}), () => {
      low = Math.min(low, sim.player.a.hp);
      if (sim.player.a.dead) return;
    });
    console.log('level', police.level, 'units', police.units.length, 'player low', Math.round(low), 'dead', sim.player.a.dead);
    expect(low).toBeLessThan(60);
    const b = city(288, 540);
    b.sim.player.a.invulnerable = true;
    run(b.sim, 2);
    b.police.raise(2);
    b.sim.player.place(519, 690, 0);
    b.police.last.x = 288;
    b.police.last.z = 540;
    run(b.sim, 60);
    console.log('after hiding: level', b.police.level, 'units left', b.police.units.length);
    expect(b.police.level).toBe(0);
  });

  it('bring tactical teams and a helicopter at the top level', () => {
    const { sim, police } = city(288, 540);
    sim.player.a.invulnerable = true;
    run(sim, 2);
    let heavy = false;
    let heli = false;
    run(sim, 70, () => ({}), () => {
      police.raise(5);
      heavy = heavy || police.units.some((u) => u.heavy);
      heli = heli || (police.heli?.sees ?? false);
    });
    console.log('heavy', heavy, 'heli saw player', heli, 'units', police.units.length, 'actors', sim.actors.length);
    expect(heavy).toBe(true);
    expect(heli).toBe(true);
    const h = police.heli;
    h?.damage(5000);
    run(sim, 12);
    expect(police.heli).not.toBe(h);
  });
});

describe('blame', () => {
  it('for a burning fuel drum goes to whoever set it off', () => {
    const { sim, police } = city(288, 540);
    const drum = sim.world.statics.find((s) => s.def.volatile && !s.gone);
    if (!drum) throw new Error('No fuel drum in the city');
    const other = sim.world.statics.find((s) => s.def.volatile && !s.gone && s !== drum && Math.hypot(s.x - drum.x, s.z - drum.z) > 40);
    if (!other) throw new Error('Only one fuel drum in the city');
    let blamed = 0;
    sim.systems.push({ update: () => undefined, onCrime: () => void blamed++ });
    // Knocked over by traffic, with nobody the player knows at the wheel.
    sim.world.snap(drum, 9, 0, null);
    run(sim, 2);
    expect(drum.gone).toBe(true);
    expect(blamed).toBe(0);
    expect(police.level).toBe(0);
    sim.world.snap(other, 9, 0, sim.player.a);
    run(sim, 2);
    expect(blamed).toBeGreaterThan(0);
  });
});
