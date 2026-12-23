import { dist2 } from '../core/math';
import type { WeaponId } from './guns';
import { park, squad } from './missions';
import type { Pt } from './nav';
import type { Police } from './police';
import type { Sim, Spot } from './sim';
import type { Mission, Script, Story } from './story';
import type { Sky } from '../world/sky';

/** Twelve porcelain fuses, one for each of the nine and three for the minutes nobody can account for. */
export const FUSES: Pt[] = [
  { x: 252, z: 722 }, { x: 112, z: 768 }, { x: 142, z: 142 }, { x: 402, z: 505 }, { x: 624, z: 398 }, { x: 552, z: 690 },
  { x: 214, z: 262 }, { x: 446, z: 128 }, { x: 250, z: 498 }, { x: 342, z: 700 }, { x: 610, z: 128 }, { x: 772, z: 790 },
];

const DROPS: { id: string; name: string }[] = [
  { id: 'hospital', name: 'St. Odile\'s' }, { id: 'shop', name: 'Brack\'s' }, { id: 'square', name: 'Lantern Market' }, { id: 'park', name: 'the park gates' },
  { id: 'halden', name: 'Halden Tower' }, { id: 'yardGate', name: 'the container yard' }, { id: 'gasWest', name: 'the west pumps' }, { id: 'depotGate', name: 'the depot' },
  { id: 'radio', name: 'the radio mast' },
];

const HAUNTS: { id: string; name: string }[] = [
  { id: 'yardMid', name: 'the container yard' }, { id: 'depotYard', name: 'the Halden depot' }, { id: 'coldstore', name: 'the cold store' },
  { id: 'park', name: 'the park' }, { id: 'beach', name: 'Saltgate beach' },
];

const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

/** The shop, the garage, side jobs and hidden fuses: everything to do between missions. */
export class Extras {
  readonly found = new Set<number>();
  onFound: () => void = () => undefined;

  constructor(private readonly sim: Sim, private readonly story: Story, police: Police, private readonly sky: Sky) {
    sim.onFuse = (i) => this.fuse(i);
    const calm = (): boolean => police.level === 0 && !story.scene && !sim.npcs.some((n) => n.mode === 'fight' && !n.a.dead && n.a.team !== 'police');
    const idle = (): boolean => story.mission === null && calm();
    const add = (id: string, r: number, label: string, use: () => void, on: () => boolean, car = false): void => {
      const p = story.place(id);
      const s: Spot = { x: p.x, z: p.z, r, label, use, on, car };
      sim.spots.push(s);
    };
    add('shop', 3, 'Browse Brack\'s', () => sim.emit({ type: 'open', menu: 'shop' }), calm);
    add('garageBay', 5.5, 'Use the garage', () => sim.emit({ type: 'open', menu: 'garage' }), () => !police.sees && !story.scene, true);
    add('gasEast', 4, 'Take a courier run', () => story.take(this.courier()), idle, true);
    add('gasWest', 4, 'Follow up a listener tip', () => story.take(this.tip()), () => idle() && sim.player.guns.size > 1, true);
  }

  /** Marks for the map. */
  marks(): { x: number; z: number; letter: string; color: string; name: string }[] {
    const at = (id: string, letter: string, color: string, name: string): { x: number; z: number; letter: string; color: string; name: string } => ({ ...this.story.place(id), letter, color, name });
    return [
      at('shop', 'B', '#8fe0a0', 'Brack\'s, guns and armour'), at('garageBay', 'G', '#ffa63d', 'Garage, repairs and respray'),
      at('gasEast', 'C', '#7fe3ff', 'Courier runs'), at('gasWest', 'T', '#ff9a8a', 'Listener tips'), at('hospital', 'H', '#f6ecd9', 'St. Odile\'s'),
    ];
  }

  /** Puts out every fuse that has not been found yet. */
  scatter(): void {
    const { sim } = this;
    sim.pickups = sim.pickups.filter((k) => k.kind !== 'fuse');
    FUSES.forEach((f, i) => {
      if (this.found.has(i)) return;
      const at = sim.nav.free(f.x, f.z, 10) ?? f;
      sim.drop('fuse', at.x, at.z, 1, undefined, Infinity, i);
    });
  }

  private fuse(i: number): void {
    const { sim } = this;
    if (this.found.has(i)) return;
    this.found.add(i);
    const n = this.found.size;
    sim.emit({ type: 'toast', text: 'Porcelain fuse ' + n + ' of ' + FUSES.length, tone: 'good' });
    sim.player.earn(200);
    if (n === FUSES.length) {
      sim.player.give('arclance', 48);
      sim.emit({ type: 'banner', title: 'ALL TWELVE', sub: 'June left an Arc Lance at the garage. It is yours', tone: 'pass' });
      sim.sound.flat('pass', 0.9);
    }
    this.onFound();
  }

  private hour(): number {
    return this.sky.hour;
  }

  /** Three parcels against the clock. */
  courier(): Mission {
    const { sim, story } = this;
    const from = story.place('gasEast');
    const stops: { x: number; z: number; name: string }[] = [];
    let at: Pt = from;
    let length = 0;
    const left = [...DROPS];
    while (stops.length < 3 && left.length > 0) {
      const d = left.splice(Math.floor(Math.random() * left.length), 1)[0];
      const p = story.place(d.id);
      if (dist2(at.x, at.z, p.x, p.z) < 110) continue;
      // Deliveries are made at the kerb, wherever the door is.
      const road = sim.nav.road(p.x, p.z);
      const route = sim.nav.drive(at.x, at.z, road.x, road.z);
      for (let i = 1; i < route.length; i++) length += dist2(route[i].x, route[i].z, route[i - 1].x, route[i - 1].z);
      stops.push({ x: road.x, z: road.z, name: d.name });
      at = road;
    }
    const time = Math.round(length / 9.5 + stops.length * 12 + 20);
    const job: Mission = {
      id: 'courier', title: 'Courier Run', sub: 'Three parcels, no questions', start: 'gasEast', label: '', reward: 0,
      stages: [{
        name: 'Parcels', hour: this.hour(), at: { x: from.x, z: from.z, yaw: from.yaw },
        setup: (s) => void (s.vars.van = park(s, 'moth', from.x + 6, from.z + 4, Math.PI / 2, 4)),
        *run(s): Script {
          yield* s.enter_('Take the courier\'s Moth', s.vars.van as ReturnType<typeof park>);
          s.timer = time;
          s.timerText = 'The parcels were expected somewhere else.';
          for (let i = 0; i < stops.length; i++) {
            yield* s.go('Drop a parcel at ' + stops[i].name + '  ' + i + '/' + stops.length, stops[i].x, stops[i].z, 8, true);
            sim.sound.flat('cash', 0.6);
          }
          job.reward = 220 + Math.round(s.timer) * 4;
          s.timer = -1;
        },
      }],
    };
    return job;
  }

  /** June's listeners have seen something. */
  tip(): Mission {
    const { sim, story } = this;
    const from = story.place('gasWest');
    const spot = pick(HAUNTS);
    const p = story.place(spot.id);
    const late = story.next >= 5;
    const gang = late && Math.random() < 0.5 ? 'guards' : 'tollmen';
    const n = 4 + Math.min(4, story.next);
    const guns: WeaponId[] = late ? ['warden', 'hornet', 'dockhand', 'warden'] : ['kestrel', 'hornet', 'kestrel', 'dockhand'];
    return {
      id: 'tip', title: 'Listener Tip', sub: 'Trouble at ' + spot.name, start: 'gasWest', label: '', reward: 200 + n * (late ? 130 : 90),
      stages: [
        {
          name: 'The tip', hour: this.hour(), at: { x: from.x, z: from.z, yaw: from.yaw },
          setup: (s) => void park(s, 'ox', from.x + 6, from.z + 4, Math.PI / 2, 2),
          *run(s): Script {
            yield* s.say('june', 'A caller says there are armed men at ' + spot.name + '. The police say there are not. You decide.');
            yield* s.go('Get to ' + spot.name, p.x, p.z, 58);
          },
        },
        {
          name: 'Clear them out', hour: this.hour(), at: { x: from.x, z: from.z, yaw: from.yaw },
          *run(s): Script {
            const away = dist2(sim.player.a.x, sim.player.a.z, p.x, p.z);
            const list = Array.from({ length: n }, (_, i): [number, number, WeaponId] => {
              const w = (i / n) * Math.PI * 2;
              const r = 6 + (i % 3) * 5;
              return [p.x + Math.sin(w) * r, p.z + Math.cos(w) * r, guns[i % guns.length]];
            });
            const foes = squad(s, gang, list, { skill: late ? 0.42 : 0.3, armor: late ? 25 : 0, face: p });
            if (away > 70) yield* s.go('Get to ' + spot.name, p.x, p.z, 58);
            yield* s.fight('Clear them out', foes);
            yield* s.say('june', 'My caller says it\'s gone quiet. Good quiet. Thank you.');
          },
        },
      ],
    };
  }
}
