import { ATLAS_CAMPUS, type Room } from '../vppAtlas/data';
import type { Catalog } from './campusCatalog';
import type { ReviewDetails } from './campusApi';

export const offlineReviewDetails: ReviewDetails = {
  buildings: [],
  floors: ATLAS_CAMPUS.floors.map(floor => ({
    level: floor.level, name: floor.name, registration: floor.registration, underlayUrl: null,
  })),
  unlocated: ATLAS_CAMPUS.meta.unlocated.map(space => ({
    id: null, room_no: space.no, schedule_type: space.type, schedule_area: space.area,
  })),
};

export function reviewSummary(catalog: Catalog) {
  const counts: Record<Room['status'], number> = {
    'cross-checked': 0, 'drawing-only': 0, conflict: 0, surveyed: 0,
  };
  for (const room of catalog.rooms) counts[room.status]++;
  return counts;
}

export function filterReviewRooms(catalog: Catalog, status: Room['status'] | 'all', floor: number | 'all', query: string) {
  const q = query.trim().toLowerCase();
  return catalog.rooms.filter(room =>
    (status === 'all' || room.status === status) &&
    (floor === 'all' || room.floor === floor) &&
    (!q || [room.id, room.no, room.name, room.category, room.note ?? ''].join(' ').toLowerCase().includes(q)),
  );
}
