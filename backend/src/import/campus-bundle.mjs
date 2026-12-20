import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { buildImportPlan, readCampus } from './campus-data.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');

// Table names, keys and columns are fixed by the campus migration.
export const TABLES = [
  ['source_documents', ['id'], ['id','source_path','content'], []],
  ['source_records', ['id'], ['id','document_id','collection','ordinal','record'], ['record']],
  ['campuses', ['id'], ['id','source_record_id','px_per_metre','floor_height_m','geometry'], ['geometry']],
  ['buildings', ['id'], ['id','campus_id','name'], []],
  ['floors', ['id'], ['id','building_id','source_record_id','level','name','drawing_page','registration','corners','circulation','walls','notes'], ['registration','corners','circulation','walls','notes']],
  ['rooms', ['id'], ['id','building_id','floor_id','floor_level','source_record_id','room_no','name','category','wing','polygon','door','drawing_area','schedule_type','schedule_area','department_raw','traced_area','status','note','source_page'], ['polygon','door']],
  ['unlocated_spaces', ['id'], ['id','campus_id','source_record_id','room_no','schedule_type','schedule_area'], []],
  ['vertical_cores', ['id'], ['id','building_id','source_record_id','kind','routable','geometry'], ['geometry']],
  ['vertical_core_landings', ['core_id','floor_id'], ['core_id','building_id','floor_id','floor_level'], []],
  ['nav_nodes', ['id'], ['id','building_id','floor_id','floor_level','source_record_id','kind','x','z','room_id','core_id','core_kind'], []],
  ['nav_edges', ['id'], ['id','source_record_id','building_id','node_a_id','floor_a_id','level_a','node_b_id','floor_b_id','level_b','kind','core_id','core_kind','distance_m','accessible','via_present'], []],
  ['nav_edge_via_points', ['edge_id','ordinal'], ['edge_id','ordinal','x','z'], []],
  ['media_assets', ['id'], ['id','format','width','height','content','byte_length'], []],
  ['floor_asset_variants', ['floor_id','variant'], ['floor_id','variant','asset_id','source_name'], []],
];

export async function prepareCampusBundle(root, buildingName) {
  if (typeof buildingName !== 'string' || !buildingName.trim()) throw new Error('A building name is required');
  const { source, sourceBytes, assets } = await readCampus(root);
  const plan = buildImportPlan(source, assets);
  const documentId = digest(sourceBytes);
  const rows = Object.fromEntries(TABLES.map(([name]) => [name, []]));
  rows.source_documents.push({ id: documentId, source_path: 'frontend/src/vppAtlas/campus.json', content: sourceBytes });
  function record(collection, ordinal, value) {
    const id = `${documentId}:${collection}:${ordinal}`;
    rows.source_records.push({ id, document_id: documentId, collection, ordinal, record: value });
    return id;
  }
  const geometry = { meta: source.meta, entry: source.entry, shell: source.shell, solar: source.solar, court: source.core.court };
  rows.campuses.push({ id: plan.campus.id, source_record_id: record('root', 0, geometry),
    px_per_metre: source.meta.pxPerMetre, floor_height_m: source.meta.floorHeight, geometry });
  rows.buildings.push({ id: plan.building.id, campus_id: plan.campus.id, name: buildingName.trim() });
  const buildingId = plan.building.id;
  source.floors.forEach((f, i) => {
    const { uri, ...underlay } = f.underlay;
    rows.floors.push({ id: `F${f.level}`, building_id: buildingId,
      source_record_id: record('floors', i, { ...f, underlay }), level: f.level, name: f.name,
      drawing_page: f.drawingPage, registration: f.registration, corners: underlay.corners,
      circulation: f.circulation, walls: f.walls, notes: f.notes });
  });
  source.rooms.forEach((r, i) => rows.rooms.push({ id: r.id, building_id: buildingId, floor_id: `F${r.floor}`,
    floor_level: r.floor, source_record_id: record('rooms', i, r), room_no: r.no, name: r.name,
    category: r.category, wing: r.wing, polygon: r.poly, door: r.door, drawing_area: r.drawingArea,
    schedule_type: r.scheduleType, schedule_area: r.scheduleArea, department_raw: r.department,
    traced_area: r.tracedArea, status: r.status, note: r.note, source_page: r.page }));
  source.meta.unlocated.forEach((r, i) => rows.unlocated_spaces.push({ id: `UNLOC-${r.no}`,
    campus_id: plan.campus.id, source_record_id: record('meta.unlocated', i, r), room_no: r.no,
    schedule_type: r.type, schedule_area: r.area }));
  for (const [collection, cores, kind] of [['core.stairs', source.core.stairs, 'stair'], ['core.lifts', source.core.lifts, 'lift']]) {
    cores.forEach((c, i) => rows.vertical_cores.push({ id: c.id, building_id: buildingId,
      source_record_id: record(collection, i, c), kind, routable: true, geometry: c }));
  }
  const ms = { ms: source.core.ms, msStair: source.core.msStair };
  rows.vertical_cores.push({ id: 'MS', building_id: buildingId, source_record_id: record('core.ms', 0, ms),
    kind: 'external_stair', routable: false, geometry: ms });
  const coreKinds = new Map(rows.vertical_cores.map(c => [c.id, c.kind]));
  const nodes = new Map(source.nodes.map(n => [n.id, n]));
  const landingKeys = new Set();
  source.nodes.forEach((n, i) => {
    const vertical = n.kind === 'stair' || n.kind === 'lift';
    if (vertical) {
      const key = JSON.stringify([n.ref, n.floor]);
      if (!landingKeys.has(key)) {
        landingKeys.add(key);
        rows.vertical_core_landings.push({ core_id: n.ref, building_id: buildingId, floor_id: `F${n.floor}`, floor_level: n.floor });
      }
    }
    rows.nav_nodes.push({ id: n.id, building_id: buildingId, floor_id: `F${n.floor}`, floor_level: n.floor,
      source_record_id: record('nodes', i, n), kind: n.kind, x: n.x, z: n.z,
      room_id: n.kind === 'destination' ? n.ref : null, core_id: vertical ? n.ref : null,
      core_kind: vertical ? coreKinds.get(n.ref) : null });
  });
  plan.edges.forEach(({ id, ordinal, source: e }) => {
    const a = nodes.get(e.a), b = nodes.get(e.b), vertical = e.kind === 'stair' || e.kind === 'lift';
    rows.nav_edges.push({ id, source_record_id: record('edges', ordinal, e), building_id: buildingId,
      node_a_id: e.a, floor_a_id: `F${a.floor}`, level_a: a.floor, node_b_id: e.b, floor_b_id: `F${b.floor}`,
      level_b: b.floor, kind: e.kind, core_id: vertical ? a.ref : null, core_kind: vertical ? coreKinds.get(a.ref) : null,
      distance_m: e.m, accessible: e.accessible, via_present: Object.hasOwn(e, 'via') });
    (e.via ?? []).forEach(([x, z], ordinal) => rows.nav_edge_via_points.push({ edge_id: id, ordinal, x, z }));
  });
  const seenAssets = new Set();
  for (const a of assets) {
    const bytes = a.variant === 'embedded_registered'
      ? Buffer.from(source.floors.find(f => f.level === a.floor).underlay.uri.split(',')[1], 'base64')
      : await readFile(path.join(root, 'frontend/src/vppAtlas', a.source));
    if (digest(bytes) !== a.sha256) throw new Error(`Image changed during preparation: floor ${a.floor}`);
    if (!seenAssets.has(a.sha256)) {
      seenAssets.add(a.sha256);
      rows.media_assets.push({ id: a.sha256, format: a.format, width: a.width, height: a.height, content: bytes, byte_length: bytes.length });
    }
    rows.floor_asset_variants.push({ floor_id: `F${a.floor}`, variant: a.variant, asset_id: a.sha256, source_name: a.source });
  }
  return { documentId, rows };
}
