import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { ATLAS_CAMPUS, type Campus, type Room } from '../vppAtlas/data';
import { loadCoreSummary, loadDirectory, loadGraphCounts, useCampusApi } from './campusApi';
import { resolveRoomReference } from './legacyRoomLinks';

export type Catalog = {
  rooms: Room[];
  floors: Array<{ level: number; name: string }>;
  graph: { nodes: number; edges: number; accessible: number };
  cores: Pick<Campus['core'], 'stairs' | 'lifts'>;
};
export type CatalogState = {
  catalog: Catalog | null;
  status: 'loading' | 'ready' | 'error';
  retry: () => void;
};

export const offlineCatalog: Catalog = {
  rooms: ATLAS_CAMPUS.rooms, floors: ATLAS_CAMPUS.floors,
  graph: { nodes: ATLAS_CAMPUS.nodes.length, edges: ATLAS_CAMPUS.edges.length,
    accessible: ATLAS_CAMPUS.edges.filter(edge => edge.accessible).length },
  cores: { stairs: ATLAS_CAMPUS.core.stairs, lifts: ATLAS_CAMPUS.core.lifts },
};

export async function loadApiCatalog(signal: AbortSignal): Promise<Catalog> {
  const [directory, graph, cores] = await Promise.all([
    loadDirectory({ q: '', floor: 'all', category: 'All' }, signal),
    loadGraphCounts(signal),
    loadCoreSummary(signal),
  ]);
  return { rooms: directory.rooms, floors: directory.floors, graph, cores };
}

export const CampusCatalogContext = createContext<CatalogState | null>(null);
export function CampusCatalogProvider({ children }: { children: ReactNode }) {
  const [catalog, setCatalog] = useState<Catalog | null>(useCampusApi ? null : offlineCatalog);
  const [status, setStatus] = useState<CatalogState['status']>(useCampusApi ? 'loading' : 'ready');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!useCampusApi) return;
    const controller = new AbortController();
    setCatalog(null); setStatus('loading');
    loadApiCatalog(controller.signal).then(data => {
      if (!controller.signal.aborted) { setCatalog(data); setStatus('ready'); }
    }).catch(() => {
      if (!controller.signal.aborted) setStatus('error');
    });
    return () => controller.abort();
  }, [attempt]);
  return <CampusCatalogContext.Provider value={{ catalog, status, retry: () => setAttempt(n => n + 1) }}>
    {children}
  </CampusCatalogContext.Provider>;
}

export function useCampusCatalog() {
  const value = useContext(CampusCatalogContext);
  if (!value) throw new Error('CampusCatalogProvider is required');
  return value;
}

export function findCatalogRoom(catalog: Catalog | null, id: string) {
  return catalog?.rooms.find(room => room.id === id);
}
export function floorName(catalog: Catalog, level: number) {
  return catalog.floors.find(floor => floor.level === level)?.name ?? `Floor ${level}`;
}
export function searchCatalog(catalog: Catalog, query: string, limit = 18) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return catalog.rooms.filter(room => {
    const text = [room.no, room.name, room.category, room.wing, room.department ?? '', floorName(catalog, room.floor)].join(' ').toLowerCase();
    return words.every(word => text.includes(word));
  }).slice(0, limit);
}
export function roomHash(id: string, route = false) {
  return (route ? 'atlas-to=' : 'room=') + encodeURIComponent(id);
}
export function parseRoomQr(text: string): string | null {
  const value = text.trim();
  try {
    if (value.startsWith('vppcoeva://room/')) return decodeURIComponent(value.slice('vppcoeva://room/'.length)) || null;
    const url = new URL(value);
    return url.searchParams.get('room') ?? new URLSearchParams(url.hash.slice(1)).get('room');
  } catch { return value || null; }
}
export function resolveQrRoom(catalog: Catalog | null, text: string) {
  const id = parseRoomQr(text);
  return id ? resolveRoomReference(catalog, id) : undefined;
}

// Explicit matches to the traced inventory. The general applied-arts card
// describes a group of spaces and has no single corresponding room.
const highlightRoomIds: Record<string, string> = {
  'room-411-412': 'F4-411&412', 'room-113': 'F1-113', 'room-216': 'F2-216',
  'room-101': 'F1-101', 'room-first-aid': 'F0-018',
};
export function highlightRoom(catalog: Catalog | null, legacyId: string) {
  const id = highlightRoomIds[legacyId];
  return id ? findCatalogRoom(catalog, id) : undefined;
}
