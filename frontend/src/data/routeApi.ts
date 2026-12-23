import type { Campus, NavNode } from '../vppAtlas/data';
import { findRoute, type Route } from '../vppAtlas/nav';
import { apiUrl, loadActiveConditions, useCampusApi } from './campusApi';

export type RouteResult = Route & {
  fromNodeId: string;
  toTargetId: string;
  accessible: boolean;
  warnings?: string[];
  appliedConditions?: Array<{ id: string; conditionType: string; title: string }>;
  revisions?: { navigation: string; conditions: string | null; events: string | null };
};

export function conditionIdsChanged(previous: Array<{ id: string }>, current: Array<{ id: string }>) {
  return JSON.stringify(previous.map(item => item.id).sort()) !== JSON.stringify(current.map(item => item.id).sort());
}

/** Revalidate the graph version used by a displayed route when the page is active. */
export function watchRouteRevision(route: RouteResult, onChange: () => void, apiMode = useCampusApi): () => void {
  if (!apiMode || !route.revisions) return () => {};
  const expected = `W/"navigation-${route.revisions.navigation}"`;
  const controller = new AbortController();
  let checking = false, changed = false;
  const check = async () => {
    if (document.hidden || checking || changed) return;
    checking = true;
    try {
      const response = await fetch(apiUrl('/navigation/graph'), {
        signal: controller.signal, headers: { 'If-None-Match': expected }, cache: 'no-store',
      });
      if (response.ok && response.headers.get('ETag') && response.headers.get('ETag') !== expected) {
        changed = true;
        onChange();
      }
      if (!changed && route.appliedConditions && route.revisions?.conditions != null) {
        const current = await loadActiveConditions(controller.signal);
        if (!controller.signal.aborted && conditionIdsChanged(route.appliedConditions, current)) {
          changed = true;
          onChange();
        }
      }
    } catch {
      // A failed check does not establish a new revision.
    } finally { checking = false; }
  };
  const timer = window.setInterval(() => { void check(); }, 30000);
  const onFocus = () => { void check(); };
  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onFocus);
  let es: EventSource | null = null;
  if (typeof EventSource !== 'undefined') {
    es = new EventSource(apiUrl('/events/stream'));
    const onOutbox = (evt: MessageEvent) => {
      try {
        const data = JSON.parse(evt.data) as { domain?: string };
        if (data.domain === 'conditions' || data.domain === 'events' || data.domain === 'navigation') {
          changed = true;
          onChange();
        }
      } catch {
        // ignore malformed keepalive/event
      }
    };
    es.addEventListener('outbox', onOutbox);
    es.addEventListener('reset', () => {
      changed = true;
      onChange();
    });
  }
  return () => {
    es?.close();
    controller.abort(); window.clearInterval(timer);
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('visibilitychange', onFocus);
  };
}

export async function loadRoute(
  campus: Campus, fromNodeId: string, toTargetId: string, accessible: boolean,
  label: (node: NavNode) => string, signal: AbortSignal,
): Promise<RouteResult> {
  if (useCampusApi) {
    return requestApiRoute(fromNodeId, toTargetId, accessible, signal);
  }
  // The offline drawing mode has no backend connection.
  const room = campus.rooms.find(r => r.id === toTargetId);
  const route = room && findRoute(campus, fromNodeId, `${room.id}@${room.floor}`, accessible, label);
  if (!route) throw new Error('No connected route was found in the traced graph.');
  return { ...route, fromNodeId, toTargetId, accessible };
}

export async function requestApiRoute(
  fromNodeId: string, toTargetId: string, accessible: boolean, signal: AbortSignal,
): Promise<RouteResult> {
  const response = await fetch(apiUrl('/routes/compute'), {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fromNodeId, toTargetId, accessible }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
    throw new Error(body?.error?.message ?? 'The route could not be loaded.');
  }
  return await response.json() as RouteResult;
}
