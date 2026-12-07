const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

class Element extends EventTarget {
  constructor() {
    super();
    this.children = [];
    this.style = { setProperty(name, value) { this[name] = value; } };
  }
  appendChild(child) { this.children.push(child); }
  replaceChildren(...children) { this.children = children; }
}

function startApp() {
  const elements = new Map();
  const document = new EventTarget();
  document.readyState = 'loading';
  document.getElementById = id => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  };
  document.createElement = () => new Element();
  document.querySelectorAll = () => [];
  const context = vm.createContext({
    document,
    console,
    maplibregl: { Map: class { on() {} } },
    AtelierUI: { bind() {} },
    AtelierSearch: { bind() {} }
  });
  context.window = context;
  for (const name of ['palette.js', 'style.js', 'app.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, name), 'utf8'), context, { filename: name });
  }
  document.dispatchEvent(new Event('DOMContentLoaded'));
  return { context, document, legend: elements.get('legend-body') };
}

test('changing the palette refreshes the visible legend without duplicate rows', () => {
  const { context, document, legend } = startApp();
  assert.equal(legend.children[0].children[0].style.background, '#F2EEE5');
  const rowCount = legend.children.length;
  context.MAP_PALETTE.land = '#152e4b';
  context.MAP_PALETTE.waterFill = '#203e61';
  document.dispatchEvent(new Event('atelier:appearance'));
  assert.equal(legend.children[0].children[0].style.background, '#152e4b');
  assert.equal(legend.children[1].children[0].style.background, '#203e61');
  assert.equal(legend.children.length, rowCount);
  document.dispatchEvent(new Event('atelier:appearance'));
  assert.equal(legend.children.length, rowCount);
});
