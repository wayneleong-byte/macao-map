/*
 * studio.js — 分拆圖層「工作室」舞台
 * 自製實作：進入後離開即時海港地圖，改以六塊薄板呈現主題圖層。
 * 視覺只參考公開效果描述，唔複製第三方程式／文案／標誌。
 */
(function (global) {
  'use strict';

  var P = null;
  var PLATES = [
    { id: 'streets',    key: 'streets',    num: '06', label: '道路',  dot: '#1F1D1A', opacity: 0.55 },
    { id: 'buildings',  key: 'buildings',  num: '05', label: '建築',  dot: '#5C5852', opacity: 0.62 },
    { id: 'zones',      key: 'zones',      num: '04', label: '區域',  dot: '#C9A86B', opacity: 0.78 },
    { id: 'green',      key: 'green',      num: '03', label: '綠地',  dot: '#68764C', opacity: 0.72 },
    { id: 'water',      key: 'water',      num: '02', label: '水體',  dot: '#5B8A92', opacity: 0.92 },
    { id: 'terrain',    key: 'terrain',    num: '01', label: '地形',  dot: '#B8B2A6', opacity: 1.0 }
  ];
  /* 繪製由底到面（地形先畫） */
  var DRAW_ORDER = ['terrain', 'water', 'green', 'zones', 'buildings', 'streets'];

  var state = {
    on: false,
    layout: 'stack', // stack | cascade | unfold
    orbitX: 58,
    orbitZ: -28,
    scale: 0.92,
    plateW: 520,
    plateH: 360,
    bounds: null,
    dragging: false,
    lastX: 0,
    lastY: 0
  };

  function $(id) { return document.getElementById(id); }

  function mercatorX(lon) {
    return (lon + 180) / 360;
  }
  function mercatorY(lat) {
    var s = Math.sin(lat * Math.PI / 180);
    var y = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
    return y;
  }

  function projectFactory(bounds, w, h, pad) {
    pad = pad == null ? 18 : pad;
    var west = bounds.getWest();
    var east = bounds.getEast();
    var south = bounds.getSouth();
    var north = bounds.getNorth();
    var x0 = mercatorX(west);
    var x1 = mercatorX(east);
    var y0 = mercatorY(north);
    var y1 = mercatorY(south);
    var bw = Math.max(1e-9, x1 - x0);
    var bh = Math.max(1e-9, y1 - y0);
    var availW = w - pad * 2;
    var availH = h - pad * 2;
    var scale = Math.min(availW / bw, availH / bh);
    var ox = pad + (availW - bw * scale) / 2;
    var oy = pad + (availH - bh * scale) / 2;
    return function (lon, lat) {
      return [
        ox + (mercatorX(lon) - x0) * scale,
        oy + (mercatorY(lat) - y0) * scale
      ];
    };
  }

  function ringPath(ctx, ring, project) {
    if (!ring || ring.length < 2) return false;
    var p0 = project(ring[0][0], ring[0][1]);
    ctx.moveTo(p0[0], p0[1]);
    for (var i = 1; i < ring.length; i++) {
      var p = project(ring[i][0], ring[i][1]);
      ctx.lineTo(p[0], p[1]);
    }
    ctx.closePath();
    return true;
  }

  function drawPolygonFeature(ctx, feature, project, fill, stroke, lineWidth) {
    var g = feature.geometry;
    if (!g) return;
    var polys = g.type === 'Polygon' ? [g.coordinates]
      : g.type === 'MultiPolygon' ? g.coordinates : null;
    if (!polys) return;
    ctx.beginPath();
    polys.forEach(function (poly) {
      poly.forEach(function (ring) { ringPath(ctx, ring, project); });
    });
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill('evenodd');
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth || 1;
      ctx.stroke();
    }
  }

  function drawLineFeature(ctx, feature, project, stroke, lineWidth) {
    var g = feature.geometry;
    if (!g) return;
    var lines = g.type === 'LineString' ? [g.coordinates]
      : g.type === 'MultiLineString' ? g.coordinates : null;
    if (!lines) return;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth || 1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    lines.forEach(function (line) {
      if (!line || line.length < 2) return;
      ctx.beginPath();
      var p0 = project(line[0][0], line[0][1]);
      ctx.moveTo(p0[0], p0[1]);
      for (var i = 1; i < line.length; i++) {
        var p = project(line[i][0], line[i][1]);
        ctx.lineTo(p[0], p[1]);
      }
      ctx.stroke();
    });
  }

  function classOf(f) {
    return (f.properties && (f.properties.class || f.properties.subclass)) || '';
  }

  function query(map, sourceLayer) {
    try {
      return map.querySourceFeatures('openmaptiles', { sourceLayer: sourceLayer }) || [];
    } catch (e) {
      return [];
    }
  }

  function paintPlate(map, plateDef, bounds, canvas) {
    var ctx = canvas.getContext('2d');
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = state.plateW;
    var h = state.plateH;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    /* 磨砂底板 */
    var baseAlpha = plateDef.opacity;
    ctx.fillStyle = plateDef.key === 'water'
      ? 'rgba(211, 236, 234, ' + (0.35 * baseAlpha) + ')'
      : 'rgba(255, 255, 255, ' + (0.55 * baseAlpha) + ')';
    roundRect(ctx, 0, 0, w, h, 18);
    ctx.fill();

    var project = projectFactory(bounds, w, h, 22);
    var count = 0;
    P = global.MAP_PALETTE || {};

    if (plateDef.key === 'terrain') {
      ctx.fillStyle = P.land || '#F2EEE5';
      roundRect(ctx, 0, 0, w, h, 18);
      ctx.fill();
      /* 陸地粗形：用非海水／或 landuse */
      var landuse = query(map, 'landuse');
      landuse.forEach(function (f) {
        drawPolygonFeature(ctx, f, project, 'rgba(242,238,229,0.95)', 'rgba(184,178,166,0.35)', 0.5);
        count++;
      });
      query(map, 'landcover').forEach(function (f) {
        var c = classOf(f);
        if (c === 'rock' || c === 'sand' || c === 'beach') {
          drawPolygonFeature(ctx, f, project, (P.rock && P.rock.fill) || '#B8B2A6', null, 0);
          count++;
        }
      });
    }

    if (plateDef.key === 'water') {
      ctx.fillStyle = 'rgba(248,248,246,0.9)';
      roundRect(ctx, 0, 0, w, h, 18);
      ctx.fill();
      query(map, 'water').forEach(function (f) {
        drawPolygonFeature(ctx, f, project, P.waterFill || '#D3ECEA', P.seaStroke || '#438594', 0.8);
        count++;
      });
      /* 更不透明的水體覆蓋感 */
      ctx.fillStyle = 'rgba(91, 138, 146, 0.08)';
      roundRect(ctx, 0, 0, w, h, 18);
      ctx.fill();
    }

    if (plateDef.key === 'green') {
      query(map, 'landcover').forEach(function (f) {
        var c = classOf(f);
        var fill = null;
        if (c === 'wood' || c === 'forest') fill = (P.forest && P.forest.fill) || '#929F70';
        else if (c === 'grass' || c === 'farmland' || c === 'meadow' || c === 'garden') fill = (P.grass && P.grass.fill) || '#CDD2B4';
        else if (c === 'scrub' || c === 'heath') fill = (P.scrub && P.scrub.fill) || '#C5C69F';
        if (fill) {
          drawPolygonFeature(ctx, f, project, fill, null, 0);
          count++;
        }
      });
      query(map, 'park').forEach(function (f) {
        drawPolygonFeature(ctx, f, project, (P.park && P.park.fill) || '#B8BE9D', null, 0);
        count++;
      });
    }

    if (plateDef.key === 'zones') {
      query(map, 'landuse').forEach(function (f) {
        var c = classOf(f);
        var fill = null;
        if (c === 'commercial' || c === 'retail') fill = (P.commercial && P.commercial.fill) || '#C9A86B';
        else if (c === 'industrial' || c === 'railway' || c === 'military') fill = (P.industrial && P.industrial.fill) || '#B0ABA2';
        else if (c === 'residential') fill = 'rgba(232, 214, 186, 0.55)';
        if (fill) {
          drawPolygonFeature(ctx, f, project, fill, null, 0);
          count++;
        }
      });
      /* 淡紫提示填海／新區（aeroway） */
      query(map, 'aeroway').forEach(function (f) {
        if (f.geometry && (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon')) {
          drawPolygonFeature(ctx, f, project, '#C9B6D6', null, 0);
          count++;
        }
      });
    }

    if (plateDef.key === 'buildings') {
      /* 平面質量／蹟印，唔做厚擠出城市 */
      query(map, 'building').forEach(function (f) {
        drawPolygonFeature(ctx, f, project, 'rgba(70, 68, 64, 0.78)', 'rgba(40,38,36,0.25)', 0.4);
        count++;
      });
    }

    if (plateDef.key === 'streets') {
      var roads = query(map, 'transportation');
      roads.forEach(function (f) {
        var c = classOf(f);
        var wline = 0.9;
        var col = P.road || '#98938B';
        if (c === 'motorway' || c === 'trunk') { wline = 1.7; col = P.roadMotorway || '#1F1D1A'; }
        else if (c === 'primary') { wline = 1.4; col = P.roadPrimary || '#37332F'; }
        else if (c === 'secondary') { wline = 1.15; col = P.roadSecondary || '#57534C'; }
        else if (c === 'tertiary') { wline = 1.0; col = P.roadTertiary || '#79746C'; }
        else if (c === 'rail' || c === 'transit') { wline = 1.2; col = '#A85A3A'; /* 鏽紅強調，自定非抄襲 */ }
        else if (c === 'path' || c === 'track') { wline = 0.6; col = '#B0AAA2'; }
        drawLineFeature(ctx, f, project, col, wline);
        count++;
      });
    }

    return count;
  }

  function roundRect(ctx, x, y, w, h, r) {
    var rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function ensurePlateDom() {
    var world = $('studioWorld');
    world.innerHTML = '';
    PLATES.forEach(function (def) {
      var el = document.createElement('div');
      el.className = 'plate';
      el.dataset.plate = def.id;
      el.style.setProperty('--dot', def.dot);
      var canvas = document.createElement('canvas');
      canvas.setAttribute('aria-hidden', 'true');
      el.appendChild(canvas);
      var frost = document.createElement('div');
      frost.className = 'plate-frost';
      el.appendChild(frost);
      var empty = document.createElement('div');
      empty.className = 'plate-empty';
      empty.hidden = true;
      empty.textContent = '此視窗暫無對應資料';
      el.appendChild(empty);
      var label = document.createElement('div');
      label.className = 'plate-label';
      label.innerHTML = '<span class="num">' + def.num + '</span>' +
        '<span class="dot" style="background:' + def.dot + '"></span>' +
        '<span>' + def.label + '</span>';
      el.appendChild(label);
      world.appendChild(el);
    });
  }

  function applyLayoutTransforms() {
    var studio = $('studio');
    var world = $('studioWorld');
    studio.classList.remove('layout-unfold', 'layout-cascade', 'layout-stack');
    var plates = world.querySelectorAll('.plate');
    var gap = 78; /* 垂直間距（px，喺 3D 空間） */
    var n = PLATES.length;

    if (state.layout === 'unfold') {
      studio.classList.add('layout-unfold');
      /* DOM 次序改為 01→06 左上到右下 */
      var order = ['terrain', 'water', 'green', 'zones', 'buildings', 'streets'];
      order.forEach(function (id) {
        var el = world.querySelector('.plate[data-plate="' + id + '"]');
        if (el) world.appendChild(el);
      });
      plates.forEach(function (el) { el.style.transform = 'none'; });
      world.style.transform = '';
      return;
    }

    studio.classList.add(state.layout === 'cascade' ? 'layout-cascade' : 'layout-stack');
    /* 恢復 stack 視覺次序：道路在最上（DOM 最後或 translateZ 最大） */
    PLATES.forEach(function (def) {
      var el = world.querySelector('.plate[data-plate="' + def.id + '"]');
      if (el) world.appendChild(el);
    });

    /* index 0 = streets (top), 5 = terrain (bottom) */
    plates = world.querySelectorAll('.plate');
    plates.forEach(function (el, i) {
      /* PLATES array is top→bottom already matching DOM after append */
      var fromTop = i; /* 0 streets */
      var z = (n - 1 - fromTop) * gap - ((n - 1) * gap) / 2;
      if (state.layout === 'cascade') {
        var x = (fromTop - (n - 1) / 2) * 70;
        var y = (fromTop - (n - 1) / 2) * 36;
        el.style.transform = 'translate3d(' + x + 'px,' + y + 'px,' + z + 'px)';
      } else {
        el.style.transform = 'translate3d(0px,0px,' + z + 'px)';
      }
    });

    world.style.transform =
      'rotateX(' + state.orbitX + 'deg) rotateZ(' + state.orbitZ + 'deg) scale(' + state.scale + ')';
  }

  function rebuildPlates(map) {
    var bounds = map.getBounds();
    state.bounds = bounds;
    var status = $('studioStatus');
    status.textContent = '正在分拆為六層薄板…';

    ensurePlateDom();
    document.querySelectorAll('.plate').forEach(function (el) {
      el.style.setProperty('--plate-w', state.plateW + 'px');
      el.style.setProperty('--plate-h', state.plateH + 'px');
    });
    var anyEmpty = false;

    PLATES.forEach(function (def) {
      var el = $('studioWorld').querySelector('.plate[data-plate="' + def.id + '"]');
      var canvas = el.querySelector('canvas');
      var n = paintPlate(map, def, bounds, canvas);
      var empty = el.querySelector('.plate-empty');
      if (n < 3 && def.key !== 'terrain') {
        empty.hidden = false;
        anyEmpty = true;
      } else {
        empty.hidden = true;
      }
    });

    applyLayoutTransforms();
    status.textContent = anyEmpty
      ? '拖曳旋轉視角 · 滾輪縮放 · 部分層喺此裁切較少資料'
      : '拖曳旋轉視角 · 滾輪縮放 · 可切換三種排版';
  }

  function setLayout(layout) {
    state.layout = layout;
    document.querySelectorAll('.studio-dock [data-layout]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-layout') === layout);
    });
    if (layout === 'stack') {
      state.orbitX = 58; state.orbitZ = -28; state.scale = 0.92;
    } else if (layout === 'cascade') {
      state.orbitX = 60; state.orbitZ = -18; state.scale = 0.88;
    }
    applyLayoutTransforms();
  }

  function enter(map) {
    if (state.on) return;
    state.on = true;
    document.body.classList.add('studio-mode');
    var studio = $('studio');
    studio.classList.add('is-on');
    studio.setAttribute('aria-hidden', 'false');
    $('deconstructToggle').checked = true;
    $('deconstructBtn').classList.add('active');
    setLayout(state.layout || 'stack');
    /* 等一幀再繪，讓瓦片 query 用當前視窗 */
    requestAnimationFrame(function () {
      rebuildPlates(map);
    });
  }

  function exit() {
    if (!state.on) return;
    state.on = false;
    document.body.classList.remove('studio-mode');
    var studio = $('studio');
    studio.classList.remove('is-on');
    studio.setAttribute('aria-hidden', 'true');
    $('deconstructToggle').checked = false;
    $('deconstructBtn').classList.remove('active');
  }

  function isOn() { return state.on; }

  function bindUi(map) {
    $('studioBack').addEventListener('click', function () {
      exit();
      if (global.MAP_STUDIO_ON_EXIT) global.MAP_STUDIO_ON_EXIT();
    });
    document.querySelectorAll('.studio-dock [data-layout]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setLayout(btn.getAttribute('data-layout'));
      });
    });

    var vp = $('studioViewport');
    vp.addEventListener('pointerdown', function (e) {
      if (state.layout === 'unfold') return;
      state.dragging = true;
      state.lastX = e.clientX;
      state.lastY = e.clientY;
      vp.classList.add('is-dragging');
      vp.setPointerCapture(e.pointerId);
    });
    vp.addEventListener('pointermove', function (e) {
      if (!state.dragging || state.layout === 'unfold') return;
      var dx = e.clientX - state.lastX;
      var dy = e.clientY - state.lastY;
      state.lastX = e.clientX;
      state.lastY = e.clientY;
      state.orbitZ += dx * 0.35;
      state.orbitX = Math.max(25, Math.min(75, state.orbitX - dy * 0.25));
      applyLayoutTransforms();
    });
    function endDrag(e) {
      state.dragging = false;
      vp.classList.remove('is-dragging');
    }
    vp.addEventListener('pointerup', endDrag);
    vp.addEventListener('pointercancel', endDrag);
    vp.addEventListener('wheel', function (e) {
      if (state.layout === 'unfold') return;
      e.preventDefault();
      var next = state.scale * (e.deltaY > 0 ? 0.94 : 1.06);
      state.scale = Math.max(0.45, Math.min(1.45, next));
      applyLayoutTransforms();
    }, { passive: false });

    /* 視窗尺寸 */
    function fitPlateSize() {
      var vw = Math.max(320, window.innerWidth);
      state.plateW = Math.round(Math.min(560, vw * 0.42));
      state.plateH = Math.round(state.plateW * 0.7);
      document.querySelectorAll('.plate').forEach(function (el) {
        el.style.setProperty('--plate-w', state.plateW + 'px');
        el.style.setProperty('--plate-h', state.plateH + 'px');
      });
    }
    fitPlateSize();
    window.addEventListener('resize', function () {
      fitPlateSize();
      if (state.on) applyLayoutTransforms();
    });
  }

  global.MapStudio = {
    bindUi: bindUi,
    enter: enter,
    exit: exit,
    isOn: isOn,
    setLayout: setLayout,
    rebuild: rebuildPlates
  };
})(window);
