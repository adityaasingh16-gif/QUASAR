import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { CampusUpdatesContent } from '../src/components/CampusUpdates';
import { readFeedItems } from '../src/data/campusApi';

test('feed envelopes distinguish empty results from malformed responses', () => {
  assert.deepEqual(readFeedItems({ items: [] }), []);
  assert.throws(() => readFeedItems({} as { items: never[] }), /Unexpected campus feed/);
  assert.throws(() => readFeedItems(null as unknown as { items: never[] }), /Unexpected campus feed/);
});

test('updates distinguish loading, failure, empty and partially available feeds', () => {
  const render = (announcements: React.ComponentProps<typeof CampusUpdatesContent>['announcements'],
    events: React.ComponentProps<typeof CampusUpdatesContent>['events']) => renderToStaticMarkup(
      <CampusUpdatesContent announcements={announcements} events={events} onRetry={() => {}} />,
    );
  const empty = { status: 'ready', items: [] } as const;
  assert.equal(render({ status: 'ready', items: [] }, { status: 'ready', items: [] }), '');
  assert.match(render({ status: 'loading' }, { status: 'ready', items: [] }), /role="status"/);
  const notice = { id: 'n1', title: 'Campus notice', body: 'Details', severity: 'info' as const, floor_level: null, event_id: null };
  const partial = render({ status: 'ready', items: [notice] }, { status: 'error' });
  assert.match(partial, /Campus notice/);
  assert.match(partial, /role="alert"/);
  assert.match(partial, /Retry/);
  assert.equal(empty.status, 'ready');
});
