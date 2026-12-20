# Route Data Updates and Live Synchronization (Phase 0.3)

## Scope and source of truth

PostgreSQL domain tables and `outbox_events` are authoritative. Each backend instance owns an independent tailer and local cache; instances do not compete for a shared consumer cursor. `pg_notify('quasar_outbox', 'wake')` is only a low-latency wake-up hint. Periodic polling and durable replay recover from lost notifications, process restarts, or listener disconnects.

## Transactional event ID allocation

Every domain write that changes public map, directory, route, event, facility, announcement, or availability state writes its domain rows, audit rows, and `data_revisions` in one transaction. It calls restricted `append_outbox_batch(events_json)`. That `SECURITY DEFINER` function locks/updates the singleton `outbox_state` row with `UPDATE ... RETURNING`, assigns a contiguous ID range, inserts the associated outbox rows, and returns their IDs. The caller issues `pg_notify`, then commits. The singleton row lock remains held until commit or rollback; a second event-producing transaction cannot allocate until the first ends. Rollback also rolls back counter and outbox inserts. Runtime role has no direct outbox write privilege. No sequence or independent ID path is permitted.

This serializes only event-producing writes. Current operational changes are expected to be low-volume administrator and event/facility updates; route and search reads do not take this lock. Keep the locked section short and allocate IDs after validation/domain work. If measured contention later becomes material, evaluate a commit-ordered mechanism such as logical decoding with WAL LSNs before changing the contract; do not infer commit order from sequence values or transaction-ID horizons.

Use `READ COMMITTED` for the allocator transaction, or retry the complete transaction on serialization failures at stronger isolation levels. All event paths use approved database mutation procedures. The application role cannot execute the append function and has no direct DML on domain, revision, audit, counter, or outbox tables.

## Replay and retention contract

`outbox_state.last_event_id` is the committed high-water mark because its update commits atomically with every allocated event. A replay query reads the retained boundary, high-water mark, and ordered `outbox_events` in one SQL statement/snapshot; it returns rows with `id > cursor AND id <= last_event_id ORDER BY id`. Since IDs are allocated under a transaction-held singleton lock, a later committed ID cannot overtake an earlier uncommitted ID. A cursor older than `first_retained_id - 1` receives `reset_required` and the client reloads the relevant snapshot. Retention deletes rows and advances `first_retained_id` atomically. The outbox table, not notifications, is the durable source of truth.

## Per-instance tailer startup, restart, and SSE

Each instance establishes `LISTEN quasar_outbox` and commits that registration before taking its initial consistent snapshot. In that snapshot it loads the cache and `last_event_id`; it then drains every later event after that cursor. Notifications trigger an immediate drain; a one-second fallback poll covers notification loss and reconnect gaps. The tailer advances its cursor only after processing each ordered durable row. Each instance fans events out to its own SSE clients; no shared queue consumer can deprive other instances of events.

SSE supports `Last-Event-ID` and `?sinceEventId=`. Register the client with the local tailer's live fanout before starting replay; buffer concurrent live notifications for that client while replay runs, then merge replay and buffered events by ascending ID and suppress duplicates before switching to normal live delivery. This closes the replay-to-live gap. Emit a reset instruction if retention has passed the cursor. Client reconnects therefore recover missed messages; clients also ignore duplicate IDs. Use bounded per-client queues and disconnect slow clients with a documented reconnect response. LISTEN connections are dedicated PostgreSQL connections, health checked, re-established with backoff, and followed by an immediate durable drain.

## Cache dependency and invalidation

| Changed data | Revision/cache domains affected | Client query families |
|---|---|---|
| Rooms, aliases, visibility, floor geometry, approved floor asset | directory, map | directory, room detail, floor/map bundle |
| Permanent nodes/edges or core topology/status | navigation | route graph, map bundle, route results |
| Temporary condition or facility availability | conditions | route results, active conditions, affected room/core status |
| Event, venue, event graph, event-linked restriction | events and applicable navigation/conditions revisions | event detail, event directory, event route, route results |
| Announcement | announcements | active announcements |
| Brand/signage configuration | identity | identity config and signage views |

Do not invalidate unrelated query families. Route responses carry the navigation, conditions, and events revisions from the same database snapshot as the computed route. The client and 3D renderer treat that response as one route object; a route is stale when any required revision differs from the current revision. Recompute before presenting a route after a relevant update.

## Temporary conditions and event lifecycle

Effective-state queries apply time predicates directly: conditions are effective only when status is `scheduled` or `active`, `effective_start <= now()`, and `effective_end > now()`; events use `scheduled` or `active`, `starts_at <= now()`, and `ends_at > now()`. This means correctness does not wait for a worker transition. A worker may transition due rows (`scheduled` to `active`; `scheduled` or `active` to `expired`) using row locks with `SKIP LOCKED`, bounded batches, and idempotent predicates. Each actual transition increments the relevant revision and writes audit/outbox rows in the same transaction. Cancelled is terminal. Concurrent workers cannot double-apply a transition; optimistic versions protect concurrent administrator edits.

At event end, event-specific destinations and event graph routes immediately become inactive by query predicate even if the worker is delayed. Permanent rooms, nodes, edges, and campus records are not mutated by event expiry. Event-linked conditions cannot outlive their event in effective queries. Revisions/outbox notifications are emitted for worker transitions, while time predicates remain the safety mechanism at the exact expiry boundary.

## Status

This is a design contract only. No backend tailer, worker, route cache, SSE endpoint, or database migration is claimed implemented or runtime-tested in Phase 0.3.

## Phase 0.4 synchronization and lifecycle contract

The serialized counter append function is callable only by the NOLOGIN mutation owner. Application procedures perform domain write, optimistic check, audit, revision, outbox append and `pg_notify` in the same transaction; app table DML is revoked. Notification is a hint delivered on commit; per-instance tailers poll durable outbox rows and recover gaps after restart. For event mutations, the procedure obtains the event ID from the target row and applies the shared active-owner/assignment/super-admin predicate.

A one-second lifecycle worker processes scheduled starts and expirations in bounded, idempotent batches with row locks/`SKIP LOCKED`; each state transition updates revision/audit/outbox in one transaction. Route effectiveness is computed at query time from status and effective timestamps, so an expired/cancelled item cannot affect a route while awaiting the worker. Healthy/no-backlog notification target is <=2 seconds; outage/backlog has no hard upper bound and must be monitored. Clients revalidate at known boundaries as well as on SSE.
