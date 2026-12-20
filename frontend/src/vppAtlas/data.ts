// VPP ATLAS authoritative traced campus dataset and schema.
import json from './campus.json';
export type Pt = [number, number];
export interface Room { id: string; no: string; name: string; category: string; floor: number; wing: string; poly: Pt[]; door: Pt; drawingArea: number | null; scheduleType: string | null; scheduleArea: number | null; department: string | null; tracedArea: number; status: 'cross-checked' | 'drawing-only' | 'conflict' | 'surveyed'; note: string | null; page: number }
export interface Flight { a: Pt[]; b: Pt[]; n: number; y0: number; y1: number }
export interface Core { id: string; name: string; poly: Pt[]; access: Pt; flights?: Flight[]; landings?: { poly: Pt[]; y: number }[] }
export interface Floor { level: number; name: string; drawingPage: number; circulation: Pt[][]; walls: [Pt[], Pt[][]][]; underlay: { uri: string | null; corners: Pt[] }; notes: { text: string; p: Pt }[]; registration: { mean_m: number; max_m: number } }
export interface NavNode { id: string; floor: number; x: number; z: number; kind: string; ref: string | null }
export interface NavEdge { a: string; b: string; kind: string; m: number; accessible: boolean; via?: Pt[] }
export interface Campus { entry: { steps: Pt[]; ramp: Pt[] }; meta: { pxPerMetre: number; floorHeight: number; unlocated: { no: string; type: string; area: number }[]; registration?: Record<string,{mean_m:number;max_m:number}> }; floors: Floor[]; rooms: Room[]; core: { stairs: Core[]; lifts: Core[]; msStair: Pt[]; court: Pt[]; ms: { flights: Flight[]; landings: { poly: Pt[]; y: number }[] } }; shell: { p: Pt; style: 'grid' | 'band' | 'white' | 'jali' }[]; solar: Pt[][]; nodes: NavNode[]; edges: NavEdge[] }
export interface CampusRepository { load(): Promise<Campus> }
export class StaticRepository implements CampusRepository { async load() { return json as unknown as Campus } }

export const ATLAS_CAMPUS = json as unknown as Campus;
