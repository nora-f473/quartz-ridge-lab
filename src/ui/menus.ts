import { UPGRADES, WEAPON_ORDER, WEAPONS, type UpgradeId, type WeaponId } from '../game/guns';
import type { CarId } from '../game/cars';
import type { Sim } from '../game/sim';
import type { Story } from '../game/story';
import type { Prefs } from '../save';
import { carIcon, gunIcon } from './icons';
import { pixels, pixelWidth } from './text';

export type Page = 'title' | 'pause' | 'settings' | 'controls' | 'shop' | 'garage' | 'confirm';

export interface MenuHost {
  sim: Sim;
  story: Story;
  prefs: Prefs;
  /** Title of the mission a saved game would carry on with, or null without one. */
  saved: () => string | null;
  play: () => void;
  fresh: () => void;
  resume: () => void;
  map: () => void;
  leaveMission: () => void;
  toTitle: () => void;
  changed: () => void;
  bought: () => void;
  repaint: (row: number) => void;
  deliver: (id: CarId) => boolean;
  rest: () => void;
}

/** Which story mission has to be finished before Brack will sell something. */
const AFTER: Partial<Record<WeaponId, number>> = { warden: 3, longlight: 3, breaker: 6, arclance: 8 };

const CARS: { id: CarId; price: number; blurb: string }[] = [
  { id: 'moth', price: 600, blurb: 'Small, cheap, turns on a coin.' },
  { id: 'marlin', price: 1200, blurb: 'What everyone\'s uncle drives.' },
  { id: 'ox', price: 1800, blurb: 'Leaves a gap where the fence was.' },
  { id: 'lineman', price: 2600, blurb: 'Your old line truck. Nothing moves it.' },
  { id: 'vesper', price: 6500, blurb: 'Two hundred an hour and very little sense.' },
];

const KEYS: [string, string, string][] = [
  ['Move', 'W A S D', 'Left stick'], ['Look', 'Mouse', 'Right stick'], ['Run', 'Shift', 'L3'], ['Jump, climb', 'Space', 'A'], ['Roll', 'Space while aiming', 'A while aiming'],
  ['Crouch', 'C', 'B'], ['Aim', 'Right mouse', 'LT'], ['Fire', 'Left mouse', 'RT'], ['Reload', 'R', 'X'], ['Weapon wheel', 'Hold Tab', 'Hold LB'], ['Next weapon', 'Wheel, 1 to 9', 'RB'],
  ['Use', 'E', 'X'], ['Get in or out', 'F', 'Y'], ['First person', 'V', 'D-pad up'], ['Swap shoulder', 'Q', 'R3'],
  ['Accelerate, brake', 'W S', 'RT LT'], ['Handbrake', 'Space', 'A'], ['Aim and fire from a car', 'Right and left mouse', 'LB RB'], ['Radio', 'T', 'D-pad right'], ['Horn', 'H', 'L3'], ['Headlights', 'L', 'D-pad left'],
  ['Map', 'M', 'View'], ['Pause', 'Esc or P', 'Menu'],
];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function button(text: string, fn: () => void, cls = ''): HTMLButtonElement {
  const b = el('button', 'btn ' + cls, text);
  b.type = 'button';
  b.addEventListener('click', fn);
  return b;
}

/** Pixel lettering as an element, with the words kept for screen readers. */
export function sign(text: string, size: number, color: string): HTMLElement {
  const c = document.createElement('canvas');
  c.width = pixelWidth(text, size) + size;
  // One spare row above, for the dollar sign.
  c.height = size * 7;
  const g = c.getContext('2d');
  if (g) pixels(g, text, 0, size, size, color, 0, 0.6);
  c.setAttribute('role', 'img');
  c.setAttribute('aria-label', text);
  c.className = 'sign';
  return c;
}

function picture(src: HTMLCanvasElement, cls: string): HTMLImageElement {
  const i = el('img', cls);
  i.src = src.toDataURL();
  i.alt = '';
  return i;
}

/** Every screen made of ordinary page elements rather than the game canvas. */
export class Menus {
  page: Page | null = null;
  private from: Page | null = null;
  private gun: WeaponId = 'kestrel';
  private note = '';

  constructor(private readonly root: HTMLElement, private readonly host: MenuHost) {
    root.addEventListener('keydown', (e) => {
      if (!this.page) return;
      const range = document.activeElement instanceof HTMLInputElement;
      if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
        e.preventDefault();
        this.move(e.code === 'ArrowDown' ? 'down' : 'up');
      } else if ((e.code === 'ArrowLeft' || e.code === 'ArrowRight') && !range) this.move(e.code === 'ArrowLeft' ? 'left' : 'right');
    });
    window.addEventListener('keydown', (e) => {
      if (!this.page || e.repeat || e.defaultPrevented) return;
      if (e.code === 'Escape' || (e.code === 'KeyP' && this.page === 'pause')) {
        e.preventDefault();
        this.back();
      }
    });
    root.addEventListener('pointerover', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b && !b.disabled) b.focus({ preventScroll: true });
    });
    root.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) this.host.sim.sound.flat('ui', 0.5);
    });
  }

  show(page: Page, keep = false): void {
    if (!keep) this.note = '';
    this.page = page;
    this.root.replaceChildren();
    this.root.className = 'menu ' + page;
    this.root.hidden = false;
    const body = el('div', 'sheet');
    this.root.append(body);
    this[page](body);
    this.focus();
  }

  hide(): void {
    this.page = null;
    this.from = null;
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  back(): void {
    const { page, host } = this;
    if (!page || page === 'title') return;
    host.sim.sound.flat('uiBack', 0.5);
    if (page === 'settings' || page === 'controls' || page === 'confirm') this.show(this.from ?? 'title');
    else host.resume();
  }

  private items(): HTMLElement[] {
    return [...this.root.querySelectorAll<HTMLElement>('button:not(:disabled), input, select')];
  }

  private focus(): void {
    const list = this.items();
    (list.find((e) => e.dataset.first !== undefined) ?? list[0])?.focus({ preventScroll: true });
  }

  /** Moves the highlight to the nearest control in a direction. */
  move(dir: 'up' | 'down' | 'left' | 'right'): void {
    const now = document.activeElement as HTMLElement | null;
    const list = this.items();
    if (!now || !list.includes(now)) {
      this.focus();
      return;
    }
    if (now instanceof HTMLInputElement && (dir === 'left' || dir === 'right') && now.type === 'range') {
      now[dir === 'left' ? 'stepDown' : 'stepUp']();
      now.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    const a = now.getBoundingClientRect();
    const ax = a.left + a.width / 2;
    const ay = a.top + a.height / 2;
    let best: HTMLElement | null = null;
    let low = Infinity;
    for (const e of list) {
      if (e === now) continue;
      const r = e.getBoundingClientRect();
      const dx = r.left + r.width / 2 - ax;
      const dy = r.top + r.height / 2 - ay;
      const along = dir === 'up' ? -dy : dir === 'down' ? dy : dir === 'left' ? -dx : dx;
      const across = dir === 'up' || dir === 'down' ? Math.abs(dx) : Math.abs(dy);
      if (along < 4) continue;
      const score = along + across * 2.2;
      if (score < low) {
        low = score;
        best = e;
      }
    }
    best?.focus();
    best?.scrollIntoView({ block: 'nearest' });
  }

  press(): void {
    const now = document.activeElement;
    if (now instanceof HTMLElement && this.root.contains(now)) now.click();
  }

  private open(page: Page): void {
    this.from = this.page;
    this.show(page);
  }

  // Pages.

  private title(body: HTMLElement): void {
    const { host } = this;
    body.append(sign('HARBOR DARK', 11, '#ffa63d'), el('p', 'tag', 'Six years ago Port Calder went dark for eleven minutes. Somebody was paid for it.'));
    const nav = el('nav');
    const saved = host.saved();
    if (saved !== null) {
      const b = button('Continue', host.play);
      b.append(el('small', '', saved));
      nav.append(b);
    }
    nav.append(button('New game', () => (saved !== null ? this.open('confirm') : host.fresh())));
    nav.append(button('Settings', () => this.open('settings')), button('Controls', () => this.open('controls')));
    body.append(nav, el('p', 'foot', 'An original game. Best with a mouse and headphones; gamepads work too.'));
  }

  private confirm(body: HTMLElement): void {
    body.append(sign('START OVER?', 6, '#ffa63d'), el('p', 'tag', 'Your saved game will be replaced.'));
    const nav = el('nav');
    nav.append(button('Keep my game', () => this.back()), button('Start a new one', this.host.fresh, 'warn'));
    body.append(nav);
  }

  private pause(body: HTMLElement): void {
    const { host } = this;
    const { story, sim } = host;
    body.append(sign('PAUSED', 8, '#ffa63d'));
    const now = story.mission ? story.mission.title + (story.goal.text ? ': ' + story.goal.text : '') : story.goal.text ? 'Next: ' + story.goal.text : 'The city is yours.';
    body.append(el('p', 'tag', now));
    const nav = el('nav');
    nav.append(button('Resume', host.resume), button('Map', host.map), button('Settings', () => this.open('settings')), button('Controls', () => this.open('controls')));
    if (story.mission && !story.over) nav.append(button('Leave this mission', host.leaveMission, 'warn'));
    nav.append(button('Quit to title', host.toTitle, 'warn'));
    body.append(nav);
    const s = sim.stats;
    const facts: [string, string][] = [['Driven', (s.driven / 1000).toFixed(1) + ' km'], ['On foot', (s.walked / 1000).toFixed(1) + ' km'], ['Put down', String(s.kills)], ['Vehicles wrecked', String(s.wrecks)], ['Lights out', String(s.deaths)], ['Locked up', String(s.arrests)]];
    const list = el('dl', 'facts');
    for (const [k, v] of facts) list.append(el('dt', '', k), el('dd', '', v));
    body.append(list);
  }

  private settings(body: HTMLElement): void {
    const { prefs: p, changed } = this.host;
    body.append(sign('SETTINGS', 6, '#ffa63d'));
    const form = el('div', 'form');
    const row = (label: string, control: HTMLElement, hint = ''): void => {
      const l = el('label', 'row');
      l.append(el('span', '', label), control);
      if (hint) l.append(el('small', '', hint));
      form.append(l);
    };
    const pickOne = <T extends string>(label: string, now: T, all: [T, string][], set: (v: T) => void, hint = ''): void => {
      const s = el('select');
      for (const [v, t] of all) {
        const o = el('option', '', t);
        o.value = v;
        o.selected = v === now;
        s.append(o);
      }
      s.addEventListener('change', () => {
        set(s.value as T);
        changed();
      });
      row(label, s, hint);
    };
    const slide = (label: string, now: number, lo: number, hi: number, step: number, show: (v: number) => string, set: (v: number) => void): void => {
      const wrap = el('span', 'slide');
      const i = el('input');
      i.type = 'range';
      i.min = String(lo);
      i.max = String(hi);
      i.step = String(step);
      i.value = String(now);
      const v = el('output', '', show(now));
      i.addEventListener('input', () => {
        v.textContent = show(Number(i.value));
        set(Number(i.value));
        changed();
      });
      wrap.append(i, v);
      row(label, wrap);
    };
    const tick = (label: string, now: boolean, set: (v: boolean) => void): void => {
      const i = el('input');
      i.type = 'checkbox';
      i.checked = now;
      i.addEventListener('change', () => {
        set(i.checked);
        changed();
      });
      row(label, i);
    };
    const pct = (v: number): string => Math.round(v * 100) + '%';
    pickOne('Graphics', p.quality, [['auto', 'Automatic'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], (v) => (p.quality = v), 'Automatic lowers the resolution when the game cannot keep up.');
    pickOne('Difficulty', p.difficulty, [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], (v) => (p.difficulty = v), 'Changes how much damage you take.');
    slide('Look speed', p.sens, 0.2, 3, 0.1, (v) => v.toFixed(1), (v) => (p.sens = v));
    slide('Field of view', p.fov, 55, 95, 1, (v) => String(v), (v) => (p.fov = v));
    slide('Camera shake', p.shake, 0, 1, 0.1, pct, (v) => (p.shake = v));
    slide('Sound', p.master, 0, 1, 0.05, pct, (v) => (p.master = v));
    slide('Music', p.music, 0, 1, 0.05, pct, (v) => (p.music = v));
    tick('Invert look', p.invert, (v) => (p.invert = v));
    tick('Show frame rate', p.fps, (v) => (p.fps = v));
    body.append(form, button('Back', () => this.back(), 'end'));
  }

  private controls(body: HTMLElement): void {
    body.append(sign('CONTROLS', 6, '#ffa63d'));
    // Two short tables fit any screen where one long one would not.
    const pair = el('div', 'pair');
    const half = Math.ceil(KEYS.length / 2);
    for (const part of [KEYS.slice(0, half), KEYS.slice(half)]) {
      const t = el('table', 'keys');
      const head = el('tr');
      for (const h of ['', 'Keyboard, mouse', 'Gamepad']) head.append(el('th', '', h));
      t.append(head);
      for (const [what, k, g] of part) {
        const r = el('tr');
        r.append(el('td', '', what), el('td', '', k), el('td', '', g));
        t.append(r);
      }
      pair.append(t);
    }
    body.append(pair, button('Back', () => this.back(), 'end'));
  }

  private purse(body: HTMLElement, name: string, line: string): void {
    const head = el('header');
    const left = el('div');
    left.append(sign(name, 7, '#ffa63d'), el('p', 'tag', line));
    const money = el('div', 'money');
    money.append(sign('$' + this.host.sim.player.money.toLocaleString('en-US'), 5, '#f6ecd9'));
    head.append(left, money);
    body.append(head);
  }

  private pay(n: number, what: string, fn: () => void): void {
    const p = this.host.sim.player;
    if (p.money < n) {
      this.note = 'You are $' + (n - p.money).toLocaleString('en-US') + ' short.';
    } else {
      p.money -= n;
      this.note = what;
      fn();
      this.host.sim.sound.flat('cash', 0.7);
      this.host.bought();
    }
    // Keep the highlight where it was, so buying twice takes two presses.
    const at = this.items().indexOf(document.activeElement as HTMLElement);
    this.show(this.page ?? 'shop', true);
    this.items()[at]?.focus({ preventScroll: true });
  }

  private shop(body: HTMLElement): void {
    const { sim, story } = this.host;
    const p = sim.player;
    this.purse(body, 'BRACK\'S', 'Marine supply in the front. Everything else in the back.');
    const main = el('div', 'split');
    const list = el('div', 'list');
    for (const id of WEAPON_ORDER) {
      const d = WEAPONS[id];
      if (id === 'wrench') continue;
      const own = p.guns.get(id);
      const locked = !own && story.next < (AFTER[id] ?? 0);
      const b = button('', () => {
        this.gun = id;
        this.note = '';
        this.show('shop', true);
        this.items()[WEAPON_ORDER.indexOf(id) - 1]?.focus({ preventScroll: true });
      }, 'gun' + (id === this.gun ? ' on' : '') + (locked ? ' locked' : ''));
      b.append(picture(gunIcon(id), 'pic'), el('b', '', d.name), el('small', '', own ? own.clip + own.reserve + ' rounds' : locked ? 'Not yet' : '$' + d.price.toLocaleString('en-US')));
      list.append(b);
    }
    const d = WEAPONS[this.gun];
    const own = p.guns.get(this.gun);
    const need = AFTER[this.gun] ?? 0;
    const locked = !own && story.next < need;
    const side = el('div', 'detail');
    side.append(picture(gunIcon(this.gun), 'big'), el('h2', '', d.name), el('p', 'blurb', d.blurb));
    const bars = el('div', 'bars');
    const bar = (name: string, v: number): void => {
      const r = el('div', 'bar');
      const f = el('i');
      f.style.width = Math.round(Math.max(0.04, Math.min(1, v)) * 100) + '%';
      const t = el('span', 'track');
      t.append(f);
      r.append(el('span', '', name), t);
      bars.append(r);
    };
    bar('Damage', Math.sqrt((d.damage * d.pellets) / 170));
    bar('Fire rate', Math.sqrt(d.rpm / 900));
    bar('Accuracy', 1 - Math.sqrt(d.ads / 3.4));
    bar('Range', Math.sqrt(d.near / 200));
    bar('Handling', (d.move - 0.78) / 0.22);
    side.append(bars);
    const acts = el('div', 'acts');
    if (locked) acts.append(el('p', 'tag', 'Brack shakes his head. "Finish ' + (story.missions[need - 1]?.title ?? 'the story') + ' first."'));
    else if (!own) {
      const b = button('Buy for $' + d.price.toLocaleString('en-US'), () => this.pay(d.price, d.name + ' is yours.', () => {
        p.give(this.gun, d.mag + d.ammo);
        if (!p.car) p.hold(this.gun);
      }));
      acts.append(b);
    } else {
      const full = own.reserve >= d.max;
      const b = button(full ? 'Ammunition full' : '+' + Math.min(d.ammo, d.max - own.reserve) + ' rounds, $' + d.ammoPrice, () => this.pay(d.ammoPrice, 'Loaded up.', () => p.give(this.gun, d.ammo)));
      b.disabled = full;
      acts.append(b);
      for (const u of Object.keys(UPGRADES) as UpgradeId[]) {
        const up = UPGRADES[u];
        if (u === 'mag' && d.mag === 1) continue;
        const price = Math.round((d.price * up.price) / 10) * 10;
        const has = own.up.includes(u);
        const q = button(has ? up.name + ' fitted' : up.name + ', $' + price.toLocaleString('en-US'), () => this.pay(price, up.name + ' fitted.', () => {
          own.up.push(u);
        }));
        q.append(el('small', '', up.blurb));
        q.disabled = has;
        acts.append(q);
      }
    }
    side.append(acts);
    main.append(list, side);
    const extra = el('div', 'acts wide');
    const vest = button(p.a.armor >= 99 ? 'Wearing a fresh vest' : 'Armored vest, $300', () => this.pay(300, 'It weighs less than the alternative.', () => (p.a.armor = 100)));
    vest.disabled = p.a.armor >= 99;
    const kit = button(p.a.hp >= p.a.maxHp ? 'In good health' : 'Patch me up, $60', () => this.pay(60, 'Hold still.', () => (p.a.hp = p.a.maxHp)));
    kit.disabled = p.a.hp >= p.a.maxHp;
    extra.append(vest, kit, button('Leave', () => this.host.resume(), 'end'));
    body.append(main, el('p', 'note', this.note || '\u00a0'), extra);
  }

  private garage(body: HTMLElement): void {
    const { host } = this;
    const { sim } = host;
    const p = sim.player;
    this.purse(body, 'THE GARAGE', 'Teo\'s place. No questions, some opinions.');
    const v = p.car;
    if (v) {
      const side = el('div', 'detail');
      side.append(picture(carIcon(v.spec, v.row), 'big'), el('h2', '', v.spec.name));
      const hurt = 1 - Math.max(0, v.hp) / v.spec.hp;
      const price = Math.round((40 + hurt * v.spec.mass * 220) / 10) * 10;
      const acts = el('div', 'acts');
      const fix = button(hurt < 0.01 && !v.dirty && v.model === v.spec.model ? 'Running fine' : 'Repair, $' + price, () => this.pay(price, 'Good as it ever was.', () => host.repaint(v.row)));
      fix.disabled = hurt < 0.01 && v.model === v.spec.model;
      acts.append(fix);
      side.append(acts);
      if (v.spec.rows.length > 1) {
        side.append(el('h3', '', 'Respray, $150'), el('p', 'tag', 'A new colour and new plates. Any Heat goes with the old ones.'));
        const paint = el('div', 'paints');
        for (const row of v.spec.rows) {
          const b = button('', () => this.pay(150, 'Never seen that car before in my life.', () => host.repaint(row)), 'paint' + (row === v.row ? ' on' : ''));
          b.setAttribute('aria-label', 'Colour ' + (v.spec.rows.indexOf(row) + 1));
          b.append(picture(carIcon(v.spec, row), 'pic'));
          paint.append(b);
        }
        side.append(paint);
      } else {
        side.append(el('p', 'tag', 'Nobody will take this one for anything but what it is, so there is no respray.'));
      }
      body.append(side);
    } else {
      const list = el('div', 'cars');
      for (const c of CARS) {
        const spec = sim.specs[c.id];
        const b = button('', () => this.pay(c.price, 'It is outside, by the bay door.', () => {
          if (!host.deliver(c.id)) {
            p.money += c.price;
            this.note = 'There is no room outside. Move something first.';
          }
        }), 'car');
        b.append(picture(carIcon(spec, spec.rows[c.id === 'vesper' ? 1 : 0]), 'pic'), el('b', '', spec.name), el('small', '', c.blurb), el('em', '', '$' + c.price.toLocaleString('en-US')));
        list.append(b);
      }
      body.append(list);
      const acts = el('div', 'acts wide');
      acts.append(button('Rest for eight hours', () => {
        host.rest();
        host.resume();
      }));
      body.append(acts);
    }
    const extra = el('div', 'acts wide');
    extra.append(button('Leave', () => host.resume(), 'end'));
    body.append(el('p', 'note', this.note || '\u00a0'), extra);
  }
}
