import { dist2 } from '../core/math';
import { DISTRICT, DISTRICT_NAMES } from '../world/plan';
import type { Npc } from './brain';
import type { CarId } from './cars';
import { CAR_SCALE } from './cars';
import type { WeaponId } from './guns';
import { Hunter } from './hunter';
import { CAST, CROWDS } from './looks';
import type { Mission, Script, Story } from './story';
import type { Vehicle } from './vehicle';

type Gang = 'tollmen' | 'dockers' | 'guards';
const TEAM = { tollmen: 'gang', dockers: 'gang', guards: 'guard' } as const;
const { TALLOW, MERIDIAN, LANTERN, SLIPS, KILN, SALTGATE } = DISTRICT;

interface SquadOptions {
  hp?: number;
  armor?: number;
  skill?: number;
  /** Point they face while unaware. */
  face?: { x: number; z: number };
  leash?: number;
  sight?: number;
  /** Already knows where the player is. */
  awake?: boolean;
}

/** Puts a group of enemies on the nearest clear ground to each point. */
export function squad(s: Story, gang: Gang, list: [number, number, WeaponId][], o: SquadOptions = {}): Npc[] {
  const { sim } = s;
  const p = sim.player.a;
  return s.foes(list.map(([x, z, gun], i) => {
    const at = sim.nav.free(x, z, 8) ?? { x, z };
    const f = o.face ?? p;
    const n = sim.fighter(CROWDS[gang][(i * 5 + Math.floor(x)) % CROWDS[gang].length], TEAM[gang], at.x, at.z, Math.atan2(f.x - at.x, f.z - at.z), gun, o.hp ?? 85, o.armor ?? 0);
    n.skill = o.skill ?? 0.3;
    n.sight = o.sight ?? 40;
    if (o.leash) n.leash = o.leash;
    if (o.awake) n.alert(p, p.x, p.z);
    return n;
  }));
}

/** Parks a vehicle at the closest place where it fits. */
export function park(s: Story, id: CarId, x: number, z: number, yaw: number, look = 0): Vehicle {
  const { sim } = s;
  const spec = sim.specs[id];
  const hl = (spec.model.sz / 2) * CAR_SCALE + 0.3;
  const hw = spec.hw + 0.3;
  const fits = (px: number, pz: number): boolean => {
    for (let a = -hl; a <= hl; a += 0.7) for (let b = -hw; b <= hw; b += 0.7) {
      if (sim.world.isBlocked(px + Math.sin(yaw) * a + Math.cos(yaw) * b, pz + Math.cos(yaw) * a - Math.sin(yaw) * b)) return false;
    }
    return !sim.cars.some((c) => dist2(c.x, c.z, px, pz) < hl + c.spec.hl);
  };
  for (let r = 0; r < 14; r++) for (let k = 0; k < Math.max(1, r * 6); k++) {
    const w = (k / Math.max(1, r * 6)) * Math.PI * 2;
    const px = x + Math.sin(w) * r;
    const pz = z + Math.cos(w) * r;
    if (fits(px, pz)) return s.vehicle(id, px, pz, yaw, look);
  }
  return s.vehicle(id, x, z, yaw, look);
}

/** A carload of enemies set off from the road network, a good distance away and out of sight. */
function pursuers(s: Story, gang: Gang, id: CarId, guns: WeaponId[], skill = 0.35, near = 60): Hunter {
  const { sim } = s;
  const { nodes } = sim.world.plan;
  const p = sim.player.a;
  const c = sim.cam;
  let best = nodes[0];
  let low = Infinity;
  for (const n of nodes) {
    const d = dist2(n.x, n.z, p.x, p.z);
    if (d < near || sim.cars.some((v) => dist2(v.x, v.z, n.x, n.z) < 7)) continue;
    const front = (n.x - c.x) * Math.sin(c.yaw) + (n.z - c.z) * Math.cos(c.yaw) > 0 && d < 130 ? 70 : 0;
    if (d + front < low) {
      low = d + front;
      best = n;
    }
  }
  const h = new Hunter(sim, id, best.x, best.z, Math.atan2(p.x - best.x, p.z - best.z), CROWDS[gang], TEAM[gang], guns);
  h.skill = skill;
  return s.chaser(h);
}

const hunted = (h: Hunter): boolean => h.beaten;

/** Waits for everyone in some cars to be dealt with, wherever they end up. */
function* finish(s: Story, text: string, list: Hunter[]): Script {
  s.aimAt({ kind: 'fight', text });
  while (!list.every(hunted)) {
    const h = list.find((k) => !k.beaten) as Hunter;
    const a = h.crew.find((k) => !k.dead);
    if (a) {
      s.goal.x = a.x;
      s.goal.z = a.z;
    }
    s.goal.foes = h.out.filter((n) => !n.a.dead);
    // Give up on anyone left far behind.
    const p = s.sim.player.a;
    if (dist2(h.v.x, h.v.z, p.x, p.z) > 190 && h.out.length === 0) for (const k of h.crew) s.sim.removeActor(k);
    yield;
  }
  s.clearGoal();
}

function near(s: Story, id: string, dx = 0, dz = 0): { x: number; z: number } {
  const p = s.place(id);
  return s.sim.nav.free(p.x + dx, p.z + dz, 8) ?? p;
}

/** Floor height of Crane's office, above the cold store. */
function upstairs(s: Story): number {
  const d = s.place('craneDesk');
  return s.sim.world.support(d.x, d.z, 0.2, 4.9, 2);
}

const door = { x: 217, z: 436.5, yaw: 0 };

// 1. First Light

const firstLight: Mission = {
  id: 'first', title: 'First Light', sub: 'Mara comes home', start: 'garage', label: 'Go home', reward: 250,
  stages: [
    {
      name: 'The ferry', hour: 5.75, at: { x: 232, z: 742, yaw: Math.PI },
      setup: (s) => {
        s.vars.truck = park(s, 'lineman', 246, 733, -Math.PI / 2);
        s.sim.player.give('wrench', 0);
        s.sim.player.hold('wrench');
      },
      *run(s) {
        const p = s.sim.player.a;
        const truck = s.vars.truck as Vehicle;
        s.fade = s.fadeTo = 1;
        s.startScene();
        s.look(300, 24, 900, 238, 6, 790, 46);
        yield* s.wait(0.6);
        yield* s.title('HARBOR DARK', 'Port Calder. Six years after the eleven minutes.', 3.6);
        s.fadeTo = 0;
        s.meanwhile(s.glide([312, 20, 905, 236, 8, 800, 46], [268, 9, 846, 236, 5, 780, 44], 9));
        yield* s.say('mara', 'Six years. They kept my licence, my tools and my good name.');
        yield* s.say('mara', 'They let me have the wrench back.', 0.6);
        s.meanwhile(s.glide([p.x + 3.4, p.y + 1.2, p.z + 5.2, p.x, p.y + 1.4, p.z, 44], [p.x + 1.8, p.y + 1.7, p.z - 2.6, p.x, p.y + 1.5, p.z, 40], 11));
        p.gesture = 'phone';
        yield* s.say('teo', 'You off the boat? You\'re early.');
        yield* s.say('mara', 'I\'ve been early for six years, Teo.');
        yield* s.say('teo', 'Truck\'s by the ticket hall. Keys where they always were. Come home, Mara.', 0.3);
        s.endScene();
        yield* s.enter_('Get in the Lineman truck', truck);
        s.meanwhile((function* (): Script {
          yield* s.wait(4);
          yield* s.say('june', 'It is six in the morning on Night Desk, eighty-eight point one. I\'m June Abara, and if you\'re awake, you and I have that in common.');
          yield* s.say('june', 'Six years ago this week the city went dark for eleven minutes. Nine people died on the fourth floor of St. Odile\'s.');
          yield* s.say('june', 'I read their names every year. I\'ll stop when somebody tells me why.');
          yield* s.wait(0.8);
          yield* s.say('mara', 'I know their names, June. All nine.');
        })());
        yield* s.go('Drive to Teo\'s garage on Tallow Row', door.x, door.z, 17, true);
      },
    },
    {
      name: 'Tallow Row', hour: 6.4, at: { x: 224, z: 444, yaw: -Math.PI / 2 },
      setup: (s) => {
        s.sim.player.give('wrench', 0);
        s.sim.player.hold('wrench');
      },
      *run(s) {
        const { sim } = s;
        const p = sim.player;
        const teo = s.cast('teo', 213.5, 435.5, 0);
        const foes = squad(s, 'tollmen', [[214, 438.5, 'wrench'], [216, 439.5, 'wrench'], [211, 439, 'wrench']], { hp: 70, face: teo });
        for (const n of foes) n.mode = 'hold';
        s.startScene();
        p.leave(true);
        const at = sim.nav.free(221, 440.5, 5) ?? { x: 221, z: 440 };
        p.place(at.x, at.z, Math.atan2(214 - at.x, 438 - at.z));
        s.look(221, 3, 446, 213, 1.4, 437, 44);
        yield* s.say('tollman', 'Toll is Friday, grease monkey. This is the late fee.');
        yield* s.say('teo', 'I paid Friday. You signed for it.');
        s.look(p.a.x + 0.9, p.a.y + 1.8, p.a.z + 1.9, 213.5, 1.2, 437.5, 48);
        yield* s.say('tollman', 'And who is this supposed to be?');
        yield* s.say('mara', 'Line crew. I\'m here about a fault.', 0.2);
        s.endScene();
        for (const n of foes) {
          n.mode = 'idle';
          n.alert(p.a, p.a.x, p.a.z);
        }
        p.hold('wrench');
        sim.emit({ type: 'toast', text: 'Left mouse swings the wrench', tone: 'info' });
        yield* s.fight('Send the Tollmen away', foes);
        yield* s.say('teo', 'That\'s their pistol, not mine. Take it. There\'ll be more of them.');
        p.give('kestrel', 75);
        p.hold('kestrel');
        sim.emit({ type: 'toast', text: 'Hold right mouse to aim, C to crouch, R to reload', tone: 'info' });
        const h = pursuers(s, 'tollmen', 'marlin', ['kestrel', 'kestrel', 'kestrel'], 0.15, 45);
        yield* finish(s, 'Hold the street', [h]);
        yield* s.wait(1.2);
      },
    },
    {
      name: 'Home', hour: 6.8, at: { x: 217, z: 441, yaw: Math.PI },
      *run(s) {
        const { sim } = s;
        yield* s.black(true);
        s.startScene();
        sim.player.leave(true);
        const teo = s.cast('teo', 215.4, 437.4, 0.6);
        sim.player.place(217, 439.2, Math.PI);
        const p = sim.player.a;
        p.yaw = Math.atan2(teo.x - p.x, teo.z - p.z);
        s.look(221, 2.4, 442.6, 215.8, 1.3, 438, 42);
        yield* s.black(false);
        yield* s.talk([
          ['teo', 'You swing that thing like you never left.'],
          ['mara', 'They had me on laundry. Wet sheets are heavier.'],
          ['teo', 'I kept your room. Kept the lights on.'],
          ['mara', 'All of them, by the look of it. In the daytime.'],
          ['teo', 'I don\'t do so well in the dark any more.'],
          ['mara', 'I never signed that order, Teo.'],
          ['teo', 'I know you didn\'t.'],
          ['mara', 'Then somebody signed it for me. I want to know what they were paid.'],
          ['teo', 'Odette Crane\'s hiring drivers. Nothing lands in this harbor without her hearing the splash. Start there.'],
        ]);
        s.endScene();
      },
    },
  ],
};

// 2. Dead Weight

const deadWeight: Mission = {
  id: 'weight', title: 'Dead Weight', sub: 'A driver for Odette Crane', start: 'garage', label: 'Take Crane\'s job', reward: 900,
  stages: [
    {
      name: 'The call', hour: 17.2, at: { x: 219, z: 442, yaw: 0 },
      setup: (s) => void (s.vars.ride = park(s, 'lineman', 226, 446, Math.PI / 2)),
      *run(s) {
        const gate = s.place('yardGate');
        s.meanwhile(s.talk([
          ['crane', 'Miss Quill. You drive and you don\'t talk. Mr. Marsh tells me both are true.'],
          ['mara', 'One of them is.'],
          ['crane', 'The Tollmen are sitting in my container yard, on top of my truck. I would like it at my cold store before dark.'],
          ['crane', 'What happens to the Tollmen is weather, as far as I\'m concerned.'],
        ]));
        yield* s.go('Drive to the container yard', gate.x, gate.z, 15);
      },
    },
    {
      name: 'The yard', hour: 17.7, at: { x: 330, z: 641, yaw: 0 },
      *run(s) {
        const mid = s.place('yardMid');
        const first = squad(s, 'tollmen', [[344, 668, 'kestrel'], [352, 676, 'hornet'], [364, 672, 'kestrel'], [370, 690, 'dockhand'], [384, 676, 'kestrel'], [388, 694, 'hornet']], { skill: 0.25, face: { x: 332, z: 650 } });
        const g = s.sim.nav.free(334, 655, 5) ?? { x: 334, z: 655 };
        s.sim.drop('gun', g.x, g.z, 64, 'hornet', Infinity);
        s.sim.drop('armor', g.x + 1.2, g.z, 50, undefined, Infinity);
        yield* s.say('foreman', 'Crane\'s driver? There\'s a Hornet by the gate. You\'ll want it.');
        yield* s.fight('Clear the container yard', first);
        yield* s.say('tollman', 'She sent ONE? Get in there!');
        const second = squad(s, 'tollmen', [[mid.x + 26, mid.z + 14, 'dockhand'], [mid.x + 30, mid.z - 8, 'hornet'], [mid.x + 34, mid.z + 4, 'kestrel'], [mid.x + 28, mid.z + 22, 'kestrel']], { skill: 0.3, awake: true });
        yield* s.fight('Second crew coming in from the east', second);
        const y = s.place('yardTruck');
        s.vars.truck = park(s, 'drayman', y.x, y.z, y.yaw);
        yield* s.enter_('Get in Crane\'s truck', s.vars.truck as Vehicle);
      },
    },
    {
      name: 'Cold chain', hour: 18.2, at: { x: 376, z: 690, yaw: 0 },
      setup: (s) => {
        const y = s.place('yardTruck');
        s.vars.truck = park(s, 'drayman', y.x, y.z, y.yaw);
        s.sim.player.sit(s.vars.truck as Vehicle);
      },
      *run(s) {
        const truck = s.vars.truck as Vehicle;
        truck.hp = truck.spec.hp * 2.4;
        const to = s.place('coldstore');
        const cars: Hunter[] = [];
        s.meanwhile((function* (): Script {
          yield* s.wait(5);
          cars.push(pursuers(s, 'tollmen', 'ox', ['kestrel', 'hornet'], 0.25, 50));
          yield* s.say('tollman', 'That\'s OUR weight you\'re hauling, line girl!');
          yield* s.wait(7);
          cars.push(pursuers(s, 'tollmen', 'marlin', ['kestrel', 'kestrel'], 0.25, 50));
          yield* s.say('crane', 'Do mind the corners. It\'s mostly haddock and it holds a grudge.');
        })());
        yield* s.go('Drive the truck to the cold store', to.x, to.z + 8, 13, true, truck);
        const close = cars.filter((h) => !h.beaten && dist2(h.v.x, h.v.z, truck.x, truck.z) < 70);
        if (close.length > 0) yield* finish(s, 'Deal with whoever followed you', close);
      },
    },
    {
      name: 'Stars', hour: 18.9, at: { x: 519, z: 722, yaw: Math.PI },
      *run(s) {
        yield* s.black(true);
        const { sim } = s;
        s.startScene();
        sim.player.leave(true);
        const at = near(s, 'coldstore', 0, 5);
        const crane = s.cast('crane', at.x, at.z, 0);
        const m = sim.nav.free(at.x + 0.4, at.z + 2.1, 4) ?? at;
        sim.player.place(m.x, m.z, Math.PI);
        sim.player.a.yaw = Math.atan2(crane.x - m.x, crane.z - m.z);
        s.look(m.x + 4, 2.6, m.z + 2.4, at.x, 1.4, at.z + 1, 42);
        yield* s.black(false);
        yield* s.talk([
          ['crane', 'On time, and only slightly on fire.'],
          ['mara', 'You run this harbor. You were running it six years ago.'],
          ['crane', 'I was standing right there on that dock. You\'d be amazed how many stars there are, once somebody switches off a city.'],
          ['mara', 'Nine people never got to look.'],
          ['crane', 'No. I don\'t suppose they did.'],
          ['crane', 'Take your money, Miss Quill. And stop pulling on wires. You of all people should know what\'s on the other end.'],
        ]);
        s.endScene();
        sim.player.give('dockhand', 28);
        sim.emit({ type: 'toast', text: 'The foreman left you a Dockhand 12', tone: 'good' });
      },
    },
  ],
};

// 3. Hold the Line

const GRIDS: { id: string; lights: number[]; back: string }[] = [
  { id: 'subA', lights: [KILN, TALLOW], back: 'I can see Tallow Row from my window. I can see it!' },
  { id: 'subC', lights: [LANTERN, MERIDIAN], back: 'The market just came back. Somebody\'s cheering down there. Keep going.' },
  { id: 'subB', lights: [SALTGATE, SLIPS], back: 'Saltgate\'s lit. Whoever you are, there are people crying in this studio.' },
];

const holdTheLine: Mission = {
  id: 'line', title: 'Hold the Line', sub: 'Three substations. One hospital.', start: 'garage', label: 'Check on Teo', reward: 1200,
  stages: [
    {
      name: 'Dark', hour: 22.2, at: { x: 217, z: 441, yaw: Math.PI },
      setup: (s) => void (s.vars.ride = park(s, 'marlin', 226, 446, Math.PI / 2, 3)),
      *run(s) {
        const { sim } = s;
        const p = sim.player.a;
        const teo = s.cast('teo', 215.4, 437.4, 0.6);
        s.startScene();
        p.yaw = Math.atan2(teo.x - p.x, teo.z - p.z);
        s.look(222, 2.4, 444, 215.8, 1.3, 438, 44);
        yield* s.black(false);
        yield* s.say('teo', 'Crane paid you? In actual money? I should have learned to dr--');
        s.look(262, 46, 520, 250, 6, 420, 58);
        for (const d of [SALTGATE, SLIPS, LANTERN, MERIDIAN, KILN, TALLOW]) {
          s.power(0, d);
          sim.sound.flat('powerDown', 0.5, 0.8 + d * 0.05);
          yield* s.wait(0.42);
        }
        yield* s.wait(0.7);
        teo.gesture = 'cower';
        s.look(218.6, 1.2, 439.6, teo.x, 0.9, teo.z, 40);
        yield* s.say('teo', 'No. No, no, no. Mara. MARA.');
        yield* s.say('mara', 'Breathe. Three substations tripped, one after another. That isn\'t a fault. That\'s a hand on a lever.');
        yield* s.say('june', 'This is Night Desk, running off a car battery. St. Odile\'s is on backup and backup has six minutes in it. If you know how to do this, please, please be awake.');
        s.endScene();
      },
    },
    {
      name: 'Three breakers', hour: 22.3, at: { x: 217, z: 441, yaw: 0 },
      setup: (s) => void (s.vars.ride = park(s, 'marlin', 226, 446, Math.PI / 2, 3)),
      *run(s) {
        const { sim } = s;
        s.power(0, SALTGATE, SLIPS, LANTERN, MERIDIAN, KILN, TALLOW);
        s.timer = sim.settings.difficulty === 'hard' ? 320 : 380;
        s.timerText = 'St. Odile\'s went quiet at the end of the sixth minute.';
        const sites = GRIDS.map((g, i) => {
          const c = s.place(g.id);
          const at = sim.nav.free(c.x, c.z, 9) ?? c;
          const foes = squad(s, 'tollmen', i === 1 ? [[c.x - 6, c.z + 5, 'hornet'], [c.x + 6, c.z + 4, 'kestrel'], [c.x, c.z + 8, 'dockhand']] : [[c.x - 6, c.z + 4, 'kestrel'], [c.x + 6, c.z + 5, 'hornet'], [c.x + 1, c.z - 6, 'kestrel']], { skill: 0.32, leash: 20 });
          const site = { ...g, x: at.x, z: at.z, foes, done: false };
          s.spot(at.x, at.z, 2.6, 'Close the breaker', () => {
            site.done = true;
            s.power(1, ...g.lights);
            sim.sound.flat('powerUp', 0.9);
            sim.fx.flash(at.x, 2, at.z, 14, 1.4, 3, 4, 0.4, 1.4);
            sim.emit({ type: 'toast', text: g.lights.map((d) => DISTRICT_NAMES[d]).join(' and ') + ' restored', tone: 'good' });
          }, () => !site.done && foes.every((n) => n.a.dead));
          return site;
        });
        for (;;) {
          const left = sites.filter((k) => !k.done);
          if (left.length === 0) break;
          const p = sim.player.a;
          const next = left.reduce((a, b) => (dist2(a.x, a.z, p.x, p.z) < dist2(b.x, b.z, p.x, p.z) ? a : b));
          const count = '  ' + (3 - left.length) + '/3';
          s.aimAt({ kind: 'go', text: 'Reach the nearest dead substation' + count, x: next.x, z: next.z, r: 24 });
          yield* s.until(() => dist2(p.x, p.z, next.x, next.z) < 24 || next.done);
          yield* s.fight('Clear the substation', next.foes);
          s.aimAt({ kind: 'use', text: 'Close the breaker' + count, x: next.x, z: next.z, r: 2.6 });
          yield* s.until(() => next.done);
          s.meanwhile(s.say('june', next.back));
        }
        s.timer = -1;
        s.clearGoal();
        yield* s.wait(3.5);
        const h = near(s, 'hospital', 0, 13);
        yield* s.go('Go to St. Odile\'s', h.x, h.z, 8);
      },
    },
    {
      name: 'Fourth floor', hour: 22.9, at: { x: 233, z: 524, yaw: Math.PI },
      *run(s) {
        yield* s.black(true);
        const { sim } = s;
        s.startScene();
        sim.player.leave(true);
        const h = near(s, 'hospital', 0, 13);
        const abel = s.cast('abel', h.x, h.z, 0);
        const m = sim.nav.free(h.x + 0.5, h.z + 2, 4) ?? h;
        sim.player.place(m.x, m.z, Math.PI);
        sim.player.a.yaw = Math.atan2(abel.x - m.x, abel.z - m.z);
        s.look(m.x + 3.6, 2.5, m.z + 2.2, h.x, 1.4, h.z + 0.8, 42);
        yield* s.black(false);
        yield* s.talk([
          ['abel', 'Generator had ninety seconds left. I was counting.'],
          ['abel', 'I know your face. It sat on my kitchen table for a year.'],
          ['mara', 'Mr. Orr.'],
          ['abel', 'Lily was four days old. Fourth floor.'],
          ['mara', 'I didn\'t sign it. I know that\'s what I would say if I had.'],
          ['abel', 'Somebody just drove across a dark city getting shot at, so that floor could keep its lights. People who\'d do that don\'t do the other thing.'],
          ['abel', 'So who did?'],
          ['mara', 'I\'m going to find out.'],
          ['abel', 'Then talk to the radio woman, up on Kiln Hill. Her mother had the next bed.'],
        ]);
        s.endScene();
        sim.player.give('warden', 90);
        sim.emit({ type: 'toast', text: 'You kept a Warden AR from the substations', tone: 'good' });
      },
    },
  ],
};

// 4. Paper Trail

const paperTrail: Mission = {
  id: 'paper', title: 'Paper Trail', sub: 'What Halden Power keeps on file', start: 'radio', label: 'Meet June Abara', reward: 1500,
  stages: [
    {
      name: 'Night Desk', hour: 10.2, at: { x: 142, z: 166, yaw: Math.PI },
      setup: (s) => void (s.vars.ride = park(s, 'ox', 150, 172, 0, 1)),
      *run(s) {
        const { sim } = s;
        yield* s.black(true);
        s.startScene();
        sim.player.leave(true);
        const r = near(s, 'radio', 0, 3);
        const june = s.cast('june', r.x, r.z, 0);
        const m = sim.nav.free(r.x + 0.6, r.z + 2, 4) ?? r;
        sim.player.place(m.x, m.z, Math.PI);
        const p = sim.player.a;
        p.yaw = Math.atan2(june.x - m.x, june.z - m.z);
        s.look(m.x + 4.2, p.y + 2.8, m.z + 3.4, r.x, p.y + 1.5, r.z, 46);
        yield* s.black(false);
        yield* s.talk([
          ['june', 'You\'re shorter than your mugshot.'],
          ['mara', 'You\'re kinder than your show.'],
          ['june', 'Halden Power keeps paper. Every outage, every fault, every cheque. Tonight it all goes from the north depot to a shredder.'],
          ['mara', 'What am I looking for?'],
          ['june', 'My mother. I want to see what she cost.'],
        ]);
        s.endScene();
        const g = s.place('depotGate');
        yield* s.go('Go to the Halden depot', g.x, g.z + 8, 14);
      },
    },
    {
      name: 'The depot', hour: 10.8, at: { x: 423, z: 190, yaw: Math.PI },
      *run(s) {
        const y = s.place('depotYard');
        const v = s.place('depotVan');
        const van = park(s, 'courier', v.x, v.z, v.yaw);
        van.hp = van.spec.hp * 1.7;
        s.vars.van = van;
        squad(s, 'guards', [[y.x - 8, y.z + 10, 'warden'], [y.x + 9, y.z + 6, 'hornet'], [y.x + 2, y.z - 8, 'warden'], [y.x + 18, y.z - 4, 'kestrel'], [y.x - 14, y.z - 10, 'hornet']], { skill: 0.34, armor: 15, sight: 26, face: { x: y.x, z: y.z + 40 } });
        s.meanwhile(s.say('june', 'The grey van. Quietly, loudly, I don\'t mind. I\'m a radio host, not your mother.'));
        yield* s.enter_('Steal the records van', van);
      },
    },
    {
      name: 'Loose pages', hour: 11, at: { x: 423, z: 190, yaw: 0 },
      setup: (s) => {
        const van = park(s, 'courier', 423, 190, 0);
        van.hp = van.spec.hp * 1.7;
        s.vars.van = van;
        s.sim.player.sit(van);
      },
      *run(s) {
        const van = s.vars.van as Vehicle;
        s.police.cap = 2;
        s.police.raise(2);
        s.meanwhile(s.talk([
          ['sallow', 'All units. Grey courier van, Halden plates. The driver is an old friend of mine.'],
          ['sallow', 'I\'d like her alive. Mostly.'],
        ]));
        s.aimAt({ kind: 'lose', text: 'Lose the police' });
        while (s.police.level > 0) {
          if (van.dead || van.sunk > 3) s.lose('fail', 'MISSION FAILED', 'Nine years of paper, gone up in smoke.');
          yield;
        }
        s.police.cap = 0;
        s.clearGoal();
        const to = near(s, 'radio', 0, 8);
        yield* s.go('Take the van to June', to.x, to.z, 11, true, van);
      },
    },
    {
      name: 'Forty-one', hour: 12.4, at: { x: 142, z: 168, yaw: Math.PI },
      *run(s) {
        const { sim } = s;
        yield* s.black(true);
        s.startScene();
        sim.player.leave(true);
        const r = near(s, 'radio', 0, 3);
        const june = s.cast('june', r.x, r.z, 0);
        const m = sim.nav.free(r.x - 0.6, r.z + 2, 4) ?? r;
        sim.player.place(m.x, m.z, Math.PI);
        const p = sim.player.a;
        p.yaw = Math.atan2(june.x - m.x, june.z - m.z);
        s.look(m.x - 3.8, p.y + 2.4, m.z + 2.6, r.x, p.y + 1.4, r.z, 44);
        yield* s.black(false);
        yield* s.talk([
          ['june', 'Forty-one. Forty-one faults in nine years, and every single one has an invoice.'],
          ['mara', 'They were selling outages.'],
          ['june', 'By the minute. You want a camera blind, a gate dead, a street empty? There\'s a price list. Eleven minutes is the biggest order in here. The buyer is just down as \'Lantern\'.'],
          ['mara', 'And that\'s the switching order. That\'s my name on it.'],
          ['june', 'Is that how you sign?'],
          ['mara', 'I don\'t loop my Q. I only ever did it on parts slips, to make somebody laugh.'],
          ['june', 'Make who laugh?'],
          ['mara', 'Find me Lantern, June.'],
          ['june', 'Pell Vance. A broker. Holds court in the market square after dark. Mara... who did you make laugh?'],
        ]);
        s.endScene();
      },
    },
  ],
};

// 5. Lantern

const LOOP = [[564, 456], [472, 456], [472, 364], [280, 364], [280, 548], [188, 548], [188, 640], [376, 640], [472, 640], [472, 548], [656, 548], [656, 364], [564, 364]];

const lantern: Mission = {
  id: 'lantern', title: 'Lantern', sub: 'The man who carries envelopes', start: 'square', label: 'Find Pell Vance', reward: 2000,
  stages: [
    {
      name: 'A percentage', hour: 20.4, storm: 0.55, at: { x: 602, z: 432, yaw: 0.5 },
      setup: (s) => void (s.vars.ride = park(s, 'vesper', 592, 452, -Math.PI / 2, 1)),
      *run(s) {
        const { sim } = s;
        if (!s.vars.ride || (s.vars.ride as Vehicle).dead) s.vars.ride = park(s, 'vesper', 592, 452, -Math.PI / 2, 1);
        yield* s.black(true);
        s.startScene();
        sim.player.leave(true);
        const q = near(s, 'square', 0, 12);
        const vance = s.cast('vance', q.x, q.z, 0);
        const m = sim.nav.free(q.x - 1.8, q.z + 1.2, 4) ?? q;
        sim.player.place(m.x, m.z, 0);
        const p = sim.player.a;
        p.yaw = Math.atan2(vance.x - m.x, vance.z - m.z);
        s.look(m.x - 2.4, 2.2, m.z + 3.6, q.x, 1.4, q.z, 44);
        yield* s.black(false);
        yield* s.talk([
          ['vance', 'Lantern isn\'t a person, darling. It\'s a service. Discretion, with a percentage.'],
          ['mara', 'Eleven minutes. Six years ago. Who bought them?'],
          ['vance', 'Oh, no. No, no. That one has teeth.'],
        ]);
        sim.fx.flash(q.x, 1.4, q.z, 20, 5, 5, 5, 0.5, 3);
        yield* s.black(true, 2);
        s.endScene();
      },
    },
    {
      name: 'The chase', hour: 20.6, storm: 0.6, at: { x: 588, z: 446, yaw: -Math.PI / 2 },
      setup: (s) => void (s.vars.ride = park(s, 'vesper', 592, 452, -Math.PI / 2, 1)),
      *run(s) {
        const { sim } = s;
        const p = sim.player;
        const ride = s.vars.ride as Vehicle;
        s.traffic.density = 0.6;
        if (p.car !== ride) p.sit(ride);
        // Ramming is half the point of this chase, so her car has to take it.
        ride.hp = ride.spec.hp * 3;
        s.fade = 1;
        s.fadeTo = 0;
        const h = s.chaser(new Hunter(sim, 'vesper', 566, 454, -Math.PI / 2, [CAST.vance], 'gang', ['kestrel'], 100));
        h.crew[0].invulnerable = true;
        h.route = sim.nav.lanes([...LOOP, LOOP[0]].map(([x, z]) => ({ x, z })), 2.1);
        h.pilot.follow(h.route, 27);
        const v = h.v;
        v.hp = v.spec.hp * 4.6;
        const full = v.hp;
        const stop = full * 0.3;
        sim.emit({ type: 'toast', text: 'Aim and fire from the window, or ram him', tone: 'info' });
        s.aimAt({ kind: 'chase', text: 'Stop Vance\'s car. He has to live', car: v, x: v.x, z: v.z });
        const guards: Hunter[] = [];
        const start = sim.time;
        let lost = 0;
        while (v.hp > stop && v.tyres > 1) {
          const d = dist2(v.x, v.z, p.a.x, p.a.z);
          v.burning = 0;
          h.pilot.cruise = d > 90 ? 17 : d > 45 ? 23 : 29;
          for (const w of h.pilot.ways) w.v = Math.min(w.v, h.pilot.cruise);
          s.goal.x = v.x;
          s.goal.z = v.z;
          s.goal.text = 'Stop Vance\'s car. He has to live  ' + Math.max(0, Math.round(((v.hp - stop) / (full - stop)) * 100)) + '%';
          lost = d > 240 ? lost + 1 / 60 : 0;
          if (lost > 7) s.lose('fail', 'MISSION FAILED', 'Vance got away.');
          if (guards.length < 1 && sim.time - start > 14) guards.push(pursuers(s, 'tollmen', 'marlin', ['kestrel', 'hornet'], 0.3, 55));
          yield;
        }
        h.route = null;
        h.crew[0].invulnerable = true;
        v.hp = Math.max(v.hp, v.spec.hp * 0.3);
        v.driver = null;
        s.traffic.density = 1;
        s.vars.wreck = v;
        s.clearGoal();
        yield* s.wait(1.4);
      },
    },
    {
      name: 'Teeth', hour: 20.9, storm: 0.6, at: { x: 560, z: 460, yaw: 0 },
      *run(s) {
        const { sim } = s;
        yield* s.black(true);
        s.startScene();
        const v = s.vars.wreck as Vehicle | undefined;
        const p = sim.player.a;
        const spot = sim.nav.free(v ? v.x + v.fz * 2.2 : p.x, v ? v.z - v.fx * 2.2 : p.z, 10) ?? { x: p.x, z: p.z };
        for (const h of s.hunters) for (const a of h.crew) sim.removeActor(a);
        sim.player.leave(true);
        const vance = s.cast('vance', spot.x, spot.z, 0);
        vance.gesture = 'surrender';
        const m = sim.nav.free(spot.x + 1.5, spot.z + 1.5, 5) ?? spot;
        sim.player.place(m.x, m.z, 0);
        p.yaw = Math.atan2(vance.x - m.x, vance.z - m.z);
        vance.yaw = p.yaw + Math.PI;
        s.look(m.x + 2.4, p.y + 2, m.z + 2.4, spot.x, p.y + 1.3, spot.z, 44);
        yield* s.black(false);
        yield* s.talk([
          ['vance', 'The suit! Mind the SUIT!'],
          ['mara', 'Name.'],
          ['vance', 'Crane! Odette Crane. One ship, no lights, no radar, eleven minutes. I only carried the envelope!'],
          ['mara', 'There was a hospital on that line.'],
          ['vance', 'Nobody told me that until I read it in the paper. I haven\'t slept since. I drink instead, it\'s very similar.'],
          ['mara', 'Who signed my name?'],
          ['vance', 'Halden\'s people found somebody local. Somebody cheap. Four thousand dollars.'],
          ['vance', 'You want to know who? Ask yourself who in this town sleeps with every light on.'],
        ]);
        s.look(p.x + Math.sin(p.yaw) * 1.5, p.eyeY, p.z + Math.cos(p.yaw) * 1.5, p.x, p.eyeY - 0.06, p.z, 32);
        yield* s.wait(1.8);
        yield* s.say('mara', 'Get out of Port Calder, Pell.');
        s.endScene();
      },
    },
  ],
};

// 6. Eleven Minutes

const elevenMinutes: Mission = {
  id: 'eleven', title: 'Eleven Minutes', sub: 'What Crane bought, and why', start: 'coldstore', label: 'Confront Odette Crane', reward: 2500,
  stages: [
    {
      name: 'Cold store', hour: 1.1, at: { x: 519, z: 730, yaw: Math.PI },
      *run(s) {
        const { sim } = s;
        s.power(0, SLIPS);
        sim.sound.flat('powerDown', 0.7);
        const c = s.place('coldstore');
        const i = s.place('coldstoreIn');
        s.meanwhile(s.talk([
          ['crane', 'You\'ve come to shout at me, Miss Quill. Do come up.'],
          ['crane', 'My people will try to stop you. They\'re fond of me. I\'d take it kindly if you didn\'t enjoy it.'],
        ]));
        const front = squad(s, 'dockers', [[c.x - 9, c.z + 3, 'hornet'], [c.x + 9, c.z + 3, 'dockhand'], [c.x + 3, c.z + 1, 'kestrel']], { skill: 0.4, armor: 10 });
        yield* s.fight('Get past the men outside', front);
        const inside = squad(s, 'dockers', [[i.x - 7, i.z - 2, 'dockhand'], [i.x + 7, i.z - 4, 'hornet'], [i.x - 2, i.z - 10, 'warden'], [i.x + 4, i.z - 14, 'hornet'], [i.x - 8, i.z - 15, 'kestrel'], [i.x + 8, i.z - 16, 'warden']], { skill: 0.42, armor: 15, face: { x: c.x, z: c.z + 20 } });
        yield* s.fight('Clear the cold store', inside);
        const d = s.place('craneDesk');
        const y = upstairs(s);
        s.aimAt({ kind: 'use', text: 'Take the stairs to Crane\'s office', x: d.x, z: d.z, r: 4 });
        yield* s.until(() => dist2(sim.player.a.x, sim.player.a.z, d.x, d.z) < 5 && Math.abs(sim.player.a.y - y) < 1.2);
        s.clearGoal();
      },
    },
    {
      name: 'Page nineteen', hour: 1.5, at: { x: 519, z: 690, yaw: Math.PI },
      *run(s) {
        const { sim } = s;
        yield* s.black(true);
        s.startScene();
        s.power(0, SLIPS);
        const d = s.place('craneDesk');
        const y = upstairs(s);
        const crane = s.cast('crane', d.x, d.z, 0);
        crane.y = y;
        const p = sim.player.a;
        p.x = d.x - 2.6;
        p.z = d.z + 0.2;
        p.y = sim.world.support(p.x, p.z, 0.2, y + 0.2);
        p.vx = p.vz = 0;
        p.yaw = Math.PI / 2;
        crane.yaw = -Math.PI / 2;
        s.look(p.x - 1.6, y + 2, p.z + 0.2, d.x, y + 1.3, d.z, 52);
        yield* s.black(false);
        yield* s.talk([
          ['crane', 'Forty years in the cold. It stops things going off. Not everything, as it turns out.'],
          ['mara', 'Eleven minutes. One ship.'],
          ['crane', 'My daughters were on it. So were two hundred and four other people. The port had turned them back twice. The second time, they buried nineteen at sea.'],
          ['crane', 'I asked Victor Halden for a dark harbor. He said the hospital shared the line. I said, then no.'],
          ['crane', 'A week later he told me St. Odile\'s had its own supply after all.'],
          ['mara', 'It never did.'],
          ['crane', 'I know that now. He knew it then. He just preferred the money.'],
          ['mara', 'You could have said so. Any day in six years.'],
          ['crane', 'And sent two hundred and six people back to the water? I weighed it every morning. I expect I\'ll go on weighing it.'],
          ['crane', 'Take the ledger. Every minute he sold, and to whom. Page nineteen is what he paid for your signature. I am sorry, Miss Quill.'],
        ]);
        s.look(p.x + 0.5, p.eyeY + 0.1, p.z - 1.3, p.x, p.eyeY - 0.12, p.z, 34);
        yield* s.wait(1.4);
        yield* s.say('mara', 'Four thousand dollars. T. Marsh.', 1.4);
        s.endScene();
        sim.player.give('breaker', 12);
        sim.emit({ type: 'toast', text: 'Crane\'s men left a Breaker 40 on the table', tone: 'good' });
      },
    },
  ],
};

// 7. Signature

const signature: Mission = {
  id: 'signature', title: 'Signature', sub: 'The man who sleeps with the lights on', start: 'garage', label: 'Go home', reward: 3000,
  stages: [
    {
      name: 'Oranges', hour: 3.9, at: { x: 217, z: 441, yaw: Math.PI },
      *run(s) {
        const { sim } = s;
        yield* s.black(true);
        s.startScene();
        sim.player.leave(true);
        const teo = s.cast('teo', 215.4, 437.4, 0.6);
        sim.player.place(217, 439.2, Math.PI);
        const p = sim.player.a;
        p.yaw = Math.atan2(teo.x - p.x, teo.z - p.z);
        s.look(221.4, 2.4, 443, 215.8, 1.3, 438, 42);
        yield* s.black(false);
        yield* s.talk([
          ['teo', 'You\'re up late.'],
          ['mara', 'Every light in the building is on, Teo.'],
          ['teo', 'You\'ve got the book.'],
          ['mara', 'Page nineteen.'],
          ['teo', 'They said it was a form. Planned works. You\'d forgotten to sign, the crew would lose its overtime. Four thousand, for a favour.'],
          ['mara', 'You looped the Q.'],
          ['teo', 'I heard it on June\'s show. Nine. And I looked at the money, and I bought a lift with it. That lift. It\'s right there. I use it every day.'],
          ['mara', 'You came every month. You brought me oranges.'],
          ['teo', 'Every month I practised saying it in the car park.'],
        ]);
        s.look(214, 1.8, 441, 236, 1.6, 450, 50);
        sim.fx.flash(232, 1.4, 448, 30, 5, 4.6, 4, 0.7, 4);
        yield* s.say('roke', 'Miss Quill. Ansel Roke, Halden Security. You have a book that belongs to my employer. I\'ll count to eleven. Seems about right.');
        s.endScene();
      },
    },
    {
      name: 'The siege', hour: 4.1, at: { x: 215, z: 438, yaw: 0 },
      *run(s) {
        const { sim } = s;
        const p = sim.player.a;
        const teo = s.cast('teo', 212.6, 437, 0);
        teo.gun = { id: 'dockhand', clip: 7, reserve: 9999, up: [] };
        const ally = sim.fighterFrom(teo);
        ally.leash = 6;
        ally.sight = 55;
        ally.skill = 0.3;
        s.traffic.on = false;
        sim.drop('armor', 211, 439.5, 100, undefined, Infinity);
        sim.drop('health', 210, 438.6, 60, undefined, Infinity);
        sim.drop('health', 219, 438.8, 60, undefined, Infinity);
        sim.drop('gun', 220.4, 438.8, 90, 'warden', Infinity);
        const wave = function* (text: string, list: [number, number, WeaponId][], skill: number): Script {
          yield* s.fight(text, squad(s, 'guards', list, { skill, armor: 25, awake: true, face: p }));
          yield* s.wait(1.4);
        };
        yield* wave('Hold the garage', [[238, 452, 'warden'], [242, 446, 'hornet'], [190, 450, 'hornet'], [196, 456, 'warden']], 0.38);
        s.meanwhile(s.say('teo', 'More of them, by the bakery! Mara, I\'m so sorry!'));
        yield* wave('Hold the garage', [[244, 458, 'warden'], [250, 450, 'dockhand'], [184, 452, 'hornet'], [230, 466, 'warden'], [206, 466, 'hornet']], 0.42);
        s.meanwhile(s.say('roke', 'Nine... ten... I do hate it when people make me count.'));
        const h = pursuers(s, 'guards', 'bulwark', ['warden', 'warden', 'dockhand', 'hornet'], 0.45, 55);
        for (const a of h.crew) a.armor = 30;
        yield* finish(s, 'Stop the Bulwark', [h]);
        yield* s.wait(1.2);
      },
    },
    {
      name: 'Page nineteen', hour: 5.2, at: { x: 217, z: 441, yaw: Math.PI },
      *run(s) {
        const { sim } = s;
        yield* s.black(true);
        s.startScene();
        sim.player.leave(true);
        const teo = s.cast('teo', 215.4, 437.4, 0.6);
        teo.gesture = 'sit';
        sim.player.place(217, 439.2, Math.PI);
        const p = sim.player.a;
        p.yaw = Math.atan2(teo.x - p.x, teo.z - p.z);
        s.look(220, 1.8, 441.6, 215.6, 1.1, 437.8, 42);
        yield* s.black(false);
        yield* s.say('teo', 'Say something. Please. Shout, even.');
        const n = yield* s.decide('What happens to Teo?', [
          { label: 'Help me finish it.', note: 'He comes with you, and answers for it after.' },
          { label: 'Go. Before it gets light.', note: 'He leaves Port Calder. You go on alone.' },
        ]);
        s.forgave = n === 0;
        if (s.forgave) {
          yield* s.talk([
            ['mara', 'I\'m not going to tell you it\'s all right.'],
            ['teo', 'No.'],
            ['mara', 'You\'re going to say it out loud. On her show. With your name on it.'],
            ['teo', 'I will. I swear I will.'],
            ['mara', 'First, you\'re going to drive.'],
          ]);
        } else {
          yield* s.talk([
            ['mara', 'There\'s a bus at six.'],
            ['teo', 'I\'ll leave the lights on for you.'],
            ['mara', 'No. Turn them off, Teo. All of them.'],
          ]);
        }
        s.endScene();
      },
    },
  ],
};

// 8. Harbor Dark

const COILS = [[834, 252], [834, 292], [864, 272]];

const harborDark: Mission = {
  id: 'dark', title: 'Harbor Dark', sub: 'One lever', start: 'garage', label: 'End it', reward: 0,
  stages: [
    {
      name: 'Essential maintenance', hour: 21.2, storm: 1, at: { x: 219, z: 442, yaw: 0 },
      setup: (s) => {
        s.vars.ride = park(s, 'marlin', 226, 446, Math.PI / 2, 3);
        s.vars.truck = park(s, 'lineman', 236, 446, Math.PI / 2);
      },
      *run(s) {
        const { sim } = s;
        yield* s.black(false);
        const b = s.place('bridgeWest');
        s.meanwhile((function* (): Script {
          yield* s.say('halden', 'Good evening, Port Calder. In a moment we begin essential maintenance. I should find a candle.');
          yield* s.say('june', 'He\'s going to burn the whole grid and blame the storm, Mara. No grid, no records, no trial.');
          yield* s.say('mara', 'Where is he doing it from?');
          yield* s.say('june', 'Breaker Island. The old switch hall. I\'ve got the transmitter on batteries. Get me that ledger live and I\'ll read it to everyone who\'s listening.');
          for (const d of [KILN, SALTGATE, TALLOW]) {
            s.power(0, d);
            sim.sound.flat('powerDown', 0.7);
            yield* s.wait(6);
          }
          pursuers(s, 'guards', 'courier', ['hornet', 'warden'], 0.4, 60);
          yield* s.say('roke', 'She\'s in a car. Everyone who isn\'t on the bridge, get off the bridge and find her.');
          for (const d of [LANTERN, MERIDIAN, SLIPS]) {
            s.power(0, d);
            sim.sound.flat('powerDown', 0.7);
            yield* s.wait(5);
          }
        })());
        yield* s.go('Drive to the Breaker Island bridge', b.x, b.z, 17);
        s.power(0, KILN, SALTGATE, TALLOW, LANTERN, MERIDIAN, SLIPS);
      },
    },
    {
      name: 'The gate', hour: 21.8, storm: 1, at: { x: 684, z: 272, yaw: Math.PI / 2 },
      setup: (s) => void (s.vars.ride = park(s, 'marlin', 694, 275, Math.PI / 2, 3)),
      *run(s) {
        const { sim } = s;
        s.power(0, KILN, SALTGATE, TALLOW, LANTERN, MERIDIAN, SLIPS);
        s.traffic.on = s.crowd.on = false;
        const g = s.place('islandGate');
        const all: [number, number, WeaponId][] = [[g.x + 6, g.z - 5, 'warden'], [g.x + 6, g.z + 5, 'warden'], [g.x + 11, g.z, 'hornet'], [g.x + 14, g.z - 9, 'warden'], [g.x + 14, g.z + 9, 'dockhand'], [g.x + 18, g.z + 3, 'hornet']];
        const foes = squad(s, 'guards', all, { skill: 0.38, armor: 15, face: { x: 700, z: 272 }, sight: 33 });
        const cache = s.sim.nav.free(g.x - 24, g.z + 3, 6) ?? g;
        sim.drop('armor', cache.x, cache.z, 60, undefined, Infinity);
        sim.drop('health', cache.x, cache.z + 1.3, 60, undefined, Infinity);
        yield* s.go('Cross the bridge', g.x - 26, g.z, 12);
        if (s.forgave) {
          yield* s.say('teo', 'Mara? It\'s me. Stay left. I\'m coming through on the right, and I\'m not stopping.');
          sim.sound.at('horn', g.x - 10, 3, g.z, 1, 0.7);
          yield* s.wait(0.6);
          sim.combat.blast(g.x + 8, 1.2, g.z + 4, 6.5, 260, sim.player.a);
          yield* s.wait(0.25);
          sim.combat.blast(g.x + 12, 1.2, g.z - 2, 5, 180, sim.player.a);
          yield* s.say('teo', 'Gate\'s open. I\'m all right. Go!');
        }
        yield* s.fight('Break through the gate', foes);
        const y = s.place('switchyard');
        yield* s.go('Get into the switchyard', y.x - 20, y.z, 9);
      },
    },
    {
      name: 'Ansel Roke', hour: 22.2, storm: 1, at: { x: 820, z: 272, yaw: Math.PI / 2 },
      *run(s) {
        const { sim } = s;
        s.power(0, KILN, SALTGATE, TALLOW, LANTERN, MERIDIAN, SLIPS);
        s.traffic.on = s.crowd.on = false;
        const y = s.place('switchyard');
        const p = sim.player;
        const free = (x: number, z: number): { x: number; z: number } => sim.nav.free(x, z, 6) ?? { x, z };
        for (const [x, z, k] of [[822, 262, 'armor'], [822, 282, 'health'], [846, 258, 'health'], [850, 286, 'armor']] as [number, number, 'armor' | 'health'][]) {
          const f = free(x, z);
          sim.drop(k, f.x, f.z, 60, undefined, Infinity);
        }
        for (const [x, z] of [[826, 272], [840, 262], [842, 284]]) {
          const f = free(x, z);
          sim.drop('gun', f.x, f.z, 60, 'warden', Infinity);
        }
        const at = free(y.x + 6, y.z);
        const roke = sim.fighter(CAST.roke, 'guard', at.x, at.z, -Math.PI / 2, 'arclance', 620, 60);
        s.foes([roke]);
        roke.mode = 'hold';
        roke.a.invulnerable = true;
        roke.skill = 0.5;
        roke.leash = 30;
        roke.sight = 90;
        s.startScene();
        p.leave(true);
        const m = free(y.x - 6, y.z);
        p.place(m.x, m.z, Math.PI / 2);
        s.look(m.x - 2.2, m.x > 0 ? 2.1 : 2, m.z + 1.3, at.x, 1.5, at.z, 46);
        yield* s.say('roke', 'I was on shift that night. I pulled the lever myself. Do you want to know what I felt?');
        yield* s.say('mara', 'No.');
        yield* s.say('roke', 'Neither did I.');
        s.endScene();
        roke.mode = 'idle';
        roke.alert(p.a, p.a.x, p.a.z);
        roke.a.invulnerable = true;

        const coils = COILS.map(([x, z]) => {
          const c = {
            x, z, y: sim.world.surface(x, z), oy: 1.9, r: 2, story: true, hp: 300,
            damage(n: number): void {
              if (c.hp <= 0) return;
              c.hp -= n;
              if (c.hp > 0) return;
              sim.targets = sim.targets.filter((t) => t !== c);
              sim.combat.blast(x, c.y + 2, z, 4.5, 60, p.a);
              sim.sound.at('coil', x, c.y + 2, z);
              if (coils.some((k) => k.hp > 0)) sim.emit({ type: 'toast', text: 'Coil down', tone: 'good' });
            },
          };
          return c;
        });
        sim.targets.push(...coils);
        s.vars.coils = coils;
        s.meanwhile(s.say('june', 'He\'s wired into the coils, Mara! Nothing touches him while they\'re live. Kill the coils!'));
        s.aimAt({ kind: 'shoot', text: 'Shoot the three live coils  0/3', x: coils[0].x, z: coils[0].z });
        let spark = 0;
        let help = sim.time + 15;
        let extra: Npc[] = [];
        while (coils.some((c) => c.hp > 0)) {
          const live = coils.filter((c) => c.hp > 0);
          const c = live.reduce((a, b) => (dist2(a.x, a.z, p.a.x, p.a.z) < dist2(b.x, b.z, p.a.x, p.a.z) ? a : b));
          s.goal.x = c.x;
          s.goal.z = c.z;
          s.goal.text = 'Shoot the three live coils  ' + (3 - live.length) + '/3';
          if (sim.time > spark) {
            spark = sim.time + 0.35 + Math.random() * 0.4;
            const k = live[Math.floor(Math.random() * live.length)];
            sim.fx.arc([k.x, k.y + 3.4, k.z, roke.a.x, roke.a.chestY, roke.a.z]);
          }
          extra = extra.filter((n) => !n.a.dead);
          if (sim.time > help && extra.length < 2) {
            help = sim.time + 17;
            const w = Math.random() < 0.5 ? -1 : 1;
            extra.push(...squad(s, 'guards', [[y.x + 14, y.z + w * 24, 'hornet'], [y.x - 14, y.z + w * 26, 'warden']], { skill: 0.35, armor: 10, awake: true }));
          }
          yield;
        }
        roke.a.invulnerable = false;
        roke.a.stun = 2.6;
        s.meanwhile(s.say('roke', 'You think the dark needs ME?'));
        yield* s.fight('Finish Roke', [roke]);
        for (const n of extra) if (!n.a.dead) n.mode = 'cower';
        if (!p.guns.has('arclance')) p.give('arclance', 36);
        yield* s.wait(1.5);
        const d = s.place('controlDoor');
        yield* s.go('Enter the switch hall', d.x, d.z, 4);
      },
    },
    {
      name: 'One lever', hour: 22.6, storm: 1, at: { x: 878, z: 272, yaw: Math.PI / 2 },
      *run(s) {
        const { sim } = s;
        s.power(0, KILN, SALTGATE, TALLOW, LANTERN, MERIDIAN, SLIPS);
        s.traffic.on = s.crowd.on = false;
        yield* s.black(true);
        s.startScene();
        sim.player.leave(true);
        const w = s.place('masterSwitch');
        const top = (x: number, z: number): number => sim.world.support(x, z, 0.25, sim.world.surface(x, z) + 1.6, 2);
        const halden = s.cast('halden', w.x - 1.4, w.z - 1.6, -Math.PI / 2);
        halden.y = top(halden.x, halden.z);
        const p = sim.player.a;
        p.x = w.x - 4;
        p.z = w.z - 0.4;
        p.y = top(p.x, p.z);
        p.yaw = Math.atan2(halden.x - p.x, halden.z - p.z);
        s.look(p.x - 1.6, p.y + 2, p.z + 2, halden.x, halden.y + 1.4, halden.z, 48);
        yield* s.black(false);
        yield* s.talk([
          ['halden', 'Do you know what they were really buying, Miss Quill? Not darkness. Certainty. That for eleven minutes, nobody would be looking.'],
          ['mara', 'Nine people.'],
          ['halden', 'Out of four hundred thousand. And every one of the rest had a light to read about it by.'],
          ['halden', 'Here is your city, on one lever. Broadcast that book, and they\'ll hang every body between here and the ferry on you.'],
          ['halden', 'Or take the chair. You\'d be better at it than I ever was. You actually know what\'s at the other end of the wire.'],
        ]);
        s.look(w.x + 2.4, p.y + 1.9, w.z + 1.6, p.x, p.eyeY - 0.1, p.z, 40);
        const n = yield* s.decide('The master switch', [
          { label: 'Give them the light.', note: 'Read the ledger to the whole city, and answer for what you did.' },
          { label: 'Keep the dark.', note: 'Burn the ledger. Take Halden\'s chair.' },
        ]);
        s.ending = n === 0 ? 'light' : 'dark';
        yield* n === 0 ? endLight(s) : endDark(s);
      },
    },
  ],
};

function* endLight(s: Story): Script {
  const { sim } = s;
  yield* s.say('mara', 'June. Are you getting this?');
  yield* s.say('june', 'Every word. Pull it.');
  s.sky.stormTarget = 0.15;
  s.meanwhile(s.glide([700, 60, 420, 420, 10, 400, 56], [610, 88, 640, 330, 10, 400, 60], 26));
  for (const d of [SLIPS, LANTERN, MERIDIAN, TALLOW, SALTGATE, KILN]) {
    s.power(1, d);
    sim.sound.flat('powerUp', 0.8, 0.9 + d * 0.03);
    yield* s.wait(1.1);
  }
  yield* s.say('june', 'This is Night Desk, eighty-eight point one. Good evening. Go to your window.');
  yield* s.say('june', 'Grace Abara. Tomas Vell. Ines Caldeira. Walter Pym.');
  yield* s.say('june', 'Rosalind Achterberg. Dov Marchetti. Nella Strand. Hugh Okonjo.');
  yield* s.say('abel', 'And Lily Orr. Four days old.', 1.2);
  yield* s.say('june', 'They had eleven minutes. Here is who bought them, and here is who sold them. Page one.');
  if (s.forgave) yield* s.say('teo', 'My name is Teo Marsh. It was me that signed it. It was four thousand dollars.', 0.6);
  else yield* s.say('june', 'Page nineteen. T. Marsh. He rang me from a bus station an hour ago. He says it\'s all true.', 0.6);
  yield* s.black(true);
  s.sky.hour = 6.3;
  s.sky.storm = s.sky.stormTarget = 0;
  const at = near(s, 'start', 0, 4);
  sim.player.place(at.x, at.z, 0);
  const p = sim.player.a;
  const sallow = s.cast('sallow', at.x + 1.6, at.z - 0.6, 0);
  s.look(at.x + 4, p.y + 1.9, at.z + 5, at.x + 0.6, p.y + 1.4, at.z, 44);
  yield* s.wait(0.6);
  yield* s.black(false);
  yield* s.say('sallow', 'My name\'s in that book too, you know.');
  yield* s.say('mara', 'Page thirty. I read it twice.');
  yield* s.say('sallow', 'You could have been in another country by now.');
  yield* s.say('mara', 'I like this one. The lights are on.', 0.8);
  sallow.yaw = p.yaw;
  yield* s.glide([at.x + 4, p.y + 1.9, at.z + 5, at.x + 0.6, p.y + 1.4, at.z, 44], [at.x - 16, p.y + 15, at.z + 34, at.x, p.y + 4, at.z - 30, 52], 6);
  yield* s.black(true);
  yield* s.title('THE LIGHTS STAYED ON', s.forgave ? 'Victor Halden got nine life sentences. Teo Marsh got six years. Mara brings oranges.' : 'Victor Halden got nine life sentences. The garage on Tallow Row is for sale.', 7);
  yield* roll(s);
}

function* endDark(s: Story): Script {
  const { sim } = s;
  yield* s.say('mara', 'June. I\'m sorry. The book\'s gone.');
  yield* s.say('june', 'What do you mean, gone? Mara, I have the whole city on the--');
  sim.sound.flat('powerDown', 1, 0.7);
  yield* s.wait(1.4);
  yield* s.say('halden', 'There. It gets easier. I\'d get a better chair, though.');
  yield* s.black(true);
  yield* s.title('Three months later', '', 2.6);
  s.sky.hour = 23.4;
  s.sky.storm = s.sky.stormTarget = 0.5;
  s.power(1);
  const w = s.place('masterSwitch');
  const p = sim.player.a;
  p.x = w.x - 1.6;
  p.z = w.z;
  p.y = sim.world.support(p.x, p.z, 0.25, sim.world.surface(p.x, p.z) + 1.6, 2);
  p.yaw = -Math.PI / 2;
  const gone = sim.actors.find((a) => a.look === CAST.halden);
  if (gone) sim.removeActor(gone);
  p.gesture = 'phone';
  s.look(p.x - 3.4, p.y + 1.7, p.z + 0.9, p.x, p.y + 1.4, p.z, 40);
  yield* s.black(false);
  yield* s.say('text', 'I need a harbor dark. Nine minutes, Thursday. I was told you\'re the one to ask.');
  yield* s.say('mara', 'Is there a hospital on the line?');
  yield* s.say('text', 'Does it matter?', 0.6);
  s.look(p.x - 1.3, p.eyeY, p.z + 0.2, p.x, p.eyeY - 0.05, p.z, 30);
  yield* s.wait(2.2);
  yield* s.say('mara', 'It costs more.', 1.2);
  s.look(700, 70, 420, 420, 10, 400, 58);
  yield* s.wait(1.2);
  for (const d of [SLIPS, SALTGATE, TALLOW, LANTERN, MERIDIAN, KILN]) {
    s.power(0, d);
    sim.sound.flat('powerDown', 0.7, 0.75);
    yield* s.wait(0.8);
  }
  if (s.forgave) yield* s.say('teo', 'You wanted to find out who did this to you. Mara, you\'re sitting in his chair.', 1);
  yield* s.black(true);
  yield* s.title('NINE MINUTES. PAID IN FULL.', s.forgave ? 'Teo Marsh still sleeps with the lights on. He has started buying candles.' : 'Night Desk went off the air in March. Nobody read the names that year.', 7);
  yield* roll(s);
}

/** Seconds the credits take to scroll past and settle on the last line. */
const CREDITS_TIME = 27;

function* roll(s: Story): Script {
  s.credits = true;
  s.skip = false;
  s.card = { title: 'HARBOR DARK', sub: 'An original story. Thank you for playing.' };
  const end = s.sim.time + CREDITS_TIME;
  while (s.sim.time < end && !s.skip) yield;
  s.card = null;
  yield* s.wait(0.4);
  s.credits = false;
  s.power(1);
  s.sky.hour = 9;
  s.sky.storm = s.sky.stormTarget = 0;
  s.endScene();
  const g = near(s, 'garage', 9, 6);
  s.sim.player.place(g.x, g.z, 0);
  s.sim.fresh = 0;
  s.fadeTo = 0;
  s.sim.emit({ type: 'toast', text: 'Port Calder is yours to roam', tone: 'good' });
}

export const MISSIONS: Mission[] = [firstLight, deadWeight, holdTheLine, paperTrail, lantern, elevenMinutes, signature, harborDark];
