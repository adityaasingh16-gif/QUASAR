import { Compass, Layers, MapPin, Navigation, QrCode, X } from 'lucide-react';
import { CATEGORY_META, FLOORS } from '../data/campusData';
import { getRoomById, useCampusStore } from '../store/useCampusStore';
import { CategoryPictogram } from './BrandAssets';

export function RoomDetailDrawer() {
  const selectedRoomId = useCampusStore((s) => s.selectedRoomId);
  const selectRoom = useCampusStore((s) => s.selectRoom);
  const setDimensionMode = useCampusStore((s) => s.setDimensionMode);
  const setActiveSection = useCampusStore((s) => s.setActiveSection);
  const generateRoute = useCampusStore((s) => s.generateRoute);
  const routeOriginId = useCampusStore((s) => s.routeOriginId);

  const room = getRoomById(selectedRoomId);
  if (!room) return null;

  const floorMeta = FLOORS[room.floor];
  const catMeta = CATEGORY_META[room.category];

  return (
    <aside
      aria-label="Selected room details"
      className="w-full sm:w-[340px] rounded-xl bg-[#0B101B]/95 border border-white/12 shadow-2xl overflow-hidden text-slate-100"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 border-b border-white/10">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
            <span style={{ color: catMeta.color }} className="font-semibold">
              ROOM {room.code}
            </span>
            <span aria-hidden="true">·</span>
            <span>{floorMeta.name}</span>
          </div>
          <h3 className="mt-1 text-lg font-semibold text-white leading-snug">
            {room.name}
          </h3>
        </div>
        <button
          type="button"
          onClick={() => selectRoom(null)}
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
          aria-label="Close room panel"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <div className="p-4 space-y-4">
        <div className="flex items-center gap-2.5 text-xs text-slate-300">
          <CategoryPictogram
            category={room.category}
            className="w-4 h-4 shrink-0"
            color={catMeta.color}
          />
          <span>{room.category}</span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span>{room.wing}</span>
        </div>

        <p className="text-sm text-slate-300 leading-relaxed">{room.description}</p>

        <div className="grid grid-cols-2 gap-3 pt-1 text-xs border-t border-white/10">
          <div>
            <div className="text-slate-500">Elevation</div>
            <div className="mt-0.5 font-mono text-slate-200 tabular-nums">
              +{floorMeta.elevationMeters.toFixed(1)}m (Level {floorMeta.shortCode})
            </div>
          </div>
          <div>
            <div className="text-slate-500">Access</div>
            <div className="mt-0.5 text-slate-200">
              {room.accessibleViaLift ? 'Lift & Staircase' : 'Staircase Core'}
            </div>
          </div>
        </div>

        <div className="text-[11px] text-slate-500">
          Schematic coordinate placement derived from AICTE 7-floor plan inventory.
        </div>

        {/* Actions */}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              generateRoute(routeOriginId === room.id ? 'room-entrance' : routeOriginId, room.id);
              setActiveSection('navigate');
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-orange-500 hover:bg-orange-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Navigation className="w-3.5 h-3.5" />
            Navigate Here
          </button>

          <button
            type="button"
            onClick={() => {
              selectRoom(room.id, { focus3D: true });
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/30 text-cyan-300 text-xs font-medium transition-colors whitespace-nowrap"
          >
            <Compass className="w-3.5 h-3.5" />
            Locate in 3D
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveSection('campus3d');
              setDimensionMode('2d');
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-xs font-medium transition-colors whitespace-nowrap"
          >
            <Layers className="w-3.5 h-3.5" />
            2D Floor Plan
          </button>

          <button
            type="button"
            onClick={() => setActiveSection('qr')}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-xs font-medium transition-colors whitespace-nowrap"
          >
            <QrCode className="w-3.5 h-3.5" />
            Room QR Tag
          </button>
        </div>

        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 pt-1">
          <MapPin className="w-3 h-3 text-slate-500 shrink-0" />
          <span>VPPCOE&VA · {floorMeta.name}</span>
        </div>
      </div>
    </aside>
  );
}
