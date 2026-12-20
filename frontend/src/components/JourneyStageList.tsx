const journeyStages = [
  { id: 'campus-arrival', title: 'Arrive', description: 'Gateway identification and campus overview.', painPoint: 'Unclear entry point / missing welcome information' },
  { id: 'orientation', title: 'Orient', description: 'Choose a destination in digital or physical directory.', painPoint: 'Unfamiliar room naming and floor hierarchy' },
  { id: 'decision', title: 'Decide', description: 'Follow a directional sign at each junction.', painPoint: 'Inconsistent arrows, colours or sign placement' },
  { id: 'floor-transfer', title: 'Transfer', description: 'Identify lift, stairs and verified step-free route.', painPoint: 'Unclear vertical circulation / accessibility status' },
  { id: 'destination-arrival', title: 'Arrive', description: 'Confirm the room plaque and scan QR for digital route.', painPoint: 'Room labels and digital destinations may not match' },
] as const;

export function JourneyStageList() {
  return <div className="grid md:grid-cols-5 gap-2">{journeyStages.map((stage, i) =>
    <div className="p-3 rounded-xl bg-[#070A10] border border-white/10" key={stage.id}>
      <div className="text-xs text-orange-300">STEP 0{i + 1}</div>
      <div className="font-semibold mt-2">{stage.title}</div>
      <p className="text-xs text-slate-400 mt-2">{stage.description}</p>
      <p className="text-xs text-rose-300 mt-3">Pain point: {stage.painPoint}</p>
    </div>,
  )}</div>;
}
