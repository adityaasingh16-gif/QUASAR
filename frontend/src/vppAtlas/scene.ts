// Pure geometry: exterior shell from the traced outline, interiors from traced room polygons.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Campus, Pt, Core, Flight } from './data';

export const CATEGORY: Record<string, { color: string; label: string }> = {
  classroom: { color: '#7fa8d9', label: 'Classroom' }, lab: { color: '#62bfb4', label: 'Laboratory' },
  tutorial: { color: '#a5c3ea', label: 'Tutorial room' }, studio: { color: '#eea56b', label: 'Studio / workshop' },
  workshop: { color: '#d98c52', label: 'Workshop' }, faculty: { color: '#e9c65f', label: 'Faculty' },
  office: { color: '#b59bd6', label: 'Department / office' }, admin: { color: '#9d86c9', label: 'Administration' },
  library: { color: '#d88aa0', label: 'Library' }, hall: { color: '#cf7f87', label: 'Hall' },
  amenity: { color: '#98c47c', label: 'Amenity' }, store: { color: '#b4b0a6', label: 'Store / records' },
  service: { color: '#9aa2aa', label: 'Service' }, toilet: { color: '#86b6cc', label: 'Toilets' },
};
const std = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: .85, metalness: 0, ...extra });

export function slab(poly: Pt[], y: number, h: number): THREE.BufferGeometry {
  const s = new THREE.Shape(poly.map(p => new THREE.Vector2(p[0], -p[1])));
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false });
  g.rotateX(-Math.PI / 2); g.translate(0, y, 0);
  return g;
}
/** Box running from a to b on plan. `off` shifts it sideways (positive = along the given normal). */
function bar(a: Pt, b: Pt, y: number, h: number, t: number, off = 0, n: Pt = [0, 0]): THREE.BufferGeometry {
  const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
  const g = new THREE.BoxGeometry(len, h, t);
  g.rotateY(-Math.atan2(dz, dx));
  g.translate((a[0] + b[0]) / 2 + n[0] * off, y + h / 2, (a[1] + b[1]) / 2 + n[1] * off);
  return g;
}
const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
function inside(p: Pt, poly: Pt[]) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
const merged = (list: THREE.BufferGeometry[], m: THREE.Material, shadows = true) => {
  const mesh = new THREE.Mesh(list.length ? mergeGeometries(list.map(g => g.index ? g.toNonIndexed() : g)) : new THREE.BufferGeometry(), m);
  list.forEach(g => g.dispose()); mesh.castShadow = mesh.receiveShadow = shadows;
  return mesh;
};

/** Walls, columns and partitions exactly as inked on the drawing. */
function drawnWalls(list: [Pt[], Pt[][]][], h: number) {
  const v = (p: Pt) => new THREE.Vector2(p[0], -p[1]);
  return list.map(([outer, holes]) => {
    const shape = new THREE.Shape(outer.map(v));
    shape.holes = holes.map(r => new THREE.Path(r.map(v)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
    g.rotateX(-Math.PI / 2); g.translate(0, .1, 0);
    return g;
  });
}
/** Treads, landings and handrails for flights traced from the drawing. */
function stairs(flights: Flight[], landings: { poly: Pt[]; y: number }[], H: number,
  out: { tread: THREE.BufferGeometry[]; land: THREE.BufferGeometry[]; rail: THREE.BufferGeometry[] }) {
  for (const f of flights) {
    const rise = (f.y1 - f.y0) * H;
    for (let i = 0; i < f.n; i++) {
      const q: Pt[] = [lerp(f.a[0], f.b[0], i / f.n), lerp(f.a[1], f.b[1], i / f.n), lerp(f.a[1], f.b[1], (i + 1) / f.n), lerp(f.a[0], f.b[0], (i + 1) / f.n)];
      out.tread.push(slab(q, f.y0 * H + rise * (i + 1) / f.n - .14, .14));
    }
    for (const side of [0, 1]) {                       // sloping handrail on both sides of the flight
      const p = new THREE.Vector3(f.a[side][0], f.y0 * H + .95, f.a[side][1]), q = new THREE.Vector3(f.b[side][0], f.y1 * H + .95, f.b[side][1]);
      const g = new THREE.BoxGeometry(.07, .07, p.distanceTo(q));
      g.lookAt(q.clone().sub(p)); g.translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2); out.rail.push(g);
    }
  }
  for (const l of landings) out.land.push(slab(l.poly, l.y * H - .14, .14));
}
/** Corner posts of the steel stair's frame. */
function towerPosts(c: Campus, height: number): THREE.BufferGeometry[] {
  return c.core.msStair.map(p => bar(p, [p[0] + .18, p[1]], 0, height, .18));
}
/** The whole Ground-to-Sixth steel stair, seen from outside as an open box frame. */
function buildTower(c: Campus, H: number): THREE.Group {
  const out = { tread: [] as THREE.BufferGeometry[], land: [] as THREE.BufferGeometry[], rail: [] as THREE.BufferGeometry[] };
  const P = c.core.msStair;
  for (let f = 0; f <= 6; f++) {
    const part = { tread: [] as THREE.BufferGeometry[], land: [] as THREE.BufferGeometry[], rail: [] as THREE.BufferGeometry[] };
    stairs(f < 6 ? c.core.ms.flights : [], f < 6 ? c.core.ms.landings : c.core.ms.landings.filter(l => l.y === 0), H, part);
    for (const k of ['tread', 'land', 'rail'] as const) out[k].push(...part[k].map(g => g.translate(0, f * H + .1, 0)));
    for (const y of [f * H + 1.1, f * H + H - .12]) if (y < 6 * H + 1.2) P.forEach((p, i) => out.rail.push(bar(p, P[(i + 1) % P.length], y, .1, .1)));
  }
  const g = new THREE.Group();
  g.add(merged(out.tread, std('#8f8a7e')), merged(out.land, std('#b9b2a1')), merged([...out.rail, ...towerPosts(c, 6 * H + 1.2)], std('#4a4f55')));
  return g;
}

/** Lift shaft with three walls and a door facing the lobby. */
function lift(l: Core, walls: THREE.BufferGeometry[], doors: THREE.BufferGeometry[]) {
  const P = l.poly;
  const gap = P.map((a, i) => { const m = lerp(a, P[(i + 1) % P.length], .5); return Math.hypot(m[0] - l.access[0], m[1] - l.access[1]) });
  const front = gap.indexOf(Math.min(...gap));
  P.forEach((a, i) => {
    const b = P[(i + 1) % P.length];
    if (i !== front) walls.push(bar(a, b, .1, 2.2, .18));
    else { walls.push(bar(a, lerp(a, b, .18), .1, 2.2, .18), bar(lerp(a, b, .82), b, .1, 2.2, .18)); doors.push(bar(lerp(a, b, .18), lerp(a, b, .495), .1, 2, .08), bar(lerp(a, b, .505), lerp(a, b, .82), .1, 2, .08)) }
  });
}

export interface FloorView { group: THREE.Group; rooms: Map<string, THREE.Mesh>; materials: THREE.Material[]; walls: THREE.Material; fills: THREE.Object3D[]; drawing: THREE.Mesh | null }

export function buildFloor(c: Campus, level: number): FloorView {
  const f = c.floors[level], H = c.meta.floorHeight, group = new THREE.Group(), rooms = new Map<string, THREE.Mesh>(), materials: THREE.Material[] = [], fills: THREE.Object3D[] = [];
  const mat = (color: string, extra = {}) => { const m = std(color, extra); materials.push(m); return m };
  // one continuous floor plate, so corridors and lobbies have no gaps
  const plate = merged([slab(c.shell.map(s => s.p), -.02, .1), ...f.circulation.map(p => slab(p, 0, .09))], mat('#ead9ae', { side: THREE.DoubleSide }));
  group.add(plate);
  for (const r of c.rooms.filter(r => r.floor === level)) {
    const m = new THREE.Mesh(slab(r.poly, .02, .12), mat(CATEGORY[r.category].color));
    m.userData.roomId = r.id; m.receiveShadow = true; rooms.set(r.id, m); group.add(m); fills.push(m);
  }
  const wallMat = mat('#f8f6f1');
  group.add(merged(drawnWalls(f.walls, 1.3), wallMat));
  const out = { tread: [] as THREE.BufferGeometry[], land: [] as THREE.BufferGeometry[], rail: [] as THREE.BufferGeometry[] };
  for (const s of c.core.stairs) {
    // nothing climbs above the top floor, and the drawings give no roof access
    stairs(level < 6 ? s.flights! : [], level < 6 ? s.landings! : [], H, out);
    if (level === 6) out.land.push(slab(s.poly, .02, .12));
  }
  stairs(level < 6 ? c.core.ms.flights : [], level < 6 ? c.core.ms.landings : c.core.ms.landings.filter(l => l.y === 0), H, out);
  group.add(merged(out.tread, mat('#8f8a7e')), merged(out.land, mat('#b9b2a1')), merged(out.rail, mat('#4a4f55'), false));
  const shaft: THREE.BufferGeometry[] = [], doors: THREE.BufferGeometry[] = [];
  c.core.lifts.forEach(l => lift(l, shaft, doors));
  group.add(merged(shaft, mat('#59636f')), merged(doors, mat('#c3cbd2', { metalness: .6, roughness: .35 })));
  group.add(merged(c.core.lifts.map(l => slab(l.poly, .02, .14)), mat('#3f4750')));
  if (level === 0) {
    const steps: THREE.BufferGeometry[] = [], S = c.entry.steps, R = c.entry.ramp;
    for (let i = 0; i < 4; i++) steps.push(slab([S[0], S[1], lerp(S[1], S[2], 1 - i / 4), lerp(S[0], S[3], 1 - i / 4)].map((p, k) => k < 2 ? lerp(p, S[k === 0 ? 3 : 2], i / 4) : p) as Pt[], -.6 + i * .15, .15));
    group.add(merged(steps, mat('#bdb6a6')), merged([slab(R, -.02, .16)], mat('#c99d5b')));
  }
  group.add(merged(towerPosts(c, level < 6 ? H : 1.1), mat('#4a4f55'), false));
  return { group, rooms, materials, walls: wallMat, fills, drawing: null };
}

/** The AICTE scan itself, laid at its registered position for side-by-side checking. */
export function drawingSheet(c: Campus, level: number, onLoad: () => void): THREE.Mesh {
  const u = c.floors[level].underlay, q = u.corners, g = new THREE.BufferGeometry();
  if (!u.uri) return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ visible: false }));
  g.setAttribute('position', new THREE.Float32BufferAttribute(q.flatMap(p => [p[0], .2, p[1]]), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2));
  g.setIndex([0, 3, 1, 1, 3, 2]);
  const map = new THREE.TextureLoader().load(u.uri, onLoad); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }));
}

/** Stair and lift shafts running through all levels, for the exploded view. */
export function buildShafts(c: Campus, height: number): THREE.Group {
  const g = new THREE.Group();
  for (const [list, color] of [[c.core.stairs, '#c9772f'], [c.core.lifts, '#3f6fa8']] as const)
    g.add(merged(list.map(s => slab(s.poly, 0, height)), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .16, depthWrite: false }), false));
  g.add(merged([slab(c.core.msStair, 0, height)], new THREE.MeshBasicMaterial({ color: '#c9772f', transparent: true, opacity: .16, depthWrite: false }), false));
  return g;
}

export function buildExterior(c: Campus): { group: THREE.Group; signs: THREE.Group } {
  const H = c.meta.floorHeight, group = new THREE.Group(), signs = new THREE.Group();
  const S = c.shell.map(s => s.p);
  const B: Record<string, THREE.BufferGeometry[]> = { cream: [], white: [], glass: [], shade: [], column: [], dark: [], blue: [], solar: [], frame: [] };
  S.forEach((a, i) => {
    const b = S[(i + 1) % S.length], style = c.shell[i].style, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < .2) return;
    let n: Pt = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];            // outward normal
    const mid = lerp(a, b, .5);
    if (inside([mid[0] + n[0] * .3, mid[1] + n[1] * .3], S)) n = [-n[0], -n[1]];
    for (let f = 0; f < 7; f++) {
      const y = f * H;
      if (style === 'white') {
        B.white.push(bar(a, b, y, H, .3, -.12, n));
        for (let k = 1; k * 4 < len; k++) B.glass.push(bar(lerp(a, b, (k * 4 - .35) / len), lerp(a, b, (k * 4 + .35) / len), y + 1.2, 1.3, .1, .06, n));
      } else if (style === 'band') {
        if (f === 0) {
          B.dark.push(bar(a, b, y, H - .3, .2, -2, n));
          for (let d = .3; d < len; d += 4.2) B.column.push(bar(lerp(a, b, d / len), lerp(a, b, Math.min(1, (d + .35) / len)), y, H, .35, 0, n));
          B.cream.push(bar(a, b, H - .35, .35, .4, 0, n));
        } else {
          B.cream.push(bar(a, b, y - .1, 1.15, .3, .05, n));               // corridor parapet band
          B.dark.push(bar(a, b, y + 1.05, H - 1.15, .15, -1.3, n));        // recessed corridor
          for (let d = 0; d < len; d += 4.4) B.frame.push(bar(lerp(a, b, d / len), lerp(a, b, Math.min(1, (d + .18) / len)), y + 1.05, H - 1.15, .18, -.4, n));
        }
      } else {
        B.cream.push(bar(a, b, y, H, .2, -.15, n));
        if (style === 'jali') {
          for (let d = .7; d < len - .4; d += .75) for (let k = 0; k < 4; k++)
            B.glass.push(bar(lerp(a, b, d / len), lerp(a, b, (d + .38) / len), y + .55 + k * .68, .38, .05, -.03, n));
        } else {
          const bays = Math.max(1, Math.round(len / 3.1));
          for (let k = 0; k < bays; k++) {
            const p = lerp(a, b, (k + .1) / bays), q = lerp(a, b, (k + .9) / bays);
            B.glass.push(bar(p, q, y + .95, 1.65, .06, -.02, n));
            B.frame.push(bar(lerp(p, q, .49), lerp(p, q, .51), y + .95, 1.65, .05, .02, n));
            B.shade.push(bar(p, q, y + 2.62, .12, .5, .2, n));
            B.shade.push(bar(p, q, y + .85, .1, .22, .06, n));
          }
          for (let k = 0; k <= bays; k++) {
            const t = k / bays, w = .32 / len;
            B.column.push(bar(lerp(a, b, Math.max(0, t - w / 2)), lerp(a, b, Math.min(1, t + w / 2)), y, H, .4, .05, n));
          }
        }
      }
    }
    B.cream.push(bar(a, b, 7 * H, 1.1, .3, -.1, n));                       // parapet
  });
  group.add(buildTower(c, H));
  for (let f = 0; f <= 7; f++) B.shade.push(slab(S, f * H - .1, .18));
  for (const q of c.solar) {
    // panel rows on the B-wing roof, as seen in the aerial photograph
    for (let t = .04; t < .96; t += .14) {
      const row: Pt[] = [lerp(q[0], q[3], t), lerp(q[1], q[2], t), lerp(q[1], q[2], t + .1), lerp(q[0], q[3], t + .1)];
      B.solar.push(slab(row, 7 * H + 1.25, .08));
    }
    q.forEach(p => B.frame.push(bar(p, [p[0] + .12, p[1]], 7 * H, 1.3, .12)));
  }
  for (const l of c.core.lifts) B.white.push(slab(l.poly, 7 * H, 2.4));
  const colors: Record<string, [string, THREE.MeshStandardMaterialParameters?]> = {
    cream: ['#d8ccb2'], white: ['#efebe2'], glass: ['#2d4250', { roughness: .25, metalness: .35 }], shade: ['#e8e0cd'],
    column: ['#c9bb9c'], dark: ['#4a4c4e'], blue: ['#4f87ad'], solar: ['#27405e', { roughness: .35, metalness: .4 }], frame: ['#8f8b80'] };
  // blue canopy over the A-wing ground floor, visible in the front photographs
  S.forEach((a, i) => {
    if (c.shell[i].style !== 'band') return;
    const b = S[(i + 1) % S.length];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 15) return;
    let n: Pt = [0, 1];
    B.blue.push(bar(a, b, H - .55, .16, 2.4, 1.3, n));
    const names = ["VASANTDADA PATIL PRATISHTHAN'S", 'COLLEGE OF ENGINEERING & VISUAL ARTS', 'MANOHAR PHALKE COLLEGE OF ARCHITECTURE', 'LAW COLLEGE'];
    names.forEach((text, k) => {
      const cv = document.createElement('canvas'); cv.width = 1400; cv.height = 80;
      const x = cv.getContext('2d')!; x.fillStyle = '#a32d28'; x.font = '700 56px Arial, sans-serif';
      x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 700, 42, 1380);
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(17.5, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
      const p = lerp(a, b, .5), dx = b[0] - a[0], dz = b[1] - a[1];
      m.position.set(p[0], (6 - k) * H + .48, p[1] + .24);
      m.rotation.y = -Math.atan2(dz, dx) + (dx < 0 ? Math.PI : 0);
      signs.add(m);
    });
  });
  for (const [k, list] of Object.entries(B)) if (list.length) group.add(merged(list, std(...colors[k])));
  group.add(signs);
  return { group, signs };
}

/** Context from the aerial photograph. Approximate and not surveyed. */
export function buildSite(c: Campus): THREE.Group {
  const g = new THREE.Group();
  const plane = (poly: Pt[], color: string, y: number) => { const m = new THREE.Mesh(slab(poly, y, .05), std(color)); m.receiveShadow = true; g.add(m) };
  plane([[-62, -38], [66, -38], [66, 58], [-62, 58]], '#c7c3b8', -.3);
  plane([[-46, 22], [-4, 22], [5, 50], [-46, 50]], '#7d9b55', -.24);       // lawn
  plane([[4, 18], [48, 18], [48, 50], [12, 50]], '#b98457', -.24);         // open ground
  plane([[-4, 12], [1, 11], [12, 50], [7, 50]], '#c4957a', -.2);           // entrance path
  plane(c.core.court, '#b9765a', -.15);                                    // courtyard paving
  const trunk = new THREE.InstancedMesh(new THREE.ConeGeometry(1.1, 3.6, 7), std('#41663c'), 40);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 40; i++) {
    const t = i / 39;
    m.makeTranslation(i < 26 ? -50 + i * 3.9 : -51, 1.6, i < 26 ? 53 : 20 + (t * 39 - 26) * 2.4); trunk.setMatrixAt(i, m);
  }
  trunk.castShadow = true; g.add(trunk);
  return g;
}
