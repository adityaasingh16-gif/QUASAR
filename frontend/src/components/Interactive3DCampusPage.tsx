import { VppAtlasMap } from '../vppAtlas/VppAtlasMap';

/** QUASAR page shell hosting the original VPP ATLAS interactive 3D map. */
export function Interactive3DCampusPage() {
  return (
    <div className="relative w-full h-[calc(100vh-64px)] bg-[#070A10] overflow-hidden">
      <VppAtlasMap height="100%" />
    </div>
  );
}
