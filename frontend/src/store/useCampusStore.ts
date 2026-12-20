import { create } from 'zustand';
import {
  CAMPUS_ROOMS,
  CampusRoom,
  DirectoryCategory,
  FloorNumber,
} from '../data/campusData';
import { ComputedRoute, computeCampusRoute } from '../data/wayfinding';

export type AppSection =
  | 'landing'
  | 'campus3d'
  | 'floors'
  | 'navigate'
  | 'directory'
  | 'review'
  | 'qr'
  | 'identity'
  | 'admin';

export type BuildingVisualMode = 'reality' | 'twin';

export type BuildingViewMode =
  | 'complete'
  | 'exploded'
  | 'individual'
  | 'transparent'
  | 'wireframe'
  | 'cutaway';

export type CameraPreset =
  | 'isometric'
  | 'top'
  | 'front'
  | 'side'
  | 'reset'
  | 'flythrough';

interface CampusState {
  // Navigation & Top-level section
  activeSection: AppSection;
  setActiveSection: (section: AppSection) => void;

  // Dual Visual Mode: Architectural Reality vs Futuristic Digital Twin
  visualMode: BuildingVisualMode;
  setVisualMode: (mode: BuildingVisualMode) => void;

  // 2D vs 3D Twin Mode
  dimensionMode: '3d' | '2d';
  setDimensionMode: (mode: '3d' | '2d') => void;

  // 3D Visualization Controls
  buildingMode: BuildingViewMode;
  setBuildingMode: (mode: BuildingViewMode) => void;
  explodeFactor: number; // 0 to 1
  setExplodeFactor: (val: number) => void;
  selectedFloor: FloorNumber | null;
  selectFloor: (floor: FloorNumber | null, isolate?: boolean) => void;
  hiddenFloors: FloorNumber[];
  toggleFloorVisibility: (floor: FloorNumber) => void;
  resetBuildingView: () => void;

  // Camera
  cameraPreset: CameraPreset;
  cameraTriggerId: number;
  triggerCameraPreset: (preset: CameraPreset) => void;
  autoOrbit: boolean;
  setAutoOrbit: (on: boolean) => void;

  // Room Selection & Discovery
  selectedRoomId: string | null;
  hoveredRoomId: string | null;
  setHoveredRoomId: (id: string | null) => void;
  selectRoom: (roomId: string | null, opts?: { focus3D?: boolean; open2D?: boolean }) => void;

  // Search Modal (Cmd+K / Find a Location)
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;

  // Directory Filter
  directoryCategory: DirectoryCategory | 'All';
  setDirectoryCategory: (cat: DirectoryCategory | 'All') => void;

  // Wayfinding / Route
  routeOriginId: string;
  routeDestId: string;
  routeMode: 'lift' | 'staircase';
  activeRoute: ComputedRoute | null;
  routePreviewPlaying: boolean;
  setRouteOriginId: (id: string) => void;
  setRouteDestId: (id: string) => void;
  setRouteMode: (mode: 'lift' | 'staircase') => void;
  generateRoute: (originId?: string, destId?: string, mode?: 'lift' | 'staircase') => void;
  clearRoute: () => void;
  setRoutePreviewPlaying: (playing: boolean) => void;

  // HUD collapse (Zen mode in 3D)
  hudCollapsed: boolean;
  setHudCollapsed: (collapsed: boolean) => void;

  // Floor Explorer Comparison Mode
  compareFloors: [FloorNumber, FloorNumber];
  setCompareFloor: (slot: 0 | 1, floor: FloorNumber) => void;
}

export function getRoomById(id: string | null): CampusRoom | undefined {
  if (!id) return undefined;
  return CAMPUS_ROOMS.find((r) => r.id === id);
}

export const useCampusStore = create<CampusState>((set, get) => ({
  activeSection: 'landing',
  setActiveSection: (section) =>
    set((state) => {
      // Automatically calibrate 3D scene mode when transitioning from landing to campus3d or floors
      if (section === 'campus3d' && state.activeSection === 'landing') {
        return {
          activeSection: section,
          buildingMode: 'complete',
          explodeFactor: 0,
          autoOrbit: false,
          cameraTriggerId: state.cameraTriggerId + 1,
          cameraPreset: 'isometric',
        };
      }
      if (section === 'floors') {
        const floor = state.selectedFloor ?? 0;
        return {
          activeSection: section,
          selectedFloor: floor,
          buildingMode: 'individual',
          autoOrbit: false,
          cameraTriggerId: state.cameraTriggerId + 1,
        };
      }
      if (section === 'landing') {
        return {
          activeSection: section,
          buildingMode: 'complete',
          explodeFactor: 0,
          selectedFloor: null,
          autoOrbit: true,
          cameraPreset: 'isometric',
          cameraTriggerId: state.cameraTriggerId + 1,
        };
      }
      return { activeSection: section };
    }),

  visualMode: 'reality',
  setVisualMode: (mode) => set({ visualMode: mode }),

  dimensionMode: '3d',
  setDimensionMode: (mode) => set({ dimensionMode: mode }),

  buildingMode: 'complete',
  setBuildingMode: (mode) =>
    set((state) => {
      if (mode === 'exploded') {
        return { buildingMode: mode, explodeFactor: Math.max(state.explodeFactor, 0.72), selectedFloor: state.selectedFloor };
      }
      if (mode === 'individual') {
        return { buildingMode: mode, explodeFactor: 0.25, selectedFloor: state.selectedFloor ?? 0 };
      }
      if (mode === 'complete') {
        return { buildingMode: mode, explodeFactor: 0 };
      }
      return { buildingMode: mode };
    }),

  explodeFactor: 0,
  setExplodeFactor: (val) =>
    set({
      explodeFactor: Math.max(0, Math.min(1, val)),
      buildingMode: val > 0.05 ? 'exploded' : 'complete',
    }),

  selectedFloor: null,
  selectFloor: (floor, isolate = false) =>
    set((state) => ({
      selectedFloor: floor,
      buildingMode:
        floor !== null && (isolate || state.buildingMode === 'individual')
          ? 'individual'
          : state.buildingMode,
      autoOrbit: false,
      cameraTriggerId: state.cameraTriggerId + 1,
    })),

  hiddenFloors: [],
  toggleFloorVisibility: (floor) =>
    set((state) => {
      const exists = state.hiddenFloors.includes(floor);
      return {
        hiddenFloors: exists
          ? state.hiddenFloors.filter((f) => f !== floor)
          : [...state.hiddenFloors, floor],
      };
    }),

  resetBuildingView: () =>
    set((state) => ({
      buildingMode: 'complete',
      explodeFactor: 0,
      selectedFloor: null,
      hiddenFloors: [],
      selectedRoomId: null,
      cameraPreset: 'reset',
      cameraTriggerId: state.cameraTriggerId + 1,
      autoOrbit: false,
    })),

  cameraPreset: 'isometric',
  cameraTriggerId: 0,
  triggerCameraPreset: (preset) =>
    set((state) => ({
      cameraPreset: preset,
      autoOrbit: preset === 'flythrough' ? false : state.autoOrbit,
      cameraTriggerId: state.cameraTriggerId + 1,
    })),

  autoOrbit: true,
  setAutoOrbit: (on) => set({ autoOrbit: on }),

  selectedRoomId: null,
  hoveredRoomId: null,
  setHoveredRoomId: (id) => set({ hoveredRoomId: id }),

  selectRoom: (roomId, opts) =>
    set((state) => {
      if (!roomId) {
        return { selectedRoomId: null };
      }
      const room = CAMPUS_ROOMS.find((r) => r.id === roomId);
      if (!room) return {};
      const nextState: Partial<CampusState> = {
        selectedRoomId: roomId,
        selectedFloor: room.floor,
        autoOrbit: false,
      };
      if (opts?.focus3D) {
        nextState.activeSection = 'campus3d';
        nextState.dimensionMode = '3d';
        nextState.buildingMode = 'individual';
        nextState.cameraTriggerId = state.cameraTriggerId + 1;
      }
      if (opts?.open2D) {
        nextState.activeSection = 'campus3d';
        nextState.dimensionMode = '2d';
      }
      return nextState;
    }),

  searchOpen: false,
  setSearchOpen: (open) => set({ searchOpen: open }),

  directoryCategory: 'All',
  setDirectoryCategory: (cat) => set({ directoryCategory: cat }),

  routeOriginId: 'room-entrance',
  routeDestId: 'room-202',
  routeMode: 'lift',
  activeRoute: null,
  routePreviewPlaying: false,

  setRouteOriginId: (id) => set({ routeOriginId: id }),
  setRouteDestId: (id) => set({ routeDestId: id }),
  setRouteMode: (mode) => set({ routeMode: mode }),

  generateRoute: (originId, destId, mode) =>
    set((state) => {
      const from = originId ?? state.routeOriginId;
      const to = destId ?? state.routeDestId;
      const travelMode = mode ?? state.routeMode;
      const route = computeCampusRoute(from, to, travelMode);
      if (!route) return {};
      return {
        visualMode: 'twin',
        routeOriginId: from,
        routeDestId: to,
        routeMode: travelMode,
        activeRoute: route,
        selectedRoomId: to,
        selectedFloor: route.to.floor,
        buildingMode: route.floorsTraversed.length > 1 ? 'exploded' : 'individual',
        explodeFactor: route.floorsTraversed.length > 1 ? 0.72 : 0.2,
        autoOrbit: false,
        cameraPreset: 'isometric',
        cameraTriggerId: state.cameraTriggerId + 1,
      };
    }),

  clearRoute: () => set({ activeRoute: null, routePreviewPlaying: false }),
  setRoutePreviewPlaying: (playing) => set({ routePreviewPlaying: playing }),

  hudCollapsed: false,
  setHudCollapsed: (collapsed) => set({ hudCollapsed: collapsed }),

  compareFloors: [0, 4],
  setCompareFloor: (slot, floor) =>
    set((state) => {
      const next: [FloorNumber, FloorNumber] = [...state.compareFloors];
      next[slot] = floor;
      return { compareFloors: next };
    }),
}));
