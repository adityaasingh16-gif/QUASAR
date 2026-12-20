import { useEffect, useRef, useState } from 'react';
import { CATEGORY_META, FLOORS } from '../data/campusData';
import { useCampusStore } from '../store/useCampusStore';
import {
  CampusSceneEngine,
  HoveredMarkerScreenInfo,
} from '../three/CampusSceneEngine';
import { Blueprint2DViewer } from './Blueprint2DViewer';

interface CampusViewport3DProps {
  interactive?: boolean;
  showMarkers?: boolean;
  className?: string;
}

export function CampusViewport3D({
  interactive = true,
  showMarkers = true,
  className = '',
}: CampusViewport3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<CampusSceneEngine | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [hoveredInfo, setHoveredInfo] = useState<HoveredMarkerScreenInfo | null>(null);

  const visualMode = useCampusStore((s) => s.visualMode);
  const buildingMode = useCampusStore((s) => s.buildingMode);
  const explodeFactor = useCampusStore((s) => s.explodeFactor);
  const selectedFloor = useCampusStore((s) => s.selectedFloor);
  const hiddenFloors = useCampusStore((s) => s.hiddenFloors);
  const selectedRoomId = useCampusStore((s) => s.selectedRoomId);
  const hoveredRoomId = useCampusStore((s) => s.hoveredRoomId);
  const activeRoute = useCampusStore((s) => s.activeRoute);
  const routePreviewPlaying = useCampusStore((s) => s.routePreviewPlaying);
  const autoOrbit = useCampusStore((s) => s.autoOrbit);
  const cameraPreset = useCampusStore((s) => s.cameraPreset);
  const cameraTriggerId = useCampusStore((s) => s.cameraTriggerId);

  const selectRoom = useCampusStore((s) => s.selectRoom);
  const setHoveredRoomId = useCampusStore((s) => s.setHoveredRoomId);
  const setRoutePreviewPlaying = useCampusStore((s) => s.setRoutePreviewPlaying);

  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Initialize Three.js engine once on mount
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    try {
      const engine = new CampusSceneEngine(
        container,
        {
          visualMode,
          buildingMode,
          explodeFactor,
          selectedFloor,
          hiddenFloors,
          selectedRoomId,
          hoveredRoomId,
          activeRoute,
          routePreviewPlaying,
          autoOrbit,
          cameraPreset,
          cameraTriggerId,
          showMarkers,
          reducedMotion,
        },
        {
          onSelectRoom: (roomId) => {
            selectRoom(roomId);
          },
          onHoverRoom: (info) => {
            setHoveredInfo(info);
            setHoveredRoomId(info ? info.room.id : null);
          },
          onContextLost: () => setWebglFailed(true),
          onPreviewFinish: () => setRoutePreviewPlaying(false),
        }
      );
      engineRef.current = engine;

      return () => {
        engine.dispose();
        engineRef.current = null;
      };
    } catch {
      setWebglFailed(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Synchronize store state changes to engine without rebuilding scene
  useEffect(() => {
    engineRef.current?.applySyncProps({
      visualMode,
      buildingMode,
      explodeFactor,
      selectedFloor,
      hiddenFloors,
      selectedRoomId,
      hoveredRoomId,
      activeRoute,
      routePreviewPlaying,
      autoOrbit,
      cameraPreset,
      cameraTriggerId,
      showMarkers,
      reducedMotion,
    });
  }, [
    visualMode,
    buildingMode,
    explodeFactor,
    selectedFloor,
    hiddenFloors,
    selectedRoomId,
    hoveredRoomId,
    activeRoute,
    routePreviewPlaying,
    autoOrbit,
    cameraPreset,
    cameraTriggerId,
    showMarkers,
    reducedMotion,
  ]);

  if (webglFailed) {
    return (
      <div className={`relative w-full h-full bg-[#070A10] ${className}`}>
        <div className="px-4 py-2 text-xs text-amber-300 border-b border-white/10 bg-[#0B101B]">
          WebGL rendering unavailable on this device. Displaying interactive 2D architectural schematic fallback.
        </div>
        <div className="w-full h-[calc(100%-33px)]">
          <Blueprint2DViewer />
        </div>
      </div>
    );
  }

  return (
    <div
      className={`relative w-full h-full overflow-hidden select-none ${
        interactive ? 'pointer-events-auto' : 'pointer-events-none'
      } ${className}`}
    >
      {/* Dedicated isolated WebGL canvas mount */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Projected 3D Hover Tooltip (No backdrop-blur over WebGL) */}
      {hoveredInfo && interactive && (
        <div
          className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full pb-3 transition-opacity duration-150"
          style={{ left: hoveredInfo.x, top: hoveredInfo.y }}
        >
          <div className="rounded-lg border border-white/15 bg-[#0B101B]/95 px-3 py-2 shadow-xl">
            <div className="flex items-center gap-2 text-xs font-mono text-slate-300">
              <span
                className="inline-block h-2 w-2 rounded-xs"
                style={{ backgroundColor: CATEGORY_META[hoveredInfo.room.category].color }}
              />
              <span className="font-semibold text-white">Room {hoveredInfo.room.code}</span>
              <span aria-hidden="true">·</span>
              <span>{FLOORS[hoveredInfo.room.floor].name}</span>
            </div>
            <div className="mt-0.5 text-sm font-medium text-slate-100 whitespace-nowrap">
              {hoveredInfo.room.name}
            </div>
            <div className="text-[11px] text-slate-400">
              {hoveredInfo.room.category} · Click to inspect
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
