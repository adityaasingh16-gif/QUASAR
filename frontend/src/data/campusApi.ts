import type { Campus, CampusRepository, Floor, Pt, Room } from '../vppAtlas/data';

const environment = (import.meta as ImportMeta & { env?: { VITE_QUASAR_DATA_SOURCE?: string; VITE_API_BASE_URL?: string } }).env;
export const useCampusApi = environment?.VITE_QUASAR_DATA_SOURCE === 'api';
const apiBaseUrl = (environment?.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${apiBaseUrl}/api/v1${normalizedPath}`;
}

type FloorSummary = { level: number; name: string };
type DirectoryResult = { rooms: Room[]; floors: FloorSummary[]; categories: string[]; total: number };

async function read<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(apiUrl(path), { signal });
  if (!response.ok) throw new Error('Campus data could not be loaded.');
  return await response.json() as T;
}

export async function loadDirectory(
  filters: { q: string; floor: number | 'all'; category: string }, signal: AbortSignal,
): Promise<DirectoryResult> {
  const [floors, facets] = await Promise.all([
    read<FloorSummary[]>('/floors', signal),
    read<{ categories: string[] }>('/rooms/facets', signal),
  ]);
  const query = new URLSearchParams({ page: '1', limit: '100' });
  if (filters.q.trim()) query.set('q', filters.q.trim());
  if (filters.floor !== 'all') query.set('floor', String(filters.floor));
  if (filters.category !== 'All') query.set('category', filters.category);
  type Page = { items: Room[]; total: number };
  const first = await read<Page>('/rooms?' + query, signal);
  const rooms = [...first.items];
  for (let page = 2; rooms.length < first.total; page++) {
    query.set('page', String(page));
    const next = await read<Page>('/rooms?' + query, signal);
    if (!next.items.length) throw new Error('Campus directory changed while loading. Try again.');
    rooms.push(...next.items);
  }
  return { rooms, floors, categories: facets.categories, total: first.total };
}

export type { DirectoryResult };

export function loadOverview(signal: AbortSignal) {
  return read<{ roomCount: number; floorCount: number }>('/campus/overview', signal);
}

export async function loadGraphCounts(signal: AbortSignal) {
  const graph = await read<{ nodes: unknown[]; edges: Array<{ accessible: boolean }> }>('/navigation/graph', signal);
  return { nodes: graph.nodes.length, edges: graph.edges.length, accessible: graph.edges.filter(e => e.accessible).length };
}

export async function loadCoreSummary(signal: AbortSignal) {
  const bundle = await read<{ cores: { stairs: Campus['core']['stairs']; lifts: Campus['core']['lifts'] } }>('/map/bundle', signal);
  return bundle.cores;
}

export type ReviewDetails = {
  buildings: Array<{ id: string; campus_id: string; name: string }>;
  floors: Array<{ level: number; name: string; registration: { mean_m: number; max_m: number }; underlayUrl: string | null }>;
  unlocated: Array<{ id: string | null; room_no: string; schedule_type: string; schedule_area: number | null }>;
};

export async function loadReviewDetails(signal: AbortSignal): Promise<ReviewDetails> {
  const [buildings, floors, unlocated] = await Promise.all([
    read<ReviewDetails['buildings']>('/buildings', signal),
    read<ReviewDetails['floors']>('/floors', signal),
    read<ReviewDetails['unlocated']>('/unlocated-spaces', signal),
  ]);
  return { buildings, floors, unlocated };
}

// The existing renderer consumes the same geometry shape in both modes.
// Pending floor images have no approved URL in the application schema.
export class ApiCampusRepository implements CampusRepository {
  async load(): Promise<Campus> {
    const signal = new AbortController().signal;
    type Bundle = {
      campus: Pick<Campus, 'meta' | 'entry' | 'shell' | 'solar'> & { court: Campus['core']['court'] };
      cores: Omit<Campus['core'], 'court'>;
      floors: Array<{ level: number; name: string; underlayCorners: Pt[] }>;
    };
    type Geometry = { floor: Omit<Floor, 'underlay'> & { underlay: { url: string | null; corners: Pt[] } }; rooms: Room[] };
    const [bundle, graph] = await Promise.all([
      read<Bundle>('/map/bundle', signal),
      read<Pick<Campus, 'nodes' | 'edges'>>('/navigation/graph', signal),
    ]);
    const geometry = await Promise.all(bundle.floors.map(f => read<Geometry>('/floors/' + f.level + '/geometry', signal)));
    geometry.sort((a, b) => a.floor.level - b.floor.level);
    if (geometry.some((g, index) => g.floor.level !== index)) {
      throw new Error('Campus floor levels must be contiguous for this renderer.');
    }
    return {
      meta: bundle.campus.meta, entry: bundle.campus.entry, shell: bundle.campus.shell, solar: bundle.campus.solar,
      core: { ...bundle.cores, court: bundle.campus.court }, nodes: graph.nodes, edges: graph.edges,
      floors: geometry.map(({ floor }) => ({
        level: floor.level, name: floor.name, drawingPage: floor.drawingPage, circulation: floor.circulation,
        walls: floor.walls, notes: floor.notes, registration: floor.registration,
        underlay: { uri: floor.underlay.url, corners: floor.underlay.corners },
      })),
      rooms: geometry.flatMap(g => g.rooms),
    };
  }
}

export type LiveAnnouncement = {
  id: string;
  title: string;
  body: string;
  severity: 'info' | 'notice' | 'warning' | 'urgent';
  floor_level: number | null;
  event_id: string | null;
};

export type LiveEvent = {
  id: string;
  title: string;
  description: string | null;
  status: string;
  starts_at: string;
  ends_at: string;
};

export type ActiveCondition = {
  id: string; condition_type: string; room_id: string | null; title: string;
  reason: string | null; effective_start: string; effective_end: string;
};

export type VisitorProfile = {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  recommended_entry_node_id: string | null;
  accessible_default: boolean;
  checklist_json: string[];
  highlights_json: string[];
};

export function readFeedItems<T>(data: { items: T[] }): T[] {
  if (!data || !Array.isArray(data.items)) throw new Error('Unexpected campus feed response.');
  return data.items;
}

export async function loadActiveAnnouncements(signal: AbortSignal): Promise<LiveAnnouncement[]> {
  if (!useCampusApi) return [];
  const data = await read<{ items: LiveAnnouncement[] }>('/announcements', signal);
  return readFeedItems(data);
}

export async function loadEvents(signal: AbortSignal): Promise<LiveEvent[]> {
  if (!useCampusApi) return [];
  const data = await read<{ items: LiveEvent[] }>('/events', signal);
  return readFeedItems(data);
}

export async function loadActiveConditions(signal: AbortSignal): Promise<ActiveCondition[]> {
  if (!useCampusApi) return [];
  const items = readFeedItems(await read<{ items: ActiveCondition[] }>('/conditions/active', signal));
  if (items.some(item => !item || typeof item.id !== 'string' || typeof item.condition_type !== 'string'
    || typeof item.title !== 'string' || !Number.isFinite(Date.parse(item.effective_start))
    || !Number.isFinite(Date.parse(item.effective_end)))) throw new Error('Unexpected condition response.');
  return items;
}

export async function loadVisitorProfiles(signal: AbortSignal): Promise<VisitorProfile[]> {
  if (!useCampusApi) return [];
  const data = await read<{ items: VisitorProfile[] }>('/visitors/profiles', signal);
  return data.items;
}

export async function resolveQrCode(code: string, signal: AbortSignal) {
  if (!useCampusApi) return null;
  return read<{
    code: string;
    label: string;
    targetType: 'room' | 'entrance' | 'event_venue' | 'custom';
    roomId: string | null;
    entranceNodeId: string | null;
    eventVenueId: string | null;
    customPath: string | null;
    deepLink: string;
  }>('/qr/resolve/' + encodeURIComponent(code), signal);
}

export async function trackAnalyticsEvent(payload: {
  eventName: 'route_computed' | 'qr_resolved' | 'search_executed' | 'floor_viewed' | 'accessibility_toggled' | 'event_viewed';
  floorLevel?: number | null;
  targetType?: string | null;
  accessible?: boolean | null;
}, apiMode = useCampusApi) {
  if (!apiMode) return;
  try {
    await fetch(apiUrl('/analytics/events'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    // Non-blocking telemetry
  }
}

export async function submitResearchObservation(payload: {
  participantType: string;
  scenario: string;
  outcome: 'completed' | 'assisted' | 'abandoned' | 'blocked';
  durationSeconds?: number | null;
  notes: string;
  floorLevel?: number | null;
}) {
  if (!useCampusApi) return null;
  const res = await fetch(apiUrl('/research/observations'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('Could not record research observation');
  return res.json() as Promise<{ id: string }>;
}

export async function submitUsabilityTestSession(payload: {
  personaSlug: string;
  taskName: string;
  success: boolean;
  susScore?: number | null;
  feedback?: string | null;
}) {
  if (!useCampusApi) return null;
  const res = await fetch(apiUrl('/research/usability-tests'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('Could not record usability test session');
  return res.json() as Promise<{ id: string }>;
}
