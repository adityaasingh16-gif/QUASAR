import { CAMPUS_ROOMS } from './campusData';
import type { Catalog } from './campusCatalog';

const normalizeCode = (code: string) => code.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Resolve old links only when the traced inventory identifies one room. */
export function resolveRoomReference(catalog: Catalog | null, reference: string) {
  if (!catalog) return undefined;
  const exact = catalog.rooms.find(room => room.id === reference);
  if (exact) return exact;
  const legacy = CAMPUS_ROOMS.find(room => room.id === reference);
  if (legacy) {
    if (legacy.id === 'room-first-aid') {
      return catalog.rooms.find(room => room.id === 'F0-018' && room.floor === legacy.floor);
    }
    const matches = catalog.rooms.filter(room =>
      room.floor === legacy.floor && normalizeCode(room.no) === normalizeCode(legacy.code));
    return matches.length === 1 ? matches[0] : undefined;
  }
  const byNumber = catalog.rooms.filter(room => room.no.toLowerCase() === reference.toLowerCase());
  return byNumber.length === 1 ? byNumber[0] : undefined;
}

export function resolveNavigationReference(catalog: Catalog | null, reference: string) {
  const room = resolveRoomReference(catalog, reference);
  if (room || !catalog) return room;
  const matches = catalog.rooms.filter(item => normalizeCode(item.name) === normalizeCode(reference));
  return matches.length === 1 ? matches[0] : undefined;
}
