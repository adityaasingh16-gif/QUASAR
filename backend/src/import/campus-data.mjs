import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export function edgeKey(edge) {
  if (typeof edge.kind !== 'string' || edge.kind.includes(':') ||
      typeof edge.a !== 'string' || typeof edge.b !== 'string' ||
      edge.a.includes('<->') || edge.b.includes('<->')) {
    throw new Error('Edge key components contain invalid values');
  }
  const [a, b] = [edge.a, edge.b].sort();
  return `${edge.kind}:${a}<->${b}`;
}

function jpegDimensions(bytes) {
  if (bytes.length < 4 || bytes.readUInt16BE(0) !== 0xffd8) throw new Error('Expected JPEG');
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset++] !== 0xff) throw new Error('Invalid JPEG marker');
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xda || marker === 0xd9) break;
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) throw new Error('Invalid JPEG segment');
    if ([0xc0, 0xc1, 0xc2, 0xc3].includes(marker)) {
      if (length < 8) throw new Error('Invalid JPEG dimensions');
      return { width: bytes.readUInt16BE(offset + 5), height: bytes.readUInt16BE(offset + 3) };
    }
    offset += length;
  }
  throw new Error('JPEG dimensions not found');
}

function imageInfo(bytes, source) {
  const { width, height } = jpegDimensions(bytes);
  if (!width || !height) throw new Error('Invalid JPEG dimensions');
  return { source, format: 'jpeg', width, height, aspect: width / height, bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex') };
}

export async function readCampus(root) {
  const folder = path.join(root, 'frontend', 'src', 'vppAtlas');
  const sourceBytes = await readFile(path.join(folder, 'campus.json'));
  const source = JSON.parse(sourceBytes.toString('utf8'));
  const assets = [];
  for (const floor of source.floors) {
    const prefix = 'data:image/jpeg;base64,';
    if (!floor.underlay.uri.startsWith(prefix)) throw new Error(`Floor ${floor.level}: expected embedded JPEG`);
    const embedded = Buffer.from(floor.underlay.uri.slice(prefix.length), 'base64');
    const overlay = `overlays/floor-${floor.level}.jpg`;
    assets.push({ floor: floor.level, variant: 'embedded_registered', ...imageInfo(embedded, 'campus.json') });
    assets.push({ floor: floor.level, variant: 'overlay_sheet', ...imageInfo(await readFile(path.join(folder, overlay)), overlay) });
  }
  return { source, assets, sourceBytes };
}

export function inspectCampus(source) {
  const errors = [];
  const unique = (rows, key, label) => {
    const seen = new Set();
    for (const row of rows) {
      const id = key(row);
      if (seen.has(id)) errors.push(`Duplicate ${label}: ${id}`);
      seen.add(id);
    }
    return seen;
  };
  const floors = unique(source.floors, f => f.level, 'floor');
  const rooms = unique(source.rooms, r => r.id, 'room');
  const nodes = unique(source.nodes, n => n.id, 'node');
  const roomsById = new Map(source.rooms.map(r => [r.id, r]));
  const nodesById = new Map(source.nodes.map(n => [n.id, n]));
  const coreKinds = new Map([...source.core.stairs.map(c => [c.id, 'stair']),
    ...source.core.lifts.map(c => [c.id, 'lift'])]);
  const keyedEdges = source.edges.filter(e => {
    try { edgeKey(e); return true; }
    catch { errors.push('Invalid edge key components'); return false; }
  });
  unique(keyedEdges, edgeKey, 'edge');
  const point = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
  for (const f of source.floors) {
    if (!Array.isArray(f.underlay?.corners) || f.underlay.corners.length !== 4 || !f.underlay.corners.every(point)) errors.push(`Invalid floor corners: ${f.level}`);
  }
  for (const r of source.rooms) {
    if (!floors.has(r.floor)) errors.push(`Missing floor for room ${r.id}`);
    if (!point(r.door) || !Array.isArray(r.poly) || r.poly.length < 3 || !r.poly.every(point)) errors.push(`Invalid geometry: ${r.id}`);
  }
  for (const n of source.nodes) {
    if (!floors.has(n.floor) || !Number.isFinite(n.x) || !Number.isFinite(n.z)) errors.push(`Invalid node: ${n.id}`);
    if (n.kind === 'destination' && !rooms.has(n.ref)) errors.push(`Missing room for node ${n.id}`);
    if (n.kind === 'destination' && roomsById.has(n.ref) && roomsById.get(n.ref).floor !== n.floor)
      errors.push(`Room floor mismatch: ${n.id}`);
    if (['stair', 'lift'].includes(n.kind) && coreKinds.get(n.ref) !== n.kind)
      errors.push(`Core mismatch: ${n.id}`);
  }
  for (const e of source.edges) {
    let key;
    try { key = edgeKey(e); } catch { continue; }
    if (!nodes.has(e.a) || !nodes.has(e.b) || e.a === e.b) errors.push(`Invalid endpoints: ${key}`);
    if (!Number.isFinite(e.m) || e.m < 0 || (e.via !== undefined && (!Array.isArray(e.via) || !e.via.every(point)))) errors.push(`Invalid edge geometry: ${key}`);
    const a = nodesById.get(e.a), b = nodesById.get(e.b);
    if (a && b && ['corridor', 'door'].includes(e.kind) && a.floor !== b.floor)
      errors.push(`Cross-floor horizontal edge: ${edgeKey(e)}`);
    if (a && b && ['stair', 'lift'].includes(e.kind) &&
      (Math.abs(a.floor - b.floor) !== 1 || a.ref !== b.ref || a.kind !== e.kind || b.kind !== e.kind))
      errors.push(`Invalid vertical connection: ${edgeKey(e)}`);
  }
  const statuses = {};
  for (const room of source.rooms) statuses[room.status] = (statuses[room.status] ?? 0) + 1;
  return { errors, counts: { floors: source.floors.length, rooms: source.rooms.length,
    nodes: source.nodes.length, edges: source.edges.length, unlocated: source.meta.unlocated.length,
    edgesWithVia: source.edges.filter(e => e.via?.length).length, statuses } };
}

// Preserve source fields and endpoint order. Only edges need a derived identifier.
export function mapCampus(source) {
  const inspection = inspectCampus(source);
  if (inspection.errors.length) throw new Error(inspection.errors.join('\n'));
  return { ...source, edges: source.edges.map(e => ({ ...e, id: edgeKey(e) })) };
}

// A database-independent preview of the baseline rows. Source records are kept
// alongside mapped fields so provenance and fields without columns remain visible.
export function buildImportPlan(source, assets) {
  const mapped = mapCampus(source);
  const floorId = level => `F${level}`;
  const cores = [
    ...source.core.stairs.map(c => ({ id: c.id, kind: 'stair', routable: true, source: c })),
    ...source.core.lifts.map(c => ({ id: c.id, kind: 'lift', routable: true, source: c })),
    { id: 'MS', kind: 'external_stair', source: { ms: source.core.ms, msStair: source.core.msStair }, routable: false },
  ];
  const nodesById = new Map(source.nodes.map(n => [n.id, n]));
  return {
    campus: { id: 'campus', meta: source.meta, entry: source.entry, shell: source.shell,
      solar: source.solar, court: source.core.court },
    building: { id: 'campus-building', campusId: 'campus' },
    floors: source.floors.map(f => ({ id: floorId(f.level), buildingId: 'campus-building', level: f.level,
      source: { ...f, underlay: { corners: f.underlay.corners } } })),
    rooms: source.rooms.map(r => ({ id: r.id, floorId: floorId(r.floor), source: r })),
    unlocated: source.meta.unlocated.map(r => ({ id: `UNLOC-${r.no}`, source: r })),
    cores,
    // Landings come from actual vertical nodes, never inferred floor connections.
    landings: source.nodes.filter(n => n.kind === 'stair' || n.kind === 'lift')
      .map(n => ({ coreId: n.ref, floorId: floorId(n.floor) })),
    nodes: source.nodes.map(n => ({ id: n.id, floorId: floorId(n.floor), source: n })),
    edges: mapped.edges.map((e, ordinal) => ({ id: e.id, ordinal, floorA: floorId(nodesById.get(e.a).floor),
      floorB: floorId(nodesById.get(e.b).floor), source: source.edges[ordinal] })),
    assets: assets.map(a => ({ ...a, floorId: floorId(a.floor), canonical: false })),
  };
}
