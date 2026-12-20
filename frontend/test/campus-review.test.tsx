import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { CampusCatalogContext, offlineCatalog } from '../src/data/campusCatalog';
import { filterReviewRooms, offlineReviewDetails, reviewSummary } from '../src/data/campusReview';
import { CampusReviewPage } from '../src/components/CampusReviewPage';

test('review totals preserve source verification categories', () => {
  assert.deepEqual(reviewSummary(offlineCatalog), {
    'cross-checked': 103, 'drawing-only': 47, conflict: 10, surveyed: 0,
  });
});

test('review filtering respects status, floor and source notes', () => {
  const conflicts = filterReviewRooms(offlineCatalog, 'conflict', 'all', '');
  assert.equal(conflicts.length, 10);
  const floor = conflicts[0].floor;
  assert.ok(filterReviewRooms(offlineCatalog, 'conflict', floor, '')
    .every(room => room.floor === floor && room.status === 'conflict'));
  assert.equal(filterReviewRooms(offlineCatalog, 'all', 'all', conflicts[0].id).length, 1);
  assert.equal(filterReviewRooms(offlineCatalog, 'all', 'all', 'no such room').length, 0);
});

test('unlocated records stay separate from mapped rooms', () => {
  assert.deepEqual(offlineReviewDetails.unlocated.map(r => r.room_no), ['020', '024']);
  assert.ok(offlineReviewDetails.unlocated.every(r => r.id === null));
});

test('review page renders read-only data and unavailable state', () => {
  const render = (catalog: typeof offlineCatalog | null, status: 'ready' | 'error') =>
    renderToStaticMarkup(<CampusCatalogContext.Provider value={{ catalog, status, retry: () => {} }}>
      <CampusReviewPage />
    </CampusCatalogContext.Provider>);
  const page = render(offlineCatalog, 'ready');
  assert.match(page, /Campus data review/);
  assert.match(page, /Unlocated spaces/);
  assert.match(page, /Source page/);
  assert.match(render(null, 'error'), /Campus records could not be loaded/);
});
