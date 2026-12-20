import test from 'node:test';
import assert from 'node:assert/strict';
import { roomClosures, type ConditionFeed } from '../src/data/campusConditions';
import { campusInputToIso, campusLocalInput, campusTimeWindow, formatCampusTime } from '../src/data/campusTime';
import { visibleCampusEvents } from '../src/components/CampusUpdates';
import { conditionIdsChanged } from '../src/data/routeApi';

const now = Date.parse('2026-12-20T06:30:00Z');
const condition = { id: 'synthetic-closure', condition_type: 'closure', room_id: 'F4-417', title: 'Maintenance',
  reason: null, effective_start: '2026-12-20T06:00:00Z', effective_end: '2026-12-20T07:00:00Z' };
const feed: ConditionFeed = { status: 'ready', items: [condition] };

test('closures match only the target room and the effective time window', () => {
  assert.deepEqual(roomClosures(feed, 'F4-417', now), [condition]);
  assert.deepEqual(roomClosures(feed, 'other', now), []);
  assert.deepEqual(roomClosures(feed, 'F4-417', Date.parse(condition.effective_start) - 1), []);
  assert.deepEqual(roomClosures(feed, 'F4-417', Date.parse(condition.effective_end)), []);
  assert.deepEqual(roomClosures({ status: 'error', items: [] }, 'F4-417', now), []);
});

test('campus scheduling is independent of the browser timezone', () => {
  assert.equal(campusLocalInput(new Date('2026-12-20T06:30:00Z')), '2026-12-20T12:00');
  assert.equal(campusInputToIso('2026-12-20T12:00'), '2026-12-20T06:30:00.000Z');
  assert.throws(() => campusInputToIso('2026-02-30T12:00'));
  assert.throws(() => campusTimeWindow('2026-12-20T12:00', '2026-12-20T11:00'));
  assert.notEqual(formatCampusTime('2026-12-20T06:30:00Z'), 'Time unavailable');
});

test('visitor event cards exclude cancelled and ended events', () => {
  const event = { id: 'e', title: 'Example', description: null, status: 'scheduled',
    starts_at: '2026-12-20T07:00:00Z', ends_at: '2026-12-20T08:00:00Z' };
  assert.deepEqual(visibleCampusEvents([event, { ...event, status: 'cancelled' },
    { ...event, ends_at: '2026-12-20T06:30:00Z' }], now), [event]);
});

test('route condition comparison ignores ordering but detects changes', () => {
  assert.equal(conditionIdsChanged([{ id: 'a' }, { id: 'b' }], [{ id: 'b' }, { id: 'a' }]), false);
  assert.equal(conditionIdsChanged([{ id: 'a' }], []), true);
  assert.equal(conditionIdsChanged([], [{ id: 'a' }]), true);
});
