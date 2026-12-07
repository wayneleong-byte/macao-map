(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TerrainStudioCore = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  var RAD = Math.PI / 180;
  function finite(value, fallback) { return Number.isFinite(Number(value)) ? Number(value) : fallback; }
  function clamp(value, min, max) { return Math.max(min, Math.min(max, finite(value, min))); }
  function mercatorY(latitude) {
    var lat = clamp(latitude, -85.0511287798066, 85.0511287798066);
    var sin = Math.sin(lat * RAD);
    return clamp(0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI), 0, 1);
  }
  function unwrap(longitude, center) {
    var lon = finite(longitude, center);
    return lon + 360 * Math.round((center - lon) / 360);
  }
  function normalizedBounds(bounds) {
    var west = finite(bounds.west, -180), east = finite(bounds.east, 180);
    if (east < west) east += Math.ceil((west - east) / 360) * 360;
    east = Math.min(west + 360, east);
    var y0 = mercatorY(Math.max(bounds.north, bounds.south));
    var y1 = mercatorY(Math.min(bounds.north, bounds.south));
    return { west: west, east: east, center: (west + east) / 2, x0: (west + 180) / 360, x1: (east + 180) / 360, y0: y0, y1: y1 };
  }
  function createProjection(bounds, width, height, padding, fit) {
    var b = normalizedBounds(bounds);
    var w = Math.max(1, finite(width, 1)), h = Math.max(1, finite(height, 1));
    var pad = clamp(padding || 0, 0, Math.max(0, Math.min(w, h) / 2 - 0.5));
    var scale = (fit === 'cover' ? Math.max : Math.min)((w - pad * 2) / Math.max(1e-10, b.x1 - b.x0), (h - pad * 2) / Math.max(1e-10, b.y1 - b.y0));
    var cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    var project = function (longitude, latitude) {
      return [w / 2 + ((unwrap(longitude, b.center) + 180) / 360 - cx) * scale, h / 2 + (mercatorY(latitude) - cy) * scale];
    };
    project.extent = { left: w / 2 + (b.x0 - cx) * scale, right: w / 2 + (b.x1 - cx) * scale, top: h / 2 + (b.y0 - cy) * scale, bottom: h / 2 + (b.y1 - cy) * scale };
    return project;
  }
  function exportSize(kind, shape, quality, ratio) {
    if (kind === 'composition') {
      var width = Number(quality) === 2048 ? 2048 : 3840;
      return { width: width, height: Math.round(width * 9 / 16) };
    }
    return { width: 4096, height: shape === 'circle' ? 4096 : Math.round(4096 / clamp(ratio || 1.5, 1, 2.5)) };
  }
  function pointKey(p) { return JSON.stringify([unwrap(p[0], 0), p[1]]); }
  function sequenceKey(points, closed) {
    var keys = points.map(pointKey);
    if (closed && keys[0] === keys[keys.length - 1]) keys.pop();
    if (!closed) {
      var forward = keys.join(';'), backward = keys.slice().reverse().join(';');
      return forward < backward ? forward : backward;
    }
    var smallest = keys.reduce(function (a, b) { return a < b ? a : b; });
    var candidates = [];
    keys.forEach(function (key, index) {
      if (key !== smallest) return;
      candidates.push(keys.slice(index).concat(keys.slice(0, index)).join(';'));
      var reversed = keys.slice().reverse(), reverseIndex = keys.length - 1 - index;
      candidates.push(reversed.slice(reverseIndex).concat(reversed.slice(0, reverseIndex)).join(';'));
    });
    return candidates.sort()[0];
  }
  function validPoint(p) { return Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]); }
  function cleanFeatures(features) {
    var seen = new Set(), result = [];
    function add(feature, geometry) {
      var coords = geometry.coordinates, key;
      if (geometry.type === 'Polygon') {
        if (!coords.length || !coords.every(function (ring) { return ring.length >= 4 && ring.every(validPoint); })) return;
        key = sequenceKey(coords[0], true) + '|' + coords.slice(1).map(function (ring) { return sequenceKey(ring, true); }).sort().join('|');
      } else if (geometry.type === 'LineString') {
        if (coords.length < 2 || !coords.every(validPoint)) return;
        key = sequenceKey(coords, false);
      } else if (geometry.type === 'Point') {
        if (!validPoint(coords)) return;
        key = pointKey(coords);
      } else return;
      var props = feature.properties || {};
      key = [geometry.type, props.class || '', props.subclass || '', props.brunnel || '', key].join(':');
      if (seen.has(key)) return;
      seen.add(key);
      result.push({ type: 'Feature', id: feature.id, properties: Object.assign({}, props), geometry: geometry });
    }
    (features || []).forEach(function (feature) {
      if (!feature || !feature.geometry) return;
      var g = feature.geometry;
      var single = { MultiPolygon: 'Polygon', MultiLineString: 'LineString', MultiPoint: 'Point' }[g.type];
      if (!Array.isArray(g.coordinates)) return;
      if (single) g.coordinates.forEach(function (part) { add(feature, { type: single, coordinates: part }); });
      else add(feature, g);
    });
    return result;
  }
  function pathsIntersectFrame(paths, type, box, shape, width, height) {
    var cx = width / 2, cy = height / 2, radius = Math.min(width, height) / 2 - 1;
    function segment(a, b) {
      var dx = b[0] - a[0], dy = b[1] - a[1], low = 0, high = 1;
      var p = [-dx, dx, -dy, dy], q = [a[0] - box.left, box.right - a[0], a[1] - box.top, box.bottom - a[1]];
      for (var i = 0; i < 4; i++) {
        if (!p[i]) { if (q[i] < 0) return false; }
        else {
          var t = q[i] / p[i];
          if (p[i] < 0) low = Math.max(low, t); else high = Math.min(high, t);
          if (low > high) return false;
        }
      }
      if (shape !== 'circle') return true;
      var closest = dx || dy ? clamp(((cx - a[0]) * dx + (cy - a[1]) * dy) / (dx * dx + dy * dy), low, high) : 0;
      return Math.hypot(a[0] + closest * dx - cx, a[1] + closest * dy - cy) <= radius;
    }
    for (var r = 0; r < paths.length; r++) {
      var path = paths[r];
      if (type === 'Point' && segment(path[0], path[0])) return true;
      for (var j = 1; j < path.length; j++) if (segment(path[j - 1], path[j])) return true;
      if (type === 'Polygon' && segment(path[path.length - 1], path[0])) return true;
    }
    if (type !== 'Polygon') return false;
    var inside = false, x = (box.left + box.right) / 2, y = (box.top + box.bottom) / 2;
    paths.forEach(function (ring) {
      for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        var a = ring[i], b = ring[j];
        if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
      }
    });
    return inside;
  }
  function transformPoint(m, x, y) { return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
  function planeMatrix(angle, tilt, lift, x, y) {
    var z = finite(angle, 0) * RAD, t = clamp(tilt, 0, 80) * RAD;
    var c = Math.cos(z), s = Math.sin(z), ct = Math.cos(t);
    return [c, s * ct, -s, c * ct, c * x - s * y, (s * x + c * y) * ct - lift * Math.sin(t)];
  }
  function sceneGeometry(options) {
    var w = options.width, h = options.height, gap = clamp(options.gap, 32, 110);
    var columns = options.columns === 2 ? 2 : 3, rows = 6 / columns;
    var planes = [], bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
    for (var i = 0; i < 6; i++) {
      var unfold = options.layout === 'unfold', cascade = options.layout === 'cascade';
      var x = unfold ? (i % columns - (columns - 1) / 2) * (w + gap * 1.7) : cascade ? (i - 2.5) * 44 : 0;
      var y = unfold ? (Math.floor(i / columns) - (rows - 1) / 2) * (h + gap * 1.7 + 100) : cascade ? (i - 2.5) * 18 : 0;
      var m = planeMatrix(unfold ? 0 : options.angle, unfold ? 0 : options.tilt, unfold ? 0 : (i - 2.5) * gap, x, y);
      var corners = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(function (p) { return transformPoint(m, p[0], p[1]); });
      corners.forEach(function (p) { bounds.minX = Math.min(bounds.minX, p[0]); bounds.maxX = Math.max(bounds.maxX, p[0]); bounds.minY = Math.min(bounds.minY, p[1]); bounds.maxY = Math.max(bounds.maxY, p[1] + 3); });
      planes.push({ index: i, matrix: m, corners: corners });
    }
    return { planes: planes, bounds: bounds };
  }
  function fitScene(bounds, width, height, padding, zoom) {
    var p = padding || {}, left = p.left || 0, right = p.right || 0, top = p.top || 0, bottom = p.bottom || 0;
    var w = Math.max(1, width - left - right), h = Math.max(1, height - top - bottom);
    var scale = Math.min(w / Math.max(1e-8, bounds.maxX - bounds.minX), h / Math.max(1e-8, bounds.maxY - bounds.minY)) * clamp(zoom == null ? 1 : zoom, 0.55, 1.8);
    return { scale: scale, x: left + w / 2 - (bounds.minX + bounds.maxX) * scale / 2, y: top + h / 2 - (bounds.minY + bounds.maxY) * scale / 2 };
  }
  function waitForTiles(map, timeout) {
    var done = false, timer, finish, listener;
    var promise = new Promise(function (resolve) {
      finish = function (result) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (listener) map.off('idle', listener);
        resolve(result);
      };
      listener = function () {
        if (done) return;
        try {
          if (map.areTilesLoaded() && (!map.getSource || map.getSource('openmaptiles'))) { finish('ready'); return; }
          map.once('idle', listener);
        } catch (error) { finish('timeout'); }
      };
      timer = setTimeout(function () { finish('timeout'); }, timeout == null ? 12000 : timeout);
      listener();
    });
    return { promise: promise, cancel: function () { finish('cancelled'); } };
  }
  return { pathsIntersectFrame: pathsIntersectFrame, waitForTiles: waitForTiles, clamp: clamp, mercatorY: mercatorY, normalizedBounds: normalizedBounds, createProjection: createProjection, exportSize: exportSize, cleanFeatures: cleanFeatures, transformPoint: transformPoint, planeMatrix: planeMatrix, sceneGeometry: sceneGeometry, fitScene: fitScene };
});
