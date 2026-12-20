import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  CampusCatalogContext, findCatalogRoom, floorName, highlightRoom, loadApiCatalog,
  offlineCatalog, resolveQrRoom, roomHash, searchCatalog, type Catalog,
} from '../src/data/campusCatalog';
import { resolveNavigationReference, resolveRoomReference } from '../src/data/legacyRoomLinks';
import { loadRoute, requestApiRoute } from '../src/data/routeApi';
import { ATLAS_CAMPUS } from '../src/vppAtlas/data';
import { QrAndMobilePage } from '../src/components/QrAndMobilePage';
import { IdentitySystemPage } from '../src/components/IdentitySystemPage';
import { SearchFinderModal } from '../src/components/SearchFinderModal';

function renderWithCatalog(child: ReactNode, catalog: Catalog | null, status: 'ready' | 'error' | 'loading' = 'ready') {
  return renderToStaticMarkup(createElement(CampusCatalogContext.Provider,
    { value: { catalog, status, retry: () => {} } }, child));
}

const apiCatalog: Catalog = {
  ...offlineCatalog,
  rooms: offlineCatalog.rooms.map(room => room.id === 'F4-411&412' ? { ...room, name: 'API Studio' } : room),
};

test('search and identity preserve canonical room IDs and floor names', () => {
  const result = searchCatalog(apiCatalog, 'API Studio');
  assert.equal(result[0]?.id, 'F4-411&412');
  assert.equal(findCatalogRoom(apiCatalog, result[0].id)?.name, 'API Studio');
  assert.equal(floorName(apiCatalog, result[0].floor), 'Fourth Floor');
  assert.equal(searchCatalog(apiCatalog, 'unmatched query').length, 0);
  assert.equal(roomHash(result[0].id, true), 'atlas-to=F4-411%26412');
  assert.equal(resolveNavigationReference(apiCatalog, 'room-113')?.id, 'F1-113');
  assert.equal(resolveNavigationReference(apiCatalog, 'F4-411&412')?.id, result[0].id);
});

test('QR links resolve IDs, encoded punctuation and supported legacy links', () => {
  const id = 'F4-411&412';
  assert.equal(resolveQrRoom(apiCatalog, 'https://example.test/#' + roomHash(id))?.id, id);
  assert.equal(resolveQrRoom(apiCatalog, 'vppcoeva://room/F4-411%26412')?.id, id);
  assert.equal(resolveQrRoom(apiCatalog, 'room-113')?.id, 'F1-113');
  assert.equal(resolveRoomReference(apiCatalog, 'room-first-aid')?.id, 'F0-018');
  assert.equal(resolveRoomReference(apiCatalog, 'room-519'), undefined);
  assert.equal(resolveQrRoom(apiCatalog, 'https://example.test/#room=missing'), undefined);
});

test('legacy highlights use verified IDs and leave unmatched groups unresolved', () => {
  assert.equal(highlightRoom(apiCatalog, 'room-216')?.id, 'F2-216');
  assert.equal(highlightRoom(apiCatalog, 'room-519'), undefined);
  assert.equal(highlightRoom(null, 'room-216'), undefined);
});

test('QR and identity components render supplied catalog data and explicit errors', () => {
  const qr = renderWithCatalog(createElement(QrAndMobilePage), apiCatalog);
  assert.match(qr, /API Studio/);
  const identity = renderWithCatalog(createElement(IdentitySystemPage), apiCatalog);
  assert.match(identity, /Navigation nodes/);
  assert.match(renderWithCatalog(createElement(QrAndMobilePage), null, 'error'), /could not be loaded/);
  assert.match(renderWithCatalog(createElement(IdentitySystemPage), null, 'error'), /could not be loaded/);
  const searchData = { ...apiCatalog, rooms: [findCatalogRoom(apiCatalog, 'F4-411&412')!] };
  assert.match(renderWithCatalog(<SearchFinderModal open />, searchData), /API Studio/);
  assert.match(renderWithCatalog(<SearchFinderModal open />, null, 'error'), /could not be loaded/);
});

test('API catalog uses returned data and rejects failures without offline substitution', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const calls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const path = String(input); calls.push(path);
    const data = path.endsWith('/floors') ? apiCatalog.floors
      : path.endsWith('/rooms/facets') ? { categories: [] }
      : path.includes('/rooms?') ? { items: apiCatalog.rooms.slice(0, 2), total: 2 }
      : path.endsWith('/navigation/graph') ? { nodes: [{}, {}], edges: [{ accessible: true }] }
      : path.endsWith('/map/bundle') ? { cores: apiCatalog.cores } : null;
    return new Response(JSON.stringify(data), { status: data ? 200 : 404 });
  }) as typeof fetch;
  const loaded = await loadApiCatalog(new AbortController().signal);
  assert.equal(loaded.rooms.length, 2);
  assert.deepEqual(loaded.graph, { nodes: 2, edges: 1, accessible: 1 });
  assert.ok(calls.some(path => path.includes('/api/v1/rooms?')));
  globalThis.fetch = (async () => new Response('{}', { status: 503 })) as typeof fetch;
  await assert.rejects(loadApiCatalog(new AbortController().signal), /could not be loaded/);
});

test('offline route and geometry remain available', async () => {
  const route = await loadRoute(ATLAS_CAMPUS, 'F0-012@0', 'F0-001', false, n => n.id, new AbortController().signal);
  assert.equal(Number(route.metres.toFixed(2)), 87.01);
  assert.equal(route.nodes.length, 44);
  assert.equal(route.steps.length, 10);
  assert.equal(offlineCatalog.rooms.length, 160);
});

test('API route requests use canonical IDs and surface errors without local calculation', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const result = { fromNodeId: 'ent@0', toTargetId: 'F1-113', accessible: false, nodes: [], steps: [], metres: 12 };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(input, '/api/v1/routes/compute');
    assert.equal(init?.method, 'POST');
    assert.deepEqual(JSON.parse(String(init?.body)), {
      fromNodeId: 'ent@0', toTargetId: 'F1-113', accessible: false,
    });
    return new Response(JSON.stringify(result), { status: 200 });
  }) as typeof fetch;
  assert.deepEqual(await requestApiRoute('ent@0', 'F1-113', false, new AbortController().signal), result);
  globalThis.fetch = (async () => new Response(JSON.stringify({ error: { message: 'No connected path' } }),
    { status: 422 })) as typeof fetch;
  await assert.rejects(requestApiRoute('ent@0', 'F1-113', false, new AbortController().signal), /No connected path/);
});
