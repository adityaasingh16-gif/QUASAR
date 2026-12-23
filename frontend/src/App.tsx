import { useEffect, useState } from 'react';
import { BookOpen, Compass, Layers, Lock, Navigation, QrCode, Search, Palette } from 'lucide-react';
import { FloorNumber } from './data/campusData';
import { roomHash, useCampusCatalog } from './data/campusCatalog';
import { resolveNavigationReference, resolveRoomReference } from './data/legacyRoomLinks';
import { AppSection, useCampusStore } from './store/useCampusStore';
import { VppcoeEmblem } from './components/BrandAssets';
import { DirectoryPage } from './components/DirectoryPage';
import { CampusReviewPage } from './components/CampusReviewPage';
import { FloorExplorerPage } from './components/FloorExplorerPage';
import { Interactive3DCampusPage } from './components/Interactive3DCampusPage';
import { LandingPage } from './components/LandingPage';
import { LoadingScreen } from './components/LoadingScreen';
import { NavigationPage } from './components/NavigationPage';
import { QrAndMobilePage } from './components/QrAndMobilePage';
import { SearchFinderModal } from './components/SearchFinderModal';
import { IdentitySystemPage } from './components/IdentitySystemPage';
import { AdminDashboardPage } from './components/AdminDashboardPage';

const NAV_LINKS: { id: AppSection; label: string }[] = [
  { id: 'campus3d', label: '3D Campus' },
  { id: 'floors', label: 'Floors' },
  { id: 'navigate', label: 'Navigate' },
  { id: 'directory', label: 'Directory' },
  { id: 'qr', label: 'QR & Mobile' },
  { id: 'identity', label: 'Identity & Signage' },
  { id: 'admin', label: 'Admin' },
];

export default function App() {
  const { catalog, status } = useCampusCatalog();
  const [linkNotice, setLinkNotice] = useState('');
  const activeSection = useCampusStore((s) => s.activeSection);
  const setActiveSection = useCampusStore((s) => s.setActiveSection);
  const setSearchOpen = useCampusStore((s) => s.setSearchOpen);
  const searchOpen = useCampusStore((s) => s.searchOpen);
  const selectRoom = useCampusStore((s) => s.selectRoom);
  const selectFloor = useCampusStore((s) => s.selectFloor);
  const buildingMode = useCampusStore((s) => s.buildingMode);
  const setBuildingMode = useCampusStore((s) => s.setBuildingMode);
  const dimensionMode = useCampusStore((s) => s.dimensionMode);
  const setDimensionMode = useCampusStore((s) => s.setDimensionMode);
  const visualMode = useCampusStore((s) => s.visualMode);
  const setVisualMode = useCampusStore((s) => s.setVisualMode);
  const hudCollapsed = useCampusStore((s) => s.hudCollapsed);
  const setHudCollapsed = useCampusStore((s) => s.setHudCollapsed);

  // Support legacy query URLs and current hash-based VPP ATLAS QR deep links.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const routeRequested = hash.get('atlas-to');
    const requested = hash.get('room') ?? params.get('room');
    if ((!requested && !routeRequested) || status === 'loading') return;
    if (status === 'error') { setLinkNotice('The campus link could not be checked because room data is unavailable.'); return; }
    const match = routeRequested
      ? resolveNavigationReference(catalog, routeRequested)
      : resolveRoomReference(catalog, requested!);
    if (!match) { setLinkNotice('This room link could not be matched to a campus room. Try the directory.'); return; }
    window.history.replaceState(null, '', window.location.pathname + window.location.search + '#' + roomHash(match.id, !!routeRequested));
    setActiveSection(routeRequested ? 'navigate' : 'campus3d');
  }, [catalog, status, setActiveSection]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(!searchOpen);
        return;
      }

      if (e.key === 'Escape') {
        if (searchOpen) {
          setSearchOpen(false);
        } else {
          selectRoom(null);
        }
        return;
      }

      if (isInput) return;

      if (e.key === '/') {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key >= '0' && e.key <= '6') {
        const floor = Number(e.key) as FloorNumber;
        selectFloor(floor, true);
        if (activeSection === 'landing') {
          setActiveSection('campus3d');
        }
      } else if (e.key.toLowerCase() === 'e' && activeSection === 'campus3d') {
        setBuildingMode(buildingMode === 'exploded' ? 'complete' : 'exploded');
      } else if (e.key.toLowerCase() === 'm' && activeSection === 'campus3d') {
        setDimensionMode(dimensionMode === '3d' ? '2d' : '3d');
      } else if (e.key.toLowerCase() === 'h' && activeSection === 'campus3d') {
        setHudCollapsed(!hudCollapsed);
      } else if (e.key.toLowerCase() === 'v') {
        setVisualMode(visualMode === 'reality' ? 'twin' : 'reality');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeSection,
    buildingMode,
    dimensionMode,
    hudCollapsed,
    searchOpen,
    selectFloor,
    selectRoom,
    setActiveSection,
    setBuildingMode,
    setDimensionMode,
    setHudCollapsed,
    setSearchOpen,
    setVisualMode,
    visualMode,
  ]);

  return (
    <div className="min-h-screen flex flex-col bg-[#070A10] text-slate-100">
      {linkNotice && <div role="alert" className="px-4 py-2 text-sm text-orange-200 bg-[#321b0b]">
        {linkNotice} <button className="ml-2 underline" onClick={() => { setLinkNotice(''); setActiveSection('directory'); }}>Open directory</button>
        <button className="ml-3 underline" onClick={() => setLinkNotice('')}>Dismiss</button>
      </div>}
      <LoadingScreen />
      <SearchFinderModal />

      {/* Clean 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 h-16 px-4 sm:px-6 bg-[#070A10]/95 backdrop-blur-md border-b border-white/10 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => setActiveSection('landing')}
          className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-orange-500 rounded-md"
        >
          <div className="w-9 h-9 rounded-lg bg-white/5 border border-white/10 p-1 flex items-center justify-center shrink-0">
            <VppcoeEmblem className="w-full h-full" />
          </div>
          <div className="leading-tight">
            <span className="font-display text-base sm:text-lg font-bold tracking-tight text-white block">
              VPPCOE&amp;VA
            </span>
            <span className="hidden sm:block text-[10px] font-mono tracking-widest text-orange-400/90 uppercase">
              QUASAR Campus Twin
            </span>
          </div>
        </button>

        {/* Zone 2: 5 Concise Single-Line Navigation Links */}
        <nav
          aria-label="Primary campus navigation"
          className="hidden lg:flex items-center gap-6 text-sm font-medium"
        >
          {NAV_LINKS.map((link) => {
            const active = activeSection === link.id;
            return (
              <button
                key={link.id}
                type="button"
                onClick={() => setActiveSection(link.id)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                  active
                    ? 'text-white border-orange-500'
                    : 'text-slate-400 hover:text-white border-transparent'
                }`}
              >
                {link.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action + Mobile Admin Access */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveSection('admin')}
            aria-label="Administrator Sign In"
            className={`lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border transition-colors cursor-pointer ${
              activeSection === 'admin'
                ? 'bg-orange-500/20 border-orange-500/50 text-orange-300'
                : 'bg-white/5 border-white/10 text-slate-300 hover:text-white'
            }`}
          >
            <Lock className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-lg bg-orange-500 hover:bg-orange-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
            <span>Find Room</span>
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 pb-16 lg:pb-0">
        {activeSection === 'landing' && <LandingPage />}
        {activeSection === 'campus3d' && <Interactive3DCampusPage />}
        {activeSection === 'floors' && <FloorExplorerPage />}
        {activeSection === 'navigate' && <NavigationPage />}
        {activeSection === 'directory' && <DirectoryPage />}
        {activeSection === 'review' && <CampusReviewPage />}
        {activeSection === 'qr' && <QrAndMobilePage />}
        {activeSection === 'identity' && <IdentitySystemPage />}
        {activeSection === 'admin' && <AdminDashboardPage />}
      </main>

      {/* Dedicated Mobile Bottom Navigation (Compact <= 56px, under 15% mobile height cap) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 h-14 bg-[#0B101B]/95 border-t border-white/12 grid grid-cols-6"
      >
        <button
          type="button"
          onClick={() => setActiveSection('campus3d')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
            activeSection === 'campus3d' ? 'text-orange-400' : 'text-slate-400'
          }`}
        >
          <Compass className="w-4 h-4" />
          <span>3D</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveSection('floors')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
            activeSection === 'floors' ? 'text-orange-400' : 'text-slate-400'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>Floors</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveSection('navigate')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
            activeSection === 'navigate' ? 'text-orange-400' : 'text-slate-400'
          }`}
        >
          <Navigation className="w-4 h-4" />
          <span>Route</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveSection('directory')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
            activeSection === 'directory' ? 'text-orange-400' : 'text-slate-400'
          }`}
        >
          <BookOpen className="w-4 h-4" />
          <span>Directory</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveSection('qr')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
            activeSection === 'qr' ? 'text-orange-400' : 'text-slate-400'
          }`}
        >
          <QrCode className="w-4 h-4" />
          <span>QR</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveSection('identity')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
            activeSection === 'identity' ? 'text-orange-400' : 'text-slate-400'
          }`}
        >
          <Palette className="w-4 h-4" />
          <span>Brand</span>
        </button>
      </nav>
    </div>
  );
}
