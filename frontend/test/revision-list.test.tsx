import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { RevisionList } from '../src/components/RevisionList';
import { parseRevisionRows } from '../src/data/revisionRows';

const row = { domain: 'navigation', revision: '12', updated_at: '2026-12-20T00:00:00Z' };

test('revision envelope is unwrapped and empty results are preserved', () => {
  assert.deepEqual(parseRevisionRows({ items: [row] }), [row]);
  assert.deepEqual(parseRevisionRows({ items: [] }), []);
});

test('unexpected revision shapes fail explicitly', () => {
  for (const value of [null, [], {}, { items: null }, { items: [null] }, { items: [{ ...row, revision: 12 }] }]) {
    assert.throws(() => parseRevisionRows(value), /Unexpected revision/);
  }
});

test('revision list renders loading, error, empty and populated states', () => {
  const render = (rows: typeof row[] | null, error = '') => renderToStaticMarkup(
    <RevisionList rows={rows} error={error} loading={false} onRetry={() => {}} />,
  );
  assert.match(render(null), /Loading revisions/);
  assert.match(render(null, 'Request failed'), /role="alert"/);
  assert.match(render(null, 'Request failed'), /Retry/);
  assert.match(render([]), /No revisions available/);
  assert.match(render([row]), /navigation/);
  assert.match(render([row]), /rev 12/);
});
