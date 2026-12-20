import {
  blueprintTo3D,
  CAMPUS_ROOMS,
  CampusRoom,
  FLOORS,
  FloorNumber,
  VERTICAL_CORES,
  VerticalCore,
} from './campusData';

export interface RouteWaypoint {
  floor: FloorNumber;
  x2D: number;
  y2D: number;
  x3D: number;
  z3D: number;
  label: string;
}

export interface RouteStep {
  id: string;
  floor: FloorNumber;
  action: 'depart' | 'corridor' | 'vertical-up' | 'vertical-down' | 'arrive';
  title: string;
  detail: string;
}

export interface ComputedRoute {
  from: CampusRoom;
  to: CampusRoom;
  mode: 'lift' | 'staircase';
  coreUsed: VerticalCore | null;
  waypoints: RouteWaypoint[];
  steps: RouteStep[];
  floorsTraversed: FloorNumber[];
  isSchematicDemo: true;
}

// Actual A-Wing (horizontal y=506) and B-Wing (vertical x=707) corridor spine centers
const A_CORRIDOR_Y = 506;
const B_CORRIDOR_X = 707;
const JUNCTION_X = 707;
const JUNCTION_Y = 506;

function makeWaypoint(floor: FloorNumber, x2D: number, y2D: number, label: string): RouteWaypoint {
  const p3 = blueprintTo3D(x2D, y2D);
  return {
    floor,
    x2D,
    y2D,
    x3D: p3.x,
    z3D: p3.z,
    label,
  };
}

function getCorridorEntryPoint(room: CampusRoom): { x2D: number; y2D: number } {
  const cx = room.rect2D.x + room.rect2D.w / 2;
  const cy = room.rect2D.y + room.rect2D.h / 2;
  if (room.wing === 'B-Wing' && cy < 410) {
    return { x2D: B_CORRIDOR_X, y2D: cy };
  }
  return { x2D: cx, y2D: A_CORRIDOR_Y };
}

function pushWingPath(
  floor: FloorNumber,
  fromPt: { x2D: number; y2D: number },
  toPt: { x2D: number; y2D: number },
  waypoints: RouteWaypoint[]
) {
  const fromInB = Math.abs(fromPt.x2D - B_CORRIDOR_X) < 5 && fromPt.y2D < A_CORRIDOR_Y - 10;
  const toInB = Math.abs(toPt.x2D - B_CORRIDOR_X) < 5 && toPt.y2D < A_CORRIDOR_Y - 10;

  // If transitioning between A-Wing and B-Wing, route through the L-junction
  if (fromInB !== toInB) {
    waypoints.push(makeWaypoint(floor, JUNCTION_X, JUNCTION_Y, 'A-Wing / B-Wing Junction'));
  }
  waypoints.push(makeWaypoint(floor, toPt.x2D, toPt.y2D, `Level ${FLOORS[floor].shortCode} Corridor`));
}

/**
 * Generates an approximate multi-floor wayfinding route following the A-Wing and B-Wing
 * corridor spines and vertical lift/staircase cores.
 */
export function computeCampusRoute(
  fromId: string,
  toId: string,
  preferredMode: 'lift' | 'staircase' = 'lift'
): ComputedRoute | null {
  const from = CAMPUS_ROOMS.find((r) => r.id === fromId);
  const to = CAMPUS_ROOMS.find((r) => r.id === toId);
  if (!from || !to) return null;

  const waypoints: RouteWaypoint[] = [];
  const steps: RouteStep[] = [];
  const floorsSet = new Set<FloorNumber>([from.floor, to.floor]);

  const fromFloorLabel = FLOORS[from.floor].name;
  const toFloorLabel = FLOORS[to.floor].name;

  const fromCx = from.rect2D.x + from.rect2D.w / 2;
  const fromCy = from.rect2D.y + from.rect2D.h / 2;
  const toCx = to.rect2D.x + to.rect2D.w / 2;
  const toCy = to.rect2D.y + to.rect2D.h / 2;

  // Step 1: Start inside origin room
  waypoints.push(makeWaypoint(from.floor, fromCx, fromCy, from.name));
  steps.push({
    id: 'step-depart',
    floor: from.floor,
    action: 'depart',
    title: `Start at ${from.name}`,
    detail: `Exit onto the ${from.wing} corridor on ${fromFloorLabel}.`,
  });

  const originEntry = getCorridorEntryPoint(from);
  waypoints.push(makeWaypoint(from.floor, originEntry.x2D, originEntry.y2D, `${from.wing} Corridor`));

  let coreUsed: VerticalCore | null = null;
  const destEntry = getCorridorEntryPoint(to);

  if (from.floor === to.floor) {
    pushWingPath(from.floor, originEntry, destEntry, waypoints);
    steps.push({
      id: 'step-same-floor',
      floor: from.floor,
      action: 'corridor',
      title: `Follow ${from.wing === to.wing ? from.wing : 'A-Wing & B-Wing'} Corridor`,
      detail: `Proceed along the ${fromFloorLabel} corridor spine to ${to.wing}.`,
    });
  } else {
    const candidates = VERTICAL_CORES.filter((c) => c.type === preferredMode);
    const pool = candidates.length > 0 ? candidates : VERTICAL_CORES;
    const avgX = (originEntry.x2D + destEntry.x2D) / 2;
    const avgY = (originEntry.y2D + destEntry.y2D) / 2;
    coreUsed = pool.reduce((best, curr) => {
      const dCurr = Math.hypot(curr.x2D - avgX, curr.y2D - avgY);
      const dBest = Math.hypot(best.x2D - avgX, best.y2D - avgY);
      return dCurr < dBest ? curr : best;
    });

    const coreApproach =
      coreUsed.wing === 'B-Wing'
        ? { x2D: B_CORRIDOR_X, y2D: coreUsed.y2D }
        : { x2D: coreUsed.x2D, y2D: A_CORRIDOR_Y };

    pushWingPath(from.floor, originEntry, coreApproach, waypoints);
    waypoints.push(
      makeWaypoint(from.floor, coreUsed.x2D, coreUsed.y2D, `${coreUsed.name} (${FLOORS[from.floor].shortCode})`)
    );

    steps.push({
      id: 'step-walk-core',
      floor: from.floor,
      action: 'corridor',
      title: `Proceed to ${coreUsed.name}`,
      detail: `Walk along ${fromFloorLabel} corridor to the ${coreUsed.wing} circulation core.`,
    });

    const goingUp = to.floor > from.floor;
    const minF = Math.min(from.floor, to.floor);
    const maxF = Math.max(from.floor, to.floor);
    for (let f = minF; f <= maxF; f++) {
      floorsSet.add(f as FloorNumber);
    }

    steps.push({
      id: 'step-vertical',
      floor: to.floor,
      action: goingUp ? 'vertical-up' : 'vertical-down',
      title: `${goingUp ? 'Ascend' : 'Descend'} via ${coreUsed.name} to ${toFloorLabel}`,
      detail: `Move ${Math.abs(to.floor - from.floor)} ${
        Math.abs(to.floor - from.floor) === 1 ? 'floor' : 'floors'
      } ${goingUp ? 'up' : 'down'} to Level ${FLOORS[to.floor].shortCode}.`,
    });

    waypoints.push(
      makeWaypoint(to.floor, coreUsed.x2D, coreUsed.y2D, `${coreUsed.name} (${FLOORS[to.floor].shortCode})`)
    );
    waypoints.push(makeWaypoint(to.floor, coreApproach.x2D, coreApproach.y2D, `Exit ${coreUsed.type}`));

    pushWingPath(to.floor, coreApproach, destEntry, waypoints);

    steps.push({
      id: 'step-dest-corridor',
      floor: to.floor,
      action: 'corridor',
      title: `Follow ${to.wing} Corridor`,
      detail: `Continue along ${toFloorLabel} toward Room ${to.code}.`,
    });
  }

  waypoints.push(makeWaypoint(to.floor, toCx, toCy, to.name));
  steps.push({
    id: 'step-arrive',
    floor: to.floor,
    action: 'arrive',
    title: `Arrive at ${to.name}`,
    detail: `${toFloorLabel} · ${to.wing} · Room ${to.code}.`,
  });

  return {
    from,
    to,
    mode: coreUsed?.type ?? preferredMode,
    coreUsed,
    waypoints,
    steps,
    floorsTraversed: Array.from(floorsSet).sort((a, b) => a - b),
    isSchematicDemo: true,
  };
}
