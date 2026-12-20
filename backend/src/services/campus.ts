import type { createCampusClient } from '../db/application';

type CampusClient = ReturnType<typeof createCampusClient>;
type RoomRow = Awaited<ReturnType<CampusClient['rooms']['findMany']>>[number];

export type RoomFilters = {
  q?: string;
  floor?: number;
  category?: string;
  wing?: string;
  status?: string;
  page: number;
  limit: number;
};

export function roomPayload(room: RoomRow) {
  return {
    id: room.id, no: room.room_no, name: room.name, category: room.category,
    floor: room.floor_level, wing: room.wing, poly: room.polygon, door: room.door,
    drawingArea: room.drawing_area, scheduleType: room.schedule_type,
    scheduleArea: room.schedule_area, department: room.department_raw,
    tracedArea: room.traced_area, status: room.status, note: room.note, page: room.source_page,
  };
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Unexpected campus geometry');
  }
  return value as Record<string, unknown>;
}

const floorSummary = (floor: { level: number; name: string; registration: unknown }) => ({
  level: floor.level, name: floor.name, registration: floor.registration, underlayUrl: null,
});

async function readNavigationGraph(db: Pick<CampusClient, 'nav_nodes' | 'nav_edges'>, includeEdgeId = false) {
  const [nodes, edges] = await Promise.all([
    db.nav_nodes.findMany({
      where: { building_id: 'campus-building' }, orderBy: { source_record: { ordinal: 'asc' } },
      select: { id: true, floor_level: true, x: true, z: true, kind: true, room_id: true, core_id: true },
    }),
    db.nav_edges.findMany({
      where: { building_id: 'campus-building' }, orderBy: { source_record: { ordinal: 'asc' } },
      select: {
        id: true, node_a_id: true, node_b_id: true, kind: true, distance_m: true, accessible: true, via_present: true,
        via_points: { orderBy: { ordinal: 'asc' }, select: { x: true, z: true } },
      },
    }),
  ]);
  return {
    nodes: nodes.map(n => ({ id: n.id, floor: n.floor_level, x: n.x, z: n.z, kind: n.kind, ref: n.room_id ?? n.core_id })),
    edges: edges.map(e => ({
      ...(includeEdgeId ? { id: e.id } : {}),
      a: e.node_a_id, b: e.node_b_id, kind: e.kind, m: e.distance_m, accessible: e.accessible,
      ...(e.via_present ? { via: e.via_points.map(p => [p.x, p.z]) } : {}),
    })),
  };
}

// This service reads the Phase 1 schema. Operational data and approved
// underlay selections do not exist in that schema.
export function createCampusService(db: CampusClient) {
  return {
    async health() {
      await db.$queryRaw`SELECT 1`;
      return { status: 'ok', db: 'connected' };
    },
    async overview() {
      const [campus, floors, roomCount] = await Promise.all([
        db.campuses.findUnique({ where: { id: 'campus' }, select: { id: true, geometry: true } }),
        db.floors.findMany({ where: { building_id: 'campus-building' }, orderBy: { level: 'asc' } }),
        db.rooms.count({ where: { building_id: 'campus-building' } }),
      ]);
      if (!campus) return null;
      return {
        id: campus.id, roomCount, floorCount: floors.length, floors: floors.map(floorSummary),
        highlights: null, announcements: null, facilityAvailability: null,
      };
    },
    async mapBundle() {
      const [campus, floors, cores] = await Promise.all([
        db.campuses.findUnique({ where: { id: 'campus' }, select: { px_per_metre: true, floor_height_m: true, geometry: true } }),
        db.floors.findMany({ where: { building_id: 'campus-building' }, orderBy: { level: 'asc' } }),
        db.vertical_cores.findMany({ where: { building_id: 'campus-building' }, orderBy: { id: 'asc' } }),
      ]);
      if (!campus) return null;
      const geometry = object(campus.geometry);
      const external = cores.find(core => core.kind === 'external_stair');
      const externalGeometry = external ? object(external.geometry) : {};
      return {
        campus: {
          pxPerMetre: campus.px_per_metre, floorHeight: campus.floor_height_m,
          entry: geometry.entry, shell: geometry.shell, solar: geometry.solar, court: geometry.court, meta: geometry.meta,
        },
        cores: {
          stairs: cores.filter(core => core.kind === 'stair').map(core => core.geometry),
          lifts: cores.filter(core => core.kind === 'lift').map(core => core.geometry),
          msStair: externalGeometry.msStair, ms: externalGeometry.ms,
        },
        floors: floors.map(floor => ({
          level: floor.level, shortCode: floor.level === 0 ? 'G' : String(floor.level).padStart(2, '0'),
          name: floor.name, underlayUrl: null, underlayCorners: floor.corners,
        })),
      };
    },
    async floors() {
      const floors = await db.floors.findMany({ where: { building_id: 'campus-building' }, orderBy: { level: 'asc' } });
      return floors.map(floorSummary);
    },
    async buildings() {
      return db.buildings.findMany({
        where: { campus_id: 'campus' }, orderBy: { id: 'asc' },
        select: { id: true, campus_id: true, name: true },
      });
    },
    async building(id: string) {
      return db.buildings.findFirst({
        where: { id, campus_id: 'campus' },
        select: {
          id: true, campus_id: true, name: true,
          floors: { orderBy: { level: 'asc' }, select: { level: true, name: true, registration: true } },
        },
      });
    },
    async floorGeometry(level: number) {
      const floor = await db.floors.findFirst({ where: { building_id: 'campus-building', level } });
      if (!floor) return null;
      const rooms = await db.rooms.findMany({ where: { floor_id: floor.id, building_id: floor.building_id }, orderBy: { id: 'asc' } });
      return {
        floor: {
          level: floor.level, name: floor.name, drawingPage: floor.drawing_page, circulation: floor.circulation, walls: floor.walls,
          notes: floor.notes, registration: floor.registration, underlay: { url: null, corners: floor.corners },
        },
        rooms: rooms.map(roomPayload),
      };
    },
    async rooms(filters: RoomFilters) {
      const { q, floor, category, wing, status, page, limit } = filters;
      const where = {
        building_id: 'campus-building',
        ...(floor === undefined ? {} : { floor_level: floor }),
        ...(category ? { category } : {}), ...(wing ? { wing } : {}), ...(status ? { status } : {}),
        ...(q ? { OR: ['room_no', 'name', 'category', 'wing', 'department_raw'].map(field => ({
          [field]: { contains: q, mode: 'insensitive' as const },
        })) } : {}),
      };
      const [rows, total] = await Promise.all([
        db.rooms.findMany({ where, orderBy: { id: 'asc' }, skip: (page - 1) * limit, take: limit }),
        db.rooms.count({ where }),
      ]);
      return { items: rows.map(roomPayload), page, limit, total };
    },
    async roomFacets() {
      const rows = await db.rooms.findMany({
        where: { building_id: 'campus-building' }, distinct: ['category'], select: { category: true },
        orderBy: { category: 'asc' },
      });
      return { categories: rows.map(row => row.category) };
    },
    async room(id: string) {
      const room = await db.rooms.findFirst({ where: { id, building_id: 'campus-building' } });
      return room ? { ...roomPayload(room), verification_status: room.status, availability_status: null } : null;
    },
    async navigationGraph() {
      return readNavigationGraph(db);
    },
    async routeSnapshot() {
      return db.$transaction(async tx => {
        const graph = await readNavigationGraph(tx, true);
        const rooms = await tx.rooms.findMany({
          where: { building_id: 'campus-building' }, orderBy: { id: 'asc' },
          select: { id: true, room_no: true, name: true },
        });
        return { graph, rooms };
      }, { isolationLevel: 'RepeatableRead' });
    },
    async unlocated() {
      return db.unlocated_spaces.findMany({
        where: { campus_id: 'campus' }, orderBy: { id: 'asc' },
        select: { id: true, room_no: true, schedule_type: true, schedule_area: true },
      });
    },
  };
}

export type CampusService = ReturnType<typeof createCampusService>;
