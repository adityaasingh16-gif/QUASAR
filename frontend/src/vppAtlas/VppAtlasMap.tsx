import { useEffect, useRef } from 'react';
import { mountAtlas } from './app';
import { ApiCampusRepository, useCampusApi } from '../data/campusApi';
import type { RouteResult } from '../data/routeApi';
import { useCampusConditions } from '../data/campusConditions';

export type AtlasRouteOptions = { roomCode?: string; roomName?: string; fromCode?: string; fromName?: string; fromNodeId?: string; showRoute?: boolean; flat?: boolean; floor?: number; computedRoute?: RouteResult };
export function VppAtlasMap({ height = '100%', compact = false, route }: { height?: string; compact?: boolean; route?: AtlasRouteOptions }) {
  const ref = useRef<HTMLDivElement>(null);
  const conditions = useCampusConditions();
  const conditionsRef = useRef(conditions);
  conditionsRef.current = conditions;
  const routeRef = useRef(route);
  routeRef.current = route;
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    if (compact) root.classList.add('vpp-compact');
    let disposed = false;
    let dispose: (() => void) | undefined;
    mountAtlas(root, useCampusApi ? new ApiCampusRepository() : undefined, routeRef.current, () => conditionsRef.current).then((cleanup) => {
      if (disposed) cleanup();
      else dispose = cleanup;
    }).catch((error) => {
      console.error('VPP ATLAS mount failed', error);
      root.innerHTML = '<div style="padding:24px;color:#fca5a5">VPP ATLAS could not load. Check WebGL support.</div>';
    });
    return () => { disposed = true; dispose?.(); };
  }, [compact, route?.computedRoute]);
  useEffect(() => {
    ref.current?.dispatchEvent(new Event('campus-conditions'));
  }, [conditions]);
  return <div ref={ref} style={{ height, width: '100%', minHeight: 0 }} />;
}
