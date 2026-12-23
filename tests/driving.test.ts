import { describe, expect, it } from 'vitest';
import { buildCars, type CarId } from '../src/game/cars';
import { bump, Vehicle, type CarHooks } from '../src/game/vehicle';
import { Actor } from '../src/game/actor';
import { CAST } from '../src/game/looks';
import { World } from '../src/world/world';

const world = new World();
for (const step of world.build(null)) void step;
const cars = buildCars();
const ids = Object.keys(cars) as CarId[];
const DT = 1 / 60;

function hooks(): CarHooks & { crashes: number; blasts: number } {
  const h = { crashes: 0, blasts: 0, debris: () => undefined, crash: () => void h.crashes++, explode: () => void h.blasts++ };
  return h;
}

/** Harbour yard road: a long straight with nothing on it. */
function spawn(id: CarId, x = 280, z = 200, yaw = 0): Vehicle {
  const v = new Vehicle(cars[id], cars[id].rows[0]).put(world, x, z, yaw);
  v.driver = new Actor(CAST.mara, 'player');
  return v;
}

describe('driving', () => {
  it.each(ids)('%s accelerates, brakes and stays on the ground', (id) => {
    const v = spawn(id);
    const h = hooks();
    v.ctl.throttle = 1;
    let t = 0;
    while (v.z < 262 && t < 12) {
      v.step(world, DT, h);
      t += DT;
    }
    const top = v.speed;
    expect(top).toBeGreaterThan(9);
    expect(Math.abs(v.x - 280)).toBeLessThan(1);
    const from = v.z;
    v.ctl.throttle = -1;
    while (v.speed > 0.8 && t < 24) {
      v.step(world, DT, h);
      t += DT;
    }
    console.log(id, 'speed', top.toFixed(1), 'm/s in', t.toFixed(1), 's, stops in', (v.z - from).toFixed(1), 'm, crashes', h.crashes, 'y', v.y.toFixed(2));
    expect(v.z - from).toBeLessThan(60);
    expect(Number.isFinite(v.x + v.y + v.z + v.yaw)).toBe(true);
  });

  it('turns right when steering right', () => {
    const v = spawn('marlin', 376, 560, 0);
    const h = hooks();
    v.ctl.throttle = 0.6;
    for (let i = 0; i < 60; i++) v.step(world, DT, h);
    v.ctl.steer = 1;
    for (let i = 0; i < 40; i++) v.step(world, DT, h);
    expect(v.yaw).toBeLessThan(-0.2);
  });

  it('is stopped and dented by a wall without passing through', () => {
    const v = spawn('marlin', 232, 742, Math.PI);
    const h = hooks();
    v.ctl.throttle = 1;
    for (let i = 0; i < 60 * 14; i++) v.step(world, DT, h);
    expect(h.crashes).toBeGreaterThan(0);
    expect(v.hp).toBeLessThan(v.spec.hp);
    expect(world.isBlocked(Math.floor(v.x), Math.floor(v.z))).toBe(false);
  });

  it('shares momentum between two cars', () => {
    const a = spawn('bulwark', 280, 200, 0);
    const b = spawn('moth', 280, 209, 0);
    const h = hooks();
    a.vz = 18;
    for (let i = 0; i < 60; i++) {
      a.step(world, DT, h);
      b.step(world, DT, h);
      bump(a, b, h);
    }
    expect(b.vz).toBeGreaterThan(4);
    expect(b.z).toBeGreaterThan(a.z + 3);
    expect(h.crashes).toBeGreaterThan(0);
  });

  it('burns and blows up once when wrecked', () => {
    const v = spawn('marlin');
    const h = hooks();
    v.damage(v.spec.hp * 0.95, null);
    for (let i = 0; i < 60 * 9; i++) v.step(world, DT, h);
    expect(v.dead).toBe(true);
    expect(h.blasts).toBe(1);
  });
});
