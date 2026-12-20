import { useCampusStore } from '../store/useCampusStore';
import { VppAtlasMap } from '../vppAtlas/VppAtlasMap';

/** Floor explorer uses the same traced seven-floor architectural model as the main campus map. */
export function FloorExplorerPage() {
  const selectedFloor = useCampusStore((s) => s.selectedFloor);
  return (
    <section className="w-full h-[calc(100vh-64px)] min-h-[560px] bg-[#070A10]">
      <VppAtlasMap height="100%" route={{ flat: true, floor: selectedFloor ?? 0 }} />
    </section>
  );
}
