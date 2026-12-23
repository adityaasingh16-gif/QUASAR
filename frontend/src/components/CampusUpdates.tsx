import { useEffect, useState } from 'react';
import { apiUrl, loadActiveAnnouncements, loadEvents, useCampusApi, type LiveAnnouncement, type LiveEvent } from '../data/campusApi';
import { formatCampusTime } from '../data/campusTime';

type Feed<T> = { status: 'loading' } | { status: 'error' } | { status: 'ready'; items: T[] };

export function visibleCampusEvents(events: LiveEvent[], now = Date.now()) {
  return events.filter(event => (event.status === 'scheduled' || event.status === 'active')
    && Number.isFinite(Date.parse(event.starts_at)) && Date.parse(event.ends_at) > now);
}

export function CampusUpdatesContent({ announcements, events, onRetry }: {
  announcements: Feed<LiveAnnouncement>; events: Feed<LiveEvent>; onRetry: () => void;
}) {
  const loading = announcements.status === 'loading' || events.status === 'loading';
  const failed = announcements.status === 'error' || events.status === 'error';
  const notices = announcements.status === 'ready' ? announcements.items : [];
  const listings = events.status === 'ready' ? events.items : [];
  if (!loading && !failed && !notices.length && !listings.length) return null;
  return <section aria-label="Campus updates" className="max-w-[1280px] mx-auto px-6 py-6 border-t border-white/8">
    {loading && <p role="status" className="text-sm text-slate-400 mb-3">Loading campus updates…</p>}
    {failed && <p role="alert" className="text-sm text-amber-300 mb-3">Some campus updates could not be loaded.{' '}
      <button type="button" className="underline" onClick={onRetry}>Retry</button>
    </p>}
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {notices.slice(0, 3).map(ann => <div key={ann.id} className="p-4 rounded-xl bg-[#0B101B] border border-orange-500/30">
        <div className="text-[10px] font-mono uppercase tracking-wider text-orange-400">{ann.severity} · LIVE ANNOUNCEMENT</div>
        <div className="text-sm font-semibold text-white mt-1">{ann.title}</div>
        <p className="text-xs text-slate-400 mt-1">{ann.body}</p>
      </div>)}
      {listings.slice(0, 3).map(ev => <div key={ev.id} className="p-4 rounded-xl bg-[#0B101B] border border-cyan-400/30">
        <div className="text-[10px] font-mono uppercase tracking-wider text-cyan-400">{ev.status} · CAMPUS EVENT</div>
        <div className="text-sm font-semibold text-white mt-1">{ev.title}</div>
        <p className="text-xs text-slate-400 mt-1">{formatCampusTime(ev.starts_at)} IST</p>
        {ev.description && <p className="text-xs text-slate-400 mt-1">{ev.description}</p>}
      </div>)}
    </div>
  </section>;
}

export function CampusUpdates() {
  const [attempt, setAttempt] = useState(0);
  const [announcements, setAnnouncements] = useState<Feed<LiveAnnouncement>>({ status: 'loading' });
  const [events, setEvents] = useState<Feed<LiveEvent>>({ status: 'loading' });
  useEffect(() => {
    if (!useCampusApi) return;
    const controller = new AbortController();
    loadActiveAnnouncements(controller.signal).then(items => {
      if (!controller.signal.aborted) setAnnouncements({ status: 'ready', items });
    }).catch(() => { if (!controller.signal.aborted) setAnnouncements({ status: 'error' }); });
    loadEvents(controller.signal).then(items => {
      if (!controller.signal.aborted) setEvents({ status: 'ready', items });
    }).catch(() => { if (!controller.signal.aborted) setEvents({ status: 'error' }); });
    return () => controller.abort();
  }, [attempt]);
  useEffect(() => {
    if (!useCampusApi) return;
    const refresh = () => setAttempt(n => n + 1);
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    const stream = typeof EventSource === 'undefined' ? null : new EventSource(apiUrl('/events/stream'));
    const update = (event: MessageEvent) => {
      try {
        const data = JSON.parse(event.data) as { domain?: string };
        if (data.domain === 'events' || data.domain === 'announcements') refresh();
      } catch { /* Polling also refreshes the feed. */ }
    };
    stream?.addEventListener('outbox', update);
    stream?.addEventListener('reset', refresh);
    stream?.addEventListener('open', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); stream?.close(); };
  }, []);
  if (!useCampusApi) return null;
  const visibleEvents = events.status === 'ready' ? { ...events, items: visibleCampusEvents(events.items) } : events;
  return <CampusUpdatesContent announcements={announcements} events={visibleEvents} onRetry={() => setAttempt(n => n + 1)} />;
}
