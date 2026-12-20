import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, MapPin } from 'lucide-react';
import { loadReviewDetails, useCampusApi, type ReviewDetails } from '../data/campusApi';
import { roomHash, useCampusCatalog } from '../data/campusCatalog';
import { filterReviewRooms, offlineReviewDetails, reviewSummary } from '../data/campusReview';
import { useCampusStore } from '../store/useCampusStore';
import type { Room } from '../vppAtlas/data';

const statuses: Array<Room['status']> = ['cross-checked', 'drawing-only', 'conflict', 'surveyed'];
const pageSize = 30;

export function CampusReviewPage() {
  const { catalog, status, retry } = useCampusCatalog();
  const setSection = useCampusStore(s => s.setActiveSection);
  const [details, setDetails] = useState<ReviewDetails | null>(useCampusApi ? null : offlineReviewDetails);
  const [detailError, setDetailError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [roomStatus, setRoomStatus] = useState<Room['status'] | 'all'>('all');
  const [floor, setFloor] = useState<number | 'all'>('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (!useCampusApi) return;
    const controller = new AbortController();
    setDetails(null); setDetailError(false);
    loadReviewDetails(controller.signal)
      .then(value => { if (!controller.signal.aborted) setDetails(value); })
      .catch(() => { if (!controller.signal.aborted) setDetailError(true); });
    return () => controller.abort();
  }, [attempt]);

  const counts = useMemo(() => catalog ? reviewSummary(catalog) : null, [catalog]);
  const rooms = useMemo(() => catalog ? filterReviewRooms(catalog, roomStatus, floor, query) : [],
    [catalog, roomStatus, floor, query]);
  const pages = Math.max(1, Math.ceil(rooms.length / pageSize));
  const current = Math.min(page, pages);
  const openRoom = (id: string) => { window.location.hash = roomHash(id); setSection('campus3d'); };

  return <div className="min-h-screen bg-[#070A10] text-slate-100 px-4 sm:px-6 py-8">
    <div className="max-w-[1280px] mx-auto space-y-6">
      <header className="space-y-3">
        <button onClick={() => setSection('directory')} className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white">
          <ArrowLeft className="w-4 h-4" /> Directory
        </button>
        <div className="text-xs font-mono text-orange-400">CAMPUS INVENTORY</div>
        <h1 className="font-display text-3xl font-bold text-white">Campus data review</h1>
        <p className="text-sm text-slate-400">Read-only source records and drawing references. Verification labels describe the imported evidence.</p>
      </header>

      {status === 'loading' && <p role="status">Loading campus records…</p>}
      {status === 'error' && <p role="alert">Campus records could not be loaded. <button className="underline" onClick={retry}>Try again</button></p>}
      {counts && <section aria-label="Room status totals" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {statuses.map(item => <button key={item} onClick={() => { setRoomStatus(item); setPage(1); }}
          className={`text-left p-4 rounded-xl border ${roomStatus === item ? 'border-orange-400' : 'border-white/10'} bg-[#0B101B]`}>
          <span className="block text-xs text-slate-400">{item}</span>
          <span className="block text-2xl font-semibold mt-1">{counts[item]}</span>
        </button>)}
      </section>}

      <section className="rounded-xl border border-white/10 bg-[#0B101B] p-4 sm:p-5 space-y-4">
        <h2 className="text-xl font-semibold">Room records</h2>
        <div className="flex flex-wrap gap-3">
          <input aria-label="Search review records" value={query} onChange={e => { setQuery(e.target.value); setPage(1); }}
            placeholder="Room ID, name or note" className="rounded-lg bg-[#070A10] border border-white/15 px-3 py-2 text-sm" />
          <select aria-label="Review status" value={roomStatus}
            onChange={e => { setRoomStatus(e.target.value as Room['status'] | 'all'); setPage(1); }}
            className="rounded-lg bg-[#070A10] border border-white/15 px-3 py-2 text-sm">
            <option value="all">All statuses</option>{statuses.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <select aria-label="Review floor" value={floor}
            onChange={e => { setFloor(e.target.value === 'all' ? 'all' : Number(e.target.value)); setPage(1); }}
            className="rounded-lg bg-[#070A10] border border-white/15 px-3 py-2 text-sm">
            <option value="all">All floors</option>{catalog?.floors.map(f => <option key={f.level} value={f.level}>{f.name}</option>)}
          </select>
        </div>
        {catalog && (rooms.length ? <>
          <div className="space-y-2">
            {rooms.slice((current - 1) * pageSize, current * pageSize).map(room => <article key={room.id}
              className="p-3 rounded-lg border border-white/10 bg-[#070A10] flex flex-wrap justify-between gap-3">
              <div className="space-y-1">
                <div className="text-sm font-semibold">{room.no} · {room.name}</div>
                <div className="text-xs text-slate-400">{room.id} · Level {room.floor} · {room.status} · Source page {room.page}</div>
                {room.note && <p className="text-xs text-slate-300">{room.note}</p>}
              </div>
              <button onClick={() => openRoom(room.id)} className="inline-flex items-center gap-1 text-xs text-cyan-300">
                <MapPin className="w-4 h-4" /> View on map
              </button>
            </article>)}
          </div>
          <div className="flex items-center justify-between text-sm text-slate-400">
            <button disabled={current === 1} onClick={() => setPage(current - 1)} className="disabled:opacity-40">Previous</button>
            <span>Page {current} of {pages} · {rooms.length} records</span>
            <button disabled={current === pages} onClick={() => setPage(current + 1)} className="disabled:opacity-40">Next</button>
          </div>
        </> : <p role="status" className="text-sm text-slate-400">No room records match these filters.</p>)}
      </section>

      {detailError && <p role="alert">Floor and unlocated references could not be loaded. <button className="underline" onClick={() => setAttempt(n => n + 1)}>Try again</button></p>}
      {!details && !detailError && <p role="status">Loading floor references…</p>}
      {details && <>
        <section className="rounded-xl border border-white/10 bg-[#0B101B] p-5 space-y-3">
          <h2 className="text-xl font-semibold">Buildings and floors</h2>
          {details.buildings.length ? details.buildings.map(b => <p key={b.id} className="text-sm text-slate-300">{b.name} · {b.id}</p>)
            : <p className="text-sm text-slate-400">Building records are unavailable in this view.</p>}
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">{details.floors.map(f =>
            <article key={f.level} className="p-3 rounded-lg bg-[#070A10] border border-white/10">
              <h3 className="font-semibold text-sm">{f.name}</h3>
              <p className="text-xs text-slate-400 mt-1">Registration mean {f.registration.mean_m} m · maximum {f.registration.max_m} m</p>
              <p className="text-xs text-slate-400 mt-1">{useCampusApi && f.underlayUrl ? 'Image reference available' : 'No canonical image reference available'}</p>
            </article>)}</div>
        </section>
        <section className="rounded-xl border border-white/10 bg-[#0B101B] p-5 space-y-3">
          <h2 className="text-xl font-semibold">Unlocated spaces</h2>
          <p className="text-sm text-slate-400">These source entries have no mapped room geometry.</p>
          {details.unlocated.length ? details.unlocated.map(space => <div key={space.id ?? space.room_no}
            className="p-3 rounded-lg bg-[#070A10] border border-white/10 text-sm">
            {space.room_no} · {space.schedule_type} · {space.schedule_area === null ? 'Area unknown' : `${space.schedule_area} m²`}
          </div>) : <p className="text-sm text-slate-400">No unlocated entries returned.</p>}
        </section>
      </>}
    </div>
  </div>;
}
