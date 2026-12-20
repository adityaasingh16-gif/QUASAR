import { createHash } from 'node:crypto';

export type NavNode = { id: string; floor: number; x: number; z: number; kind: string; ref: string | null };
export type NavEdge = { id?: string; a: string; b: string; kind: string; m: number; accessible: boolean; via?: number[][] };
export type Graph = { nodes: NavNode[]; edges: NavEdge[] };
export type Step = { text: string; floor: number };
export type RouteRequest = {
  fromNodeId: string;
  toTargetId: string;
  accessible: boolean;
  targetType?: 'room' | 'event_venue';
  eventId?: string;
};
export type AppliedConditionRef = {
  id: string;
  conditionType: string;
  title: string;
  roomId?: string | null;
  edgeId?: string | null;
  nodeId?: string | null;
  coreId?: string | null;
  eventNodeId?: string | null;
  eventEdgeId?: string | null;
};
export type EventOverlayGraph = {
  eventId: string;
  venues: Array<{ id: string; name: string; roomId: string | null; eventNodeId: string | null }>;
  nodes: NavNode[];
  edges: NavEdge[];
};
export type RouteOverlay = {
  conditionsRevision?: number | null;
  eventsRevision?: number | null;
  appliedConditions?: AppliedConditionRef[];
  eventGraph?: EventOverlayGraph | null;
};
const ORD = ['Ground floor', 'First floor', 'Second floor', 'Third floor', 'Fourth floor', 'Fifth floor', 'Sixth floor'];

export class RouteError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export function contentVersion(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

/** The graph is an undirected drawing trace. Distances come from source edges. */
export function computeRoute(
  graph: Graph,
  rooms: Array<{ id: string; room_no: string; name: string }>,
  request: RouteRequest,
  overlay?: RouteOverlay,
) {
  const workingNodes = overlay?.eventGraph ? [...graph.nodes, ...overlay.eventGraph.nodes] : graph.nodes;
  const workingEdges = overlay?.eventGraph ? [...graph.edges, ...overlay.eventGraph.edges] : graph.edges;
  const byId = new Map(workingNodes.map(n => [n.id, n]));

  let target: NavNode | undefined;
  let targetVenueName: string | null = null;
  if (request.targetType === 'event_venue') {
    const venue = overlay?.eventGraph?.venues.find(v => v.id === request.toTargetId);
    if (!venue) throw new RouteError(404, 'NOT_FOUND', 'Event venue is not active or not found.');
    targetVenueName = venue.name;
    target = venue.roomId
      ? workingNodes.find(n => n.kind === 'destination' && n.ref === venue.roomId)
      : workingNodes.find(n => n.id === venue.eventNodeId);
  } else {
    target = workingNodes.find(n => n.kind === 'destination' && n.ref === request.toTargetId);
  }

  const origin = byId.get(request.fromNodeId);
  if (!origin || !target) throw new RouteError(404, 'NOT_FOUND', 'Origin or destination is not in the traced graph.');

  const activeConditions = overlay?.appliedConditions ?? [];
  const blockedNodes = new Set<string>();
  const blockedEdges = new Set<string>();
  const blockedCores = new Set<string>();
  const blockedRooms = new Set<string>();
  for (const c of activeConditions) {
    if (c.nodeId) blockedNodes.add(c.nodeId);
    if (c.eventNodeId) blockedNodes.add(c.eventNodeId);
    if (c.edgeId) blockedEdges.add(c.edgeId);
    if (c.eventEdgeId) blockedEdges.add(c.eventEdgeId);
    if (c.coreId) blockedCores.add(c.coreId);
    if (c.roomId) blockedRooms.add(c.roomId);
  }
  const isNodeBlocked = (n: NavNode) =>
    blockedNodes.has(n.id) ||
    (n.ref !== null && blockedRooms.has(n.ref)) ||
    ((n.kind === 'lift' || n.kind === 'stair' || n.kind === 'external_stair') && n.ref !== null && blockedCores.has(n.ref));

  if (isNodeBlocked(target)) {
    throw new RouteError(422, 'DESTINATION_UNAVAILABLE', 'Destination is currently closed or restricted by an active temporary condition.');
  }

  const adjacency = new Map<string, Array<{ to: string; edge: NavEdge; weight: number }>>();
  for (const edge of workingEdges) {
    if (edge.id && blockedEdges.has(edge.id)) continue;
    const a = byId.get(edge.a), b = byId.get(edge.b);
    if (!a || !b || !Number.isFinite(edge.m) || edge.m < 0) {
      throw new Error('Invalid navigation graph');
    }
    if (isNodeBlocked(a) || isNodeBlocked(b)) continue;
    if (request.accessible && (!edge.accessible || edge.kind === 'stair')) continue;
    const boarding = edge.kind === 'door' && (a.kind === 'lift' || b.kind === 'lift') ? 8 : 0;
    const weight = edge.m + boarding;
    const add = (id: string, to: string) => {
      if (!adjacency.has(id)) adjacency.set(id, []);
      adjacency.get(id)!.push({ to, edge, weight });
    };
    add(edge.a, edge.b); add(edge.b, edge.a);
  }
  const dist = new Map([[origin.id, 0]]);
  const previous = new Map<string, { node: string; edge: NavEdge }>();
  const open = new Set([origin.id]);
  while (open.size) {
    let current = '', best = Infinity;
    for (const id of open) if (dist.get(id)! < best) { best = dist.get(id)!; current = id; }
    open.delete(current);
    if (current === target.id) break;
    for (const { to, edge, weight } of adjacency.get(current) ?? []) {
      const toNode = byId.get(to)!;
      if (to !== target.id && (toNode.kind === 'destination' || toNode.kind === 'event_venue')) continue;
      if (best + weight < (dist.get(to) ?? Infinity)) {
        dist.set(to, best + weight); previous.set(to, { node: current, edge }); open.add(to);
      }
    }
  }
  if (origin.id !== target.id && !previous.has(target.id)) {
    throw new RouteError(422, 'NO_PATH', request.accessible ? 'No traced step-free path was found.' : 'No connected traced path was found.');
  }
  const path = [target], used: NavEdge[] = [];
  while (path[0].id !== origin.id) {
    const p = previous.get(path[0].id)!; used.unshift(p.edge); path.unshift(byId.get(p.node)!);
  }
  const nodes: NavNode[] = [path[0]], legs: NavEdge[] = [];
  used.forEach((edge, i) => {
    const via = (edge.via ?? []).slice();
    if (edge.a !== path[i].id) via.reverse();
    let last = path[i];
    for (const next of [...via.map(([x, z], k) => ({ id: `${edge.a}>${k}`, floor: path[i].floor, x, z, kind: 'bend', ref: null })), path[i + 1]]) {
      nodes.push(next);
      legs.push(edge.via ? { ...edge, m: Math.hypot(next.x - last.x, next.z - last.z) } : edge);
      last = next;
    }
  });
  const roomById = new Map(rooms.map(r => [r.id, r]));
  const label = (n: NavNode) => {
    if (n.id === target!.id && targetVenueName) return targetVenueName;
    if (n.kind === 'entrance') return 'Main entrance';
    if (n.kind === 'ramp-entrance') return 'Ramp entrance';
    const room = n.ref ? roomById.get(n.ref) : undefined;
    return room ? `Room ${room.room_no} · ${room.name}` : n.kind;
  };
  const navigation = contentVersion({ nodes: workingNodes, edges: workingEdges });
  const steps = directions(nodes, legs, label);
  const warnings = ['Routes and accessibility are drawing-based and require on-site verification.'];
  if (!overlay) {
    warnings.push('Temporary closures and event restrictions are not available in this data version.');
  } else if (activeConditions.length > 0) {
    warnings.push(`${activeConditions.length} active temporary condition(s) considered during routing.`);
  }
  return {
    routeId: contentVersion({ navigation, request, steps, activeConditions }), algorithmVersion: 'v1',
    ...request,
    revisions: {
      navigation,
      conditions: overlay?.conditionsRevision ?? null,
      events: overlay?.eventsRevision ?? null,
    },
    metres: used.reduce((sum, edge) => sum + edge.m, 0), accessible: request.accessible,
    accessibilityStatus: used.some(e => !e.accessible || e.kind === 'stair') ? 'not_accessible' : 'traced_unverified',
    warnings,
    floorsTraversed: path.map(n => n.floor).filter((floor, i, all) => i === 0 || floor !== all[i - 1]),
    graphNodeIds: path.map(n => n.id), nodes, steps,
    appliedConditions: activeConditions.map(c => ({ id: c.id, conditionType: c.conditionType, title: c.title })),
  };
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
      const via = e.kind === 'lift' ? 'lift' : ({ S1: 'north-west stair (B wing)', S2: 'south stair (B wing)', S3: 'central stair (A wing)' } as Record<string, string>)[a.ref ?? ''] ?? 'stair';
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


