const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

class Element extends EventTarget {
  constructor(doc) {
    super();
    this.doc = doc;
    this.children = [];
    this.attributes = new Map();
    this.style = {};
    this.value = '';
    this.hidden = false;
    const classes = new Set();
    this.classList = {
      contains: value => classes.has(value),
      add: value => classes.add(value),
      remove: value => classes.delete(value),
      toggle(value, force) {
        const on = force === undefined ? !classes.has(value) : force;
        if (on) classes.add(value); else classes.delete(value);
        return on;
      }
    };
  }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  removeAttribute(name) { this.attributes.delete(name); }
  hasAttribute(name) { return this.attributes.has(name); }
  appendChild(child) { this.children.push(child); }
  replaceChildren(...children) { this.children = children; }
  contains(node) { return node === this || this.children.some(child => child.contains(node)); }
  focus() { this.doc.activeElement = this; }
  emit(type, values = {}) {
    const event = new Event(type, { cancelable: true });
    for (const [key, value] of Object.entries(values)) Object.defineProperty(event, key, { value });
    this.dispatchEvent(event);
  }
}

function environment(script) {
  const document = new Element();
  const elements = new Map();
  document.getElementById = id => {
    if (!elements.has(id)) {
      const node = new Element(document);
      node.id = id;
      elements.set(id, node);
    }
    return elements.get(id);
  };
  document.querySelectorAll = () => [];
  document.createElement = () => new Element(document);
  document.body = new Element(document);
  const env = vm.createContext({
    document, console, URL, AbortController, CustomEvent, setTimeout, clearTimeout,
    matchMedia: query => ({ matches: query.includes('900px'), addEventListener() {} }),
    MutationObserver: class { observe() {} },
    MapStudio: { isOn: () => false }
  });
  env.window = env;
  vm.runInContext(fs.readFileSync(path.join(__dirname, script), 'utf8'), env, { filename: script });
  const map = { on() {}, getCenter: () => ({ lng: 113.5569, lat: 22.1861 }), getBearing: () => 0 };
  return { env, document, get: document.getElementById, map };
}
const flush = () => new Promise(resolve => setImmediate(resolve));

for (const dismissal of ['outside', 'home', 'studio']) {
  test(`a pending city search cannot reopen results after ${dismissal} dismissal`, async () => {
    const { env, document, get, map } = environment('search.js');
    let resolveFetch;
    env.fetch = () => new Promise(resolve => { resolveFetch = resolve; });
    env.AtelierSearch.bind(map);
    get('citySearch').value = 'London';
    get('citySearchForm').emit('submit');
    await flush();
    assert.equal(typeof resolveFetch, 'function');
    if (dismissal === 'outside') document.emit('click', { target: new Element(document) });
    else document.emit('atelier:view', { detail: { view: dismissal } });
    resolveFetch({ ok: true, json: async () => [{
      osm_type: 'relation', osm_id: 1, lat: '51.5074', lon: '-0.1278',
      category: 'place', type: 'city', addresstype: 'city', name: 'London',
      address: { country: 'United Kingdom' }
    }] });
    await flush();
    assert.equal(get('searchResults').hidden, true);
    assert.equal(get('searchResults').children.length, 0);
  });
}

test('selecting a city keeps its confirmation when the removed option click bubbles to the document', async () => {
  const { env, document, get, map } = environment('search.js');
  let flight;
  map.flyTo = options => { flight = options; };
  env.fetch = async () => ({ ok: true, json: async () => [{
    osm_type: 'relation', osm_id: 1, lat: '51.5074', lon: '-0.1278',
    category: 'place', type: 'city', addresstype: 'city', name: 'London',
    address: { country: 'United Kingdom' }
  }] });
  get('citySearchForm').appendChild(get('searchResults'));
  env.AtelierSearch.bind(map);
  get('citySearch').value = 'London';
  get('citySearchForm').emit('submit');
  await flush();
  const option = get('searchResults').children[0];
  const eventPath = [option, get('searchResults'), get('citySearchForm'), document];
  option.emit('click');
  document.emit('click', { target: option, composedPath: () => eventPath });
  assert.deepEqual(Array.from(flight.center), [-0.1278, 51.5074]);
  assert.equal(get('searchResults').hidden, true);
  assert.match(get('searchStatus').textContent, /^已前往 London/);
});

test('Escape restores focus to the mobile panel toggle when it hides a focused control', () => {
  const { env, document, get, map } = environment('atelier.js');
  const control = new Element(document);
  get('designPanel').appendChild(control);
  env.AtelierUI.bind(map);
  get('panelToggle').emit('click');
  control.focus();
  document.emit('keydown', { key: 'Escape' });
  assert.equal(document.body.classList.contains('panel-collapsed'), true);
  assert.equal(document.activeElement, get('panelToggle'));
});
