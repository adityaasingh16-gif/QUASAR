import { useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Info, Layers, Navigation, Search, X } from 'lucide-react';
import { floorName, roomHash, searchCatalog, useCampusCatalog } from '../data/campusCatalog';
import { CATEGORY } from '../vppAtlas/scene';
import { useCampusStore } from '../store/useCampusStore';
import type { FloorNumber } from '../data/campusData';
import { RoomAvailability } from '../data/campusConditions';

const QUICK_SUGGESTIONS = [
  { label: '411 & 412 Studio', query: '411' },
  { label: 'Classroom 202', query: '202' },
  { label: 'Library 113', query: '113' },
  { label: 'Seminar Hall 216', query: '216' },
  { label: 'Principal Office', query: 'Principal' },
  { label: 'Workshop 314', query: '314' },
];

export function SearchFinderModal({ open }: { open?: boolean } = {}) {
  const searchOpen = useCampusStore((s) => s.searchOpen);
  const isOpen = open ?? searchOpen;
  const setSearchOpen = useCampusStore((s) => s.setSearchOpen);
  const setActiveSection = useCampusStore((s) => s.setActiveSection);
  const selectFloor = useCampusStore((s) => s.selectFloor);
  const { catalog, status, retry } = useCampusCatalog();

  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const t = window.setTimeout(() => inputRef.current?.focus(), 40);
      return () => {
        window.clearTimeout(t);
        if (previous?.isConnected) previous.focus();
      };
    }
  }, [isOpen]);

  const results = useMemo(() => catalog ? searchCatalog(catalog, query) : [], [catalog, query]);

  if (!isOpen) return null;

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Smart Campus Room Finder"
      className="fixed inset-0 z-50 flex items-start justify-center pt-[8vh] px-4 bg-black/75"
      onClick={() => setSearchOpen(false)}
      onKeyDown={event => {
        if (event.key !== 'Tab') return;
        const controls = dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), [tabindex="0"]');
        if (!controls?.length) return;
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }}
    >
      <div
        className="w-full max-w-2xl rounded-xl bg-[#0B101B] border border-white/15 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Header */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/10">
          <Search className="w-5 h-5 text-orange-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            aria-label="Search campus rooms"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search room number, lab, studio, workshop, or floor (e.g. 411, 202, Library)..."
            className="w-full bg-transparent text-sm sm:text-base text-white placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-orange-400 rounded-sm"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="text-xs text-slate-400 hover:text-white px-2 py-1"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={() => setSearchOpen(false)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
            aria-label="Close search"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Quick Chips (interactive filter buttons) */}
        <div className="flex items-center gap-1.5 px-4 py-2.5 border-b border-white/8 overflow-x-auto bg-[#070A10]/60">
          <span className="text-[11px] text-slate-500 whitespace-nowrap mr-1">Quick Find:</span>
          {QUICK_SUGGESTIONS.map((item) => (
            <button
              key={item.query}
              type="button"
              onClick={() => setQuery(item.query)}
              className={`px-2.5 py-1 rounded-md text-xs transition-colors whitespace-nowrap shrink-0 ${
                query === item.query
                  ? 'bg-orange-500 text-slate-950 font-semibold'
                  : 'bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Results */}
        <div className="max-h-[54vh] overflow-y-auto divide-y divide-white/8">
          {status === 'loading' ? (
            <p role="status" className="py-12 text-center text-sm text-slate-400">Loading campus rooms…</p>
          ) : status === 'error' ? (
            <div role="alert" className="py-12 text-center text-sm text-orange-300">
              Campus rooms could not be loaded. <button type="button" onClick={retry} className="underline">Try again</button>
            </div>
          ) : results.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-400">
              No matching spaces found in the 7-floor VPPCOE&VA inventory for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            results.map((room) => {
              const floorLabel = catalog ? floorName(catalog, room.floor) : '';
              const catMeta = CATEGORY[room.category] ?? { color: '#94a3b8', label: room.category };
              return (
                <div
                  key={room.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 hover:bg-white/[0.03] transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="mt-0.5 p-2 rounded-lg bg-white/5 border border-white/8 shrink-0">
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: catMeta.color }} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate">
                        {room.name}
                      </div>
                      <RoomAvailability roomId={room.id} />
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                        <span className="font-mono text-slate-200">Room {room.no}</span>
                        <span aria-hidden="true">·</span>
                        <span>{floorLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span style={{ color: catMeta.color }}>{room.category}</span>
                      </div>
                    </div>
                  </div>

                  {/* 4 Explicit Room Discovery Actions */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        window.location.hash = roomHash(room.id);
                        setActiveSection('campus3d');
                        setSearchOpen(false);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-orange-500 hover:bg-orange-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      <Compass className="w-3.5 h-3.5" />
                      3D
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        window.location.hash = roomHash(room.id);
                        selectFloor(room.floor as FloorNumber, true);
                        setActiveSection('floors');
                        setSearchOpen(false);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-white/6 hover:bg-white/12 text-slate-200 text-xs font-medium transition-colors whitespace-nowrap"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      Plan
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        window.location.hash = roomHash(room.id, true);
                        setActiveSection('navigate');
                        setSearchOpen(false);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/30 text-cyan-300 text-xs font-medium transition-colors whitespace-nowrap"
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      Navigate
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        window.location.hash = roomHash(room.id);
                        setActiveSection('campus3d');
                        setSearchOpen(false);
                      }}
                      title="Show room information"
                      aria-label={`Show information for ${room.name}`}
                      className="p-1.5 rounded-md bg-white/5 hover:bg-white/10 text-slate-300 transition-colors"
                    >
                      <Info className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Keyboard Shortcut Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#070A10] border-t border-white/10 text-[11px] text-slate-500">
          <span>
            Shortcuts: <span className="font-mono text-slate-300">0–6</span> Floor ·{' '}
            <span className="font-mono text-slate-300">E</span> Explode ·{' '}
            <span className="font-mono text-slate-300">M</span> 2D/3D ·{' '}
            <span className="font-mono text-slate-300">H</span> Hide HUD
          </span>
          <span className="font-mono">{results.length} matching spaces</span>
        </div>
      </div>
    </div>
  );
}
