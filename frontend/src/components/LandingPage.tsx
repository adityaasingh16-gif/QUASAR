import { ArrowRight, Compass, Layers, MapPin, Search, ShieldCheck, Smartphone } from 'lucide-react';
import { CATEGORY_META, DirectoryCategory, FLOORS, type FloorNumber } from '../data/campusData';
import { useCampusStore } from '../store/useCampusStore';
import { CategoryPictogram, VppcoeEmblem } from './BrandAssets';
import { VppAtlasMap } from '../vppAtlas/VppAtlasMap';
import { useEffect, useState } from 'react';
import { loadOverview, useCampusApi } from '../data/campusApi';
import { CampusUpdates } from './CampusUpdates';
import { ATLAS_CAMPUS } from '../vppAtlas/data';
import { highlightRoom, roomHash, useCampusCatalog } from '../data/campusCatalog';

const HIGHLIGHT_FACILITIES: {
  title: string;
  floor: string;
  category: DirectoryCategory;
  roomId: string;
  summary: string;
}[] = [
  {
    title: 'Studio & Display Gallery 411–412',
    floor: 'Fourth Floor',
    category: 'Fine Arts',
    roomId: 'room-411-412',
    summary: 'Dedicated visual arts studio and exhibition display gallery supporting critiques and portfolio showcases.',
  },
  {
    title: 'Central Library & Reading Room 113',
    floor: 'First Floor',
    category: 'Student Facilities',
    roomId: 'room-113',
    summary: 'Quiet reference reading room and academic archive paired with the Sixth Floor Digital Library.',
  },
  {
    title: 'Seminar Hall 216',
    floor: 'Second Floor',
    category: 'Events & Seminar Spaces',
    roomId: 'room-216',
    summary: 'Institutional event and symposium auditorium hosting technical lectures and design reviews.',
  },
  {
    title: 'Engineering Laboratories 101–112',
    floor: 'First Floor',
    category: 'Laboratories',
    roomId: 'room-101',
    summary: 'Twelve sequential laboratory bays spanning the West, Central, and East wings of Level 1.',
  },
  {
    title: 'Applied Arts & Common Studios',
    floor: 'Fifth Floor',
    category: 'Applied Arts',
    roomId: 'room-519',
    summary: 'Interdisciplinary workshops, common creative studio, and applied arts facilities.',
  },
  {
    title: 'First Aid & Student Commons',
    floor: 'Ground Floor',
    category: 'Medical Facilities',
    roomId: 'room-first-aid',
    summary: 'Immediate medical assistance room alongside Canteen Commons, Principal Office, and Admin.',
  },
];

export function LandingPage() {
  const { catalog } = useCampusCatalog();
  const [metrics, setMetrics] = useState<{ roomCount: number; floorCount: number } | null>(
    useCampusApi ? null : { roomCount: ATLAS_CAMPUS.rooms.length, floorCount: ATLAS_CAMPUS.floors.length },
  );
  useEffect(() => {
    if (!useCampusApi) return;
    const controller = new AbortController();
    loadOverview(controller.signal).then(value => {
      if (!controller.signal.aborted) setMetrics(value);
    }).catch(() => { /* Leave unavailable counts unknown. */ });
    return () => controller.abort();
  }, []);
  const setActiveSection = useCampusStore((s) => s.setActiveSection);
  const setSearchOpen = useCampusStore((s) => s.setSearchOpen);
  const selectFloor = useCampusStore((s) => s.selectFloor);
  const openHighlight = (legacyId: string, floorPlan: boolean) => {
    const room = highlightRoom(catalog, legacyId);
    if (!room) return;
    window.location.hash = roomHash(room.id);
    if (floorPlan) selectFloor(room.floor as FloorNumber, true);
    setActiveSection(floorPlan ? 'floors' : 'campus3d');
  };

  return (
    <div className="w-full bg-[#070A10] text-slate-100">
      {/* HERO SECTION WITH LIVE INTERACTIVE 3D CAMPUS TWIN */}
      <section className="relative min-h-[calc(100vh-64px)] flex items-center overflow-hidden bg-arch-grid">
        {/* Live 3D Architectural Canvas Backdrop */}
        <div className="absolute inset-0 lg:left-[24%]">
          <VppAtlasMap height="100%" />
        </div>

        {/* Contrast Gradient Scrim for 4.5:1+ Legibility */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#070A10] via-[#070A10]/90 to-[#070A10]/30 lg:w-[70%]"
        />
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-[#070A10] to-transparent"
        />

        {/* Hero Foreground Content */}
        <div className="relative z-10 w-full max-w-[1280px] mx-auto px-4 sm:px-6 py-14 sm:py-20 lg:py-24">
          <div className="max-w-2xl space-y-6">
            <div className="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-full bg-[#0B101B]/90 border border-orange-500/30 text-[11px] font-mono tracking-wider text-orange-300">
              <VppcoeEmblem className="w-4 h-4" />
              <span>VPPCOE&amp;VA · QUASAR 5.0 DIGITAL CAMPUS</span>
            </div>

            <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.5rem] font-bold tracking-tight text-white leading-[1.08] [text-wrap:balance]">
              EXPLORE YOUR CAMPUS. BEYOND BOUNDARIES.
            </h1>

            <p className="text-base sm:text-lg text-slate-300 leading-relaxed max-w-xl">
              An intelligent digital campus experience connecting every floor, room, facility, and destination.
            </p>

            {/* Primary Hero CTAs */}
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setActiveSection('campus3d')}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-orange-500 hover:bg-orange-400 text-slate-950 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Compass className="w-4 h-4" />
                EXPLORE 3D CAMPUS
              </button>

              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-[#0D1422] hover:bg-[#141E32] border border-cyan-400/35 text-cyan-300 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Search className="w-4 h-4" />
                FIND A LOCATION
              </button>

              <button
                type="button"
                onClick={() => setActiveSection('floors')}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-slate-100 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Layers className="w-4 h-4" />
                EXPLORE FLOORS
              </button>
            </div>

            {/* Key Architectural Metrics Strip (Clean unboxed tabular figures) */}
            <div className="grid grid-cols-3 gap-6 pt-8 border-t border-white/10 max-w-lg">
              <div>
                <div className="font-display text-2xl sm:text-3xl font-bold text-white tabular-nums">
                  {metrics?.floorCount ?? '—'}
                </div>
                <div className="text-xs text-slate-400 mt-0.5">Interactive Floors</div>
              </div>
              <div>
                <div className="font-display text-2xl sm:text-3xl font-bold text-white tabular-nums">
                  {metrics?.roomCount ?? '—'}
                </div>
                <div className="text-xs text-slate-400 mt-0.5">Mapped Campus Spaces</div>
              </div>
              <div>
                <div className="font-display text-2xl sm:text-3xl font-bold text-white tabular-nums">
                  6
                </div>
                <div className="text-xs text-slate-400 mt-0.5">3D Cutaway Modes</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <CampusUpdates />

      {/* SEVEN-FLOOR ARCHITECTURAL STRATA */}
      <section className="max-w-[1280px] mx-auto px-6 py-20 border-t border-white/8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
          <div>
            <div className="text-xs font-mono text-orange-400 mb-2">
              ARCHITECTURAL STRATA · GROUND TO SIXTH FLOOR
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white [text-wrap:balance]">
              One Campus. Seven Floors. Infinite Possibilities.
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setActiveSection('floors')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-cyan-400 hover:text-cyan-300 whitespace-nowrap"
          >
            Open 7-Floor Explorer <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {FLOORS.map((fl) => (
            <button
              key={fl.floor}
              type="button"
              onClick={() => {
                selectFloor(fl.floor, true);
                setActiveSection('floors');
              }}
              className="text-left group p-5 rounded-xl bg-[#0B101B] hover:bg-[#101828] border border-white/10 hover:border-orange-500/40 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-mono text-slate-400">
                <span style={{ color: fl.accentHex }} className="font-semibold">
                  LEVEL {fl.shortCode} · +{fl.elevationMeters.toFixed(1)}m
                </span>
                <span className="group-hover:text-white transition-colors">Inspect →</span>
              </div>
              <h3 className="mt-2 font-display text-lg font-semibold text-white">
                {fl.name}
              </h3>
              <p className="mt-1 text-xs text-slate-400 leading-relaxed">{fl.subtitle}</p>
              <div className="mt-4 pt-3 border-t border-white/8 text-xs text-slate-300 space-y-1">
                {fl.highlights.slice(0, 3).map((h) => (
                  <div key={h} className="truncate">
                    · {h}
                  </div>
                ))}
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* CAMPUS FACILITIES EXPLORER */}
      <section className="max-w-[1280px] mx-auto px-6 py-16 border-t border-white/8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
          <div>
            <div className="text-xs font-mono text-cyan-400 mb-2">
              FACILITIES EXPLORER
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
              Academic, Engineering &amp; Visual Arts Spaces
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setActiveSection('directory')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-orange-400 hover:text-orange-300 whitespace-nowrap"
          >
            Browse Full Directory <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {HIGHLIGHT_FACILITIES.map((fac) => {
            const catMeta = CATEGORY_META[fac.category];
            const room = highlightRoom(catalog, fac.roomId);
            return (
              <div
                key={fac.roomId}
                className="flex flex-col justify-between p-5 rounded-xl bg-[#0B101B] border border-white/10"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                    <span className="inline-flex items-center gap-2 font-medium" style={{ color: catMeta.color }}>
                      <CategoryPictogram category={fac.category} className="w-4 h-4" color={catMeta.color} />
                      {fac.category}
                    </span>
                    <span>{fac.floor}</span>
                  </div>
                  <h3 className="mt-3 text-base font-semibold text-white">{fac.title}</h3>
                  <p className="mt-1.5 text-sm text-slate-400 leading-relaxed">{fac.summary}</p>
                </div>

                <div className="mt-5 pt-3 border-t border-white/8 flex items-center justify-between">
                  {room ? <><button
                    type="button"
                    onClick={() => openHighlight(fac.roomId, false)}
                    className="text-xs font-semibold text-orange-400 hover:text-orange-300 transition-colors"
                  >
                    Locate in 3D →
                  </button>
                  <button
                    type="button"
                    onClick={() => openHighlight(fac.roomId, true)}
                    className="text-xs text-slate-400 hover:text-white transition-colors"
                  >
                    2D Floor Plan
                  </button></> : <button type="button" onClick={() => setActiveSection('directory')} className="text-xs text-cyan-300">Browse directory →</button>}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* UNIFIED DESIGN SYSTEM, BRAND IDENTITY & ABOUT VPPCOE&VA */}
      <section className="max-w-[1280px] mx-auto px-6 py-16 border-t border-white/8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* About College & Architectural Integrity */}
          <div className="lg:col-span-6 space-y-4">
            <div className="flex items-center gap-3">
              <VppcoeEmblem className="w-9 h-9 shrink-0" />
              <div>
                <div className="text-xs font-mono text-orange-400">ABOUT THE INSTITUTION</div>
                <h2 className="font-display text-2xl font-bold text-white">
                  VPPCOE&amp;VA Digital Twin Methodology
                </h2>
              </div>
            </div>
            <p className="text-sm text-slate-300 leading-relaxed">
              Vasantdada Patil Pratishthan&apos;s College of Engineering &amp; Visual Arts integrates
              engineering disciplines with fine and applied arts across a seven-story campus structure
              in Sion, Mumbai. This QUASAR 5.0 platform transforms the seven-floor AICTE architectural
              inventory into an interactive spatial computing guide.
            </p>
            <div className="p-4 rounded-xl bg-[#0B101B] border border-white/10 space-y-2 text-xs text-slate-300">
              <div className="flex items-center gap-2 font-semibold text-white">
                <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0" />
                Proportional A-Wing &amp; B-Wing Reconstruction
              </div>
              <p className="text-slate-400 leading-relaxed">
                REAL ARCHITECTURE. FUTURISTIC INTERACTION. ACCURATE NAVIGATION. Each of the seven
                levels uses an asymmetrical A-Wing &amp; B-Wing footprint with furnished classrooms,
                labs, computer centres, library stacks, seminar hall, and studios. Where exact
                CAD dimensions are unavailable, consistent proportional reconstruction is used and
                explicitly identified as an approximate digital model.
              </p>
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={() => setActiveSection('navigate')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/30 text-xs font-semibold text-cyan-300 transition-colors cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5" />
                Try Multi-Floor Wayfinding
              </button>
              <button
                type="button"
                onClick={() => setActiveSection('qr')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
              >
                <Smartphone className="w-3.5 h-3.5" />
                QR Signage &amp; Mobile Companion
              </button>
              <button
                type="button"
                onClick={() => setActiveSection('directory')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-orange-500/15 hover:bg-orange-500/25 border border-orange-400/30 text-xs font-semibold text-orange-300 transition-colors cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                Browse Room Directory
              </button>
            </div>
          </div>

          {/* Unified Brand & Pictogram System (Illustrator + Figma Design Tokens) */}
          <div className="lg:col-span-6 p-6 rounded-xl bg-[#0B101B] border border-white/10 space-y-5">
            <div>
              <div className="text-xs font-mono text-slate-400">
                DESIGN SYSTEM · SVG WAYFINDING PICTOGRAMS
              </div>
              <h3 className="mt-1 font-display text-lg font-semibold text-white">
                Spatial Visual Language &amp; Department Symbols
              </h3>
            </div>

            <div className="grid grid-cols-3 gap-3">
              {(Object.keys(CATEGORY_META) as DirectoryCategory[]).map((cat) => (
                <div
                  key={cat}
                  className="flex items-center gap-2.5 p-2.5 rounded-lg bg-[#070A10] border border-white/8"
                >
                  <CategoryPictogram
                    category={cat}
                    className="w-4 h-4 shrink-0"
                    color={CATEGORY_META[cat].color}
                  />
                  <span className="text-[11px] text-slate-200 truncate">{cat}</span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-4 gap-3 pt-2 border-t border-white/8 text-[11px]">
              <div>
                <div className="h-6 rounded bg-[#070A10] border border-white/15 mb-1.5" />
                <div className="font-mono text-slate-300">#070A10</div>
                <div className="text-slate-500">Midnight Canvas</div>
              </div>
              <div>
                <div className="h-6 rounded bg-[#0B101B] border border-white/15 mb-1.5" />
                <div className="font-mono text-slate-300">#0B101B</div>
                <div className="text-slate-500">Charcoal Glass</div>
              </div>
              <div>
                <div className="h-6 rounded bg-[#F97316] mb-1.5" />
                <div className="font-mono text-slate-300">#F97316</div>
                <div className="text-slate-500">Institutional</div>
              </div>
              <div>
                <div className="h-6 rounded bg-[#22D3EE] mb-1.5" />
                <div className="font-mono text-slate-300">#22D3EE</div>
                <div className="text-slate-500">Active Route</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <footer className="max-w-[1280px] mx-auto px-4 sm:px-6 py-8 border-t border-white/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-400">
        <div className="flex items-center gap-2.5">
          <VppcoeEmblem className="w-6 h-6" />
          <span>Vasantdada Patil Pratishthan&apos;s College of Engineering &amp; Visual Arts · QUASAR 5.0</span>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <button type="button" onClick={() => setActiveSection('campus3d')} className="hover:text-white transition-colors cursor-pointer">3D Campus</button>
          <button type="button" onClick={() => setActiveSection('directory')} className="hover:text-white transition-colors cursor-pointer">Directory</button>
          <button type="button" onClick={() => setActiveSection('navigate')} className="hover:text-white transition-colors cursor-pointer">Navigate</button>
          <button type="button" onClick={() => setActiveSection('qr')} className="hover:text-white transition-colors cursor-pointer">QR &amp; Mobile</button>
          <button type="button" onClick={() => setActiveSection('admin')} className="hover:text-white transition-colors cursor-pointer">Admin</button>
        </div>
      </footer>
    </div>
  );
}
