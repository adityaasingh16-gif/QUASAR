# Phase 1 offline importer review

## Findings

The current source contains 7 floors, 160 rooms, 468 nodes, 492 edges and 2 unlocated spaces. Room statuses remain 103 cross-checked, 47 drawing-only and 10 conflict. Source records retain their notes, schedule fields, page references, geometry and null values.

The source edges have no explicit IDs. Testing the derived `kind:sorted-a<->sorted-b` key found 492 distinct keys for 492 edges. Reversing endpoints produces the same key. The original endpoint order and the source ordinal are retained in the preview. The mapper now rejects delimiter ambiguity and duplicate keys. Parallel edges with the same kind and endpoints would require a new identity rule before import.

There are 170 nonempty `via` arrays, 292 empty arrays and 30 edges without a `via` field. The preview retains the original arrays and distinguishes absence from an empty array. The planned SQL stores point order separately. All seven embedded images and seven overlay images remain separate variants. No canonical image was selected.

The review found and corrected a malformed geometry reporting issue and added a check for ambiguous edge key components. The source checks also verify room floors, vertical core references and horizontal and vertical edge relationships. These checks do not establish physical route accuracy.

## Validation

`node --test backend/test/campus-data.test.mjs` exercises the offline preview. `node backend/scripts/inspect-campus.mjs` prints the source inventory and image metadata. Neither command connects to PostgreSQL. Database persistence, repeat imports and rollback have not been tested.
