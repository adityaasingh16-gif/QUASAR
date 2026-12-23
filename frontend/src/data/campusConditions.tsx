import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { apiUrl, loadActiveConditions, useCampusApi, type ActiveCondition } from './campusApi';

export type ConditionFeed = { status: 'loading' | 'ready' | 'error' | 'offline'; items: ActiveCondition[] };
const initial: ConditionFeed = { status: useCampusApi ? 'loading' : 'offline', items: [] };
const ConditionsContext = createContext<ConditionFeed>(initial);

export function roomClosures(feed: ConditionFeed, roomId: string, now = Date.now()): ActiveCondition[] {
  if (feed.status !== 'ready') return [];
  return feed.items.filter(item => item.room_id === roomId && item.condition_type === 'closure'
    && Date.parse(item.effective_start) <= now && Date.parse(item.effective_end) > now);
}

export function CampusConditionsProvider({ children }: { children: ReactNode }) {
  const [feed, setFeed] = useState<ConditionFeed>(initial);
  useEffect(() => {
    if (!useCampusApi) return;
    const controller = new AbortController();
    let pending = false;
    const refresh = async () => {
      if (pending || controller.signal.aborted) return;
      pending = true;
      try {
        const items = await loadActiveConditions(controller.signal);
        if (!controller.signal.aborted) setFeed({ status: 'ready', items });
      } catch {
        if (!controller.signal.aborted) setFeed({ status: 'error', items: [] });
      } finally { pending = false; }
    };
    void refresh();
    const poll = window.setInterval(() => { void refresh(); }, 15000);
    const onFocus = () => { void refresh(); };
    window.addEventListener('focus', onFocus);
    const stream = typeof EventSource === 'undefined' ? null : new EventSource(apiUrl('/events/stream'));
    const onUpdate = (event: MessageEvent) => {
      try {
        const data = JSON.parse(event.data) as { domain?: string };
        if (data.domain === 'conditions' || data.domain === 'events') void refresh();
      } catch { /* Polling also refreshes the feed. */ }
    };
    stream?.addEventListener('outbox', onUpdate);
    stream?.addEventListener('reset', onFocus);
    stream?.addEventListener('open', onFocus);
    return () => {
      controller.abort(); window.clearInterval(poll); window.removeEventListener('focus', onFocus); stream?.close();
    };
  }, []);
  // Re-render at the known end boundary even if the lifecycle worker is delayed.
  useEffect(() => {
    if (feed.status !== 'ready') return;
    const now = Date.now();
    const ends = feed.items.map(item => Date.parse(item.effective_end)).filter(end => end > now);
    if (!ends.length) return;
    const timer = window.setTimeout(() => setFeed(current => ({ ...current })), Math.min(Math.min(...ends) - now + 1, 2147483647));
    return () => window.clearTimeout(timer);
  }, [feed]);
  return <ConditionsContext.Provider value={feed}>{children}</ConditionsContext.Provider>;
}

export const useCampusConditions = () => useContext(ConditionsContext);

export function RoomAvailability({ roomId }: { roomId: string }) {
  const feed = useCampusConditions();
  const closures = roomClosures(feed, roomId);
  if (feed.status === 'error') return <span className="text-xs text-slate-400">Availability unknown</span>;
  if (!closures.length) return null;
  return <div className="text-xs text-amber-300" role="status">
    <strong>Temporarily unavailable</strong>
    {closures.map(item => <div key={item.id}>{item.title}{item.reason ? ` · ${item.reason}` : ''}</div>)}
  </div>;
}
