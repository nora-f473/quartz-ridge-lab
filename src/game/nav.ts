import { clamp } from '../core/math';
import { DIR_X, DIR_Z, HW, HZ, VW, VX, WORLD, type Plan } from '../world/plan';
import type { World } from '../world/world';

export interface Pt {
  x: number;
  z: number;
}

const N = WORLD * WORLD;
const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DZ = [0, 0, 1, -1, 1, -1, 1, -1];

/** Finds ways through the city: tile by tile on foot, junction by junction on the road. */
export class Nav {
  private readonly g = new Float32Array(N);
  private readonly from = new Int32Array(N);
  private readonly seen = new Uint32Array(N);
  private readonly shut = new Uint32Array(N);
  private run = 0;
  private heap: number[] = [];
  private keys: number[] = [];

  constructor(private readonly world: World) {}

  private get plan(): Plan {
    return this.world.plan;
  }

  /** Closest tile centre a person can stand on. */
  free(x: number, z: number, reach = 6): Pt | null {
    const cx = Math.floor(x);
    const cz = Math.floor(z);
    if (!this.world.isBlocked(cx, cz)) return { x, z };
    let best: Pt | null = null;
    let bd = Infinity;
    for (let dz = -reach; dz <= reach; dz++) for (let dx = -reach; dx <= reach; dx++) {
      if (this.world.isBlocked(cx + dx, cz + dz)) continue;
      const d = Math.hypot(cx + dx + 0.5 - x, cz + dz + 0.5 - z);
      if (d < bd) {
        bd = d;
        best = { x: cx + dx + 0.5, z: cz + dz + 0.5 };
      }
    }
    return best;
  }

  /** True when someone can walk in a straight line between two points. */
  open(ax: number, az: number, bx: number, bz: number, r = 0.3): boolean {
    const dx = bx - ax;
    const dz = bz - az;
    const l = Math.hypot(dx, dz);
    const n = Math.max(1, Math.ceil(l / 0.4));
    const px = l > 0 ? (-dz / l) * r : 0;
    const pz = l > 0 ? (dx / l) * r : 0;
    for (let i = 0; i <= n; i++) {
      const x = ax + (dx * i) / n;
      const z = az + (dz * i) / n;
      if (this.world.isBlocked(x + px, z + pz) || this.world.isBlocked(x - px, z - pz)) return false;
    }
    return true;
  }

  /** Walking route, or null when none is found within the search limit. */
  path(ax: number, az: number, bx: number, bz: number, limit = 6000): Pt[] | null {
    if (Math.hypot(bx - ax, bz - az) < 1 || this.open(ax, az, bx, bz)) return [{ x: bx, z: bz }];
    const a = this.free(ax, az);
    const b = this.free(bx, bz);
    if (!a || !b) return null;
    const run = ++this.run;
    const { g, from, seen, shut, heap, keys } = this;
    const blocked = this.world.blocked;
    const tx = Math.floor(b.x);
    const tz = Math.floor(b.z);
    const goal = tx + tz * WORLD;
    const start = Math.floor(a.x) + Math.floor(a.z) * WORLD;
    heap.length = keys.length = 0;
    g[start] = 0;
    from[start] = -1;
    seen[start] = run;
    this.push(start, 0);
    let left = limit;
    while (heap.length > 0 && left-- > 0) {
      const cur = this.pop();
      if (shut[cur] === run) continue;
      shut[cur] = run;
      if (cur === goal) return this.trace(goal, ax, az, bx, bz);
      const x = cur % WORLD;
      const z = (cur - x) / WORLD;
      for (let d = 0; d < 8; d++) {
        const nx = x + DX[d];
        const nz = z + DZ[d];
        if (nx < 1 || nz < 1 || nx >= WORLD - 1 || nz >= WORLD - 1) continue;
        const n = nx + nz * WORLD;
        if (blocked[n] || shut[n] === run) continue;
        if (d > 3 && (blocked[x + nz * WORLD] || blocked[nx + z * WORLD])) continue;
        // Hugging walls costs a little extra, which keeps routes off corners.
        const edge = blocked[n - 1] + blocked[n + 1] + blocked[n - WORLD] + blocked[n + WORLD];
        const cost = g[cur] + (d > 3 ? 1.414 : 1) + (edge ? 0.7 : 0);
        if (seen[n] === run && cost >= g[n]) continue;
        seen[n] = run;
        g[n] = cost;
        from[n] = cur;
        const hx = Math.abs(nx - tx);
        const hz = Math.abs(nz - tz);
        this.push(n, cost + (Math.max(hx, hz) + 0.414 * Math.min(hx, hz)) * 1.03);
      }
    }
    return null;
  }

  private trace(goal: number, ax: number, az: number, bx: number, bz: number): Pt[] {
    const raw: Pt[] = [];
    for (let i = goal; i >= 0; i = this.from[i]) raw.push({ x: (i % WORLD) + 0.5, z: Math.floor(i / WORLD) + 0.5 });
    raw.reverse();
    if (!this.world.isBlocked(bx, bz)) raw.push({ x: bx, z: bz });
    // Pull the string tight between corners.
    const out: Pt[] = [];
    let px = ax;
    let pz = az;
    let i = 0;
    while (i < raw.length) {
      let k = Math.min(raw.length - 1, i + 24);
      while (k > i && !this.open(px, pz, raw[k].x, raw[k].z)) k--;
      out.push(raw[k]);
      px = raw[k].x;
      pz = raw[k].z;
      i = k + 1;
    }
    return out;
  }

  private push(n: number, key: number): void {
    const { heap, keys } = this;
    let i = heap.length;
    heap.push(n);
    keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      heap[i] = heap[p];
      keys[i] = keys[p];
      i = p;
    }
    heap[i] = n;
    keys[i] = key;
  }

  private pop(): number {
    const { heap, keys } = this;
    const top = heap[0];
    const n = heap.pop() as number;
    const key = keys.pop() as number;
    const len = heap.length;
    if (len > 0) {
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= len) break;
        if (c + 1 < len && keys[c + 1] < keys[c]) c++;
        if (keys[c] >= key) break;
        heap[i] = heap[c];
        keys[i] = keys[c];
        i = c;
      }
      heap[i] = n;
      keys[i] = key;
    }
    return top;
  }

  /** Nearest junction, preferring one that lies ahead along the way to a target. */
  node(x: number, z: number): number {
    let best = 0;
    let bd = Infinity;
    for (const n of this.plan.nodes) {
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < bd) {
        bd = d;
        best = n.id;
      }
    }
    return best;
  }

  /** Closest point on the road network and the two junctions it lies between. */
  road(x: number, z: number): { x: number; z: number; a: number; b: number; dir: number; d: number } {
    let best = { x, z, a: 0, b: 0, dir: 0, d: Infinity };
    for (const n of this.plan.nodes) {
      for (const dir of [1, 2]) {
        const to = n.links[dir];
        if (to < 0) continue;
        const m = this.plan.nodes[to];
        const px = clamp(x, n.x, m.x);
        const pz = clamp(z, n.z, m.z);
        const d = Math.hypot(px - x, pz - z);
        if (d < best.d) best = { x: px, z: pz, a: n.id, b: to, dir, d };
      }
    }
    return best;
  }

  /** Junctions to pass through from one to another, both included. */
  route(from: number, to: number): number[] {
    const nodes = this.plan.nodes;
    const cost = new Map<number, number>([[from, 0]]);
    const prev = new Map<number, number>();
    const open = new Set([from]);
    while (open.size > 0) {
      let cur = -1;
      let low = Infinity;
      for (const o of open) {
        const c = (cost.get(o) as number) + Math.abs(nodes[o].x - nodes[to].x) + Math.abs(nodes[o].z - nodes[to].z);
        if (c < low) {
          low = c;
          cur = o;
        }
      }
      if (cur === to) break;
      open.delete(cur);
      for (const n of nodes[cur].links) {
        if (n < 0) continue;
        const c = (cost.get(cur) as number) + Math.abs(nodes[n].x - nodes[cur].x) + Math.abs(nodes[n].z - nodes[cur].z);
        if (c < (cost.get(n) ?? Infinity)) {
          cost.set(n, c);
          prev.set(n, cur);
          open.add(n);
        }
      }
    }
    const out = [to];
    while (out[0] !== from) {
      const p = prev.get(out[0]);
      if (p === undefined) return [from, to];
      out.unshift(p);
    }
    return out;
  }

  /** Centre-line route between any two places, for the map and for drivers. The bridge is handled as a spur. */
  drive(ax: number, az: number, bx: number, bz: number): Pt[] {
    const east = 700;
    const gate = { x: 684, z: 272 };
    const isle = { x: 798, z: 272 };
    if (ax > east && bx > east) return [{ x: bx, z: bz }];
    if (bx > east) return [...this.drive(ax, az, gate.x, gate.z), isle, { x: bx, z: bz }];
    if (ax > east) return [isle, gate, ...this.drive(gate.x, gate.z, bx, bz)];
    const a = this.road(ax, az);
    const b = this.road(bx, bz);
    const nodes = this.plan.nodes;
    const out: Pt[] = [{ x: a.x, z: a.z }];
    if (a.a === b.a && a.b === b.b) return [...out, { x: b.x, z: b.z }, { x: bx, z: bz }];
    let best: number[] = [];
    let low = Infinity;
    for (const s of [a.a, a.b]) for (const e of [b.a, b.b]) {
      const r = this.route(s, e);
      let c = Math.hypot(nodes[s].x - a.x, nodes[s].z - a.z) + Math.hypot(nodes[e].x - b.x, nodes[e].z - b.z);
      for (let i = 1; i < r.length; i++) c += Math.hypot(nodes[r[i]].x - nodes[r[i - 1]].x, nodes[r[i]].z - nodes[r[i - 1]].z);
      if (c < low) {
        low = c;
        best = r;
      }
    }
    for (const n of best) out.push({ x: nodes[n].x, z: nodes[n].z });
    out.push({ x: b.x, z: b.z }, { x: bx, z: bz });
    return out;
  }

  /** Shifts a centre-line route into the right-hand lane, rounding each corner. */
  lanes(route: Pt[], offset = 2.1): Pt[] {
    const pts = route.filter((p, i) => i === 0 || Math.hypot(p.x - route[i - 1].x, p.z - route[i - 1].z) > 0.5);
    if (pts.length < 2) return pts;
    const out: Pt[] = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      const unit = (s: Pt, e: Pt): Pt => {
        const l = Math.hypot(e.x - s.x, e.z - s.z) || 1;
        return { x: (e.x - s.x) / l, z: (e.z - s.z) / l };
      };
      const din = i > 0 ? unit(a, p) : unit(p, b);
      const dout = i < pts.length - 1 ? unit(p, b) : din;
      const back = i > 0 ? Math.min(9, Math.hypot(p.x - a.x, p.z - a.z) * 0.45) : 0;
      const fore = i < pts.length - 1 ? Math.min(9, Math.hypot(p.x - b.x, p.z - b.z) * 0.45) : 0;
      if (i === pts.length - 1) out.push({ x: p.x, z: p.z });
      else if (din.x * dout.x + din.z * dout.z > 0.95 || back < 1 || fore < 1) out.push({ x: p.x - dout.z * offset, z: p.z + dout.x * offset });
      else {
        const s = { x: p.x - din.x * back - din.z * offset, z: p.z - din.z * back + din.x * offset };
        const e = { x: p.x + dout.x * fore - dout.z * offset, z: p.z + dout.z * fore + dout.x * offset };
        const c = { x: p.x - (din.z + dout.z) * offset, z: p.z + (din.x + dout.x) * offset };
        for (let k = 0; k <= 4; k++) {
          const t = k / 4;
          const u = 1 - t;
          out.push({ x: u * u * s.x + 2 * u * t * c.x + t * t * e.x, z: u * u * s.z + 2 * u * t * c.z + t * t * e.z });
        }
      }
    }
    return out;
  }
}

/** Lane centre lines, measured from the middle of the road. */
export function laneOffsets(plan: Plan, node: number, dir: number): number[] {
  const n = plan.nodes[node];
  const w = dir === 0 || dir === 2 ? VW[VX.indexOf(n.x)] : HW[HZ.indexOf(n.z)];
  return w >= 16 ? [2.1, 5.9] : [2];
}

/** Point on a lane: along metres past the junction when leaving, or before it when negative. */
export function lanePoint(plan: Plan, node: number, dir: number, along: number, offset: number): Pt {
  const n = plan.nodes[node];
  return { x: n.x + DIR_X[dir] * along - DIR_Z[dir] * offset, z: n.z + DIR_Z[dir] * along + DIR_X[dir] * offset };
}
