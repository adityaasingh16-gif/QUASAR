# Phase 0.4.2 Targeted Correction Report

**Project:** QUASAR5-Campus-Wayfinding-Project  
**Scope:** Correct the single map-domain outbox allowlist inconsistency from the Phase 0.4.1 review.  
**Status:** Documentation and SQL-contract correction only. No database or application implementation was run.

## Original inconsistency

The Phase 0.4.1 review found that `data_revisions` seeds a `map` revision row, but `append_outbox_batch(jsonb)` did not include `'map'` in its accepted-domain `NOT IN` allowlist. A valid map event was therefore rejected before the function checked that its revision matched the `map` row.

## SQL correction

In `docs/sql/phase_0_4_schema_contract.sql`, added `'map'` to the existing allowlist:

```sql
item->>'domain' NOT IN
  ('campus','directory','map','navigation','conditions','events','announcements','identity')
```

No other allowlist values or validation rules changed. The function still checks the required event fields, object payload, current matching domain revision, serialized counter allocation, overflow, and transactional outbox insertion. Unknown domain names remain outside the allowlist and are rejected before insertion. Event ID allocation, transaction ordering, ownership, grants, and privilege boundaries were not changed.

## Why `map` is valid

`map` is explicitly seeded in `data_revisions` alongside the other seven domains, and the existing API contract reports all eight domain revisions. The database design defines map geometry and assets as revisioned data. A map event must therefore carry the new `map` revision produced by the same approved map mutation transaction; it must not reference a revision from another domain.

The SQL contract currently demonstrates the approved outbox path with a room availability mutation, not a complete map mutation procedure. Accordingly, no incomplete/test-only map procedure was added. The test guidance requires Phase 1 to use the actual approved floor/map mutation procedure once implemented.

## Regression coverage added or specified

`docs/TESTING_PLAN.md` and the SQL contract validation guidance now require PostgreSQL 16 tests that:

1. Call the real approved map mutation as `quasar_q04_app` and confirm its event is accepted with `domain='map'`.
2. Confirm the event's revision equals the `map` revision advanced by that mutation and its entity/action/object payload match the map event contract.
3. Roll back the real map mutation and confirm the map row/version, map revision, audit row, outbox row, and counter all revert together.
4. Call the internal append function as the controlled mutation-role test harness with an otherwise valid `not_a_domain` event and confirm rejection with no counter/outbox change. The app role must remain unable to call that function directly.
5. Exercise approved mutation paths for all eight seeded domains and confirm each event references its own domain revision.

No direct application-role insert into protected outbox tables is introduced. The suite remains planned, not executed.

## Files changed in this correction pass

- `docs/sql/phase_0_4_schema_contract.sql`
- `docs/TESTING_PLAN.md`
- `docs/PHASE_0_4_2_CORRECTION_REPORT.md` (this report)

Other Phase 0.4/0.4.1 working-tree changes and review documents were preserved. Historical review reports were not edited. No frontend, campus data, floor images, package files, dependencies, or backend source were modified.

## Git and scope verification

- Git root: `D:/Gaurav/HACKATHON 2026-2027/quasar 5.0/QUASAR5-Campus-Wayfinding-Project`.
- Baseline commit verified: `dc8a6acb805b6d5084d1eafb39e54ffc9baf8c47` on `main`.
- The working tree already contained Phase 0.4 documentation changes and untracked Phase 0.4/0.4.1 reports before this pass. Those were preserved. No reset, revert, checkout, clean, or commit was performed.
- Final changed scope for this pass is the SQL contract, testing plan, and this report only.

## Static checks performed

- Read the full `append_outbox_batch` validation function and the complete `data_revisions` seed list.
- Compared the seeded domains and allowlist: both contain exactly `campus`, `directory`, `map`, `navigation`, `conditions`, `events`, `announcements`, and `identity`.
- Confirmed the unsupported-domain guard remains a `NOT IN` allowlist.
- Inspected the final SQL and testing-plan diffs.
- Ran `git diff --check`; it passed. Git emitted only its LF-to-CRLF working-copy notices for previously modified Markdown files.

## Runtime validation not performed

PostgreSQL 16, `psql`, and Docker are unavailable here. No SQL was parsed or applied by PostgreSQL, and no map mutation, rollback, role-level, outbox, concurrency, or unknown-domain test was executed. Do not treat the static checks as SQL execution evidence.

## Remaining PostgreSQL 16 validation requirements

Phase 1 remains **NOT READY** until the contract is applied to an isolated PostgreSQL 16 database, the map event/revision and rollback tests plus unknown-domain rejection pass under the specified roles, all existing domain mutation tests pass, role-level security/concurrency tests pass, and Prisma 7.10.1 introspection is completed successfully.

**READY FOR INDEPENDENT PHASE 0.4.2 VERIFICATION**
