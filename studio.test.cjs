'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
let C = {};
try { C = require('./studio-core.js'); } catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
const near = (actual, expected, epsilon = 1e-8) => assert.ok(Math.abs(actual - expected) < epsilon, `${actual} ≠ ${expected}`);
const polygon = (rings, id = 7) => ({ type: 'Feature', id, properties: { class: 'residential' }, geometry: { type: 'Polygon', coordinates: rings } });
const outer = [[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]];
const hole = [[1, 1], [2, 1], [2, 2], [1, 2], [1, 1]];

test('圓形圖層輸出保持正方形；矩形保留比例', () => {
  assert.equal(typeof C.exportSize, 'function');
  assert.deepEqual(C.exportSize('layer', 'circle', 3840, 1.5), { width: 4096, height: 4096 });
  assert.deepEqual(C.exportSize('layer', 'rectangle', 2048, 1.5), { width: 4096, height: 2731 });
  assert.deepEqual(C.exportSize('composition', 'circle', 3840), { width: 3840, height: 2160 });
  assert.deepEqual(C.exportSize('composition', 'rectangle', 2048), { width: 2048, height: 1152 });
});

test('墨卡托投影夾限極區且有限', () => {
  assert.equal(typeof C.mercatorY, 'function');
  near(C.mercatorY(0), 0.5);
  near(C.mercatorY(90), C.mercatorY(85.0511287798066));
  near(C.mercatorY(-90), 1);
  for (const lat of [-Infinity, NaN, -1000, 1000, Infinity]) assert.ok(Number.isFinite(C.mercatorY(lat)));
});

test('跨換日線地物相鄰，不橫越整張圖', () => {
  assert.equal(typeof C.createProjection, 'function');
  const project = C.createProjection({ west: 170, east: -170, south: -10, north: 10 }, 1000, 1000, 0);
  const a = project(179, 0), b = project(-179, 0);
  near(project(180, 0)[0], 500);
  assert.ok(b[0] > a[0] && b[0] - a[0] < 110);
  near(project(-181, 0)[0], a[0]);
});

test('全球視窗的裁切邊界不因經度換日線重合而變成零寬', () => {
  const project = C.createProjection({ west: -180, east: 180, north: 85.0511287798066, south: -85.0511287798066 }, 1000, 1000, 10);
  assert.ok(project.extent, '投影須提供未環繞的裁切邊界');
  near(project.extent.left, 10); near(project.extent.right, 990);
  near(project.extent.top, 10); near(project.extent.bottom, 990);
});

test('投影不拉伸形狀，零面積視窗也保持有限', () => {
  assert.equal(typeof C.createProjection, 'function');
  const project = C.createProjection({ west: -1, east: 1, south: -1, north: 1 }, 4096, 4096, 0);
  const xDelta = project(1, 0)[0] - project(0, 0)[0];
  const yDelta = project(0, 0)[1] - project(0, 1)[1];
  assert.ok(Math.abs(xDelta / yDelta - 1) < 0.001);
  const zero = C.createProjection({ west: 0, east: 0, north: 0, south: 0 }, 1, 1, 10);
  assert.ok(zero(0, 0).every(Number.isFinite));
});

test('裁切投影填滿圖板但不拉伸或補造手機視窗之外的幾何', () => {
  const project = C.createProjection({ west: -1, east: 1, north: 5, south: -5 }, 520, 346, 10, 'cover');
  assert.ok(project.extent.left <= 10 + 1e-8 && project.extent.right >= 510 - 1e-8);
  assert.ok(project.extent.top < 10 && project.extent.bottom > 336);
  near(project(0, 0)[0], 260); near(project(0, 0)[1], 173);
  const xDelta = project(1, 0)[0] - project(0, 0)[0];
  const yDelta = project(0, 0)[1] - project(0, 1)[1];
  assert.ok(Math.abs(xDelta / yDelta - 1) < 0.001);
});

test('去除重複瓦片片段但保留同一 OSM 編號的相鄰片段及洞', () => {
  assert.equal(typeof C.cleanFeatures, 'function');
  const first = polygon([outer, hole]);
  const duplicate = polygon([outer.slice().reverse(), hole.slice().reverse()], 99);
  const fragment = polygon([[[4, 0], [8, 0], [8, 4], [4, 4], [4, 0]]]);
  const result = C.cleanFeatures([first, duplicate, fragment]);
  assert.equal(result.length, 2);
  assert.deepEqual(result[0].geometry.coordinates, [outer, hole]);
  assert.equal(result[1].id, 7);
  assert.equal(first.geometry.coordinates.length, 2);
});

test('多面片段與獨立面重複時只畫一次，保留不同洞', () => {
  assert.equal(typeof C.cleanFeatures, 'function');
  const multi = polygon([]);
  multi.geometry = { type: 'MultiPolygon', coordinates: [[outer, hole], [outer]] };
  const rotated = outer.slice(1, -1).concat([outer[0], outer[1]]);
  const result = C.cleanFeatures([multi, polygon([rotated, hole]), { geometry: null }]);
  assert.equal(result.length, 2);
  assert.ok(result.some(f => f.geometry.coordinates.length === 1));
});

test('相反方向重複道路只畫一次，同編號的不同路段均保留', () => {
  assert.equal(typeof C.cleanFeatures, 'function');
  const road = coordinates => ({ id: 5, properties: { class: 'primary' }, geometry: { type: 'LineString', coordinates } });
  const result = C.cleanFeatures([road([[0, 0], [1, 1]]), road([[1, 1], [0, 0]]), road([[1, 1], [2, 2]])]);
  assert.equal(result.length, 2);
});

test('洞覆蓋整個裁切時視為空層，穿越裁切的真實片段保留', () => {
  assert.equal(typeof C.pathsIntersectFrame, 'function');
  const box = { left: 0, right: 100, top: 0, bottom: 100 };
  const outer = [[-50, -50], [150, -50], [150, 150], [-50, 150], [-50, -50]];
  const hole = [[-10, -10], [110, -10], [110, 110], [-10, 110], [-10, -10]];
  assert.equal(C.pathsIntersectFrame([outer, hole], 'Polygon', box, 'rectangle', 100, 100), false);
  assert.equal(C.pathsIntersectFrame([outer], 'Polygon', box, 'circle', 100, 100), true);
  assert.equal(C.pathsIntersectFrame([[[0, 0], [8, 0], [8, 8], [0, 8], [0, 0]]], 'Polygon', box, 'circle', 100, 100), false);
  assert.equal(C.pathsIntersectFrame([[[-20, 50], [120, 50]]], 'LineString', box, 'circle', 100, 100), true);
  assert.equal(C.pathsIntersectFrame([[[101, 0], [101, 100]]], 'LineString', box, 'rectangle', 100, 100), false);
});

test('正交仿射符合 Z 旋轉、X 傾斜與抬升', () => {
  assert.equal(typeof C.planeMatrix, 'function');
  const matrix = C.planeMatrix(90, 60, 10, 0, 0);
  const p = C.transformPoint(matrix, 10, 0);
  near(p[0], 0);
  near(p[1], 5 - 10 * Math.sin(Math.PI / 3));
  for (let angle = -720; angle <= 720; angle += 15) {
    assert.ok(C.planeMatrix(angle, 75, 500, 100, 10).every(Number.isFinite));
  }
});

test('旋轉中的六層與標籤預留均可完整放入手機', () => {
  assert.equal(typeof C.sceneGeometry, 'function');
  for (const layout of ['stack', 'cascade', 'unfold']) {
    for (const shape of ['circle', 'rectangle']) {
      for (const orbitZ of [-160, -28, 90]) {
        const scene = C.sceneGeometry({ width: 520, height: shape === 'circle' ? 520 : 346.6666667, gap: 110, tilt: 60, angle: orbitZ, layout, columns: 2 });
        const fit = C.fitScene(scene.bounds, 320, 420, { left: 12, right: 92, top: 28, bottom: 32 }, 1);
        for (const plane of scene.planes) for (const point of plane.corners) {
          const x = point[0] * fit.scale + fit.x, y = point[1] * fit.scale + fit.y;
          assert.ok(x >= 12 - 1e-6 && x <= 228 + 1e-6, `${layout}: x=${x}`);
          assert.ok(y >= 28 - 1e-6 && y <= 388 + 1e-6, `${layout}: y=${y}`);
        }
      }
    }
  }
});

test('等待瓦片有上限、可取消，並移除閒置監聽器', async () => {
  assert.equal(typeof C.waitForTiles, 'function');
  const listeners = new Set();
  let ready = false;
  const map = { areTilesLoaded: () => ready, once: (event, listener) => listeners.add(listener), off: (event, listener) => listeners.delete(listener) };
  const timeout = C.waitForTiles(map, 5);
  assert.equal(await timeout.promise, 'timeout');
  assert.equal(listeners.size, 0);
  const cancelled = C.waitForTiles(map, 100);
  cancelled.cancel();
  assert.equal(await cancelled.promise, 'cancelled');
  assert.equal(listeners.size, 0);
  const pending = C.waitForTiles(map, 100);
  ready = true;
  [...listeners].forEach(listener => listener());
  assert.equal(await pending.promise, 'ready');
  assert.equal(listeners.size, 0);
});

test('空地圖未載入向量來源時不可誤報瓦片就緒', async () => {
  const map = { areTilesLoaded: () => true, getSource: () => undefined, once() {}, off() {} };
  assert.equal(await C.waitForTiles(map, 5).promise, 'timeout');
});

test('輸出放大只增加像素、不改變構圖；縮放值受到限制', () => {
  assert.equal(typeof C.fitScene, 'function');
  const bounds = { minX: -100, maxX: 100, minY: -50, maxY: 50 };
  const a = C.fitScene(bounds, 1000, 600, { left: 40, right: 120, top: 30, bottom: 30 }, 1);
  const b = C.fitScene(bounds, 4000, 2400, { left: 160, right: 480, top: 120, bottom: 120 }, 1);
  near(b.scale, a.scale * 4); near(b.x, a.x * 4); near(b.y, a.y * 4);
  near(C.fitScene(bounds, 1000, 600, {}, 99).scale, C.fitScene(bounds, 1000, 600, {}, 1.8).scale);
  near(C.fitScene(bounds, 1000, 600, {}, -9).scale, C.fitScene(bounds, 1000, 600, {}, 0.55).scale);
});
