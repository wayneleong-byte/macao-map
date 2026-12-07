(function (global) {
  'use strict';
  var C = global.TerrainStudioCore;
  var PAPER = '#f1f0e9', TEAL = '#4c7775', COPPER = '#b88b63';
  var ATTRIBUTION = 'OpenFreeMap © OpenMapTiles Data from OpenStreetMap';
  var FONT = '"PingFang TC", "Noto Sans TC", system-ui, sans-serif';
  var DEFS = [
    { id: 'terrain', label: '地形', color: '#aaa395' },
    { id: 'water', label: '水體', color: TEAL },
    { id: 'green', label: '綠地', color: '#81906b' },
    { id: 'zones', label: '區域', color: COPPER },
    { id: 'buildings', label: '建築', color: '#4b514b' },
    { id: 'streets', label: '道路', color: '#292f2b' }
  ];
  var reduced = global.matchMedia('(prefers-reduced-motion: reduce)');
  var state = { on: false, layout: 'stack', shape: 'rectangle', angle: -28, tilt: 60, zoom: 1, gap: 68, spin: !reduced.matches, dragging: false, exporting: false };
  var hero = { on: false, canvas: null, angle: -28, error: '', wait: null, ticket: 0 };
  var scene = null, cache = null, mapRef = null, bound = false, wait = null, ticket = 0;
  var raf = 0, lastTime = 0, observer = null, returnFocus = null, revision = 0;
  var studioSize = { width: 1000, height: 650 }, studioMessage = '正在擷取當前地景…';
  function $(id) { return document.getElementById(id); }
  function locationName() { return String(global.ATELIER_LOCATION || '澳門科學館'); }
  function status(message, retry) {
    var el = $('studioStatus');
    if (!el) return;
    el.textContent = message;
    if (retry) {
      var button = document.createElement('button');
      button.type = 'button';
      button.textContent = '重新載入圖層';
      button.className = 'studio-retry';
      button.addEventListener('click', function () { rebuild(mapRef); });
      el.appendChild(document.createTextNode(' '));
      el.appendChild(button);
    }
  }
  function classOf(feature) { return feature.properties.class || feature.properties.subclass || ''; }
  function contains(list, value) { return list.indexOf(value) !== -1; }
  function releaseCache() {
    if (cache) cache.textures.forEach(function (texture) { texture.width = texture.height = 1; });
    cache = null;
  }
  function capture(map) {
    var b = map.getBounds();
    var bounds = { west: b.getWest(), east: b.getEast(), north: b.getNorth(), south: b.getSouth() };
    var groups = DEFS.map(function () { return []; });
    var missing = [], rawCount = 0;
    function source(name) {
      try {
        var features = C.cleanFeatures(map.querySourceFeatures('openmaptiles', { sourceLayer: name }) || []);
        rawCount += features.length;
        return features;
      } catch (error) { missing.push(name); return []; }
    }
    function put(index, feature, kind) { groups[index].push({ feature: feature, kind: kind }); }
    source('landuse').forEach(function (f) {
      if (f.geometry.type !== 'Polygon') return;
      var c = classOf(f);
      if (contains(['commercial', 'retail'], c)) put(3, f, 'commercial');
      else if (contains(['industrial', 'railway', 'military', 'garages', 'utilities', 'quarry'], c)) put(3, f, 'industrial');
      else if (contains(['residential', 'suburb', 'neighbourhood', 'quarter', 'pitch', 'track', 'cemetery', 'school', 'hospital'], c)) put(0, f, 'land');
    });
    source('landcover').forEach(function (f) {
      if (f.geometry.type !== 'Polygon') return;
      var c = classOf(f);
      if (contains(['wood', 'forest'], c)) put(2, f, 'forest');
      else if (contains(['grass', 'farmland', 'meadow', 'garden', 'allotments', 'vineyard', 'orchard'], c)) put(2, f, 'grass');
      else if (contains(['scrub', 'heath', 'moor', 'mangrove', 'reedbed'], c)) put(2, f, 'scrub');
      else if (contains(['sand', 'beach', 'dune'], c)) put(0, f, 'beach');
      else if (contains(['rock', 'bare_rock', 'scree', 'shingle'], c)) put(0, f, 'rock');
      else if (c === 'wetland') put(0, f, 'wetland');
    });
    source('park').forEach(function (f) { if (f.geometry.type === 'Polygon') put(2, f, 'park'); });
    source('water').forEach(function (f) { if (f.geometry.type === 'Polygon' && f.properties.brunnel !== 'tunnel') put(1, f, 'water'); });
    source('waterway').forEach(function (f) { if (f.geometry.type === 'LineString') put(1, f, 'riverline'); });
    source('aeroway').forEach(function (f) { if (f.geometry.type !== 'Point') put(3, f, 'airport'); });
    source('building').forEach(function (f) { if (f.geometry.type === 'Polygon') put(4, f, 'building'); });
    source('transportation').forEach(function (f) { if (f.geometry.type !== 'Point') put(5, f, 'road'); });
    source('mountain_peak').forEach(function (f) {
      var c = classOf(f);
      if (contains(['cliff', 'ridge'], c) && f.geometry.type === 'LineString') put(0, f, 'ridge');
      else if (c === 'peak' && f.geometry.type === 'Point') put(0, f, 'peak');
    });
    var projected = C.normalizedBounds(bounds);
    return { bounds: bounds, groups: groups, missing: missing, rawCount: rawCount, location: locationName(), ratio: C.clamp((projected.x1 - projected.x0) / Math.max(1e-10, projected.y1 - projected.y0), 1.15, 1.65), zoom: map.getZoom() };
  }
  function dimensions(snapshot, shape) { return { width: 520, height: shape === 'circle' ? 520 : 520 / snapshot.ratio }; }
  function outline(ctx, w, h, shape) {
    ctx.beginPath();
    if (shape === 'circle') ctx.arc(w / 2, h / 2, Math.min(w, h) / 2 - 1, 0, Math.PI * 2);
    else ctx.rect(1, 1, w - 2, h - 2);
  }
  function styleFor(record, palette) {
    var k = record.kind, p = palette, c = classOf(record.feature);
    var style = { fill: null, stroke: null, width: 0.45 };
    var defaults = { park: '#a9b89b', forest: '#829574', grass: '#bdc9a7', scrub: '#aeb78e', beach: '#dccca6', rock: '#a6a196', commercial: '#c29b75', industrial: '#aba69d', airport: '#c2b5c8' };
    if (defaults[k]) {
      style.fill = p[k] && p[k].fill || defaults[k];
      style.stroke = p[k] && p[k].stroke || null;
    } else if (k === 'land') { style.fill = p.land || '#e0dccd'; style.stroke = '#b4b1a4'; }
    else if (k === 'wetland' || k === 'water') { style.fill = p.waterFill || '#bbd5ce'; style.stroke = p.waterStroke || TEAL; }
    else if (k === 'building') { style.fill = p.buildingFill || p.label || '#343c38'; style.stroke = null; }
    else if (k === 'riverline') { style.stroke = p.riverline || TEAL; style.width = 0.8; }
    else if (k === 'ridge') { style.stroke = p.ridge || '#8c8678'; style.width = 0.8; }
    else if (k === 'peak') { style.fill = p.peak && p.peak.fill || COPPER; }
    else if (k === 'road') {
      style.stroke = p.roadPrimary || '#373d36'; style.width = 0.65;
      if (contains(['motorway', 'trunk'], c)) { style.stroke = p.roadMotorway || '#202921'; style.width = 1.55; }
      else if (c === 'primary') { style.stroke = p.roadPrimary || '#373d36'; style.width = 1.15; }
      else if (c === 'secondary') { style.stroke = p.roadSecondary || '#52594f'; style.width = 0.95; }
      else if (c === 'tertiary') { style.stroke = p.roadTertiary || '#676d61'; style.width = 0.8; }
      else if (contains(['rail', 'transit'], c)) { style.stroke = p.railway || COPPER; style.width = 0.9; }
      else if (contains(['path', 'track', 'steps'], c)) { style.stroke = p.road || '#838979'; style.width = 0.4; }
      if (record.feature.geometry.type === 'Polygon') { style.fill = style.stroke; style.stroke = null; }
    }
    if (record.feature.geometry.type === 'LineString' && !style.stroke) style.stroke = style.fill;
    return style;
  }
  function drawFeature(ctx, record, project, palette, clip, shape, w, h) {
    var geometry = record.feature.geometry, type = geometry.type;
    var lines = type === 'Polygon' ? geometry.coordinates : type === 'LineString' ? [geometry.coordinates] : [[geometry.coordinates]];
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    var paths = lines.map(function (line) {
      return line.map(function (point) {
        var q = project(point[0], point[1]);
        minX = Math.min(minX, q[0]); maxX = Math.max(maxX, q[0]); minY = Math.min(minY, q[1]); maxY = Math.max(maxY, q[1]);
        return q;
      });
    });
    if (maxX < clip.left || minX > clip.right || maxY < clip.top || minY > clip.bottom) return false;
    if (shape === 'circle') {
      var nx = C.clamp(w / 2, minX, maxX), ny = C.clamp(h / 2, minY, maxY);
      if (Math.hypot(nx - w / 2, ny - h / 2) > w / 2) return false;
    }
    if (!C.pathsIntersectFrame(paths, type, clip, shape, w, h)) return false;
    var style = styleFor(record, palette);
    ctx.beginPath();
    paths.forEach(function (path) {
      if (type === 'Point') { ctx.arc(path[0][0], path[0][1], 1.6, 0, Math.PI * 2); return; }
      ctx.moveTo(path[0][0], path[0][1]);
      for (var i = 1; i < path.length; i++) ctx.lineTo(path[i][0], path[i][1]);
      if (type === 'Polygon') ctx.closePath();
    });
    if (style.fill && type !== 'LineString') { ctx.fillStyle = style.fill; ctx.fill('evenodd'); }
    if (style.stroke && type !== 'Point') { ctx.strokeStyle = style.stroke; ctx.lineWidth = style.width; ctx.stroke(); }
    return true;
  }
  function paintLayer(canvas, snapshot, index, shape, pixels, palette, art) {
    var size = dimensions(snapshot, shape), w = size.width, h = size.height;
    canvas.width = pixels;
    canvas.height = Math.round(pixels * h / w);
    var ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('瀏覽器無法建立繪圖畫布。');
    ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
    ctx.save();
    outline(ctx, w, h, shape); ctx.clip();
    if (art) { ctx.fillStyle = 'rgba(241,240,233,0.35)'; ctx.fillRect(0, 0, w, h); }
    var project = C.createProjection(snapshot.bounds, w, h, 10, 'cover');
    var extent = project.extent;
    var clip = { left: Math.max(0, extent.left), right: Math.min(w, extent.right), top: Math.max(0, extent.top), bottom: Math.min(h, extent.bottom) };
    ctx.save(); ctx.beginPath(); ctx.rect(clip.left, clip.top, clip.right - clip.left, clip.bottom - clip.top); ctx.clip();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    var count = 0;
    snapshot.groups[index].forEach(function (record) { if (drawFeature(ctx, record, project, palette, clip, shape, w, h)) count++; });
    ctx.restore();
    if (art) {
      var labelY = shape === 'circle' ? h * 0.80 : h - 41;
      ctx.fillStyle = 'rgba(241,240,233,0.94)';
      ctx.fillRect(w * 0.15, labelY, w * 0.7, 31);
      ctx.textAlign = 'center'; ctx.fillStyle = '#293d38'; ctx.font = '8px ' + FONT;
      ctx.fillText(('0' + (index + 1)) + '  ' + DEFS[index].label + ' · ' + snapshot.location, w / 2, labelY + 10, w * 0.64);
      ctx.font = '6px ' + FONT;
      ctx.fillText(ATTRIBUTION, w / 2, labelY + 22, w * 0.64);
      if (!count) { ctx.font = '12px ' + FONT; ctx.fillText('此裁切暫無對應資料', w / 2, h / 2); }
    }
    ctx.restore();
    return count;
  }
  function ensureTextures(shape) {
    if (!scene) return null;
    if (cache && cache.scene === scene && cache.shape === shape && cache.revision === revision) return cache;
    releaseCache();
    var palette = global.MAP_PALETTE || {}, textures = [], counts = [];
    try {
      DEFS.forEach(function (_, index) {
        var canvas = document.createElement('canvas'); textures.push(canvas);
        counts.push(paintLayer(canvas, scene, index, shape, 2048, palette, false));
      });
    } catch (error) { textures.forEach(function (canvas) { canvas.width = canvas.height = 1; }); throw error; }
    cache = { scene: scene, shape: shape, revision: revision, textures: textures, counts: counts };
    return cache;
  }
  function sceneOptions(isHero) {
    return { layout: isHero ? 'stack' : state.layout, shape: state.shape, angle: isHero ? hero.angle : state.angle, tilt: isHero ? 61 : state.tilt, gap: isHero ? 86 : state.gap, zoom: isHero ? 0.94 : state.zoom, hero: isHero };
  }
  function frame(width, height, options, snapshot) {
    var size = dimensions(snapshot, options.shape), mobile = width < 600, compact = height < 280;
    var padding = options.hero ? { left: 22, right: 22, top: 28, bottom: 42 } : {
      left: mobile ? 12 : 40, right: options.layout === 'unfold' ? (mobile ? 12 : 40) : (mobile ? 92 : 166), top: compact ? 25 : mobile ? 38 : 54, bottom: compact ? 26 : mobile ? 44 : 60
    };
    var geometry = C.sceneGeometry({ width: size.width, height: size.height, gap: options.gap, angle: options.angle, tilt: options.tilt, layout: options.layout, columns: mobile && !compact ? 2 : 3 });
    var fit = C.fitScene(geometry.bounds, width, height, padding, options.zoom);
    return { width: width, height: height, size: size, geometry: geometry, fit: fit, padding: padding, options: options };
  }
  function applyPlane(ctx, view, plane, edge) {
    var m = plane.matrix, f = view.fit;
    ctx.translate(f.x, f.y + (edge || 0)); ctx.scale(f.scale, f.scale);
    ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
    ctx.translate(-view.size.width / 2, -view.size.height / 2);
  }
  function drawPlane(ctx, view, plane, texture) {
    var w = view.size.width, h = view.size.height, dark = view.options.hero;
    ctx.save();
    applyPlane(ctx, view, plane, Math.max(1, view.fit.scale * 2.1));
    outline(ctx, w, h, view.options.shape);
    ctx.fillStyle = dark ? 'rgba(115,147,136,0.22)' : 'rgba(78,101,91,0.13)';
    ctx.fill(); ctx.restore();
    ctx.save(); applyPlane(ctx, view, plane, 0);
    outline(ctx, w, h, view.options.shape);
    ctx.shadowColor = dark ? 'rgba(0,0,0,0.24)' : 'rgba(46,68,55,0.12)';
    ctx.shadowBlur = 12 * view.fit.scale; ctx.shadowOffsetY = 8 * view.fit.scale;
    ctx.fillStyle = plane.index === 0 ? (dark ? 'rgba(220,228,211,0.78)' : 'rgba(239,238,225,0.90)') : (dark ? 'rgba(235,245,228,0.16)' : 'rgba(255,255,248,0.24)');
    ctx.fill(); ctx.shadowColor = 'transparent';
    ctx.drawImage(texture, 0, 0, w, h);
    outline(ctx, w, h, view.options.shape);
    ctx.strokeStyle = dark ? 'rgba(203,224,206,0.48)' : 'rgba(76,119,117,0.43)';
    ctx.lineWidth = 0.75 / Math.max(0.4, view.fit.scale); ctx.stroke();
    ctx.restore();
  }
  function labelAnchor(view, plane) {
    var m = plane.matrix, f = view.fit, w = view.size.width, h = view.size.height;
    var p;
    if (view.options.shape === 'circle') {
      var length = Math.hypot(m[0], m[2]);
      p = C.transformPoint(m, w / 2 * m[0] / length, h / 2 * m[2] / length);
    } else p = plane.corners.reduce(function (a, b) { return a[0] > b[0] ? a : b; });
    return { x: p[0] * f.scale + f.x, y: p[1] * f.scale + f.y, centerY: m[5] * f.scale + f.y, index: plane.index };
  }
  function labels(ctx, view, counts) {
    if (view.options.hero) return;
    var small = view.width < 600, compact = view.height < 280;
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    if (view.options.layout === 'unfold') {
      view.geometry.planes.forEach(function (plane) {
        var f = view.fit, x = plane.matrix[4] * f.scale + f.x;
        var y = Math.max.apply(null, plane.corners.map(function (p) { return p[1] * f.scale + f.y; })) + (compact ? 11 : 15);
        y = Math.min(view.height - 35, y);
        ctx.textAlign = 'center'; ctx.fillStyle = '#334c43'; ctx.font = '500 ' + (compact ? 9 : small ? 11 : 13) + 'px ' + FONT;
        ctx.fillText('0' + (plane.index + 1) + '  ' + DEFS[plane.index].label + (compact && !counts[plane.index] ? '（無）' : ''), x, y);
        if (!compact) {
          ctx.fillStyle = counts[plane.index] ? '#758176' : '#936b49'; ctx.font = '9px ' + FONT;
          ctx.fillText(counts[plane.index] ? counts[plane.index] + ' 個向量片段' : '此裁切無資料', x, y + 13);
        }
      });
      return;
    }
    var anchors = view.geometry.planes.map(function (plane) { return labelAnchor(view, plane); }).sort(function (a, b) { return a.centerY - b.centerY; });
    var top = view.padding.top + 4, bottom = view.height - view.padding.bottom - 16;
    var spacing = Math.min(small ? 34 : 43, (bottom - top) / 5);
    anchors.forEach(function (a, i) { a.labelY = Math.max(top, a.centerY, i ? anchors[i - 1].labelY + spacing : top); });
    for (var i = anchors.length - 1; i >= 0; i--) anchors[i].labelY = Math.min(anchors[i].labelY, i === anchors.length - 1 ? bottom : anchors[i + 1].labelY - spacing);
    var x = view.width - view.padding.right + 17;
    anchors.forEach(function (a) {
      var startX = C.clamp(a.x + 5, view.padding.left, x - 18), startY = C.clamp(a.y, top, bottom);
      ctx.beginPath(); ctx.moveTo(startX, startY); ctx.lineTo(x - 13, a.labelY - 4); ctx.lineTo(x - 5, a.labelY - 4);
      ctx.strokeStyle = 'rgba(76,119,117,0.43)'; ctx.lineWidth = 0.7; ctx.stroke();
      ctx.fillStyle = a.index === 3 ? COPPER : TEAL; ctx.fillRect(x, a.labelY - 9, 3, 3);
      ctx.font = '500 ' + (compact ? 9 : small ? 11 : 14) + 'px ' + FONT; ctx.fillStyle = '#2d4038';
      ctx.fillText('0' + (a.index + 1) + ' ' + DEFS[a.index].label + (compact && !counts[a.index] ? '（無）' : ''), x + 9, a.labelY, view.padding.right - 28);
      if (!compact) {
        ctx.font = (small ? 8 : 10) + 'px ' + FONT; ctx.fillStyle = counts[a.index] ? '#778377' : '#936b49';
        ctx.fillText(counts[a.index] ? counts[a.index] + ' 個片段' : '此裁切無資料', x + 9, a.labelY + 13, view.padding.right - 28);
      }
    });
  }
  function beginComposition(ctx, outputWidth, outputHeight, view) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (view.options.hero) ctx.clearRect(0, 0, outputWidth, outputHeight);
    else { ctx.fillStyle = PAPER; ctx.fillRect(0, 0, outputWidth, outputHeight); }
    var scale = Math.min(outputWidth / view.width, outputHeight / view.height);
    ctx.setTransform(scale, 0, 0, scale, (outputWidth - view.width * scale) / 2, (outputHeight - view.height * scale) / 2);
    if (view.options.hero) {
      var glow = ctx.createRadialGradient(view.width * 0.5, view.height * 0.52, 0, view.width * 0.5, view.height * 0.52, Math.max(view.width, view.height) * 0.65);
      glow.addColorStop(0, 'rgba(111,150,113,0.22)'); glow.addColorStop(1, 'rgba(16,46,44,0)');
      ctx.fillStyle = glow; ctx.fillRect(0, 0, view.width, view.height);
    }
  }
  function finishComposition(ctx, view, snapshot, counts) {
    if (view.options.hero) return;
    labels(ctx, view, counts);
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    if (!view.options.hero) {
      ctx.font = '500 ' + (view.width < 600 ? 10 : 12) + 'px ' + FONT; ctx.fillStyle = TEAL;
      ctx.fillText('地景工房  /  ' + snapshot.location, view.padding.left, 22, view.width - view.padding.left * 2);
      ctx.font = (view.width < 600 ? 8 : 10) + 'px ' + FONT; ctx.fillStyle = '#788174';
      ctx.fillText('當前載入向量 · 縮放 ' + snapshot.zoom.toFixed(1) + ' · 未補造地物', view.padding.left, view.height - 25, view.width - view.padding.left * 2);
    }
    ctx.textAlign = view.options.hero ? 'center' : 'left';
    ctx.font = (view.width < 600 ? 8 : 9) + 'px ' + FONT;
    ctx.fillStyle = view.options.hero ? 'rgba(214,230,214,0.60)' : '#7a8276';
    ctx.fillText(ATTRIBUTION, view.options.hero ? view.width / 2 : view.padding.left, view.height - 11, view.width - 32);
  }
  // 同一繪製流程以快取預覽，或逐層重繪高解像向量。
  function renderComposition(ctx, width, height, view, snapshot, textures, counts) {
    beginComposition(ctx, width, height, view);
    view.geometry.planes.forEach(function (plane) { drawPlane(ctx, view, plane, textures[plane.index]); });
    finishComposition(ctx, view, snapshot, counts);
  }
  function sizeCanvas(canvas) {
    var rect = canvas.getBoundingClientRect(), width = Math.round(rect.width), height = Math.round(rect.height);
    if (width < 2 || height < 2) return null;
    var dpr = Math.min(2, global.devicePixelRatio || 1);
    var w = Math.round(width * dpr), h = Math.round(height * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    return { width: width, height: height };
  }
  function drawMessage(canvas, message, dark) {
    var size = sizeCanvas(canvas);
    if (!size) return;
    var ctx = canvas.getContext('2d');
    ctx.setTransform(canvas.width / size.width, 0, 0, canvas.height / size.height, 0, 0);
    if (dark) ctx.clearRect(0, 0, size.width, size.height);
    else { ctx.fillStyle = PAPER; ctx.fillRect(0, 0, size.width, size.height); }
    ctx.fillStyle = dark ? '#d4dfcd' : TEAL; ctx.font = '12px ' + FONT; ctx.textAlign = 'center';
    ctx.fillText(message, size.width / 2, size.height / 2, size.width - 40);
  }
  function drawStudio() {
    if (!state.on) return;
    var canvas = $('studioCanvas');
    if (!canvas) return;
    if (!scene) { drawMessage(canvas, studioMessage, false); return; }
    var size = sizeCanvas(canvas);
    if (!size) return;
    studioSize = size;
    var textures = ensureTextures(state.shape);
    renderComposition(canvas.getContext('2d'), canvas.width, canvas.height, frame(size.width, size.height, sceneOptions(false), scene), scene, textures.textures, textures.counts);
  }
  function drawHero() {
    if (!hero.on || !hero.canvas) return;
    if (!scene || hero.error) { drawMessage(hero.canvas, hero.error || '正在載入真實地景…', true); return; }
    var size = sizeCanvas(hero.canvas);
    if (!size) return;
    var textures = ensureTextures(state.shape);
    renderComposition(hero.canvas.getContext('2d'), hero.canvas.width, hero.canvas.height, frame(size.width, size.height, sceneOptions(true), scene), scene, textures.textures, textures.counts);
  }
  function draw() { drawStudio(); drawHero(); }
  function studioAnimating() { return state.on && scene && state.spin && !state.dragging && !state.exporting && state.layout !== 'unfold'; }
  function shouldAnimate() { return !document.hidden && !reduced.matches && (studioAnimating() || (hero.on && scene && !hero.error && !state.exporting)); }
  function syncAnimation() {
    if (!shouldAnimate()) { if (raf) global.cancelAnimationFrame(raf); raf = 0; lastTime = 0; return; }
    if (!raf) raf = global.requestAnimationFrame(tick);
  }
  function tick(now) {
    raf = 0;
    if (!shouldAnimate()) { lastTime = 0; return; }
    var delta = lastTime ? Math.min(60, now - lastTime) / 1000 : 0;
    lastTime = now;
    if (studioAnimating()) state.angle = (state.angle + delta * 5) % 360;
    if (hero.on) hero.angle = (hero.angle + delta * 3.2) % 360;
    draw(); syncAnimation();
  }
  function updateControls() {
    document.querySelectorAll('.studio-dock [data-layout]').forEach(function (button) {
      var active = button.dataset.layout === state.layout; button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active));
    });
    document.querySelectorAll('[data-shape]').forEach(function (button) {
      var active = button.dataset.shape === state.shape; button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active));
    });
    var spin = $('studioSpin');
    if (spin) {
      spin.setAttribute('aria-pressed', String(state.spin));
      spin.classList.toggle('active', state.spin);
      spin.title = reduced.matches ? '已依減少動態效果偏好暫停' : state.layout === 'unfold' ? '平鋪排版暫停旋轉' : state.spin ? '暫停自動旋轉' : '啟動自動旋轉';
    }
    if ($('studioGap')) $('studioGap').value = String(state.gap);
    if ($('studioGapValue')) $('studioGapValue').textContent = String(state.gap);
    var exporting = $('studioExport');
    if (exporting) exporting.disabled = state.exporting || !scene;
    if ($('studio')) {
      ['stack', 'cascade', 'unfold'].forEach(function (layout) { $('studio').classList.toggle('layout-' + layout, state.layout === layout); });
    }
  }
  function readyStatus() {
    if (!scene || state.exporting) return;
    var textures = ensureTextures(state.shape);
    var empty = DEFS.filter(function (_, index) { return !textures.counts[index]; }).map(function (def) { return def.label; });
    var note = scene.zoom < 13 ? '目前為低縮放，僅呈現已載入的概化資料。' : '拖曳或方向鍵旋轉 · 滾輪或 ＋／－ 縮放。';
    if (empty.length) note += ' 此裁切無資料：' + empty.join('、') + '。';
    if (scene.missing.length) note += ' 部分來源未能讀取。';
    status(note, !!scene.missing.length);
  }
  function setLayout(layout) {
    if (!contains(['stack', 'cascade', 'unfold'], layout)) return;
    state.layout = layout; state.zoom = 1;
    if (layout !== 'unfold') { state.tilt = 60; state.angle = layout === 'cascade' ? -18 : -28; }
    updateControls(); drawStudio(); syncAnimation();
  }
  function setShape(shape) {
    if (!contains(['rectangle', 'circle'], shape) || shape === state.shape) return;
    state.shape = shape; releaseCache(); updateControls(); draw(); readyStatus();
  }
  async function rebuild(map) {
    mapRef = map || mapRef;
    if (!state.on || !mapRef || !C) return false;
    var id = ++ticket;
    if (wait) wait.cancel();
    if (raf) global.cancelAnimationFrame(raf); raf = 0;
    scene = null; releaseCache(); updateControls(); studioMessage = '正在擷取當前地景…';
    status('正在等待地圖瓦片，擷取六層真實向量…'); drawStudio();
    wait = C.waitForTiles(mapRef);
    var result = await wait.promise;
    if (id !== ticket || !state.on || result === 'cancelled') return false;
    wait = null;
    if (result !== 'ready') {
      status('瓦片載入逾時；請檢查連線，再重新載入。', true);
      studioMessage = '未能取得完整瓦片，請使用下方重新載入'; drawStudio();
      return false;
    }
    try {
      var captured = capture(mapRef);
      if (!captured.rawCount || !captured.groups.some(function (group) { return group.length; })) throw new Error('此視窗尚無可用向量資料，請返回地圖調整範圍或重試。');
      scene = captured;
      var textures = ensureTextures(state.shape);
      if (!textures.counts.some(Boolean)) throw new Error('目前裁切內沒有可繪製的地物，請返回地圖調整範圍。');
      drawStudio(); updateControls(); readyStatus(); syncAnimation();
      document.dispatchEvent(new CustomEvent('atelier:studio-ready', { detail: { counts: textures.counts.slice(), location: scene.location } }));
      return true;
    } catch (error) {
      scene = null; releaseCache(); updateControls();
      status(error.message || '未能建立地景，請重新載入。', true);
      studioMessage = '地景資料暫不可用'; drawStudio();
      return false;
    }
  }
  async function enter(map) {
    if (state.on) return !!scene;
    if (!C) { status('繪圖核心未載入，請重新整理頁面。'); return false; }
    mapRef = map || mapRef;
    stopHero();
    state.on = true; returnFocus = document.activeElement;
    document.body.classList.add('studio-mode');
    var studio = $('studio');
    if (studio) { studio.hidden = false; studio.inert = false; studio.classList.add('is-on'); studio.setAttribute('aria-hidden', 'false'); }
    if ($('deconstructToggle')) $('deconstructToggle').checked = true;
    if ($('deconstructBtn')) { $('deconstructBtn').classList.add('active'); $('deconstructBtn').setAttribute('aria-pressed', 'true'); }
    updateControls();
    if ($('studioCanvas')) $('studioCanvas').focus({ preventScroll: true });
    return rebuild(mapRef);
  }
  function exit() {
    if (!state.on) return;
    state.on = false; state.dragging = false; ticket++;
    if (wait) { wait.cancel(); wait = null; }
    document.body.classList.remove('studio-mode');
    var studio = $('studio');
    if (studio) { studio.hidden = true; studio.inert = true; studio.classList.remove('is-on'); studio.setAttribute('aria-hidden', 'true'); }
    if ($('deconstructToggle')) $('deconstructToggle').checked = false;
    if ($('deconstructBtn')) { $('deconstructBtn').classList.remove('active'); $('deconstructBtn').setAttribute('aria-pressed', 'false'); }
    syncAnimation();
    if (returnFocus && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
    if (typeof global.MAP_STUDIO_ON_EXIT === 'function') global.MAP_STUDIO_ON_EXIT();
  }
  async function startHero(map, canvas) {
    if (!C || !map || !canvas || state.on) return false;
    if (hero.on && hero.canvas === canvas && (hero.wait || scene)) { drawHero(); syncAnimation(); return !!scene; }
    stopHero(); mapRef = map; hero.on = true; hero.canvas = canvas; hero.error = '';
    scene = null; releaseCache();
    var id = ++hero.ticket;
    canvas.setAttribute('aria-label', '由真實地圖向量構成的六層地景');
    if (!canvas.dataset.studioHeroBound) {
      canvas.dataset.studioHeroBound = 'true';
      canvas.addEventListener('click', function () { if (hero.error) { stopHero(); startHero(mapRef, canvas); } });
      canvas.addEventListener('keydown', function (event) { if (hero.error && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); stopHero(); startHero(mapRef, canvas); } });
    }
    if (observer) observer.observe(canvas);
    drawHero();
    hero.wait = C.waitForTiles(map);
    var result = await hero.wait.promise;
    if (id !== hero.ticket || !hero.on || result === 'cancelled') return false;
    hero.wait = null;
    try {
      if (result !== 'ready') throw new Error('地景載入逾時，點按重試');
      var captured = capture(map);
      if (!captured.rawCount || !captured.groups.some(function (group) { return group.length; })) throw new Error('尚無地景向量，點按重試');
      scene = captured; releaseCache();
      if (!ensureTextures(state.shape).counts.some(Boolean)) throw new Error('此裁切尚無地物，點按重試');
      canvas.tabIndex = -1;
      drawHero(); syncAnimation();
      return true;
    } catch (error) {
      hero.error = error.message || '地景暫不可用，點按重試';
      canvas.tabIndex = 0; canvas.setAttribute('aria-label', hero.error);
      drawHero(); syncAnimation(); return false;
    }
  }
  function stopHero() {
    hero.on = false; hero.ticket++;
    if (hero.wait) { hero.wait.cancel(); hero.wait = null; }
    if (observer && hero.canvas) observer.unobserve(hero.canvas);
    syncAnimation();
  }
  function blobFrom(canvas) {
    return new Promise(function (resolve, reject) { canvas.toBlob(function (blob) { if (blob) resolve(blob); else reject(new Error('無法產生圖片；請降低品質再試。')); }, 'image/png'); });
  }
  function yieldToUi() { return new Promise(function (resolve) { global.setTimeout(resolve, 0); }); }
  async function exportImage() {
    if (!scene || state.exporting) return;
    state.exporting = true; updateControls(); syncAnimation();
    var snapshot = scene, shape = state.shape, options = sceneOptions(false);
    var selection = $('studioLayer') ? $('studioLayer').value : 'all';
    var quality = $('studioQuality') ? Number($('studioQuality').value) : 3840;
    var palette = JSON.parse(JSON.stringify(global.MAP_PALETTE || {}));
    var canvas = document.createElement('canvas'), texture = document.createElement('canvas');
    var counts = [], filename;
    try {
      var index = DEFS.findIndex(function (def) { return def.id === selection; });
      if (index >= 0) {
        var layerSize = C.exportSize('layer', shape, quality, snapshot.ratio);
        status('正在以 4096 像素重繪「' + DEFS[index].label + '」…');
        await yieldToUi();
        paintLayer(canvas, snapshot, index, shape, layerSize.width, palette, true);
        filename = snapshot.location + '－' + DEFS[index].label + '－4096.png';
      } else {
        var size = C.exportSize('composition', shape, quality, snapshot.ratio);
        canvas.width = size.width; canvas.height = size.height;
        var ctx = canvas.getContext('2d');
        var view = frame(studioSize.width, studioSize.height, options, snapshot);
        beginComposition(ctx, canvas.width, canvas.height, view);
        for (var i = 0; i < 6; i++) {
          status('正在逐層重繪高解像構圖… ' + (i + 1) + '／6');
          await yieldToUi();
          counts.push(paintLayer(texture, snapshot, i, shape, 4096, palette, false));
          drawPlane(ctx, view, view.geometry.planes[i], texture);
        }
        finishComposition(ctx, view, snapshot, counts);
        filename = snapshot.location + '－六層地景－' + size.width + '.png';
      }
      status('正在編碼 PNG 圖片…');
      var blob = await blobFrom(canvas), url = global.URL.createObjectURL(blob);
      var link = document.createElement('a'); link.href = url; link.download = filename; link.hidden = true;
      document.body.appendChild(link); link.click(); link.remove();
      global.setTimeout(function () { global.URL.revokeObjectURL(url); }, 60000);
      status('圖片已下載，包含資料來源標示。');
    } catch (error) { status(error.message || '下載失敗，請稍後再試。'); }
    finally { canvas.width = canvas.height = texture.width = texture.height = 1; state.exporting = false; updateControls(); syncAnimation(); }
  }
  function bindUi(map) {
    mapRef = map;
    if (bound) return;
    bound = true;
    if (!C) { status('繪圖核心未載入，請重新整理頁面。'); return; }
    if ($('studioBack')) $('studioBack').addEventListener('click', exit);
    document.querySelectorAll('.studio-dock [data-layout]').forEach(function (button) { button.addEventListener('click', function () { setLayout(button.dataset.layout); }); });
    document.querySelectorAll('[data-shape]').forEach(function (button) { button.addEventListener('click', function () { setShape(button.dataset.shape); }); });
    if ($('studioSpin')) $('studioSpin').addEventListener('click', function () { state.spin = !state.spin; updateControls(); syncAnimation(); });
    if ($('studioGap')) $('studioGap').addEventListener('input', function () { state.gap = C.clamp(Number(this.value), 32, 110); updateControls(); drawStudio(); });
    if ($('studioExport')) $('studioExport').addEventListener('click', exportImage);
    var canvas = $('studioCanvas'), last = null, pointer = null;
    if (canvas) {
      canvas.style.touchAction = 'none';
      canvas.addEventListener('pointerdown', function (event) {
        if (event.button !== 0 || state.layout === 'unfold' || state.exporting || pointer !== null) return;
        pointer = event.pointerId; last = { x: event.clientX, y: event.clientY }; state.dragging = true;
        canvas.setPointerCapture(pointer); canvas.classList.add('is-dragging'); canvas.focus({ preventScroll: true }); syncAnimation();
      });
      canvas.addEventListener('pointermove', function (event) {
        if (!state.dragging || pointer !== event.pointerId || !last) return;
        state.angle = (state.angle + (event.clientX - last.x) * 0.35) % 360;
        state.tilt = C.clamp(state.tilt - (event.clientY - last.y) * 0.24, 25, 75);
        last = { x: event.clientX, y: event.clientY }; drawStudio();
      });
      function endDrag(event) {
        if (event.pointerId !== pointer) return;
        pointer = null; last = null; state.dragging = false; canvas.classList.remove('is-dragging'); syncAnimation();
      }
      canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag); canvas.addEventListener('lostpointercapture', endDrag);
      canvas.addEventListener('wheel', function (event) {
        if (state.exporting) return;
        event.preventDefault(); state.zoom = C.clamp(state.zoom * Math.exp(-C.clamp(event.deltaY, -150, 150) * 0.0015), 0.55, 1.8); drawStudio();
      }, { passive: false });
      canvas.addEventListener('keydown', function (event) {
        if (state.exporting) return;
        var used = true;
        if (event.key === 'Escape') exit();
        else if (event.key === '+' || event.key === '=') state.zoom = C.clamp(state.zoom * 1.08, 0.55, 1.8);
        else if (event.key === '-' || event.key === '_') state.zoom = C.clamp(state.zoom / 1.08, 0.55, 1.8);
        else if (event.key === 'ArrowLeft') state.angle -= 5;
        else if (event.key === 'ArrowRight') state.angle += 5;
        else if (event.key === 'ArrowUp') state.tilt = C.clamp(state.tilt + 3, 25, 75);
        else if (event.key === 'ArrowDown') state.tilt = C.clamp(state.tilt - 3, 25, 75);
        else used = false;
        if (used) { event.preventDefault(); drawStudio(); }
      });
    }
    if (global.ResizeObserver) { observer = new ResizeObserver(function () { draw(); }); if (canvas) observer.observe(canvas); }
    global.addEventListener('resize', draw);
    document.addEventListener('visibilitychange', function () { state.dragging = false; last = null; pointer = null; syncAnimation(); if (!document.hidden) draw(); });
    reduced.addEventListener('change', function () { updateControls(); syncAnimation(); draw(); });
    document.addEventListener('atelier:appearance', function () { revision++; releaseCache(); draw(); });
    updateControls();
  }
  global.MapStudio = { bindUi: bindUi, enter: enter, exit: exit, isOn: function () { return state.on; }, setLayout: setLayout, rebuild: rebuild, startHero: startHero, stopHero: stopHero };
})(window);
