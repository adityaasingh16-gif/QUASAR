import type { Campus, NavNode, NavEdge } from './data';
export interface Step { text: string; floor: number }
export interface Route { nodes: NavNode[]; metres: number; steps: Step[] }
const ORD = ['Ground floor', 'First floor', 'Second floor', 'Third floor', 'Fourth floor', 'Fifth floor', 'Sixth floor'];

/** Dijkstra over traced connections only. Boarding a lift carries a penalty so short hops use stairs. */
export function findRoute(c: Campus, from: string, to: string, accessible: boolean, label: (n: NavNode) => string): Route | null {
  const byId = new Map(c.nodes.map(n => [n.id, n]));
  const adj = new Map<string, { to: string; e: NavEdge; w: number }[]>();
  for (const e of c.edges) {
    if (accessible && !e.accessible) continue;
    const boarding = e.kind === 'door' && (byId.get(e.a)!.kind === 'lift' || byId.get(e.b)!.kind === 'lift') ? 8 : 0;
    const w = e.m + boarding;
    (adj.get(e.a) ?? adj.set(e.a, []).get(e.a)!).push({ to: e.b, e, w });
    (adj.get(e.b) ?? adj.set(e.b, []).get(e.b)!).push({ to: e.a, e, w });
  }
  const dist = new Map([[from, 0]]), prev = new Map<string, { n: string; e: NavEdge }>(), open = new Set([from]);
  while (open.size) {
    let u = ''; let best = Infinity;
    for (const k of open) if (dist.get(k)! < best) { best = dist.get(k)!; u = k }
    open.delete(u);
    if (u === to) break;
    for (const { to: v, e, w } of adj.get(u) ?? []) {
      // never walk through another room, toilet or lift car on the way to somewhere else
      const kind = byId.get(v)!.kind;
      if (v !== to && kind === 'destination') continue;
      if (best + w < (dist.get(v) ?? Infinity)) { dist.set(v, best + w); prev.set(v, { n: u, e }); open.add(v) }
    }
  }
  if (from !== to && !prev.has(to)) return null;
  const path: NavNode[] = [byId.get(to)!], used: NavEdge[] = [];
  while (path[0].id !== from) { const p = prev.get(path[0].id)!; used.unshift(p.e); path.unshift(byId.get(p.n)!) }
  // expand each connection into the bends it takes through the drawn openings
  const nodes: NavNode[] = [path[0]], legs: NavEdge[] = [];
  used.forEach((e, i) => {
    const via = (e.via ?? []).slice(); if (e.a !== path[i].id) via.reverse();
    let last = path[i];
    for (const next of [...via.map(([x, z], k) => ({ id: `${e.a}>${k}`, floor: path[i].floor, x, z, kind: 'bend', ref: null })), path[i + 1]]) {
      nodes.push(next); legs.push(e.via ? { ...e, m: Math.hypot(next.x - last.x, next.z - last.z) } : e); last = next;
    }
  });
  return { nodes, metres: used.reduce((s, e) => s + e.m, 0), steps: directions(nodes, legs, label) };
}

function directions(path: NavNode[], used: NavEdge[], label: (n: NavNode) => string): Step[] {
  const out: Step[] = [{ text: `Start at ${label(path[0])}`, floor: path[0].floor }];
  let walked = 0, turn = '';
  const flush = (floor: number) => {
    if (walked >= 2) out.push({ text: `${turn ? turn + ', then walk' : 'Walk'} about ${Math.round(walked)} m`, floor });
    else if (turn) out.push({ text: turn, floor });
    walked = 0; turn = '';
  };
  let heading: [number, number] | null = null;
  for (let i = 0; i < used.length; i++) {
    const a = path[i], b = path[i + 1], e = used[i];
    if (e.kind === 'stair' || e.kind === 'lift') {
      flush(a.floor);
      let j = i; while (j + 1 < used.length && used[j + 1].kind === e.kind) j++;
      const end = path[j + 1];
      const via = e.kind === 'lift' ? 'lift' : ({ S1: 'north-west stair (B wing)', S2: 'south stair (B wing)', S3: 'central stair (A wing)' } as Record<string, string>)[a.ref!];
      out.push({ text: `Take the ${via} ${end.floor > a.floor ? 'up' : 'down'} to the ${ORD[end.floor].toLowerCase()}`, floor: a.floor });
      i = j; heading = null; continue;
    }
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
    if (len > 1.5) {
      if (heading) {
        const ang = Math.atan2(heading[0] * dz - heading[1] * dx, heading[0] * dx + heading[1] * dz) * 180 / Math.PI;
        if (Math.abs(ang) > 50) { flush(a.floor); turn = `Turn ${ang > 0 ? 'right' : 'left'}` }
      }
      heading = [dx / len, dz / len];
    }
    walked += e.m;
  }
  const last = path[path.length - 1];
  flush(last.floor);
  out.push({ text: `Arrive at ${label(last)}`, floor: last.floor });
  return out;
}
