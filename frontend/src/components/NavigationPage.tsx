import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Accessibility, Footprints, Map as MapIcon, Navigation, RotateCcw, Route as RouteIcon } from 'lucide-react';
import { ATLAS_CAMPUS, type Campus, type NavNode, type Room } from '../vppAtlas/data';
import { ApiCampusRepository, trackAnalyticsEvent, useCampusApi } from '../data/campusApi';
import { loadRoute, watchRouteRevision, type RouteResult } from '../data/routeApi';
import { useCampusCatalog } from '../data/campusCatalog';
import { resolveNavigationReference } from '../data/legacyRoomLinks';
import { VppAtlasMap } from '../vppAtlas/VppAtlasMap';
import { RoomAvailability } from '../data/campusConditions';

const floorCode = (f: number) => f === 0 ? 'G' : String(f).padStart(2, '0');
const roomNode = (r: Room) => `${r.id}@${r.floor}`;
const labelNode = (n: NavNode, campus: Campus) => {
  if (n.kind === 'entrance') return 'Main entrance';
  if (n.kind === 'ramp-entrance') return 'Ramp entrance';
  const r = n.ref ? campus.rooms.find((x) => x.id === n.ref) : undefined;
  return r ? `Room ${r.no} · ${r.name}` : n.kind;
};

export function NavigationPage() {
  const { catalog, status: catalogStatus } = useCampusCatalog();
  const [campus, setCampus] = useState<Campus | null>(useCampusApi ? null : ATLAS_CAMPUS);
  const [loadError, setLoadError] = useState('');
  const pending = useRef<AbortController | null>(null);
  const [loading, setLoading] = useState(false);
  const [from, setFrom] = useState('ent@0');
  const [to, setTo] = useState('F1-101@1');
  const [accessible, setAccessible] = useState(false);
  const [route, setRoute] = useState<RouteResult | null>(null);
  const [routeError, setRouteError] = useState('');
  const [viewMode, setViewMode] = useState<'3d' | '2d'>('3d');
  const [floor, setFloor] = useState(0);
  const [requestKey, setRequestKey] = useState(0);

  useEffect(() => {
    if (!useCampusApi) return;
    let active = true;
    new ApiCampusRepository().load().then(data => { if (active) setCampus(data); })
      .catch(() => { if (active) setLoadError('Campus navigation data could not be loaded.'); });
    return () => { active = false; };
  }, []);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (!route) return;
    return watchRouteRevision(route, () => {
      setRoute(null);
      setRouteError('Campus navigation data changed. Generate the route again.');
    });
  }, [route]);
  const rooms = useMemo(() => [...(campus?.rooms ?? [])].sort((a, b) =>
    a.floor !== b.floor ? a.floor - b.floor : a.no.localeCompare(b.no, undefined, { numeric: true })
  ), [campus]);
  const nodes = useMemo(() => new Map((campus?.nodes ?? []).map((n) => [n.id, n])), [campus]);

  const calculate = useCallback(async (start: string, dest: Room, stepFree: boolean) => {
    if (!campus) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true); setRoute(null); setRouteError('');
    try {
      const result = await loadRoute(campus, start, dest.id, stepFree, n => labelNode(n, campus), controller.signal);
      if (controller.signal.aborted) return;
      setRoute(result); setFloor(dest.floor); setRequestKey(k => k + 1);
      void trackAnalyticsEvent({ eventName: 'route_computed', floorLevel: dest.floor, targetType: 'room', accessible: stepFree });
    } catch (error) {
      if (!controller.signal.aborted) setRouteError(error instanceof Error ? error.message : 'Route could not be loaded.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [campus]);

  const generate = () => {
    const dest = rooms.find((r) => roomNode(r) === to);
    if (!dest) { setRoute(null); setRouteError('Destination room not found in the traced campus data.'); return; }
    const source = nodes.get(from);
    if (!source) { setRoute(null); setRouteError('Starting point is not available in the traced navigation graph.'); return; }
    void calculate(from, dest, accessible);
  };

  const clear = () => {
    pending.current?.abort(); setLoading(false); setRoute(null); setRouteError(''); setRequestKey((k) => k + 1);
  };
  const routeFloors = route ? [...new Set(route.nodes.map((n) => n.floor))].sort((a, b) => a - b) : [];
  const originRoom = rooms.find((r) => roomNode(r) === from);
  const destination = rooms.find((r) => roomNode(r) === to);

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const requested = params.get('atlas-to');
    if (!requested || !campus || catalogStatus === 'loading') return;
    if (catalogStatus === 'error') {
      setRouteError('Campus room references could not be loaded. Try again from the directory.');
      return;
    }
    const resolved = resolveNavigationReference(catalog, requested);
    const r = resolved ? rooms.find(x => x.id === resolved.id) : undefined;
    if (r) {
      const start = 'ent@0';
      setFrom(start);
      setTo(roomNode(r));
      void calculate(start, r, false);
    } else setRouteError('This destination could not be matched to a campus room.');
    params.delete('atlas-to');
    window.history.replaceState(null, '', window.location.pathname + window.location.search + (params.size ? '#' + params.toString() : ''));
  }, [rooms, campus, calculate, catalog, catalogStatus]);

  if (!campus) return <div role="status" className="p-6">{loadError || 'Loading campus navigation…'}</div>;

  return (
    <div className="min-h-[calc(100vh-64px)] lg:h-[calc(100vh-64px)] bg-[#070A10] text-slate-100 flex flex-col lg:flex-row overflow-hidden">
      <aside className="w-full lg:w-[400px] shrink-0 bg-[#0B101B] border-b lg:border-b-0 lg:border-r border-white/10 flex flex-col overflow-y-auto">
        <div className="p-5 border-b border-white/10 space-y-4">
          <div>
            <div className="text-xs font-mono text-cyan-400">VPP ATLAS · TRACED INDOOR WAYFINDING</div>
            <h1 className="font-display text-xl font-bold text-white mt-0.5">Digital Campus Navigation</h1>
            <p className="text-xs text-slate-500 mt-1">Routes follow mapped room doors, corridors, stairs and lifts.</p>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="route-origin" className="block text-xs font-medium text-slate-400">Starting Point</label>
            <select id="route-origin" value={from} onChange={(e) => setFrom(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-[#070A10] border border-white/15 text-sm text-white focus:outline-none focus:border-orange-500">
              <optgroup label="Campus entrances"><option value="ent@0">Main entrance</option><option value="rmp@0">Ramp entrance (step-free)</option></optgroup>
              {campus.floors.map((fl) => <optgroup key={fl.level} label={fl.name}>{rooms.filter((r) => r.floor === fl.level).map((r) => <option key={r.id} value={roomNode(r)}>{r.no} · {r.name}</option>)}</optgroup>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="route-dest" className="block text-xs font-medium text-slate-400">Destination</label>
            <select id="route-dest" value={to} onChange={(e) => setTo(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-[#070A10] border border-white/15 text-sm text-white focus:outline-none focus:border-cyan-400">
              {campus.floors.map((fl) => <optgroup key={fl.level} label={fl.name}>{rooms.filter((r) => r.floor === fl.level).map((r) => <option key={r.id} value={roomNode(r)}>{r.no} · {r.name}</option>)}</optgroup>)}
            </select>
            {destination && <RoomAvailability roomId={destination.id} />}
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input type="checkbox" checked={accessible} onChange={(e) => { const next = e.target.checked; setAccessible(next); void trackAnalyticsEvent({ eventName: 'accessibility_toggled', accessible: next }); }} className="accent-orange-500" />
            <Accessibility className="w-4 h-4 text-cyan-300" /> Step-free route (only traced accessible links)
          </label>
          <div className="flex items-center gap-2 pt-1">
            <button type="button" onClick={generate} disabled={loading} className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-semibold transition-colors"><Navigation className="w-3.5 h-3.5" />{loading ? 'Calculating…' : 'Generate Route'}</button>
            <button type="button" onClick={clear} title="Clear route" aria-label="Clear route" className="p-2.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300"><RotateCcw className="w-4 h-4" /></button>
          </div>
          {routeError && <div role="alert" className="p-3 rounded-lg border border-rose-400/25 bg-rose-500/10 text-xs text-rose-200">{routeError}</div>}
        </div>
        <div className="p-5 space-y-4 flex-1">
          {route ? <>
            <div className="p-3.5 rounded-lg bg-[#070A10] border border-cyan-400/25 space-y-2">
              <div className="flex items-center justify-between text-xs font-mono text-cyan-300"><span>ROUTE ACTIVE</span><span>{routeFloors.length} {routeFloors.length === 1 ? 'FLOOR' : 'FLOORS'}</span></div>
              <div className="flex items-center gap-2 text-sm font-semibold text-white"><span className="truncate">{route.nodes[0] ? labelNode(route.nodes[0], campus) : ''}</span><ArrowRight className="w-3.5 h-3.5 text-orange-400 shrink-0" /><span className="truncate">{rooms.find(r => r.id === route.toTargetId)?.no}</span></div>
              <div className="text-[11px] text-slate-400">{Math.round(route.metres)} m estimated · {route.accessible ? 'Step-free trace, unverified' : 'Shortest traced path'}</div>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap"><span className="text-[11px] text-slate-500 mr-1">Route floors:</span>{routeFloors.map((fl) => <button key={fl} type="button" onClick={() => { setFloor(fl); setViewMode('2d'); }} className={`px-2 py-1 rounded text-xs font-mono ${floor === fl ? 'bg-orange-500 text-slate-950' : 'bg-white/5 text-slate-200 hover:bg-white/10'}`}>{floorCode(fl)}</button>)}</div>
            <ol className="space-y-2.5">{route.steps.map((step, idx) => <li key={idx} className="flex items-start gap-3 p-3 rounded-lg bg-[#070A10]/80 border border-white/8"><div className="mt-0.5 p-1.5 rounded-md bg-white/5 shrink-0"><Footprints className="w-4 h-4 text-cyan-300" /></div><div className="min-w-0"><div className="text-[11px] font-mono text-slate-400">STEP {idx + 1} · LEVEL {floorCode(step.floor)}</div><div className="text-sm text-slate-200 mt-0.5">{step.text}</div></div></li>)}</ol>
            <p className="text-[11px] text-slate-500 leading-relaxed pt-2 border-t border-white/8">Route network is traced from architectural drawings; distances use an approximate drawing scale. Confirm doors, lifts and ramp on site before relying on step-free access.</p>
          </> : <div className="py-10 text-center text-sm text-slate-400"><RouteIcon className="w-8 h-8 mx-auto mb-3 text-slate-600" />Choose a start and destination, then generate a route on the original VPP ATLAS map.</div>}
        </div>
      </aside>
      <div className="relative flex-1 min-h-[440px] h-full">
        <div className="absolute top-3 right-3 z-20 flex items-center gap-1.5 p-1 rounded-lg bg-[#0B101B]/95 border border-white/12">
          <button type="button" onClick={() => setViewMode('3d')} className={`px-3 py-1.5 rounded-md text-xs font-semibold ${viewMode === '3d' ? 'bg-orange-500 text-slate-950' : 'text-slate-300 hover:text-white'}`}>3D Route View</button>
          <button type="button" onClick={() => setViewMode('2d')} className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-semibold ${viewMode === '2d' ? 'bg-cyan-400 text-slate-950' : 'text-slate-300 hover:text-white'}`}><MapIcon className="w-3.5 h-3.5" />2D Floor Plan</button>
        </div>
        {viewMode === '3d' ? (
          <VppAtlasMap key={`atlas-route-${requestKey}-${route ? 'active' : 'idle'}`} compact height="100%" route={route ? { roomCode: rooms.find(r => r.id === route.toTargetId)?.no, fromNodeId: route.fromNodeId, showRoute: true, computedRoute: route } : undefined} />
        ) : (
          <VppAtlasMap key={`atlas-floor-${requestKey}-${floor}`} compact height="100%" route={route ? { roomCode: rooms.find(r => r.id === route.toTargetId)?.no, fromNodeId: route.fromNodeId, showRoute: true, computedRoute: route, flat: true, floor } : { flat: true, floor }} />
        )}
      </div>
    </div>
  );
}
