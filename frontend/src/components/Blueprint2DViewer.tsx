import { useMemo, useRef, useState } from 'react';
import { ImagePlus, Maximize2, Minus, Plus, RotateCcw, X } from 'lucide-react';
import {
  CAMPUS_ROOMS,
  CATEGORY_META,
  FLOORS,
  FloorNumber,
  VERTICAL_CORES,
} from '../data/campusData';
import { useCampusStore } from '../store/useCampusStore';

interface Blueprint2DViewerProps {
  floorOverride?: FloorNumber;
  compact?: boolean;
  onLocateIn3D?: (roomId: string) => void;
}

export function Blueprint2DViewer({
  floorOverride,
  compact = false,
  onLocateIn3D,
}: Blueprint2DViewerProps) {
  const storeSelectedFloor = useCampusStore((s) => s.selectedFloor);
  const selectFloor = useCampusStore((s) => s.selectFloor);
  const selectedRoomId = useCampusStore((s) => s.selectedRoomId);
  const selectRoom = useCampusStore((s) => s.selectRoom);
  const activeRoute = useCampusStore((s) => s.activeRoute);
  const setDimensionMode = useCampusStore((s) => s.setDimensionMode);

  const activeFloor: FloorNumber = floorOverride ?? storeSelectedFloor ?? 0;
  const floorMeta = FLOORS[activeFloor];

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [overlayImg, setOverlayImg] = useState<string | null>(null);
  const draggingRef = useRef<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 0,
    y: 0,
  });

  const roomsOnFloor = useMemo(
    () => CAMPUS_ROOMS.filter((r) => r.floor === activeFloor),
    [activeFloor]
  );

  const footprintPointsAttr = useMemo(
    () => floorMeta.footprintPolygon.map((p) => `${p.x},${p.y}`).join(' '),
    [floorMeta]
  );

  const floorRoutePoints = useMemo(() => {
    if (!activeRoute) return [];
    return activeRoute.waypoints.filter((w) => w.floor === activeFloor);
  }, [activeRoute, activeFloor]);

  const routePathD = useMemo(() => {
    if (floorRoutePoints.length < 2) return '';
    return floorRoutePoints
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x2D} ${p.y2D}`)
      .join(' ');
  }, [floorRoutePoints]);

  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  return (
    <div className="relative flex flex-col w-full h-full bg-[#080C14] border border-white/10 rounded-xl overflow-hidden select-none">
      {/* Top Blueprint Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-[#0D1320] border-b border-white/10">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="font-mono text-xs font-semibold text-orange-400">
            LEVEL {floorMeta.shortCode}
          </span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="text-sm font-medium text-slate-100 truncate">
            {floorMeta.name} A-Wing &amp; B-Wing Plan
          </span>
          <span className="hidden xl:inline text-xs text-slate-400">
            · Approximate Proportional Layout
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {floorOverride === undefined && (
            <div className="hidden md:flex items-center gap-1 mr-1 bg-[#070A10] p-1 rounded-lg border border-white/10">
              {FLOORS.map((fl) => (
                <button
                  key={fl.floor}
                  type="button"
                  onClick={() => selectFloor(fl.floor)}
                  className={`px-2 py-1 text-xs font-mono rounded transition-colors whitespace-nowrap shrink-0 ${
                    activeFloor === fl.floor
                      ? 'bg-orange-500 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {fl.shortCode}
                </button>
              ))}
            </div>
          )}

          {/* Optional Reference Plan Overlay Upload */}
          {!overlayImg ? (
            <label
              title="Overlay scanned AICTE floor plan image for comparison"
              className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-white/5 hover:bg-white/10 text-[11px] text-slate-300 cursor-pointer transition-colors whitespace-nowrap"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>Ref Image</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => setOverlayImg(String(reader.result));
                  reader.readAsDataURL(file);
                }}
              />
            </label>
          ) : (
            <button
              type="button"
              onClick={() => setOverlayImg(null)}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md bg-rose-500/15 text-rose-300 text-[11px] whitespace-nowrap"
            >
              <X className="w-3 h-3" />
              Clear Ref
            </button>
          )}

          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.2).toFixed(2))))}
            className="p-1.5 rounded-md bg-white/5 hover:bg-white/10 text-slate-300 transition-colors"
            title="Zoom out"
            aria-label="Zoom out 2D plan"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono text-xs text-slate-300 w-11 text-center tabular-nums">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.4, Number((z + 0.2).toFixed(2))))}
            className="p-1.5 rounded-md bg-white/5 hover:bg-white/10 text-slate-300 transition-colors"
            title="Zoom in"
            aria-label="Zoom in 2D plan"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleResetView}
            className="p-1.5 rounded-md bg-white/5 hover:bg-white/10 text-slate-300 transition-colors"
            title="Reset zoom and pan"
            aria-label="Reset 2D plan view"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          {!compact && (
            <button
              type="button"
              onClick={() => setDimensionMode('3d')}
              className="ml-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/30 text-xs font-medium text-cyan-300 transition-colors whitespace-nowrap shrink-0"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              Switch to 3D
            </button>
          )}
        </div>
      </div>

      {/* Interactive SVG Canvas */}
      <div
        className="relative flex-1 overflow-hidden cursor-grab active:cursor-grabbing bg-arch-grid-fine"
        onPointerDown={(e) => {
          draggingRef.current = { active: true, x: e.clientX - pan.x, y: e.clientY - pan.y };
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current.active) return;
          setPan({
            x: e.clientX - draggingRef.current.x,
            y: e.clientY - draggingRef.current.y,
          });
        }}
        onPointerUp={() => {
          draggingRef.current.active = false;
        }}
        onPointerLeave={() => {
          draggingRef.current.active = false;
        }}
      >
        <svg
          viewBox="0 0 1000 700"
          className="w-full h-full"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: 'center center',
            transition: draggingRef.current.active ? 'none' : 'transform 160ms ease-out',
          }}
        >
          <defs>
            <pattern id="bpGrid2" width="40" height="40" patternUnits="userSpaceOnUse">
              <path
                d="M 40 0 L 0 0 0 40"
                fill="none"
                stroke="rgba(148, 163, 184, 0.07)"
                strokeWidth="1"
              />
            </pattern>
            <marker
              id="routeArrow2"
              viewBox="0 0 10 10"
              refX="6"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#22D3EE" />
            </marker>
          </defs>

          {overlayImg && (
            <image
              href={overlayImg}
              x="20"
              y="20"
              width="960"
              height="660"
              opacity="0.35"
              preserveAspectRatio="xMidYMid meet"
            />
          )}

          {/* Open Courtyard Quadrangle Callout */}
          <rect
            x="275"
            y="80"
            width="250"
            height="270"
            rx="12"
            fill="rgba(52, 211, 153, 0.04)"
            stroke="rgba(52, 211, 153, 0.18)"
            strokeDasharray="6 6"
          />
          <text
            x="400"
            y="215"
            textAnchor="middle"
            fill="rgba(148, 163, 184, 0.45)"
            fontSize="12"
            fontFamily="JetBrains Mono"
            letterSpacing="2"
          >
            OPEN COURTYARD
          </text>

          {/* Actual Irregular Asymmetrical A-Wing + B-Wing Polygon Footprint */}
          <polygon
            points={footprintPointsAttr}
            fill="#0C121E"
            fillOpacity={overlayImg ? 0.65 : 0.96}
            stroke="rgba(249, 115, 22, 0.55)"
            strokeWidth="2.5"
          />
          <polygon points={footprintPointsAttr} fill="url(#bpGrid2)" />

          {/* Wing Labels */}
          <text x="58" y="646" fill="#94A3B8" fontSize="11" fontFamily="JetBrains Mono">
            A-WING (MAIN ACADEMIC BLOCK)
          </text>
          <text x="645" y="42" fill="#94A3B8" fontSize="11" fontFamily="JetBrains Mono">
            B-WING (LABS &amp; STUDIOS)
          </text>

          {/* Corridor Spines */}
          {floorMeta.corridors.map((c) => (
            <g key={c.label}>
              <rect
                x={c.x}
                y={c.y}
                width={c.w}
                height={c.h}
                rx="4"
                fill="rgba(30, 41, 59, 0.55)"
                stroke="rgba(56, 189, 248, 0.25)"
                strokeDasharray="6 4"
                strokeWidth="1.2"
              />
            </g>
          ))}

          {/* Rooms */}
          {roomsOnFloor.map((room) => {
            const meta = CATEGORY_META[room.category];
            const isSelected = selectedRoomId === room.id;
            const isRouteEndpoint =
              activeRoute?.from.id === room.id || activeRoute?.to.id === room.id;
            const { x, y, w, h } = room.rect2D;
            const cx = x + w / 2;
            const cy = y + h / 2;

            return (
              <g
                key={room.id}
                className="cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  selectRoom(room.id);
                }}
              >
                <rect
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  rx="4"
                  fill={isSelected ? 'rgba(249, 115, 22, 0.25)' : meta.bgTint}
                  stroke={isSelected ? '#F97316' : isRouteEndpoint ? '#22D3EE' : meta.color}
                  strokeWidth={isSelected ? 3 : 1.5}
                />
                <text
                  x={cx}
                  y={cy - (h > 88 ? 4 : 0)}
                  textAnchor="middle"
                  fill="#F8FAFC"
                  fontSize={w < 86 ? 11 : 13}
                  fontWeight="700"
                  fontFamily="JetBrains Mono"
                >
                  {room.code}
                </text>
                {w >= 115 && h >= 85 && (
                  <text
                    x={cx}
                    y={cy + 14}
                    textAnchor="middle"
                    fill="#CBD5E1"
                    fontSize="10"
                    fontFamily="Plus Jakarta Sans"
                  >
                    {room.name.length > 20 ? `${room.name.slice(0, 18)}…` : room.name}
                  </text>
                )}
              </g>
            );
          })}

          {/* Vertical Circulation Cores */}
          {VERTICAL_CORES.map((core) => {
            const isLift = core.type === 'lift';
            return (
              <g key={core.id}>
                <rect
                  x={core.x2D - 20}
                  y={core.y2D - 20}
                  width="40"
                  height="40"
                  rx="5"
                  fill={isLift ? 'rgba(249, 115, 22, 0.22)' : 'rgba(56, 189, 248, 0.16)'}
                  stroke={isLift ? '#F97316' : '#38BDF8'}
                  strokeWidth="1.8"
                />
                <text
                  x={core.x2D}
                  y={core.y2D + 4}
                  textAnchor="middle"
                  fill={isLift ? '#FB923C' : '#7DD3FC'}
                  fontSize="9.5"
                  fontWeight="700"
                  fontFamily="JetBrains Mono"
                >
                  {isLift ? 'LIFT' : 'STAIR'}
                </text>
              </g>
            );
          })}

          {/* Active Route Overlay */}
          {routePathD && (
            <g>
              <path
                d={routePathD}
                fill="none"
                stroke="#22D3EE"
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray="10 6"
                markerEnd="url(#routeArrow2)"
              />
              {floorRoutePoints.map((wp, idx) => (
                <circle
                  key={`${wp.label}-${idx}`}
                  cx={wp.x2D}
                  cy={wp.y2D}
                  r={idx === 0 || idx === floorRoutePoints.length - 1 ? 7 : 4}
                  fill={idx === 0 ? '#F97316' : '#22D3EE'}
                  stroke="#070A10"
                  strokeWidth="2"
                />
              ))}
            </g>
          )}
        </svg>

        {/* Bottom Legend & Quick 3D Locate */}
        <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          <div className="pointer-events-auto flex items-center gap-3 px-3 py-1.5 rounded-lg bg-[#0B101B]/95 border border-white/10 text-[11px] text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-orange-500/80 inline-block" /> Lift Core
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-sky-400/80 inline-block" /> Staircase
            </span>
            <span className="hidden sm:inline text-slate-500">
              · Drag to pan · Click room to inspect
            </span>
          </div>

          {selectedRoomId && onLocateIn3D && (
            <button
              type="button"
              onClick={() => onLocateIn3D(selectedRoomId)}
              className="pointer-events-auto px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              Locate Selected Room in 3D
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
