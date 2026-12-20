import {
  Building2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Eye,
  EyeOff,
  Map as MapIcon,
  Orbit,
  RotateCcw,
  Video,
} from 'lucide-react';
import { FLOORS } from '../data/campusData';
import { BuildingViewMode, CameraPreset, useCampusStore } from '../store/useCampusStore';

const VIEW_MODES: { id: BuildingViewMode; label: string }[] = [
  { id: 'complete', label: 'Complete' },
  { id: 'exploded', label: 'Exploded' },
  { id: 'individual', label: 'Individual' },
  { id: 'cutaway', label: 'Cutaway' },
  { id: 'transparent', label: 'Transparent' },
  { id: 'wireframe', label: 'Wireframe' },
];

const CAMERA_PRESETS: { id: CameraPreset; label: string }[] = [
  { id: 'isometric', label: 'Iso' },
  { id: 'top', label: 'Top' },
  { id: 'front', label: 'Front' },
  { id: 'side', label: 'Side' },
];

export function ControlDock3D() {
  const visualMode = useCampusStore((s) => s.visualMode);
  const setVisualMode = useCampusStore((s) => s.setVisualMode);
  const buildingMode = useCampusStore((s) => s.buildingMode);
  const setBuildingMode = useCampusStore((s) => s.setBuildingMode);
  const explodeFactor = useCampusStore((s) => s.explodeFactor);
  const setExplodeFactor = useCampusStore((s) => s.setExplodeFactor);
  const cameraPreset = useCampusStore((s) => s.cameraPreset);
  const triggerCameraPreset = useCampusStore((s) => s.triggerCameraPreset);
  const autoOrbit = useCampusStore((s) => s.autoOrbit);
  const setAutoOrbit = useCampusStore((s) => s.setAutoOrbit);
  const resetBuildingView = useCampusStore((s) => s.resetBuildingView);
  const dimensionMode = useCampusStore((s) => s.dimensionMode);
  const setDimensionMode = useCampusStore((s) => s.setDimensionMode);
  const hudCollapsed = useCampusStore((s) => s.hudCollapsed);
  const setHudCollapsed = useCampusStore((s) => s.setHudCollapsed);

  return (
    <div className="pointer-events-none fixed bottom-[68px] md:bottom-4 left-1/2 -translate-x-1/2 z-30 w-[min(980px,95vw)] flex flex-col items-center">
      {/* Collapse / Expand Toggle */}
      <button
        type="button"
        onClick={() => setHudCollapsed(!hudCollapsed)}
        className="pointer-events-auto mb-1.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-t-lg bg-[#0B101B]/95 border border-b-0 border-white/12 text-[11px] font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap"
      >
        {hudCollapsed ? (
          <>
            <ChevronUp className="w-3.5 h-3.5 text-orange-400" />
            Show Controls (H)
          </>
        ) : (
          <>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            Hide Controls (H)
          </>
        )}
      </button>

      {/* Main Dock Panel */}
      {!hudCollapsed && (
        <div className="pointer-events-auto w-full rounded-xl bg-[#0B101B]/95 border border-white/12 px-3 py-2.5 shadow-2xl space-y-2">
          {/* Row 1: Dual Visual Mode Switch (Reality vs Digital Twin) + Structural View Modes + Explode Slider */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Dual Mode Switcher */}
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#070A10] border border-white/12 shrink-0">
              <button
                type="button"
                onClick={() => setVisualMode('reality')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  visualMode === 'reality'
                    ? 'bg-slate-100 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                Architectural Reality
              </button>
              <button
                type="button"
                onClick={() => setVisualMode('twin')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  visualMode === 'twin'
                    ? 'bg-orange-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Cpu className="w-3.5 h-3.5" />
                Digital Twin
              </button>
            </div>

            {/* 6 Structural Modes */}
            <div className="flex items-center gap-1 overflow-x-auto max-w-full pb-0.5">
              {VIEW_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setBuildingMode(m.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    buildingMode === m.id
                      ? 'bg-cyan-400 text-slate-950 font-semibold'
                      : 'text-slate-300 hover:text-white hover:bg-white/8'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {/* Row 2: Camera Presets + Explode Slider + 2D/3D + Reset */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/8">
            <div className="flex items-center gap-1 flex-wrap">
              {CAMERA_PRESETS.map((cam) => (
                <button
                  key={cam.id}
                  type="button"
                  onClick={() => triggerCameraPreset(cam.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    cameraPreset === cam.id
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
                      : 'text-slate-300 hover:text-white bg-white/5 border border-transparent'
                  }`}
                >
                  {cam.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => triggerCameraPreset('flythrough')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  cameraPreset === 'flythrough'
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
                    : 'text-slate-300 hover:text-white bg-white/5'
                }`}
              >
                <Video className="w-3.5 h-3.5" />
                Flythrough
              </button>
              <button
                type="button"
                onClick={() => setAutoOrbit(!autoOrbit)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  autoOrbit
                    ? 'bg-orange-500/20 text-orange-300 border border-orange-400/40'
                    : 'text-slate-300 hover:text-white bg-white/5'
                }`}
              >
                <Orbit className="w-3.5 h-3.5" />
                Auto Orbit
              </button>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="explode-range"
                  className="text-[11px] font-mono text-slate-400 whitespace-nowrap"
                >
                  EXPLODE {Math.round(explodeFactor * 100)}%
                </label>
                <input
                  id="explode-range"
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(explodeFactor * 100)}
                  onChange={(e) => setExplodeFactor(Number(e.target.value) / 100)}
                  className="w-20 accent-orange-500 cursor-pointer"
                />
              </div>

              <button
                type="button"
                onClick={resetBuildingView}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/5 hover:bg-white/10 text-xs text-slate-300 hover:text-white transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>

              <button
                type="button"
                onClick={() => setDimensionMode(dimensionMode === '3d' ? '2d' : '3d')}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-xs font-semibold text-cyan-300 transition-colors whitespace-nowrap"
              >
                <MapIcon className="w-3.5 h-3.5" />
                {dimensionMode === '3d' ? '2D Blueprint' : '3D Twin'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function VerticalFloorRail() {
  const selectedFloor = useCampusStore((s) => s.selectedFloor);
  const selectFloor = useCampusStore((s) => s.selectFloor);
  const hiddenFloors = useCampusStore((s) => s.hiddenFloors);
  const toggleFloorVisibility = useCampusStore((s) => s.toggleFloorVisibility);

  const ordered = [...FLOORS].reverse();

  return (
    <div
      aria-label="Vertical floor selector"
      className="pointer-events-auto flex flex-col gap-1 p-1.5 rounded-xl bg-[#0B101B]/95 border border-white/12 shadow-xl"
    >
      <button
        type="button"
        onClick={() => selectFloor(null, false)}
        className={`px-2 py-1.5 rounded-lg text-[10px] font-mono font-semibold transition-colors whitespace-nowrap ${
          selectedFloor === null
            ? 'bg-orange-500 text-slate-950'
            : 'text-slate-400 hover:text-white hover:bg-white/8'
        }`}
      >
        ALL
      </button>
      {ordered.map((fl) => {
        const isSelected = selectedFloor === fl.floor;
        const isHidden = hiddenFloors.includes(fl.floor);
        return (
          <div key={fl.floor} className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => selectFloor(fl.floor, true)}
              title={`${fl.name}: ${fl.subtitle}`}
              className={`w-9 h-8 rounded-lg font-mono text-xs font-semibold transition-colors flex items-center justify-center ${
                isSelected
                  ? 'bg-cyan-400 text-slate-950'
                  : isHidden
                  ? 'bg-white/3 text-slate-600 line-through'
                  : 'bg-white/5 text-slate-200 hover:bg-white/12'
              }`}
            >
              {fl.shortCode}
            </button>
            <button
              type="button"
              onClick={() => toggleFloorVisibility(fl.floor)}
              title={isHidden ? `Show ${fl.name}` : `Hide ${fl.name}`}
              aria-label={isHidden ? `Show ${fl.name}` : `Hide ${fl.name}`}
              className="p-1.5 rounded-md text-slate-500 hover:text-slate-200 hover:bg-white/8 transition-colors"
            >
              {isHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>
        );
      })}
    </div>
  );
}
