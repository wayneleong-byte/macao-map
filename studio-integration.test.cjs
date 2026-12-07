const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const Core = require('./studio-core.js');

function fixture() {
  const elements = new Map(), canvases = [], downloads = [], blobs = new Map(), frames = new Map();
  let frameId = 0, exits = 0;
  class Element extends EventTarget {
    constructor(tag = 'div') {
      super();
      this.tag = tag;
      this.dataset = {};
      this.style = {};
      this.attributes = new Map();
      this.children = [];
      this.isConnected = true;
      const classes = new Set();
      this.classList = { add: x => classes.add(x), remove: x => classes.delete(x), contains: x => classes.has(x), toggle(x, on) { if (on) classes.add(x); else classes.delete(x); } };
      if (tag === 'canvas') {
        canvases.push(this);
        this.width = 300; this.height = 150;
        this.text = [];
        this.context = {};
        for (const method of ['beginPath', 'arc', 'rect', 'clip', 'save', 'restore', 'setTransform', 'fillRect', 'clearRect', 'translate', 'scale', 'transform', 'fill', 'stroke', 'drawImage', 'moveTo', 'lineTo', 'closePath']) this.context[method] = () => {};
        this.context.fillText = value => this.text.push(value);
        this.context.createRadialGradient = () => ({ addColorStop() {} });
      }
    }
    setAttribute(key, value) { this.attributes.set(key, String(value)); }
    appendChild(child) { this.children.push(child); }
    focus() { document.activeElement = this; }
    remove() { this.isConnected = false; }
    click() {
      if (this.tag === 'a') downloads.push({ filename: this.download, image: blobs.get(this.href) });
      this.dispatchEvent(new Event('click'));
    }
    getContext() { return this.context; }
    getBoundingClientRect() { return { width: 1000, height: 650 }; }
    toBlob(callback) { callback({ width: this.width, height: this.height, text: this.text.slice() }); }
  }
  const document = new Element();
  document.body = new Element();
  document.activeElement = new Element('button');
  document.hidden = false;
  document.createElement = tag => new Element(tag);
  document.createTextNode = text => ({ textContent: text });
  document.getElementById = id => {
    if (!elements.has(id)) elements.set(id, new Element(id.endsWith('Canvas') ? 'canvas' : 'div'));
    return elements.get(id);
  };
  const shapes = ['rectangle', 'circle'].map(shape => { const el = new Element('button'); el.dataset.shape = shape; return el; });
  document.querySelectorAll = selector => selector === '[data-shape]' ? shapes : [];
  document.getElementById('studioLayer').value = 'all';
  document.getElementById('studioQuality').value = '3840';
  const env = vm.createContext({
    document, console, CustomEvent, TerrainStudioCore: Core,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {}, devicePixelRatio: 1,
    requestAnimationFrame: callback => { frames.set(++frameId, callback); return frameId; },
    cancelAnimationFrame: id => frames.delete(id),
    setTimeout: (callback, ms) => ms === 60000 ? 0 : setTimeout(callback, ms),
    URL: { createObjectURL(blob) { const url = 'blob:test-' + blobs.size; blobs.set(url, blob); return url; }, revokeObjectURL() {} },
    ATELIER_LOCATION: 'Test City', MAP_STUDIO_ON_EXIT: () => { exits++; }
  });
  env.window = env;
  for (const script of ['palette.js', 'studio.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, script), 'utf8'), env, { filename: script });
  const area = { type: 'Feature', properties: { class: 'residential' }, geometry: { type: 'Polygon', coordinates: [[[-0.8, -0.8], [0.8, -0.8], [0.8, 0.8], [-0.8, 0.8], [-0.8, -0.8]]] } };
  const map = {
    areTilesLoaded: () => true, getSource: () => ({}), off() {}, once() {},
    getBounds: () => ({ getWest: () => -1, getEast: () => 1, getNorth: () => 1, getSouth: () => -1 }),
    getZoom: () => 15,
    querySourceFeatures: (_, options) => ['landuse', 'water', 'building'].includes(options.sourceLayer) ? [area] : []
  };
  env.MapStudio.bindUi(map);
  async function download() {
    const before = downloads.length;
    document.getElementById('studioExport').click();
    for (let i = 0; i < 100 && downloads.length === before; i++) await new Promise(resolve => setTimeout(resolve, 2));
    assert.equal(downloads.length, before + 1, document.getElementById('studioStatus').textContent);
    return downloads.at(-1);
  }
  return { env, document, map, shapes, canvases, frames, download, exits: () => exits };
}

test('studio exports 4K and 2K compositions and 4096-pixel circular layers with attribution', async () => {
  const f = fixture();
  assert.equal(await f.env.MapStudio.enter(f.map), true);
  assert.equal(f.env.MapStudio.isOn(), true);
  const large = await f.download();
  assert.deepEqual([large.image.width, large.image.height], [3840, 2160]);
  assert.ok(large.filename.includes('Test City'));
  assert.ok(large.image.text.includes('OpenFreeMap © OpenMapTiles Data from OpenStreetMap'));
  f.document.getElementById('studioQuality').value = '2048';
  const small = await f.download();
  assert.deepEqual([small.image.width, small.image.height], [2048, 1152]);
  f.shapes[1].click();
  f.document.getElementById('studioLayer').value = 'water';
  const layer = await f.download();
  assert.deepEqual([layer.image.width, layer.image.height], [4096, 4096]);
  assert.ok(layer.filename.includes('水體'));
  assert.ok(layer.image.text.includes('OpenFreeMap © OpenMapTiles Data from OpenStreetMap'));
});

test('studio auto-rotation pauses in unfolded layout and exits only once', async () => {
  const f = fixture();
  await f.env.MapStudio.enter(f.map);
  assert.ok(f.frames.size > 0);
  f.env.MapStudio.setLayout('unfold');
  assert.equal(f.frames.size, 0);
  f.env.MapStudio.setLayout('stack');
  assert.ok(f.frames.size > 0);
  f.env.MapStudio.exit();
  f.env.MapStudio.exit();
  assert.equal(f.frames.size, 0);
  assert.equal(f.exits(), 1);
  assert.equal(f.document.getElementById('studio').inert, true);
});
