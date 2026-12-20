export type DirectoryCategory =
  | 'Academic'
  | 'Laboratories'
  | 'Administration'
  | 'Fine Arts'
  | 'Applied Arts'
  | 'Workshops'
  | 'Student Facilities'
  | 'Medical Facilities'
  | 'Events & Seminar Spaces';

export type FloorNumber = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type BuildingWing = 'A-Wing' | 'B-Wing' | 'Central Junction' | 'Ground Extension';

export interface RoomRect2D {
  x: number; // 0..1000 blueprint space
  y: number; // 0..700 blueprint space
  w: number;
  h: number;
  facing?: 'north' | 'south' | 'east' | 'west'; // Door opens toward corridor
}

export interface Point2D {
  x: number;
  y: number;
}

export interface CampusRoom {
  id: string;
  code: string;
  name: string;
  floor: FloorNumber;
  category: DirectoryCategory;
  wing: BuildingWing;
  description: string;
  tags: string[];
  rect2D: RoomRect2D;
  // 3D world coordinates mapped proportionally onto the 44m x 30m campus footprint
  pos3D: { x: number; z: number; w: number; d: number };
  accessibleViaLift: boolean;
  coordinateBasis: 'approximate-proportional-aicte';
}

export interface VerticalCore {
  id: string;
  name: string;
  type: 'lift' | 'staircase';
  wing: BuildingWing;
  x2D: number;
  y2D: number;
  pos3D: { x: number; z: number };
  floors: FloorNumber[];
}

export interface CorridorSpan {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
}

export interface FloorSummary {
  floor: FloorNumber;
  shortCode: string;
  name: string;
  subtitle: string;
  elevationMeters: number;
  accentHex: string;
  highlights: string[];
  classroomsSummary: string;
  labsSummary: string;
  adminSummary: string;
  workshopsStudiosSummary: string;
  commonSummary: string;
  // Actual irregular architectural outline polygon in 0..1000 x 0..700 blueprint coordinates
  footprintPolygon: Point2D[];
  corridors: CorridorSpan[];
}

export const CATEGORY_META: Record<
  DirectoryCategory,
  { color: string; hex: number; textClass: string; borderClass: string; bgTint: string }
> = {
  Academic: {
    color: '#38BDF8',
    hex: 0x38bdf8,
    textClass: 'text-sky-400',
    borderClass: 'border-sky-400/30',
    bgTint: 'rgba(56, 189, 248, 0.14)',
  },
  Laboratories: {
    color: '#22D3EE',
    hex: 0x22d3ee,
    textClass: 'text-cyan-400',
    borderClass: 'border-cyan-400/30',
    bgTint: 'rgba(34, 211, 238, 0.14)',
  },
  Administration: {
    color: '#F97316',
    hex: 0xf97316,
    textClass: 'text-orange-400',
    borderClass: 'border-orange-400/30',
    bgTint: 'rgba(249, 115, 22, 0.16)',
  },
  'Fine Arts': {
    color: '#FB923C',
    hex: 0xfb923c,
    textClass: 'text-amber-400',
    borderClass: 'border-amber-400/30',
    bgTint: 'rgba(251, 146, 60, 0.16)',
  },
  'Applied Arts': {
    color: '#FBBF24',
    hex: 0xfbbf24,
    textClass: 'text-yellow-400',
    borderClass: 'border-yellow-400/30',
    bgTint: 'rgba(251, 191, 36, 0.14)',
  },
  Workshops: {
    color: '#F59E0B',
    hex: 0xf59e0b,
    textClass: 'text-amber-300',
    borderClass: 'border-amber-300/30',
    bgTint: 'rgba(245, 158, 11, 0.14)',
  },
  'Student Facilities': {
    color: '#34D399',
    hex: 0x34d399,
    textClass: 'text-emerald-400',
    borderClass: 'border-emerald-400/30',
    bgTint: 'rgba(52, 211, 153, 0.14)',
  },
  'Medical Facilities': {
    color: '#F87171',
    hex: 0xf87171,
    textClass: 'text-rose-400',
    borderClass: 'border-rose-400/30',
    bgTint: 'rgba(248, 113, 113, 0.15)',
  },
  'Events & Seminar Spaces': {
    color: '#A78BFA',
    hex: 0xa78bfa,
    textClass: 'text-violet-400',
    borderClass: 'border-violet-400/30',
    bgTint: 'rgba(167, 139, 250, 0.15)',
  },
};

/**
 * Proportional coordinate projection from 2D Blueprint (1000 x 700) to 3D World (44m x 30m).
 * Center (500, 350) -> (0, 0).
 */
export const WORLD_WIDTH = 44;
export const WORLD_DEPTH = 30.8;

export function blueprintTo3D(x2D: number, y2D: number): { x: number; z: number } {
  return {
    x: Number((((x2D - 500) / 1000) * WORLD_WIDTH).toFixed(3)),
    z: Number((((y2D - 350) / 700) * WORLD_DEPTH).toFixed(3)),
  };
}

export function rect2DTo3DBox(rect: RoomRect2D): { x: number; z: number; w: number; d: number } {
  const center = blueprintTo3D(rect.x + rect.w / 2, rect.y + rect.h / 2);
  return {
    x: center.x,
    z: center.z,
    w: Number(((rect.w / 1000) * WORLD_WIDTH).toFixed(3)),
    d: Number(((rect.h / 700) * WORLD_DEPTH).toFixed(3)),
  };
}

// Irregular asymmetrical A-Wing + B-Wing campus footprints (varying subtly per level)
const FOOTPRINT_GROUND: Point2D[] = [
  { x: 40, y: 280 },  // West Workshop 001 bay top-left
  { x: 250, y: 280 }, // West projection step-in
  { x: 250, y: 390 }, // A-Wing North face
  { x: 550, y: 390 }, // Central Junction inner corner
  { x: 550, y: 50 },  // B-Wing West face (open courtyard to the left)
  { x: 870, y: 50 },  // B-Wing North face
  { x: 870, y: 390 }, // B-Wing East face
  { x: 965, y: 390 }, // Ground Floor East Canteen extension
  { x: 965, y: 630 }, // East South corner
  { x: 560, y: 630 }, // Portico East step-in
  { x: 560, y: 682 }, // South Entrance Portico
  { x: 395, y: 682 }, // South Entrance Portico West
  { x: 395, y: 630 }, // A-Wing South face
  { x: 40, y: 630 },  // A-Wing South-West corner
];

const FOOTPRINT_TYPICAL_1_TO_4: Point2D[] = [
  { x: 40, y: 295 },  // West Lab/Studio projection
  { x: 250, y: 295 },
  { x: 250, y: 390 },
  { x: 550, y: 390 },
  { x: 550, y: 55 },  // B-Wing West face
  { x: 865, y: 55 },  // B-Wing North face
  { x: 865, y: 390 }, // B-Wing-to-A-Wing outer East corner
  { x: 920, y: 390 }, // A-Wing East overhang
  { x: 920, y: 625 },
  { x: 40, y: 625 },
];

const FOOTPRINT_FIFTH: Point2D[] = [
  { x: 95, y: 390 },  // 5th floor West setback terrace
  { x: 550, y: 390 },
  { x: 550, y: 55 },
  { x: 865, y: 55 },
  { x: 865, y: 390 },
  { x: 920, y: 390 },
  { x: 920, y: 625 },
  { x: 95, y: 625 },
];

const FOOTPRINT_SIXTH: Point2D[] = [
  { x: 110, y: 390 },
  { x: 550, y: 390 },
  { x: 550, y: 80 },  // B-Wing North setback
  { x: 855, y: 80 },
  { x: 855, y: 390 },
  { x: 910, y: 390 },
  { x: 910, y: 620 },
  { x: 110, y: 620 },
];

const CORRIDORS_GROUND: CorridorSpan[] = [
  { x: 55, y: 482, w: 895, h: 48, label: 'A-Wing Spine Corridor' },
  { x: 682, y: 65, w: 50, h: 420, label: 'B-Wing Spine Corridor' },
  { x: 410, y: 530, w: 135, h: 145, label: 'Main Entrance Foyer' },
];

const CORRIDORS_TYPICAL: CorridorSpan[] = [
  { x: 55, y: 482, w: 850, h: 48, label: 'A-Wing Corridor' },
  { x: 682, y: 70, w: 50, h: 415, label: 'B-Wing Corridor' },
];

const CORRIDORS_UPPER: CorridorSpan[] = [
  { x: 118, y: 482, w: 778, h: 48, label: 'A-Wing Corridor' },
  { x: 682, y: 95, w: 50, h: 390, label: 'B-Wing Corridor' },
];

export const FLOORS: FloorSummary[] = [
  {
    floor: 0,
    shortCode: 'G',
    name: 'Ground Floor',
    subtitle: 'A-Wing Administration & Workshop · B-Wing Labs & Canteen',
    elevationMeters: 0,
    accentHex: '#F97316',
    highlights: ['Main Entrance Portico', 'Principal & Admin Offices', 'Workshop 001 & Lab 05', 'Computer Centre 019 & Canteen'],
    classroomsSummary: 'Tutorial Room 004',
    labsSummary: 'Laboratory 05, Computer Centre 019',
    adminSummary: 'Principal Office, Administrative Offices, Examination Section',
    workshopsStudiosSummary: 'Workshop 001 (West Projection)',
    commonSummary: 'Entrance Foyer, First Aid Room, Canteen & Dining Commons',
    footprintPolygon: FOOTPRINT_GROUND,
    corridors: CORRIDORS_GROUND,
  },
  {
    floor: 1,
    shortCode: '1',
    name: 'First Floor',
    subtitle: 'Engineering Laboratories 101–112 & Central Library 113',
    elevationMeters: 4.2,
    accentHex: '#22D3EE',
    highlights: ['Laboratories 101–112', 'Library & Reading Room 113', 'First Floor Faculty Room'],
    classroomsSummary: 'Quiet Study & Reading Bays (113)',
    labsSummary: 'Laboratories 101–108 (A-Wing) & 109–112 (B-Wing)',
    adminSummary: 'Faculty Room',
    workshopsStudiosSummary: 'Applied Instrumentation Bays (101–112)',
    commonSummary: 'Library & Reading Room 113',
    footprintPolygon: FOOTPRINT_TYPICAL_1_TO_4,
    corridors: CORRIDORS_TYPICAL,
  },
  {
    floor: 2,
    shortCode: '2',
    name: 'Second Floor',
    subtitle: 'Classrooms 202–215, Departmental Labs & Seminar Hall 216',
    elevationMeters: 8.4,
    accentHex: '#38BDF8',
    highlights: ['Classrooms 202–215', 'Seminar Hall 216', 'Departmental Laboratories'],
    classroomsSummary: 'Classrooms 202–211 (A-Wing) & 212–215 (B-Wing)',
    labsSummary: 'Departmental Laboratories (West Projection)',
    adminSummary: 'Faculty Room',
    workshopsStudiosSummary: 'Project & Computing Bays',
    commonSummary: 'Seminar Hall 216 (B-Wing North)',
    footprintPolygon: FOOTPRINT_TYPICAL_1_TO_4,
    corridors: CORRIDORS_TYPICAL,
  },
  {
    floor: 3,
    shortCode: '3',
    name: 'Third Floor',
    subtitle: 'Classrooms 311–313, Laboratories & Workshop / Studio 314',
    elevationMeters: 12.6,
    accentHex: '#F59E0B',
    highlights: ['Classrooms 311–313', 'Workshop / Studio 314', 'Departmental Labs & Admin'],
    classroomsSummary: 'Classrooms 311, 312, 313',
    labsSummary: 'Departmental Laboratories (B-Wing)',
    adminSummary: 'Administrative Facilities',
    workshopsStudiosSummary: 'Workshop / Studio 314 (West Projection)',
    commonSummary: 'A-Wing / B-Wing Junction Lounge',
    footprintPolygon: FOOTPRINT_TYPICAL_1_TO_4,
    corridors: CORRIDORS_TYPICAL,
  },
  {
    floor: 4,
    shortCode: '4',
    name: 'Fourth Floor',
    subtitle: 'Drawing Hall, Language Lab & Studio Display Room 411 & 412',
    elevationMeters: 16.8,
    accentHex: '#FB923C',
    highlights: ['Studio & Display Room 411 & 412', 'Drawing Hall', 'Language Lab & Tutorial Rooms'],
    classroomsSummary: 'Tutorial Rooms & Drawing Hall',
    labsSummary: 'Language Lab & Fourth Floor Laboratories',
    adminSummary: 'Studio Coordination Desk',
    workshopsStudiosSummary: 'Drawing Hall (West), Studio & Display Room 411 & 412 (B-Wing)',
    commonSummary: 'Visual Arts Exhibition Corridor',
    footprintPolygon: FOOTPRINT_TYPICAL_1_TO_4,
    corridors: CORRIDORS_TYPICAL,
  },
  {
    floor: 5,
    shortCode: '5',
    name: 'Fifth Floor',
    subtitle: 'Classrooms 501–516, Common Studio & Applied Art Facilities',
    elevationMeters: 21.0,
    accentHex: '#FBBF24',
    highlights: ['Classrooms 501–516', 'Common Workshop / Studio', 'Applied Art Facilities'],
    classroomsSummary: 'Classrooms 501–512 (A-Wing) & 513–516 (B-Wing)',
    labsSummary: 'Visual Media Computing Bays',
    adminSummary: 'Applied Arts Faculty Desk',
    workshopsStudiosSummary: 'Workshops & Studios, Common Workshop / Studio, Applied Art Facilities',
    commonSummary: 'West Terrace Overlook & Studio Corridor',
    footprintPolygon: FOOTPRINT_FIFTH,
    corridors: CORRIDORS_UPPER,
  },
  {
    floor: 6,
    shortCode: '6',
    name: 'Sixth Floor',
    subtitle: 'Classrooms 601–614, Digital Library, Computer Centre & Staff Lounge',
    elevationMeters: 25.2,
    accentHex: '#34D399',
    highlights: ['Classrooms 601–614', 'Digital Library', 'Computer Centre & Staff Lounge'],
    classroomsSummary: 'Classrooms 601–614, Tutorial Rooms',
    labsSummary: 'Sixth Floor Computer Centre (B-Wing)',
    adminSummary: 'Staff Lounge (Central Junction)',
    workshopsStudiosSummary: 'Digital Media & Tutorial Alcoves',
    commonSummary: 'Digital Library (B-Wing North)',
    footprintPolygon: FOOTPRINT_SIXTH,
    corridors: CORRIDORS_UPPER,
  },
];

export const VERTICAL_CORES: VerticalCore[] = [
  {
    id: 'core-lift-central',
    name: 'Central Lift Core',
    type: 'lift',
    wing: 'Central Junction',
    x2D: 605,
    y2D: 458,
    pos3D: blueprintTo3D(605, 458),
    floors: [0, 1, 2, 3, 4, 5, 6],
  },
  {
    id: 'core-stair-central',
    name: 'Central A-Wing Staircase',
    type: 'staircase',
    wing: 'Central Junction',
    x2D: 545,
    y2D: 458,
    pos3D: blueprintTo3D(545, 458),
    floors: [0, 1, 2, 3, 4, 5, 6],
  },
  {
    id: 'core-stair-west',
    name: 'A-Wing West Staircase',
    type: 'staircase',
    wing: 'A-Wing',
    x2D: 155,
    y2D: 458,
    pos3D: blueprintTo3D(155, 458),
    floors: [0, 1, 2, 3, 4, 5, 6],
  },
  {
    id: 'core-stair-bwing',
    name: 'B-Wing North Staircase',
    type: 'staircase',
    wing: 'B-Wing',
    x2D: 707,
    y2D: 115,
    pos3D: blueprintTo3D(707, 115),
    floors: [0, 1, 2, 3, 4, 5, 6],
  },
];

function makeRoom(
  id: string,
  code: string,
  name: string,
  floor: FloorNumber,
  category: DirectoryCategory,
  wing: BuildingWing,
  description: string,
  tags: string[],
  rect2D: RoomRect2D,
  accessibleViaLift = true
): CampusRoom {
  return {
    id,
    code,
    name,
    floor,
    category,
    wing,
    description,
    tags,
    rect2D,
    pos3D: rect2DTo3DBox(rect2D),
    accessibleViaLift,
    coordinateBasis: 'approximate-proportional-aicte',
  };
}

function buildNumberedSeries(
  floor: FloorNumber,
  prefix: string,
  start: number,
  end: number,
  category: DirectoryCategory,
  desc: (n: number) => string,
  tags: string[],
  slots: { x: number; y: number; w: number; h: number; wing: BuildingWing; facing: 'north' | 'south' | 'east' | 'west' }[]
): CampusRoom[] {
  const out: CampusRoom[] = [];
  for (let n = start; n <= end; n++) {
    const slot = slots[n - start];
    if (!slot) continue;
    const code = `${n}`;
    out.push(
      makeRoom(
        `room-${code}`,
        code,
        `${prefix} ${code}`,
        floor,
        category,
        slot.wing,
        desc(n),
        [...tags, code, `floor ${floor}`],
        { x: slot.x, y: slot.y, w: slot.w, h: slot.h, facing: slot.facing }
      )
    );
  }
  return out;
}

// Level 1 Lab slots (101-108 in A-Wing, 109-112 in B-Wing)
const F1_LAB_SLOTS: { x: number; y: number; w: number; h: number; wing: BuildingWing; facing: 'north' | 'south' | 'east' | 'west' }[] = [
  { x: 52, y: 304, w: 185, h: 170, wing: 'A-Wing', facing: 'south' }, // 101 West projection
  { x: 256, y: 398, w: 92, h: 80, wing: 'A-Wing', facing: 'south' },  // 102
  { x: 354, y: 398, w: 92, h: 80, wing: 'A-Wing', facing: 'south' },  // 103
  { x: 452, y: 398, w: 84, h: 80, wing: 'A-Wing', facing: 'south' },  // 104
  { x: 52, y: 536, w: 138, h: 80, wing: 'A-Wing', facing: 'north' },  // 105
  { x: 196, y: 536, w: 138, h: 80, wing: 'A-Wing', facing: 'north' }, // 106
  { x: 340, y: 536, w: 138, h: 80, wing: 'A-Wing', facing: 'north' }, // 107
  { x: 484, y: 536, w: 138, h: 80, wing: 'A-Wing', facing: 'north' }, // 108
  { x: 738, y: 398, w: 118, h: 80, wing: 'B-Wing', facing: 'south' }, // 109
  { x: 738, y: 310, w: 118, h: 82, wing: 'B-Wing', facing: 'west' },  // 110
  { x: 738, y: 222, w: 118, h: 82, wing: 'B-Wing', facing: 'west' },  // 111
  { x: 738, y: 134, w: 118, h: 82, wing: 'B-Wing', facing: 'west' },  // 112
];

// Level 2 Classrooms (202-211 in A-Wing, 212-215 in B-Wing)
const F2_CLASS_SLOTS: { x: number; y: number; w: number; h: number; wing: BuildingWing; facing: 'north' | 'south' | 'east' | 'west' }[] = [
  { x: 256, y: 398, w: 88, h: 80, wing: 'A-Wing', facing: 'south' }, // 202
  { x: 350, y: 398, w: 88, h: 80, wing: 'A-Wing', facing: 'south' }, // 203
  { x: 444, y: 398, w: 92, h: 80, wing: 'A-Wing', facing: 'south' }, // 204
  { x: 52, y: 536, w: 102, h: 80, wing: 'A-Wing', facing: 'north' }, // 205
  { x: 160, y: 536, w: 102, h: 80, wing: 'A-Wing', facing: 'north' }, // 206
  { x: 268, y: 536, w: 102, h: 80, wing: 'A-Wing', facing: 'north' }, // 207
  { x: 376, y: 536, w: 102, h: 80, wing: 'A-Wing', facing: 'north' }, // 208
  { x: 484, y: 536, w: 102, h: 80, wing: 'A-Wing', facing: 'north' }, // 209
  { x: 592, y: 536, w: 102, h: 80, wing: 'A-Wing', facing: 'north' }, // 210
  { x: 700, y: 536, w: 102, h: 80, wing: 'A-Wing', facing: 'north' }, // 211
  { x: 560, y: 298, w: 114, h: 84, wing: 'B-Wing', facing: 'east' }, // 212
  { x: 560, y: 208, w: 114, h: 84, wing: 'B-Wing', facing: 'east' }, // 213
  { x: 738, y: 298, w: 118, h: 84, wing: 'B-Wing', facing: 'west' }, // 214
  { x: 738, y: 208, w: 118, h: 84, wing: 'B-Wing', facing: 'west' }, // 215
];

// Level 5 Classrooms (501-516 across A-Wing & B-Wing West)
const F5_CLASS_SLOTS: { x: number; y: number; w: number; h: number; wing: BuildingWing; facing: 'north' | 'south' | 'east' | 'west' }[] = [
  { x: 104, y: 398, w: 84, h: 80, wing: 'A-Wing', facing: 'south' }, // 501
  { x: 194, y: 398, w: 84, h: 80, wing: 'A-Wing', facing: 'south' }, // 502
  { x: 284, y: 398, w: 84, h: 80, wing: 'A-Wing', facing: 'south' }, // 503
  { x: 374, y: 398, w: 84, h: 80, wing: 'A-Wing', facing: 'south' }, // 504
  { x: 464, y: 398, w: 74, h: 80, wing: 'A-Wing', facing: 'south' }, // 505
  { x: 104, y: 536, w: 94, h: 80, wing: 'A-Wing', facing: 'north' }, // 506
  { x: 204, y: 536, w: 94, h: 80, wing: 'A-Wing', facing: 'north' }, // 507
  { x: 304, y: 536, w: 94, h: 80, wing: 'A-Wing', facing: 'north' }, // 508
  { x: 404, y: 536, w: 94, h: 80, wing: 'A-Wing', facing: 'north' }, // 509
  { x: 504, y: 536, w: 94, h: 80, wing: 'A-Wing', facing: 'north' }, // 510
  { x: 604, y: 536, w: 94, h: 80, wing: 'A-Wing', facing: 'north' }, // 511
  { x: 704, y: 536, w: 94, h: 80, wing: 'A-Wing', facing: 'north' }, // 512
  { x: 560, y: 306, w: 114, h: 76, wing: 'B-Wing', facing: 'east' }, // 513
  { x: 560, y: 224, w: 114, h: 76, wing: 'B-Wing', facing: 'east' }, // 514
  { x: 560, y: 142, w: 114, h: 76, wing: 'B-Wing', facing: 'east' }, // 515
  { x: 804, y: 536, w: 104, h: 80, wing: 'A-Wing', facing: 'north' }, // 516
];

// Level 6 Classrooms (601-614)
const F6_CLASS_SLOTS: { x: number; y: number; w: number; h: number; wing: BuildingWing; facing: 'north' | 'south' | 'east' | 'west' }[] = [
  { x: 118, y: 398, w: 80, h: 80, wing: 'A-Wing', facing: 'south' }, // 601
  { x: 204, y: 398, w: 80, h: 80, wing: 'A-Wing', facing: 'south' }, // 602
  { x: 290, y: 398, w: 80, h: 80, wing: 'A-Wing', facing: 'south' }, // 603
  { x: 376, y: 398, w: 80, h: 80, wing: 'A-Wing', facing: 'south' }, // 604
  { x: 462, y: 398, w: 76, h: 80, wing: 'A-Wing', facing: 'south' }, // 605
  { x: 118, y: 536, w: 96, h: 76, wing: 'A-Wing', facing: 'north' }, // 606
  { x: 220, y: 536, w: 96, h: 76, wing: 'A-Wing', facing: 'north' }, // 607
  { x: 322, y: 536, w: 96, h: 76, wing: 'A-Wing', facing: 'north' }, // 608
  { x: 424, y: 536, w: 96, h: 76, wing: 'A-Wing', facing: 'north' }, // 609
  { x: 526, y: 536, w: 96, h: 76, wing: 'A-Wing', facing: 'north' }, // 610
  { x: 628, y: 536, w: 96, h: 76, wing: 'A-Wing', facing: 'north' }, // 611
  { x: 560, y: 310, w: 114, h: 74, wing: 'B-Wing', facing: 'east' }, // 612
  { x: 560, y: 230, w: 114, h: 74, wing: 'B-Wing', facing: 'east' }, // 613
  { x: 738, y: 310, w: 110, h: 74, wing: 'B-Wing', facing: 'west' }, // 614
];

export const CAMPUS_ROOMS: CampusRoom[] = [
  // ========================
  // GROUND FLOOR (LEVEL 0)
  // ========================
  makeRoom(
    'room-entrance',
    'MAIN',
    'Main Entrance & Reception Lobby',
    0,
    'Student Facilities',
    'Central Junction',
    'Primary campus portico arrival foyer, visitor reception counter, and vertical circulation gateway.',
    ['entrance', 'reception', 'lobby', 'portico', 'ground floor'],
    { x: 405, y: 545, w: 145, h: 124, facing: 'north' }
  ),
  makeRoom(
    'room-001',
    '001',
    'Workshop 001',
    0,
    'Workshops',
    'A-Wing',
    'Large Ground Floor mechanical and engineering fabrication workshop bay in the West Wing projection.',
    ['workshop', '001', 'fabrication', 'mechanical', 'ground floor'],
    { x: 52, y: 292, w: 186, h: 182, facing: 'south' }
  ),
  makeRoom(
    'room-exam-section',
    'EXAM',
    'Examination Section',
    0,
    'Administration',
    'A-Wing',
    'Examination records office, assessment coordination, and student transcript window.',
    ['exam', 'examination', 'admin', 'records', 'ground floor'],
    { x: 256, y: 398, w: 136, h: 80, facing: 'south' }
  ),
  makeRoom(
    'room-004',
    '004',
    'Tutorial Room 004',
    0,
    'Academic',
    'A-Wing',
    'Ground Floor academic tutorial room adjacent to the Central Junction.',
    ['tutorial', '004', 'academic', 'classroom', 'ground floor'],
    { x: 398, y: 398, w: 136, h: 80, facing: 'south' }
  ),
  makeRoom(
    'room-principal',
    'PRIN',
    'Principal Office',
    0,
    'Administration',
    'A-Wing',
    'Executive office suite of the Principal in the A-Wing South front.',
    ['principal', 'director', 'office', 'executive', 'administration'],
    { x: 52, y: 536, w: 168, h: 84, facing: 'north' }
  ),
  makeRoom(
    'room-admin-offices',
    'ADM',
    'Administrative Offices',
    0,
    'Administration',
    'A-Wing',
    'Central institutional administration, admissions, accounts, and student services office.',
    ['administration', 'office', 'admissions', 'accounts'],
    { x: 226, y: 536, w: 170, h: 84, facing: 'north' }
  ),
  makeRoom(
    'room-first-aid',
    'MED',
    'First Aid Room',
    0,
    'Medical Facilities',
    'Central Junction',
    'Ground Floor medical first aid room positioned near the main reception foyer.',
    ['first aid', 'medical', 'health', 'clinic'],
    { x: 558, y: 536, w: 118, h: 84, facing: 'north' }
  ),
  makeRoom(
    'room-canteen',
    'CAFE',
    'Canteen & Dining Commons',
    0,
    'Student Facilities',
    'Ground Extension',
    'Student canteen, service counter, and dining commons in the East Ground extension.',
    ['canteen', 'cafeteria', 'food', 'dining', 'student facilities'],
    { x: 684, y: 536, w: 268, h: 84, facing: 'north' }
  ),
  makeRoom(
    'room-05',
    '05',
    'Laboratory 05',
    0,
    'Laboratories',
    'B-Wing',
    'Ground Floor engineering laboratory located along the B-Wing corridor.',
    ['lab', 'laboratory', '05', '005', 'b-wing'],
    { x: 560, y: 230, w: 114, h: 150, facing: 'east' }
  ),
  makeRoom(
    'room-019',
    '019',
    'Computer Centre 019',
    0,
    'Laboratories',
    'B-Wing',
    'Ground Floor central Computer Centre equipped with networked engineering workstations.',
    ['computer', 'centre', '019', 'it', 'computing', 'b-wing'],
    { x: 738, y: 65, w: 120, h: 215, facing: 'west' }
  ),

  // ========================
  // FIRST FLOOR (LEVEL 1)
  // ========================
  ...buildNumberedSeries(
    1,
    'Laboratory',
    101,
    112,
    'Laboratories',
    (n) => `First Floor Engineering Laboratory ${n} in the ${n <= 108 ? 'A-Wing' : 'B-Wing'} laboratory sequence.`,
    ['laboratory', 'lab', 'engineering', 'first floor'],
    F1_LAB_SLOTS
  ),
  makeRoom(
    'room-113',
    '113',
    'Library & Reading Room 113',
    1,
    'Student Facilities',
    'B-Wing',
    'Central Library book stacks, reference desk, and quiet study reading room in B-Wing North.',
    ['library', 'reading room', '113', 'books', 'study', 'b-wing'],
    { x: 560, y: 68, w: 114, h: 312, facing: 'east' }
  ),
  makeRoom(
    'room-114',
    'FAC-1',
    'First Floor Faculty Room',
    1,
    'Administration',
    'A-Wing',
    'Departmental faculty office and consultation workspace serving Level 1 laboratories.',
    ['faculty', 'staff', 'office', 'first floor'],
    { x: 738, y: 536, w: 170, h: 80, facing: 'north' }
  ),

  // ========================
  // SECOND FLOOR (LEVEL 2)
  // ========================
  ...buildNumberedSeries(
    2,
    'Classroom',
    202,
    215,
    'Academic',
    (n) => `Second Floor lecture classroom ${n} positioned along the ${n <= 211 ? 'A-Wing' : 'B-Wing'} corridor.`,
    ['classroom', 'lecture', 'academic', 'second floor'],
    F2_CLASS_SLOTS
  ),
  makeRoom(
    'room-216',
    '216',
    'Seminar Hall 216',
    2,
    'Events & Seminar Spaces',
    'B-Wing',
    'Dedicated Second Floor Seminar Hall with presentation stage and auditorium seating in B-Wing North.',
    ['seminar', 'hall', '216', 'auditorium', 'events', 'b-wing'],
    { x: 560, y: 66, w: 294, h: 132, facing: 'south' }
  ),
  makeRoom(
    'room-217',
    'LAB-2',
    'Second Floor Laboratories',
    2,
    'Laboratories',
    'A-Wing',
    'Departmental engineering laboratory suite in the A-Wing West projection.',
    ['laboratory', 'lab', 'second floor'],
    { x: 52, y: 304, w: 186, h: 170, facing: 'south' }
  ),
  makeRoom(
    'room-218',
    'FAC-2',
    'Second Floor Faculty Room',
    2,
    'Administration',
    'A-Wing',
    'Second Floor faculty offices in the A-Wing East bay.',
    ['faculty', 'office', 'second floor'],
    { x: 808, y: 536, w: 102, h: 80, facing: 'north' }
  ),

  // ========================
  // THIRD FLOOR (LEVEL 3)
  // ========================
  makeRoom(
    'room-311',
    '311',
    'Classroom 311',
    3,
    'Academic',
    'A-Wing',
    'Third Floor lecture classroom 311 in A-Wing North.',
    ['classroom', '311', 'academic', 'third floor'],
    { x: 256, y: 398, w: 90, h: 80, facing: 'south' }
  ),
  makeRoom(
    'room-312',
    '312',
    'Classroom 312',
    3,
    'Academic',
    'A-Wing',
    'Third Floor lecture classroom 312 in A-Wing North.',
    ['classroom', '312', 'academic', 'third floor'],
    { x: 352, y: 398, w: 90, h: 80, facing: 'south' }
  ),
  makeRoom(
    'room-313',
    '313',
    'Classroom 313',
    3,
    'Academic',
    'A-Wing',
    'Third Floor lecture classroom 313 in A-Wing North.',
    ['classroom', '313', 'academic', 'third floor'],
    { x: 448, y: 398, w: 88, h: 80, facing: 'south' }
  ),
  makeRoom(
    'room-314',
    '314',
    'Workshop / Studio 314',
    3,
    'Workshops',
    'A-Wing',
    'Multidisciplinary Workshop and Studio 314 occupying the A-Wing West projection.',
    ['workshop', 'studio', '314', 'third floor'],
    { x: 52, y: 304, w: 186, h: 170, facing: 'south' }
  ),
  makeRoom(
    'room-301',
    'LAB-3A',
    'Third Floor Laboratories (A-Wing)',
    3,
    'Laboratories',
    'A-Wing',
    'Departmental engineering laboratories along the A-Wing South bay.',
    ['lab', 'laboratory', 'third floor'],
    { x: 52, y: 536, w: 340, h: 80, facing: 'north' }
  ),
  makeRoom(
    'room-302',
    'LAB-3B',
    'Third Floor Laboratories (B-Wing)',
    3,
    'Laboratories',
    'B-Wing',
    'B-Wing specialized laboratory suite on the Third Floor.',
    ['lab', 'laboratory', 'b-wing', 'third floor'],
    { x: 560, y: 120, w: 114, h: 260, facing: 'east' }
  ),
  makeRoom(
    'room-315',
    'ADM-3',
    'Third Floor Administrative Facilities',
    3,
    'Administration',
    'A-Wing',
    'Departmental administrative offices on the Third Floor East Wing.',
    ['admin', 'administration', 'office', 'third floor'],
    { x: 650, y: 536, w: 256, h: 80, facing: 'north' }
  ),

  // ========================
  // FOURTH FLOOR (LEVEL 4)
  // ========================
  makeRoom(
    'room-drawing-hall',
    'DRAW',
    'Drawing Hall',
    4,
    'Fine Arts',
    'A-Wing',
    'Expansive north-lit Drawing Hall with drafting tables and studio easels in the A-Wing West projection.',
    ['drawing', 'hall', 'fine arts', 'drafting', 'fourth floor'],
    { x: 52, y: 304, w: 186, h: 170, facing: 'south' }
  ),
  makeRoom(
    'room-lang-lab',
    'LANG',
    'Language Lab',
    4,
    'Laboratories',
    'A-Wing',
    'Interactive communication and language computing laboratory on the Fourth Floor.',
    ['language', 'lab', 'communication', 'fourth floor'],
    { x: 256, y: 398, w: 140, h: 80, facing: 'south' }
  ),
  makeRoom(
    'room-402',
    'LAB-4',
    'Fourth Floor Laboratories',
    4,
    'Laboratories',
    'A-Wing',
    'Fourth Floor engineering and computing laboratories.',
    ['laboratory', 'lab', 'fourth floor'],
    { x: 52, y: 536, w: 320, h: 80, facing: 'north' }
  ),
  makeRoom(
    'room-405',
    'TUT-4',
    'Fourth Floor Tutorial Rooms',
    4,
    'Academic',
    'A-Wing',
    'Dedicated tutorial rooms along A-Wing South-East.',
    ['tutorial', 'academic', 'fourth floor'],
    { x: 540, y: 536, w: 280, h: 80, facing: 'north' }
  ),
  makeRoom(
    'room-411-412',
    '411 & 412',
    'Studio & Display Room 411 & 412',
    4,
    'Fine Arts',
    'B-Wing',
    'Combined Studio and Display Gallery (Rooms 411 & 412) in B-Wing for exhibitions, critiques, and visual arts showcases.',
    ['411', '412', 'studio', 'display', 'gallery', 'fine arts', 'b-wing'],
    { x: 560, y: 120, w: 294, h: 255, facing: 'south' }
  ),

  // ========================
  // FIFTH FLOOR (LEVEL 5)
  // ========================
  ...buildNumberedSeries(
    5,
    'Classroom',
    501,
    516,
    'Academic',
    (n) => `Fifth Floor lecture classroom ${n} in the ${n <= 512 || n === 516 ? 'A-Wing' : 'B-Wing'} sequence.`,
    ['classroom', 'lecture', 'academic', 'fifth floor'],
    F5_CLASS_SLOTS
  ),
  makeRoom(
    'room-517',
    'WS-5',
    'Workshops & Studios',
    5,
    'Workshops',
    'B-Wing',
    'Fifth Floor studio workshops in B-Wing East for applied design production.',
    ['workshops', 'studios', 'fifth floor', 'b-wing'],
    { x: 738, y: 260, w: 118, h: 122, facing: 'west' }
  ),
  makeRoom(
    'room-518',
    'CWS-5',
    'Common Workshop / Studio',
    5,
    'Fine Arts',
    'B-Wing',
    'Interdisciplinary Common Workshop and Studio bay in B-Wing North.',
    ['common', 'workshop', 'studio', 'fine arts', 'fifth floor'],
    { x: 560, y: 66, w: 138, h: 70, facing: 'south' }
  ),
  makeRoom(
    'room-519',
    'APP-5',
    'Applied Art Facilities',
    5,
    'Applied Arts',
    'B-Wing',
    'Applied Arts studio bay in B-Wing East for graphic design, typography, and illustration.',
    ['applied art', 'design', 'graphics', 'visual arts', 'fifth floor'],
    { x: 738, y: 66, w: 118, h: 186, facing: 'west' }
  ),

  // ========================
  // SIXTH FLOOR (LEVEL 6)
  // ========================
  ...buildNumberedSeries(
    6,
    'Classroom',
    601,
    614,
    'Academic',
    (n) => `Sixth Floor lecture classroom ${n} in the ${n <= 611 ? 'A-Wing' : 'B-Wing'} sequence.`,
    ['classroom', 'lecture', 'academic', 'sixth floor'],
    F6_CLASS_SLOTS
  ),
  makeRoom(
    'room-615',
    'DLIB',
    'Digital Library',
    6,
    'Student Facilities',
    'B-Wing',
    'Sixth Floor Digital Library with research terminals and quiet digital reading pods in B-Wing North.',
    ['digital library', 'library', 'ebooks', 'research', 'sixth floor'],
    { x: 560, y: 92, w: 135, h: 130, facing: 'east' }
  ),
  makeRoom(
    'room-617',
    'CC-6',
    'Sixth Floor Computer Centre',
    6,
    'Laboratories',
    'B-Wing',
    'Upper-level Computer Centre in B-Wing East supporting CAD and software engineering labs.',
    ['computer centre', 'computing', 'lab', 'sixth floor'],
    { x: 738, y: 92, w: 110, h: 210, facing: 'west' }
  ),
  makeRoom(
    'room-616',
    'LOUNGE',
    'Staff Lounge',
    6,
    'Administration',
    'Central Junction',
    'Faculty and staff lounge overlooking the Sixth Floor A-Wing junction.',
    ['staff', 'lounge', 'faculty', 'sixth floor'],
    { x: 732, y: 536, w: 168, h: 76, facing: 'north' }
  ),
  makeRoom(
    'room-618',
    'TUT-6',
    'Sixth Floor Tutorial Rooms',
    6,
    'Academic',
    'A-Wing',
    'Small-group tutorial rooms on the Sixth Floor A-Wing East bay.',
    ['tutorial', 'academic', 'sixth floor'],
    { x: 738, y: 398, w: 158, h: 80, facing: 'south' }
  ),
];

export function getRoomsByFloor(floor: FloorNumber): CampusRoom[] {
  return CAMPUS_ROOMS.filter((r) => r.floor === floor);
}

export function searchCampusRooms(query: string): CampusRoom[] {
  const q = query.trim().toLowerCase();
  if (!q) return CAMPUS_ROOMS;
  const tokens = q.split(/\s+/);
  return CAMPUS_ROOMS.filter((room) => {
    const floorObj = FLOORS[room.floor];
    const haystack = [
      room.code,
      room.name,
      room.category,
      room.wing,
      room.description,
      floorObj.name,
      `floor ${room.floor}`,
      ...room.tags,
    ]
      .join(' ')
      .toLowerCase();
    return tokens.every((t) => haystack.includes(t));
  }).sort((a, b) => {
    const aExact = a.code.toLowerCase().includes(q) ? 0 : 1;
    const bExact = b.code.toLowerCase().includes(q) ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;
    return a.floor - b.floor;
  });
}
