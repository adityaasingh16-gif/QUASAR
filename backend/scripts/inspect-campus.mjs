import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { buildImportPlan, inspectCampus, readCampus } from '../src/import/campus-data.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { source, assets } = await readCampus(root);
const inspection = inspectCampus(source);
if (inspection.errors.length) {
  console.error(JSON.stringify(inspection, null, 2));
  process.exitCode = 1;
} else {
  const plan = buildImportPlan(source, assets);
  console.log(JSON.stringify({ ...inspection, mappedEdges: plan.edges.length, assets,
    canonicalSelections: 'pending human review' }, null, 2));
}
