import test from 'node:test';
import assert from 'node:assert/strict';
import { persistResearchSubmission } from '../src/data/researchSubmission';

test('online research records are saved locally only after API success', async () => {
  const calls: string[] = [];
  await persistResearchSubmission(true, async () => { calls.push('api'); }, () => { calls.push('local'); });
  assert.deepEqual(calls, ['api', 'local']);
});

test('failed online submissions do not appear as saved', async () => {
  let recorded = false;
  await assert.rejects(persistResearchSubmission(true, async () => { throw new Error('unavailable'); }, () => { recorded = true; }));
  assert.equal(recorded, false);
});

test('offline research records stay in the browser', async () => {
  let recorded = false;
  await persistResearchSubmission(false, async () => { throw new Error('unexpected request'); }, () => { recorded = true; });
  assert.equal(recorded, true);
});
