'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
let search;
try { search = require('./search.js'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
const city = (overrides = {}) => Object.assign({
  place_id: 1, osm_type: 'relation', osm_id: 100, lat: '51.5074', lon: '-0.1278',
  category: 'boundary', type: 'administrative', addresstype: 'city', name: 'London',
  display_name: 'London, England, United Kingdom',
  namedetails: { 'name:en': 'London' }, address: { city: 'London', state: 'England', country: 'United Kingdom' },
  boundingbox: ['51.28', '51.70', '-0.51', '0.34']
}, overrides);
const response = rows => ({ ok: true, status: 200, json: async () => rows });
const flush = () => new Promise(resolve => setImmediate(resolve));

test('normalizes a settlement with English name and unique region/country disambiguation', () => {
  assert.ok(search, 'search module must exist');
  const result = search.normalizeResults([city({ name: '倫敦' })]);
  assert.equal(result.length, 1);
  assert.equal(result[0].name, 'London');
  assert.equal(result[0].label, 'London — England, United Kingdom');
  assert.deepEqual(result[0].center, [-0.1278, 51.5074]);
  assert.deepEqual(result[0].bounds, [[-0.51, 51.28], [0.34, 51.7]]);
  assert.equal(search.normalizeResults([city({ address: { city: 'London', state: 'London', country: 'United Kingdom' } })])[0].label, 'London — United Kingdom');
});

test('rejects shops, countries, bad coordinates and malformed bounds', () => {
  assert.ok(search, 'search module must exist');
  for (const overrides of [
    { category: 'shop', type: 'bakery', addresstype: 'shop' },
    { category: 'amenity', type: 'city', addresstype: 'city' },
    { addresstype: 'country' }, { lat: 'Infinity' }, { lon: '181' }, { lat: '-91' },
    { lat: '' }, { lat: null }, { lon: [] },
    { boundingbox: ['52', '51', '-1', '1'] }, { boundingbox: ['0', '91', '-1', '1'] },
    { boundingbox: ['51', '52', 'bad', '1'] }, { boundingbox: ['51', '52'] }
  ]) assert.deepEqual(search.normalizeResults([city(overrides)]), [], JSON.stringify(overrides));
  assert.deepEqual(search.normalizeResults({ error: 'bad data' }), []);
  assert.equal(search.normalizeResults([city({ category: 'place', type: 'town', addresstype: 'town' })]).length, 1);
});

test('deduplicates settlement identities and retains malicious names only as plain data', () => {
  assert.ok(search, 'search module must exist');
  const payload = '<img src=x onerror=alert(1)>';
  const rows = search.normalizeResults([city(), city(), city({ place_id: 2, osm_id: 200, lon: '-81.25', lat: '42.98', boundingbox: undefined, address: { city: 'London', state: 'Ontario', country: 'Canada' } })]);
  assert.equal(rows.length, 2);
  assert.equal(rows[1].label, 'London — Ontario, Canada');
  assert.equal(search.normalizeResults([city({ namedetails: { 'name:en': payload } })])[0].name, payload);
});

test('result rendering creates styled option buttons and treats hostile labels as text', () => {
  assert.equal(typeof search.createResultOption, 'function');
  const label = '<img src=x onerror=alert(1)> — Test Region';
  const doc = { createElement(tag) {
    return { tagName: tag.toUpperCase(), attributes: {}, setAttribute(key, value) { this.attributes[key] = value; },
      set innerHTML(value) { assert.fail('Untrusted result text must never reach the HTML parser'); } };
  } };
  const option = search.createResultOption(doc, { label }, 2);
  assert.equal(option.tagName, 'BUTTON');
  assert.equal(option.type, 'button');
  assert.equal(option.tabIndex, -1);
  assert.equal(option.attributes.role, 'option');
  assert.equal(option.textContent, label);
});

test('uses city-only structured requests, caches normalized queries, never selects on fetch', async () => {
  assert.ok(search, 'search module must exist');
  const calls = [];
  const client = search.createClient({ endpoint: 'https://example.test/search?q=old', fetch: async (url, options) => {
    calls.push([new URL(url), options]);
    return response([city()]);
  } });
  const rows = await client.search('  London  ');
  assert.equal(rows.length, 1);
  assert.deepEqual(await client.search('london'), rows);
  assert.equal(calls.length, 1);
  const [url, options] = calls[0];
  assert.equal(url.searchParams.get('city'), 'London');
  assert.equal(url.searchParams.has('q'), false);
  for (const [key, value] of Object.entries({ format: 'jsonv2', limit: '6', addressdetails: '1', namedetails: '1', 'accept-language': 'en' })) assert.equal(url.searchParams.get(key), value);
  assert.ok(options.signal instanceof AbortSignal);
});

test('deduplicates an in-flight identical query', async () => {
  assert.ok(search, 'search module must exist');
  let resolve, requests = 0;
  const client = search.createClient({ fetch: () => { requests++; return new Promise(r => { resolve = r; }); } });
  const first = client.search('London');
  await flush();
  const second = client.search('LONDON');
  resolve(response([city()]));
  assert.deepEqual(await first, await second);
  assert.equal(requests, 1);
});

test('request starts are spaced at least one second apart', async () => {
  assert.ok(search, 'search module must exist');
  const starts = [], phases = [];
  const client = search.createClient({ onState: state => phases.push(state.phase), fetch: async () => { starts.push(Date.now()); return response([city()]); } });
  await client.search('London');
  await client.search('Tokyo');
  assert.equal(starts.length, 2);
  assert.ok(starts[1] - starts[0] >= 1000);
  assert.ok(phases.includes('waiting'));
});

test('input cancellation aborts old fetch and late responses cannot replace current results', async () => {
  assert.ok(search, 'search module must exist');
  let resolve, signal;
  const client = search.createClient({ fetch: (url, options) => { signal = options.signal; return new Promise(r => { resolve = r; }); } });
  const pending = client.search('London');
  await flush();
  client.cancel();
  assert.equal(signal.aborted, true);
  resolve(response([city()]));
  assert.equal(await pending, null);
});

test('new query supersedes even an uncooperative old response, and cancelled gates do not fetch', async () => {
  assert.ok(search, 'search module must exist');
  const pendingFetches = [];
  const client = search.createClient({ fetch: () => new Promise(resolve => pendingFetches.push(resolve)) });
  const first = client.search('London');
  await flush();
  const second = client.search('Tokyo');
  client.cancel();
  assert.equal(await second, null);
  pendingFetches[0](response([city()]));
  assert.equal(await first, null);
  assert.equal(pendingFetches.length, 1);
});

test('network errors can be retried and do not poison the cache', async () => {
  assert.ok(search, 'search module must exist');
  let calls = 0;
  const client = search.createClient({ fetch: async () => { calls++; if (calls === 1) throw new TypeError('offline'); return response([city()]); } });
  await assert.rejects(client.search('London'), /offline/);
  assert.equal((await client.search('London')).length, 1);
  assert.equal(calls, 2);
});

test('selection preserves the shared location string contract and leaves it unchanged if flight fails', () => {
  assert.equal(typeof search.selectPlace, 'function', 'selection action must be exported for behavior testing');
  const row = search.normalizeResults([city()])[0];
  const env = { ATELIER_LOCATION: '澳門科學館' };
  let flight;
  const detail = search.selectPlace({ flyTo(options) { flight = options; } }, row, true, env);
  assert.equal(env.ATELIER_LOCATION, 'London');
  assert.equal(detail.name, 'London');
  assert.deepEqual(detail.center, [-0.1278, 51.5074]);
  assert.equal(flight.duration, 0);
  assert.throws(() => search.selectPlace({ flyTo() { throw new Error('not ready'); } }, { ...row, name: 'Tokyo' }, false, env), /not ready/);
  assert.equal(env.ATELIER_LOCATION, 'London');
});

test('selection uses city center rather than broad municipal bounds and honors reduced motion', () => {
  assert.ok(search, 'search module must exist');
  const row = search.normalizeResults([city()])[0];
  const options = search.flightOptions(row, false);
  assert.deepEqual(options.center, [-0.1278, 51.5074]);
  assert.equal(options.zoom, 12.8);
  assert.ok(options.duration >= 800 && options.duration <= 1400);
  assert.equal(search.flightOptions(row, true).duration, 0);
});
