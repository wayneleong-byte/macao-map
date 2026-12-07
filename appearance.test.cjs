'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
let appearance;
try { appearance = require('./appearance.js'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }

function fixture() {
  const context = vm.createContext({ window: {}, document: { readyState: 'loading', addEventListener() {} } });
  for (const file of ['palette.js', 'style.js', 'app.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), context);
  }
  const base = JSON.parse(JSON.stringify(context.window.MAP_PALETTE));
  const style = JSON.parse(JSON.stringify(context.window.MAP_BUILD_STYLE()));
  style.layers.push({ id: 'msc-volumes', type: 'fill-extrusion', source: 'msc-volumes', paint: {
    'fill-extrusion-color': ['match', ['get', 'part'], 'exhibition_cone', '#E6D9B8', 'multipurpose', '#C9A86B', '#D8D2C4'],
    'fill-extrusion-height': ['get', 'height'], 'fill-extrusion-base': ['get', 'base'], 'fill-extrusion-opacity': 0.96
  } });
  style.layers.push({ id: 'msc-podium', type: 'fill-extrusion', paint: { 'fill-extrusion-color': '#C9C3B6', 'fill-extrusion-height': ['get', 'height'] } });
  const writes = [];
  const map = {
    getStyle: () => style,
    getLayer: id => style.layers.find(layer => layer.id === id),
    setPaintProperty(id, key, value) { writes.push([id, key]); this.getLayer(id).paint[key] = value; },
    setLight(value) { this.light = value; }
  };
  return { base, style, map, writes };
}

function contrast(a, b) {
  function luminance(hex) {
    const c = hex.slice(1).match(/../g).map(v => parseInt(v, 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
  }
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test('all theme/light combinations remain distinct and labels contrast against their halo', () => {
  assert.ok(appearance, 'appearance module must exist');
  const { base } = fixture();
  const outputs = new Set();
  for (const theme of ['classic', 'antique', 'oil', 'blueprint', 'mono']) {
    for (const light of ['day', 'dusk', 'night']) {
      const p = appearance.composePalette(base, theme, light);
      outputs.add(JSON.stringify(p));
      assert.ok(contrast(p.label, p.land) >= 7, `${theme}/${light} readable halo`);
      assert.notEqual(p.waterFill, p.land);
    }
  }
  assert.equal(outputs.size, 15);
  assert.deepEqual(appearance.composePalette(base, 'classic', 'day'), base);
});

test('theme changes recolor actual map layers without replacing palette or changing non-color state', () => {
  assert.ok(appearance, 'appearance module must exist');
  const { base, style, map, writes } = fixture();
  const original = structuredClone(style);
  const palette = structuredClone(base);
  const parkReference = palette.park;
  const controller = appearance.createController(map, palette);
  controller.set('antique', 'night');
  assert.equal(palette.park, parkReference);
  assert.notEqual(palette.land, '#F2EEE5');
  assert.equal(map.getLayer('background').paint['background-color'], palette.land);
  assert.equal(map.getLayer('water_sea').paint['fill-color'], palette.waterFill);
  assert.equal(map.getLayer('building-3d').paint['fill-extrusion-color'], palette.airport.fill);
  assert.notEqual(map.getLayer('msc-podium').paint['fill-extrusion-color'], '#C9C3B6');
  assert.notDeepEqual(map.getLayer('msc-volumes').paint['fill-extrusion-color'], original.layers.at(-2).paint['fill-extrusion-color']);
  assert.ok(writes.every(([, key]) => key.endsWith('-color')));
  assert.deepEqual(map.getLayer('building-3d').paint['fill-extrusion-height'], ['coalesce', ['get', 'render_height'], 0]);
  assert.deepEqual(map.getLayer('msc-volumes').paint['fill-extrusion-height'], ['get', 'height']);
  assert.equal(map.getLayer('poi_r20').layout.visibility, 'none');
  assert.equal(map.light.anchor, 'map');
  assert.ok(map.light.intensity >= 0 && map.light.intensity <= 1);
  controller.set('classic', 'day');
  assert.deepEqual(palette, base);
  assert.deepEqual(style, original, 'classic/day restores exact original paints and other style state');
});

test('theme then lighting recomputes from original colors, not cumulative grading', () => {
  assert.ok(appearance, 'appearance module must exist');
  const { map, base } = fixture();
  const controller = appearance.createController(map, base);
  controller.set('oil', 'night');
  const first = structuredClone(map.getStyle());
  controller.set('mono', 'dusk');
  controller.set('oil', 'night');
  assert.deepEqual(map.getStyle(), first);
});

test('weather is static for reduced motion and stopped in hidden/home/studio views', () => {
  assert.ok(appearance, 'appearance module must exist');
  assert.equal(appearance.weatherMode({ weather: 'rain', view: 'map', reduced: false, hidden: false }), 'animate');
  assert.equal(appearance.weatherMode({ weather: 'snow', view: 'map', reduced: true, hidden: false }), 'static');
  for (const view of ['home', 'studio']) assert.equal(appearance.weatherMode({ weather: 'mist', view }), 'none');
  assert.equal(appearance.weatherMode({ weather: 'mist', view: 'map', hidden: true }), 'none');
  assert.equal(appearance.weatherMode({ weather: 'clear', view: 'map' }), 'none');
});
