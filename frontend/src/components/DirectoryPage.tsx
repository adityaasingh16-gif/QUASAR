import { useEffect, useMemo, useState } from 'react';
import { Compass, Navigation, Search } from 'lucide-react';
import { ATLAS_CAMPUS } from '../vppAtlas/data';
import { CATEGORY } from '../vppAtlas/scene';
import { useCampusStore } from '../store/useCampusStore';
import { loadDirectory, useCampusApi, type DirectoryResult } from '../data/campusApi';
import { RoomAvailability } from '../data/campusConditions';

const CATEGORIES = ['All', ...Array.from(new Set(ATLAS_CAMPUS.rooms.map((r) => r.category)))];

export function DirectoryPage() {
  const [directoryCategory, setDirectoryCategory] = useState('All');
  const setActiveSection = useCampusStore((s) => s.setActiveSection);
  const openRealMap = (roomId: string, route: boolean) => {
    window.location.hash = route ? 'atlas-to=' + encodeURIComponent(roomId) : 'room=' + encodeURIComponent(roomId);
    setActiveSection(route ? 'navigate' : 'campus3d');
  };

  const [query, setQuery] = useState('');
  const [floorFilter, setFloorFilter] = useState<number | 'all'>('all');
  const [remote, setRemote] = useState<DirectoryResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!useCampusApi) return;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    loadDirectory({ q: query, floor: floorFilter, category: directoryCategory }, controller.signal)
      .then(result => { if (!controller.signal.aborted) setRemote(result); })
      .catch(() => { if (!controller.signal.aborted) setError('Campus directory could not be loaded.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [query, floorFilter, directoryCategory]);

  const floors = useCampusApi ? remote?.floors ?? [] : ATLAS_CAMPUS.floors;
  const categories = useCampusApi ? ['All', ...remote?.categories ?? []] : CATEGORIES;

  const filtered = useMemo(() => {
    if (useCampusApi) return remote?.rooms ?? [];
    const q = query.trim().toLowerCase();
    const base = ATLAS_CAMPUS.rooms.filter((r) => !q || [r.no, r.name, r.category, r.wing, r.department ?? '', ATLAS_CAMPUS.floors[r.floor].name].join(' ').toLowerCase().includes(q));
    return base.filter((room) => {
      if (directoryCategory !== 'All' && room.category !== directoryCategory) return false;
      if (floorFilter !== 'all' && room.floor !== floorFilter) return false;
      return true;
    });
  }, [query, directoryCategory, floorFilter, remote]);

  return (
    <div className="min-h-[calc(100vh-64px)] bg-[#070A10] text-slate-100 px-4 sm:px-6 py-8">
      <div className="max-w-[1280px] mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-white/10">
          <div>
            <div className="text-xs font-mono text-orange-400">
              CENTRALIZED AICTE CAMPUS INVENTORY
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-0.5">
              Digital Campus Directory
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => setActiveSection('review')}
              className="px-3 py-2 rounded-lg border border-white/15 text-sm text-slate-300 hover:text-white">
              Review source records
            </button>
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter by room code or name..."
                className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#0B101B] border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-orange-500"
              />
            </div>

            <select
              value={floorFilter}
              aria-label="Filter directory by floor"
              onChange={(e) =>
                setFloorFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
              }
              className="px-3 py-2 rounded-lg bg-[#0B101B] border border-white/15 text-sm text-white focus:outline-none focus:border-cyan-400"
            >
              <option value="all">All 7 Floors</option>
              {floors.map((fl) => (
                <option key={fl.level} value={fl.level}>
                  {fl.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Category Interactive Filter Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setDirectoryCategory(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                directoryCategory === cat
                  ? 'bg-orange-500 text-slate-950 font-semibold'
                  : 'bg-[#0B101B] text-slate-300 border border-white/10 hover:text-white hover:border-white/25'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Results Count */}
        <div className="text-xs font-mono text-slate-400 tabular-nums">
          {useCampusApi ? `Showing ${filtered.length} matching spaces` : `Showing ${filtered.length} of ${ATLAS_CAMPUS.rooms.length} traced spaces`}
        </div>

        {/* Directory Grid */}
        {useCampusApi && loading ? (
          <p className="text-sm text-slate-400">Loading campus directory…</p>
        ) : useCampusApi && error ? (
          <p role="alert" className="text-sm text-orange-300">{error}</p>
        ) : filtered.length === 0 ? (
          <div className="py-16 text-center rounded-xl bg-[#0B101B] border border-white/10 text-sm text-slate-400">
            No spaces match your selected category and filter criteria.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((room) => {
              const catMeta = CATEGORY[room.category] ?? { color: '#94a3b8', label: room.category };
              const floorMeta = floors.find(floor => floor.level === room.floor);
              return (
                <article
                  key={room.id}
                  className="flex flex-col justify-between p-5 rounded-xl bg-[#0B101B] border border-white/10 hover:border-white/20 transition-colors"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                      <span
                        className="inline-flex items-center gap-1.5 font-medium"
                        style={{ color: catMeta.color }}
                      >
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: catMeta.color }} />
                        {catMeta.label}
                      </span>
                      <span className="font-mono text-slate-300">
                        Room {room.no} · L{room.floor === 0 ? 'G' : String(room.floor).padStart(2, '0')}
                      </span>
                    </div>

                    <h2 className="mt-2.5 text-base font-semibold text-white">
                      {room.name}
                    </h2>
                    <RoomAvailability roomId={room.id} />

                    <div className="mt-1 text-xs text-slate-500">
                      {floorMeta?.name ?? `Floor ${room.floor}`} · {room.wing}
                    </div>

                    <p className="mt-2.5 text-xs text-slate-300 leading-relaxed">
                      {room.note ?? room.department ?? 'Mapped from the architectural floor drawing.'}
                    </p>
                  </div>

                  <div className="mt-4 pt-3 border-t border-white/8 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => openRealMap(room.id, false)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-orange-500/15 hover:bg-orange-500/25 border border-orange-400/30 text-xs font-semibold text-orange-300 transition-colors whitespace-nowrap"
                    >
                      <Compass className="w-3.5 h-3.5" />
                      Locate in 3D
                    </button>

                    <button
                      type="button"
                      onClick={() => openRealMap(room.id, true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/30 text-xs font-semibold text-cyan-300 transition-colors whitespace-nowrap"
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      Navigate
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
