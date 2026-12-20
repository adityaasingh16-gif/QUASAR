import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JourneyStageList } from '../src/components/JourneyStageList';

test('journey stages use stable distinct keys even when titles repeat', () => {
  const list = JourneyStageList() as ReactElement<{ children: ReactElement[] }>;
  const stages = list.props.children;
  assert.ok(stages.every(isValidElement));
  const keys = stages.map(stage => stage.key);
  assert.deepEqual(keys, ['campus-arrival', 'orientation', 'decision', 'floor-transfer', 'destination-arrival']);
  assert.equal(new Set(keys).size, keys.length);
  const markup = renderToStaticMarkup(<JourneyStageList />);
  assert.equal((markup.match(/>Arrive</g) ?? []).length, 2);
  assert.ok(markup.indexOf('Gateway identification') < markup.indexOf('Confirm the room plaque'));
});
