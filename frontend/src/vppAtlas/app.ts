import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { StaticRepository, type Campus, type CampusRepository, type Room, type NavNode } from './data';
import { buildFloor, buildExterior, buildSite, buildShafts, drawingSheet, slab, CATEGORY, type FloorView } from './scene';
import type { Route } from './nav';
import { loadRoute, watchRouteRevision, type RouteResult } from '../data/routeApi';
import { CSS, HTML } from './ui';
import { roomClosures, type ConditionFeed } from '../data/campusConditions';

export type Mode = 'exterior' | 'floor' | 'exploded';
const FLOOR_NAMES = ['Ground', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth'];
const code = (f: number) => f === 0 ? 'G' : '0' + f;
const STATUS: Record<string, string> = { 'cross-checked': 'Drawing and AICTE schedule', 'drawing-only': 'Drawing only, not in schedule',
  conflict: 'Sources disagree: verify on site', surveyed: 'Verified on site' };
const esc = (s: unknown) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const ALIAS: Record<string, string> = { '019': 'computer lab', '014': 'accounts office cashier', '010': 'principal office', '003': 'examination exam cell',
  '006-B': 'cafeteria canteen food', '113': 'library', '018': 'medical', '016': 'reception enquiry', '215': 'training placement cell' };

export async function mountAtlas(root: HTMLElement, repo: CampusRepository = new StaticRepository(), initialRoute?: { roomCode?: string; roomName?: string; fromCode?: string; fromName?: string; fromNodeId?: string; showRoute?: boolean; flat?: boolean; floor?: number; computedRoute?: RouteResult }, getConditions?: () => ConditionFeed) {
  const style = document.createElement('style'); style.textContent = CSS + "\n.vpp-compact{height:100%;min-height:0;border:0}.vpp-compact>header,.vpp-compact>footer,.vpp-compact #stage>.heading,.vpp-compact #stage>.rail,.vpp-compact #stage>#layers,.vpp-compact #stage>#legend,.vpp-compact #stage>.side{display:none!important}.vpp-compact #stage{height:100%;min-height:0}.vpp-compact #stage #labels{pointer-events:none}"; document.head.appendChild(style);
  root.classList.add('vpp'); root.innerHTML = HTML;
  const $ = <T extends HTMLElement = HTMLElement>(s: string) => root.querySelector(s) as T;
  const stage = $('#stage'), labelsEl = $('#labels'), loading = $('#loading');
  const abort = new AbortController(), sig = { signal: abort.signal };

  let campus: Campus, renderer: THREE.WebGLRenderer;
  try { campus = await repo.load() } catch (e) { loading.textContent = 'Could not load campus data. Reload the page to try again.'; throw e }
  const compareInput = $<HTMLInputElement>('#compare');
  compareInput.disabled = !campus.floors.some(f => !!f.underlay.uri);
  if (compareInput.disabled) compareInput.title = 'No approved floor image is available.';
  const rooms = new Map(campus.rooms.map(r => [r.id, r]));
  try { renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' }) }
  catch {
    loading.innerHTML = '<div class="fallback"><b>3D is not available in this browser.</b><p>Room directory:</p>' +
      campus.floors.map(f => `<p><b>${f.name}</b><br>${campus.rooms.filter(r => r.floor === f.level).map(r => esc(r.no + ' ' + r.name)).join('<br>')}</p>`).join('') + '</div>';
    return () => { abort.abort(); style.remove() };
  }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  stage.prepend(renderer.domElement);
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#dfe5ea');
  const camera = new THREE.PerspectiveCamera(36, 1, .25, 900);
  scene.add(new THREE.HemisphereLight('#f4f7fb', '#8a7f6c', 1.7));
  const sun = new THREE.DirectionalLight('#fff2dc', 1.9); sun.position.set(-45, 80, 60); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -75, right: 75, top: 75, bottom: -75, far: 260 });
  sun.shadow.bias = -.0006; sun.shadow.normalBias = .05; scene.add(sun);
  const fill = new THREE.DirectionalLight('#dfe8f5', 1.1); fill.position.set(30, 40, -70); scene.add(fill);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = !reduced; controls.dampingFactor = .12;
  controls.minDistance = 16; controls.maxDistance = 320; controls.maxPolarAngle = Math.PI / 2 - .04;
  controls.screenSpacePanning = true;
  controls.zoomToCursor = true;                              // pinch or scroll zooms into the spot under the fingers
  controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

  const site = buildSite(campus); scene.add(site);
  const exterior = buildExterior(campus); scene.add(exterior.group);
  const floors: (FloorView | undefined)[] = [];
  const floorView = (i: number) => {                       // built on first use
    if (!floors[i]) { floors[i] = buildFloor(campus, i); scene.add(floors[i]!.group) }
    return floors[i]!;
  };
  const band = new THREE.Mesh(slab(campus.shell.map(s => s.p), 0, campus.meta.floorHeight),
    new THREE.MeshBasicMaterial({ color: '#f08c2e', transparent: true, opacity: .28, depthWrite: false }));
  band.scale.set(1.004, 1, 1.004); band.visible = false; scene.add(band);
  const routeGroup = new THREE.Group(); scene.add(routeGroup);

  const state = { mode: 'exterior' as Mode, floor: 0, gap: 9, selected: null as string | null, route: null as Route | null,
    labels: true, compare: false };
  let shafts: THREE.Group | null = null;
  const FH = campus.meta.floorHeight;
  const floorY = (i: number) => state.mode === 'exploded' ? i * (FH + state.gap) : state.mode === 'floor' ? 0 : i * FH;

  // ---------- camera ----------
  let fly: { t: number; p0: THREE.Vector3; p1: THREE.Vector3; q0: THREE.Vector3; q1: THREE.Vector3 } | null = null;
  let dirty = true;
  const look = (target: THREE.Vector3, dir: THREE.Vector3, dist: number) => {
    const pos = target.clone().add(dir.normalize().multiplyScalar(dist));
    if (reduced) { camera.position.copy(pos); controls.target.copy(target); controls.update(); dirty = true; return }
    fly = { t: performance.now(), p0: camera.position.clone(), p1: pos, q0: controls.target.clone(), q1: target.clone() };
  };
  const centre = () => new THREE.Vector3(0, state.mode === 'exterior' ? 11 : state.mode === 'exploded' ? 3 * (FH + state.gap) : 0, 0);
  const fit = (w: number, h: number) => {                  // distance that frames a w x h region
    const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    return Math.max(h / (2 * t), w / (2 * t * camera.aspect)) * 1.08;
  };
  const view = (v: string) => {
    const tall = state.mode === 'exterior' ? 36 : state.mode === 'exploded' ? 7 * (FH + state.gap) + 8 : 52;
    const dirs: Record<string, [number, number, number]> = { front: [0, .08, 1], rear: [0, .08, -1], left: [-1, .08, 0], right: [1, .08, 0],
      top: [0, 1, .001], iso: [-.62, .62, .72], orbit: [.12, .42, 1] };
    const d = v === 'home' ? (state.mode === 'floor' ? [0, 1, .62] : state.mode === 'exploded' ? [-.45, .42, 1] : [-.22, .3, 1]) : dirs[v];
    const wide = v === 'left' || v === 'right' ? 68 : camera.aspect < .8 ? 74 : 108;
    const h = v === 'top' || state.mode === 'floor' ? 56 : tall;
    // portrait screens: turn floor plans so the long side of the building runs up the screen
    if (camera.aspect < .8 && state.mode === 'floor' && (v === 'home' || v === 'top')) {
      look(centre(), new THREE.Vector3(-(v === 'top' ? .001 : .5), 1, 0), fit(52, 92)); return;
    }
    look(centre(), new THREE.Vector3(...d as [number, number, number]), fit(wide, h) + (state.mode === 'floor' ? 0 : 18));
  };

  // ---------- state to scene ----------
  function apply() {
    const m = state.mode;
    exterior.group.visible = m === 'exterior';
    site.visible = m === 'exterior';
    band.visible = m === 'exterior' && bandOn; band.position.y = state.floor * FH;
    for (let i = 0; i < 7; i++) {
      const show = m === 'exploded' || (m === 'floor' && i === state.floor);
      if (!show) { if (floors[i]) floors[i]!.group.visible = false; continue }
      const v = floorView(i); v.group.visible = true; v.group.position.y = floorY(i);
      const dim = m === 'exploded' && i !== state.floor;
      v.materials.forEach(mt => { if (mt.transparent !== dim) { mt.transparent = dim; mt.needsUpdate = true } mt.opacity = dim ? .3 : 1; mt.depthWrite = !dim });
    }
    if (shafts) { scene.remove(shafts); shafts.traverse(o => (o as THREE.Mesh).geometry?.dispose()); shafts = null }
    if (m === 'exploded') { shafts = buildShafts(campus, 6 * (FH + state.gap) + 2); scene.add(shafts) }
    floors.forEach((v, i) => {
      if (!v) return;
      const on = state.compare && m === 'floor' && i === state.floor;
      if (on && !v.drawing) { v.drawing = drawingSheet(campus, i, () => { dirty = true }); v.group.add(v.drawing) }
      if (v.drawing) v.drawing.visible = on;
      v.fills.forEach(o => { o.visible = !on });
      if (m === 'floor') { v.walls.transparent = on; v.walls.opacity = on ? .3 : 1; v.walls.depthWrite = !on; v.walls.needsUpdate = true }
    });
    campus.rooms.forEach(r => {
      const mesh = floors[r.floor]?.rooms.get(r.id); if (!mesh) return;
      const mt = mesh.material as THREE.MeshStandardMaterial, on = r.id === state.selected;
      mt.color.set(on ? '#ff7a1a' : CATEGORY[r.category].color); mt.emissive.set(on ? '#7a3200' : '#000000');
      mesh.scale.y = 1; mesh.position.y = on ? .12 : 0;
    });
    drawRoute();
    reframe();
    controls.minDistance = m === 'exterior' ? 16 : 9;             // close enough for one room, without ending up inside a wall
    root.dataset.mode = m;
    root.querySelectorAll('[data-mode-btn]').forEach(b => b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.modeBtn === m)));
    root.querySelectorAll('[data-floor]').forEach(b => b.setAttribute('aria-pressed', String(+(b as HTMLElement).dataset.floor! === state.floor)));
    $('#gapwrap').hidden = m !== 'exploded';
    $('#title').textContent = m === 'exterior' ? 'Full exterior' : m === 'floor' ? `${FLOOR_NAMES[state.floor]} floor` : `Exploded view · ${FLOOR_NAMES[state.floor]} highlighted`;
    $('#openfloor').hidden = !(m === 'exterior' && bandOn);
    $('#openfloor').textContent = `Open ${FLOOR_NAMES[state.floor].toLowerCase()} floor`;
    dirty = true;
  }
  function reframe() {
    const w = stage.clientWidth || 1, h = stage.clientHeight || 1;
    const panels = root.classList.contains('vpp-compact') ? [] : [...root.querySelectorAll<HTMLElement>('.side')].filter(p => !p.hidden);
    if (!panels.length) camera.clearViewOffset();
    else if (w <= 760) camera.setViewOffset(w, h, 0, Math.max(...panels.map(p => p.offsetHeight)) / 2, w, h);
    else camera.setViewOffset(w, h, 160, 0, w, h);
    camera.updateProjectionMatrix(); dirty = true;
  }
  let bandOn = false;
  const setMode = (m: Mode) => { const changed = state.mode !== m; state.mode = m; if (m !== 'exterior') bandOn = false; apply(); if (changed) view('home') };
  const setFloor = (i: number) => {
    state.floor = i;
    if (state.mode === 'exterior') bandOn = true;
    apply();
  };

  // ---------- route drawing ----------
  function drawRoute() {
    routeGroup.traverse(o => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      if (Array.isArray(mesh.material)) mesh.material.forEach(m => m.dispose());
      else mesh.material?.dispose();
    });
    routeGroup.clear(); const r = state.route;
    if (!r || state.mode === 'exterior') return;
    const mat = new THREE.MeshBasicMaterial({ color: '#e2341d', depthTest: false, transparent: true });
    const at = (n: NavNode) => new THREE.Vector3(n.x, floorY(n.floor) + .75, n.z);
    const shown = (n: NavNode) => state.mode === 'exploded' || n.floor === state.floor;
    for (let i = 1; i < r.nodes.length; i++) {
      const a = r.nodes[i - 1], b = r.nodes[i];
      if (!shown(a) || !shown(b)) continue;
      const p = at(a), q = at(b), len = p.distanceTo(q); if (len < .05) continue;
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(.24, .24, len, 8), mat);
      seg.position.copy(p).add(q).multiplyScalar(.5); seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.sub(p).normalize());
      seg.renderOrder = 5; routeGroup.add(seg);
    }
    [[r.nodes[0], '#1f8f4e'], [r.nodes[r.nodes.length - 1], '#e2341d']].forEach(([n, col]) => {
      if (!shown(n as NavNode)) return;
      const s = new THREE.Mesh(new THREE.SphereGeometry(.85, 16, 12), new THREE.MeshBasicMaterial({ color: col as string, depthTest: false, transparent: true }));
      s.position.copy(at(n as NavNode)); s.renderOrder = 6; routeGroup.add(s);
    });
  }

  // ---------- labels: collision-culled so they never pile up ----------
  interface Label { pos: () => THREE.Vector3; text: string; full: string; pri: number; show: () => boolean; el: HTMLElement; room?: string }
  const labels: Label[] = [];
  const addLabel = (text: string, full: string, pri: number, pos: () => THREE.Vector3, show: () => boolean, room?: string, cls = '') => {
    const el = document.createElement('button'); el.className = 'lab ' + cls; el.textContent = text; el.tabIndex = -1; el.hidden = true;
    if (room) el.addEventListener('click', () => select(room, false), sig);
    labelsEl.appendChild(el); labels.push({ pos, text, full, pri, show, el, room });
  };
  const mid = (p: [number, number][]) => [p.reduce((s, v) => s + v[0], 0) / p.length, p.reduce((s, v) => s + v[1], 0) / p.length];
  campus.rooms.forEach(r => { const [x, z] = mid(r.poly);
    addLabel(r.category === 'toilet' ? 'WC' : r.no, r.name, r.category === 'toilet' ? 4 : r.tracedArea, () => new THREE.Vector3(x, floorY(r.floor) + 1.5, z),
      () => (state.mode === 'floor' && r.floor === state.floor) || (state.mode === 'exploded' && r.floor === state.floor), r.id) });
  campus.core.stairs.concat(campus.core.lifts).forEach(s => { const [x, z] = mid(s.poly);
    addLabel(s.id[0] === 'S' ? 'Stair' : 'Lift', s.name, 5, () => new THREE.Vector3(x, floorY(state.floor) + 2, z), () => state.mode === 'floor', undefined, 'core') });
  { const [x, z] = mid(campus.core.msStair);
    addLabel('Stair', 'Outside steel stair', 6, () => new THREE.Vector3(x, floorY(state.floor) + 2, z), () => state.mode === 'floor', undefined, 'core') }
  campus.floors.forEach(f => f.notes.forEach(n => addLabel(n.text, n.text, 3,
    () => new THREE.Vector3(n.p[0], floorY(f.level) + .6, n.p[1]), () => state.mode === 'floor' && f.level === state.floor, undefined, 'core')));
  for (let i = 0; i < 7; i++) addLabel(`${code(i)} · ${FLOOR_NAMES[i]}`, '', 2000 + i, () => new THREE.Vector3(-45, floorY(i) + 1, 14), () => state.mode === 'exploded', undefined, 'floorlab');
  const nodeAt = (kind: string) => campus.nodes.find(n => n.kind === kind)!;
  for (const [kind, text] of [['entrance', 'Main entrance'], ['ramp-entrance', 'Ramp']]) {
    const n = nodeAt(kind);
    addLabel(text, text, 3000, () => new THREE.Vector3(n.x, 2, n.z), () => (state.mode === 'exterior' && camera.position.z > 8) || (state.mode === 'floor' && state.floor === 0), undefined, 'entry');
  }

  function placeLabels() {
    const w = stage.clientWidth, h = stage.clientHeight, taken: number[][] = [], v = new THREE.Vector3();
    const list = labels.slice().sort((a, b) => (b.room === state.selected && b.room ? 1e6 : b.pri) - (a.room === state.selected && a.room ? 1e6 : a.pri));
    for (const l of list) {
      const sel = !!l.room && l.room === state.selected;
      let ok = l.show() && (state.labels || sel);
      if (sel && state.mode !== 'exterior') ok = state.mode === 'exploded' || rooms.get(l.room!)!.floor === state.floor;
      if (ok) {
        v.copy(l.pos()).project(camera);
        const x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h;
        const text = sel ? `${l.text} · ${l.full}` : l.text;
        const bw = text.length * 7 + 14, box = [x - bw / 2, y - 11, x + bw / 2, y + 11];
        ok = v.z < 1 && x > 0 && x < w && y > 0 && y < h && !taken.some(t => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1]);
        if (ok) { taken.push(box); l.el.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`; if (l.el.textContent !== text) l.el.textContent = text }
      }
      l.el.hidden = !ok; l.el.classList.toggle('sel', sel);
    }
  }

  // ---------- selection, info, route ----------
  const roomName = (r: Room) => r.category === 'toilet' || r.no === 'GEN' || r.no === 'PUMP' || r.no === 'KIT' || r.no === 'DL' ? `${r.name} (${r.wing} wing)` : `${r.no} ${r.name}`;
  const nodeLabel = (n: NavNode) => n.kind === 'entrance' ? 'the main entrance' : n.kind === 'ramp-entrance' ? 'the ramp entrance'
    : n.ref && rooms.has(n.ref) ? roomName(rooms.get(n.ref)!) : n.kind;
  const info = $('#info');
  function select(id: string, move = true) {
    const r = rooms.get(id); if (!r) return;
    state.selected = id; state.floor = r.floor;
    const jump = state.mode === 'exterior';
    if (jump) { state.mode = 'floor'; bandOn = false }
    apply();
    if (move || jump) {
      const [x, z] = mid(r.poly);
      look(new THREE.Vector3(x, floorY(r.floor), z), new THREE.Vector3(0, 1, .65), Math.max(48, fit(34, 26)));
    }
    showInfo(r); reframe();
  }
  function showInfo(r: Room) {
    info.hidden = false;
    const row = (k: string, v: unknown) => `<dt>${k}</dt><dd>${esc(v)}</dd>`;
    const feed = getConditions?.();
    const closures = feed ? roomClosures(feed, r.id) : [];
    const availability = closures.length
      ? `<p class="note">Temporarily unavailable: ${closures.map(c => esc(c.title + (c.reason ? ' · ' + c.reason : ''))).join('; ')}</p>`
      : feed?.status === 'error' ? '<p class="note">Availability unknown.</p>' : '';
    $('#infobody').innerHTML = `<p class="num">${esc(/^(WC|GEN|PUMP|KIT|DL)/.test(r.no) ? r.wing + ' wing' : r.no)}</p><h2>${esc(r.name)}</h2>
      <span class="badge ${r.status}">${STATUS[r.status]}</span>
      ${availability}
      <dl>${row('Floor', campus.floors[r.floor].name)}${row('Wing', r.wing + ' wing')}${row('Category', CATEGORY[r.category].label)}
      ${row('Programme', r.department ?? 'Not stated in AICTE document')}
      ${row('Area on drawing', r.drawingArea ? r.drawingArea + ' m²' : 'Not legible / not given')}
      ${row('Area in schedule', r.scheduleArea ? r.scheduleArea + ' m²' : r.scheduleType ? 'Only as a group total' : 'Not listed')}
      ${row('Source', `AICTE plan, PDF page ${r.page}`)}</dl>
      ${r.note ? `<p class="note">${esc(r.note)}</p>` : ''}
      <div class="row"><button class="primary" id="toHere">Route here</button><button id="fromHere">Start from here</button></div>`;
    $('#toHere').addEventListener('click', () => { if (stage.clientWidth <= 760) info.hidden = true; openRoute(); to.value = r.id; runRoute() }, sig);
    $('#fromHere').addEventListener('click', () => { if (stage.clientWidth <= 760) info.hidden = true; openRoute(); from.value = r.id; runRoute() }, sig);
  }
  root.addEventListener('campus-conditions', () => {
    const selected = state.selected ? rooms.get(state.selected) : undefined;
    if (selected && !info.hidden) showInfo(selected);
  }, sig);
  const from = $<HTMLSelectElement>('#from'), to = $<HTMLSelectElement>('#to');
  const groups = campus.floors.map(f => `<optgroup label="${f.name}">${campus.rooms.filter(r => r.floor === f.level)
    .map(r => `<option value="${esc(r.id)}">${esc(roomName(r))}</option>`).join('')}</optgroup>`).join('');
  from.innerHTML = `<option value="${nodeAt('entrance').id}">Main entrance (steps)</option><option value="${nodeAt('ramp-entrance').id}">Ramp entrance</option>${groups}`;
  to.innerHTML = `<option value="">Choose destination…</option>${groups}`;
  const openRoute = () => { $('#route').hidden = false; reframe() };
  let routeRequest: AbortController | null = null;
  let stopRouteWatch: (() => void) | undefined;
  async function runRoute() {
    routeRequest?.abort();
    stopRouteWatch?.(); stopRouteWatch = undefined;
    const controller = new AbortController();
    routeRequest = controller;
    const out = $('#routeout'); state.route = null;
    if (!to.value) { out.innerHTML = ''; apply(); return }
    const acc = $<HTMLInputElement>('#acc').checked;
    const nodeFor = (v: string) => rooms.has(v) ? `${v}@${rooms.get(v)!.floor}` : v;
    let start = nodeFor(from.value), swapped = false;
    if (acc && from.value === nodeAt('entrance').id && !initialRoute?.computedRoute) { start = nodeAt('ramp-entrance').id; swapped = true }
    out.innerHTML = '<p class="note">Calculating route…</p>'; apply();
    let r: RouteResult;
    try {
      const supplied = initialRoute?.computedRoute;
      r = supplied && supplied.fromNodeId === start && supplied.toTargetId === to.value && supplied.accessible === acc
        ? supplied : await loadRoute(campus, start, to.value, acc, nodeLabel, controller.signal);
    } catch (error) {
      if (controller.signal.aborted) return;
      out.textContent = error instanceof Error ? error.message : 'Route could not be loaded.';
      apply(); return;
    }
    if (controller.signal.aborted) return;
    state.route = r;
    if (r !== initialRoute?.computedRoute) {
      stopRouteWatch = watchRouteRevision(r, () => {
        state.route = null;
        out.textContent = 'Campus navigation data changed. Generate the route again.';
        apply();
      });
    }
    state.floor = initialRoute?.flat && initialRoute.floor !== undefined ? initialRoute.floor : r.nodes[0].floor;
    bandOn = false;
    const routeFloors = new Set(r.nodes.map(n => n.floor));
    state.mode = initialRoute?.flat ? 'floor' : routeFloors.size > 1 ? 'exploded' : 'floor';
    out.innerHTML = `<p><b>About ${Math.round(r.metres)} m</b> · distances are estimated from the drawing scale</p>
      ${swapped ? '<p class="note">The main entrance has steps, so this starts at the ramp.</p>' : ''}
      ${acc ? '<p class="note">Lift and ramp appear on the drawings. Check on site that they work.</p>' : ''}
      <ol>${r.steps.map(s => `<li><button data-step="${s.floor}"><i>${code(s.floor)}</i>${esc(s.text)}</button></li>`).join('')}</ol>`;
    out.querySelectorAll<HTMLElement>('[data-step]').forEach(b => b.addEventListener('click', () => { setFloor(+b.dataset.step!) }, sig));
    apply(); view(initialRoute?.flat ? 'top' : 'home');
  }
  from.addEventListener('change', runRoute, sig); to.addEventListener('change', runRoute, sig);
  $('#acc').addEventListener('change', runRoute, sig);

  // ---------- search ----------
  const search = $<HTMLInputElement>('#search'), results = $('#results');
  const hay = campus.rooms.map(r => ({ r, s: `${r.no} ${r.name} ${CATEGORY[r.category].label} ${r.scheduleType ?? ''} ${r.department ?? ''} ${ALIAS[r.no] ?? ''} ${r.category === 'toilet' ? 'washroom wc restroom' : ''} ${campus.floors[r.floor].name}`.toLowerCase() }));
  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase().replace(/^(room|classroom)\s+(?=\d)/, '').split(/\s+/).filter(Boolean);
    const hit = q.length ? hay.filter(h => q.every(t => h.s.includes(t))).sort((a, b) => Number(!a.r.no.toLowerCase().startsWith(q[0])) - Number(!b.r.no.toLowerCase().startsWith(q[0]))) : [];
    results.hidden = !q.length;
    results.innerHTML = hit.length ? hit.slice(0, 40).map(h => `<button data-id="${esc(h.r.id)}"><b>${esc(/^(WC|GEN|PUMP|KIT|DL)/.test(h.r.no) ? '' : h.r.no)}</b> ${esc(h.r.name)}<i>${code(h.r.floor)}</i></button>`).join('') : '<p>No matching room in the AICTE records.</p>';
  }, sig);
  const pick = (id: string) => { results.hidden = true; search.value = ''; search.blur(); select(id) };
  results.addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-id]'); if (b) pick(b.dataset.id!) }, sig);
  search.addEventListener('keydown', e => {
    if (e.key === 'Enter') { const b = results.querySelector<HTMLElement>('[data-id]'); if (b) pick(b.dataset.id!) }
    if (e.key === 'Escape') { results.hidden = true; search.blur() }
  }, sig);

  // ---------- toolbar ----------
  root.querySelectorAll<HTMLElement>('[data-mode-btn]').forEach(b => b.addEventListener('click', () => setMode(b.dataset.modeBtn as Mode), sig));
  root.querySelectorAll<HTMLElement>('[data-floor]').forEach(b => b.addEventListener('click', () => setFloor(+b.dataset.floor!), sig));
  root.querySelectorAll<HTMLElement>('[data-view]').forEach(b => b.addEventListener('click', () => view(b.dataset.view!), sig));
  $('#reset').addEventListener('click', () => { state.selected = null; state.route = null; state.gap = 9; $<HTMLInputElement>('#gap').value = '9'; to.value = ''; $('#routeout').innerHTML = ''; info.hidden = true; $('#route').hidden = true; bandOn = false; apply(); view('home') }, sig);
  $('#openfloor').addEventListener('click', () => setMode('floor'), sig);
  $('#gap').addEventListener('input', e => { state.gap = +(e.target as HTMLInputElement).value; apply(); controls.target.y = centre().y }, sig);
  $('#closeinfo').addEventListener('click', () => { info.hidden = true; state.selected = null; apply() }, sig);
  $('#closeroute').addEventListener('click', () => { $('#route').hidden = true; state.route = null; to.value = ''; $('#routeout').innerHTML = ''; apply() }, sig);
  $('#routebtn').addEventListener('click', () => { $('#route').hidden = !$('#route').hidden; reframe() }, sig);
  $('#layersbtn').addEventListener('click', () => { $('#layers').hidden = !$('#layers').hidden }, sig);
  $('#compare').addEventListener('change', e => {
    state.compare = (e.target as HTMLInputElement).checked;
    if (state.compare && state.mode !== 'floor') setMode('floor'); else apply();
    if (state.compare) view('top');
  }, sig);
  $('#lab-toggle').addEventListener('change', e => { state.labels = (e.target as HTMLInputElement).checked; dirty = true }, sig);
  $('#sign-toggle').addEventListener('change', e => { exterior.signs.visible = (e.target as HTMLInputElement).checked; dirty = true }, sig);
  $('#shadow-toggle').addEventListener('change', e => { sun.castShadow = (e.target as HTMLInputElement).checked; dirty = true }, sig);
  const fsBtn = $('#fs');
  fsBtn.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (root.requestFullscreen) root.requestFullscreen().catch(() => root.classList.toggle('max'));
    else root.classList.toggle('max');
  }, sig);

  // ---------- picking ----------
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2(); let down: [number, number] | null = null;
  const touches = new Set<number>(); let pinched = false;
  renderer.domElement.addEventListener('pointerdown', e => {
    touches.add(e.pointerId); if (touches.size === 1) pinched = false; else pinched = true;
    down = [e.clientX, e.clientY]; fly = null;
  }, sig);
  renderer.domElement.addEventListener('pointercancel', e => { touches.delete(e.pointerId) }, sig);
  renderer.domElement.addEventListener('wheel', () => { fly = null }, { ...sig, passive: true });
  renderer.domElement.addEventListener('pointerup', e => {
    touches.delete(e.pointerId);
    if (pinched || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > (e.pointerType === 'touch' ? 10 : 6) || e.button !== 0) return;
    const b = renderer.domElement.getBoundingClientRect();
    ptr.set((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1);
    ray.setFromCamera(ptr, camera);
    if (state.mode === 'exterior') {
      const hit = ray.intersectObject(exterior.group, true)[0];
      if (hit) setFloor(Math.max(0, Math.min(6, Math.floor(hit.point.y / FH))));
    } else {
      const meshes = floors.flatMap(f => f && f.group.visible ? [...f.rooms.values()] : []);
      const hit = ray.intersectObjects(meshes, false)[0];
      if (hit) select(hit.object.userData.roomId, false);
    }
  }, sig);

  // ---------- loop: render only when something changed ----------
  const resize = () => { const w = stage.clientWidth || 1, h = stage.clientHeight || 1; renderer.setSize(w, h, false); camera.aspect = w / h; reframe() };
  const ro = new ResizeObserver(resize); ro.observe(stage); resize();
  controls.addEventListener('change', () => { dirty = true });
  const clamp = new THREE.Vector3();
  renderer.setAnimationLoop(() => {
    if (fly) {
      const k = Math.min(1, (performance.now() - fly.t) / 650), e = k * k * (3 - 2 * k);
      camera.position.lerpVectors(fly.p0, fly.p1, e); controls.target.lerpVectors(fly.q0, fly.q1, e); dirty = true;
      if (k === 1) fly = null;
    }
    controls.update();
    clamp.copy(controls.target); controls.target.clamp(new THREE.Vector3(-55, -5, -40), new THREE.Vector3(55, 160, 40));
    if (!clamp.equals(controls.target)) camera.position.add(controls.target.clone().sub(clamp));
    if (dirty) { dirty = false; renderer.render(scene, camera); placeLabels() }
  });

  camera.position.set(-60, 60, 150); apply(); view('home');
  if (matchMedia('(max-width: 760px)').matches) $('#layers').hidden = true;
  const hash = new URLSearchParams(location.hash.slice(1));
  const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '');
  const resolveRoom = (roomCode?: string, roomName?: string) => {
    const byCode = roomCode?.trim().toLowerCase();
    const byName = roomName?.trim().toLowerCase();
    return campus.rooms.find(r => byCode && r.no.toLowerCase() === byCode)
      ?? campus.rooms.find(r => byCode && norm(r.no) === norm(byCode))
      ?? campus.rooms.find(r => byName && r.name.trim().toLowerCase() === byName)
      ?? campus.rooms.find(r => byName && (norm(r.name).includes(norm(byName)) || norm(byName).includes(norm(r.name))));
  };
  const target = (initialRoute?.computedRoute && rooms.get(initialRoute.computedRoute.toTargetId))
    ?? (hash.get('room') && rooms.get(hash.get('room')!))
    ?? resolveRoom(initialRoute?.roomCode ?? hash.get('q') ?? undefined, initialRoute?.roomName);
  if (target) select(target.id);
  if ((initialRoute?.showRoute || hash.get('route') === '1') && target) {
    const fromNodeId = initialRoute?.fromNodeId;
    const fromRoom = resolveRoom(initialRoute?.fromCode ?? hash.get('from') ?? undefined, initialRoute?.fromName);
    const fromNode = campus.nodes.find(n => n.id === fromNodeId);
    if (fromNode) from.value = fromNode.ref && rooms.has(fromNode.ref) ? fromNode.ref : fromNode.id;
    else if (fromRoom) from.value = fromRoom.id;
    if (initialRoute?.computedRoute) $<HTMLInputElement>('#acc').checked = initialRoute.computedRoute.accessible;
    to.value = target.id;
    openRoute();
    runRoute();
  } else if (initialRoute?.flat) {
    state.mode = 'floor';
    state.floor = Math.max(0, Math.min(6, initialRoute.floor ?? 0));
    apply();
    view('top');
  }
  const onHashChange = () => {
    const params = new URLSearchParams(location.hash.slice(1));
    const requestedId = params.get('room');
    const requestedCode = params.get('q');
    const r = (requestedId && rooms.get(requestedId)) ?? resolveRoom(requestedCode ?? undefined);
    if (r) select(r.id);
  };
  window.addEventListener('hashchange', onHashChange, sig);
  loading.hidden = true;
  if (stage.clientWidth < 760) $('#legend').removeAttribute('open');
  return () => { stopRouteWatch?.(); routeRequest?.abort(); abort.abort(); window.removeEventListener('hashchange', onHashChange); ro.disconnect(); renderer.setAnimationLoop(null); controls.dispose(); renderer.dispose(); style.remove(); root.innerHTML = '' };
}
