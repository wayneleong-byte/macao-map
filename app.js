/*
 * app.js
 * 澳門互動地圖（第一版）
 *
 * 做法：以 OpenFreeMap 官方 "Liberty" 樣式作基座（style.js），
 * 在瀏覽器內按 palette.js 的指定調色板重新設定各圖層顏色，
 * 並依 OpenMapTiles 矢量瓦片實際的 class 欄位補上調色板要求的分類圖層。
 * 所有幾何均直接取自 OSM / OpenFreeMap 瓦片，沒有自建或虛構任何邊界。
 */
(function () {
  'use strict';

  var P = window.MAP_PALETTE;
  var SRC = 'openmaptiles';

  var INITIAL_VIEW = {
    center: [113.5569, 22.1861],
    zoom: 14.674781404588755,
    bearing: 0,
    pitch: 45
  };
  window.MAP_INITIAL_VIEW = INITIAL_VIEW;

  /* 地圖上必須可見的歸屬說明 */
  var ATTRIBUTION = 'OpenFreeMap © OpenMapTiles Data from OpenStreetMap';

  /* 第一版預設關閉 POI 疊加層 */
  var POI_LAYERS = ['poi_r20', 'poi_r7', 'poi_r1', 'poi_transit'];

  /* ------------------------------------------------------------------ */
  /* 工具函式                                                            */
  /* ------------------------------------------------------------------ */
  function find(style, id) {
    for (var i = 0; i < style.layers.length; i++) {
      if (style.layers[i].id === id) return style.layers[i];
    }
    return null;
  }
  function mergePaint(style, id, props) {
    var l = find(style, id);
    if (l) l.paint = Object.assign({}, l.paint || {}, props);
  }
  function setPaint(style, id, props) {
    var l = find(style, id);
    if (l) l.paint = props;
  }
  function hideLayer(style, id) {
    var l = find(style, id);
    if (l) l.layout = Object.assign({}, l.layout || {}, { visibility: 'none' });
  }
  function setFilter(style, id, filter) {
    var l = find(style, id);
    if (l) l.filter = filter;
  }
  function insertBefore(style, beforeId, layers) {
    var i = style.layers.findIndex(function (l) { return l.id === beforeId; });
    if (i < 0) i = style.layers.length;
    Array.prototype.splice.apply(style.layers, [i, 0].concat(layers));
  }
  /* ["match", ["get","class"], [...], true, false] */
  function classIn(values) {
    return ['match', ['get', 'class'], values, true, false];
  }
  function classNotIn(values) {
    return ['match', ['get', 'class'], values, false, true];
  }
  function fillLayer(id, sourceLayer, filter, fill, stroke) {
    return {
      id: id,
      type: 'fill',
      source: SRC,
      'source-layer': sourceLayer,
      filter: filter,
      paint: {
        'fill-color': fill,
        'fill-outline-color': stroke,
        'fill-antialias': true
      }
    };
  }

  /* ------------------------------------------------------------------ */
  /* 由 Liberty 樣式產生配色後的最終樣式                                 */
  /* ------------------------------------------------------------------ */
  var WATER_SEA = ['ocean', 'sea'];
  var WATER_LAKE = ['lake', 'pond', 'reservoir', 'swimming_pool', 'basin'];
  var WATER_RIVER = ['river', 'stream'];
  var WATER_CANAL = ['canal', 'dock'];
  var WATER_ALL = WATER_SEA.concat(WATER_LAKE, WATER_RIVER, WATER_CANAL);
  var NOT_TUNNEL = ['!=', ['get', 'brunnel'], 'tunnel'];

  function waterFillLayer(id, classFilter) {
    return {
      id: id,
      type: 'fill',
      source: SRC,
      'source-layer': 'water',
      filter: ['all', NOT_TUNNEL, classFilter],
      paint: {
        'fill-color': P.waterFill,
        'fill-antialias': true,
        'fill-outline-color': (id === 'water_sea') ? P.seaStroke : P.waterStroke
      }
    };
  }

  function buildStyle() {
    var s = JSON.parse(JSON.stringify(window.OFM_LIBERTY_STYLE));

    /* 1. 移除上游的衛星暈渲底圖，避免出現調色板以外的顏色 */
    s.layers = s.layers.filter(function (l) { return l.id !== 'natural_earth'; });
    if (s.sources.ne2_shaded) delete s.sources.ne2_shaded;

    /* 2. 背景／陸地：稻白米白 */
    mergePaint(s, 'background', { 'background-color': P.land });

    /* 3. 公園 */
    mergePaint(s, 'park', {
      'fill-color': P.park.fill,
      'fill-outline-color': P.park.stroke,
      'fill-antialias': true
    });
    mergePaint(s, 'park_outline', { 'line-color': P.park.stroke });

    /* 4. 上游已有的土地覆蓋／利用圖層重新上色 */
    mergePaint(s, 'landuse_residential', { 'fill-color': P.land });
    ['landuse_pitch', 'landuse_track', 'landuse_cemetery',
      'landuse_hospital', 'landuse_school'].forEach(function (id) {
      mergePaint(s, id, { 'fill-color': P.land });
    });

    mergePaint(s, 'landcover_wood', {
      'fill-color': P.forest.fill,
      'fill-outline-color': P.forest.stroke,
      'fill-antialias': true
    });
    setFilter(s, 'landcover_wood', classIn(['wood', 'forest']));

    mergePaint(s, 'landcover_grass', {
      'fill-color': P.grass.fill,
      'fill-outline-color': P.grass.stroke,
      'fill-antialias': true
    });
    setFilter(s, 'landcover_grass', classIn([
      'grass', 'farmland', 'meadow', 'garden', 'allotments', 'vineyard', 'orchard'
    ]));

    hideLayer(s, 'landcover_ice'); // 調色板未列冰蓋，且不屬澳門範圍

    /* 上游 wetland 使用 sprite 圖案；改為純色，避免內建灰藍 */
    setPaint(s, 'landcover_wetland', {
      'fill-color': P.waterFill,
      'fill-outline-color': P.waterStroke,
      'fill-antialias': true
    });

    mergePaint(s, 'landcover_sand', {
      'fill-color': P.beach.fill,
      'fill-outline-color': P.beach.stroke,
      'fill-antialias': true
    });
    setFilter(s, 'landcover_sand', classIn(['sand', 'beach', 'dune']));

    /* 同樣把道路廣場的 sprite 圖案換成陸地純色 */
    setPaint(s, 'road_area_pattern', { 'fill-color': P.land });

    /* 5. 補上調色板要求、但 Liberty 未獨立分層的分類（真實 OSM class） */
    insertBefore(s, 'landuse_residential', [
      fillLayer('landcover_scrub', 'landcover',
        classIn(['scrub', 'heath', 'moor', 'mangrove', 'reedbed']),
        P.scrub.fill, P.scrub.stroke),
      fillLayer('landcover_rock', 'landcover',
        classIn(['rock', 'bare_rock', 'scree', 'shingle']),
        P.rock.fill, P.rock.stroke),
      fillLayer('landuse_commercial', 'landuse',
        classIn(['commercial', 'retail']),
        P.commercial.fill, P.commercial.stroke),
      fillLayer('landuse_industrial', 'landuse',
        classIn(['industrial', 'railway', 'military', 'garages', 'utilities', 'quarry']),
        P.industrial.fill, P.industrial.stroke)
    ]);

    /* 6. 機場（aeroway 面） */
    mergePaint(s, 'aeroway_fill', {
      'fill-color': P.airport.fill,
      'fill-outline-color': P.airport.stroke,
      'fill-antialias': true
    });
    mergePaint(s, 'aeroway_runway', { 'line-color': P.airport.stroke });
    mergePaint(s, 'aeroway_taxiway', { 'line-color': P.airport.stroke });

    /* 7. 河線（riverline）；稍後搬到水體填充之上 */
    mergePaint(s, 'waterway_river', { 'line-color': P.riverline });
    mergePaint(s, 'waterway_other', { 'line-color': P.riverline });
    mergePaint(s, 'waterway_tunnel', { 'line-color': P.riverline });
    var waterwayIds = ['waterway_tunnel', 'waterway_river', 'waterway_other'];
    var waterwayLayers = s.layers.filter(function (l) {
      return waterwayIds.indexOf(l.id) >= 0;
    });
    s.layers = s.layers.filter(function (l) {
      return waterwayIds.indexOf(l.id) < 0;
    });

    /* 8. 水體：海／河／運河／湖／通用水體，填充同為淺青綠 */
    var waterGroup = [
      waterFillLayer('water_sea', classIn(WATER_SEA)),
      waterFillLayer('water_river', classIn(WATER_RIVER)),
      waterFillLayer('water_canal', classIn(WATER_CANAL)),
      waterFillLayer('water_lake', classIn(WATER_LAKE)),
      waterFillLayer('water_generic', classNotIn(WATER_ALL)),

      /* 海岸光暈 + 海岸描邊（海描邊同色 #438594） */
      {
        id: 'coastglow', type: 'line', source: SRC, 'source-layer': 'water',
        filter: ['all', NOT_TUNNEL, classIn(WATER_SEA)],
        paint: {
          'line-color': P.coastglow,
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2, 16, 7],
          'line-blur': 3,
          'line-opacity': 0.45
        }
      },
      {
        id: 'coast', type: 'line', source: SRC, 'source-layer': 'water',
        filter: ['all', NOT_TUNNEL, classIn(WATER_SEA)],
        paint: {
          'line-color': P.coast,
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 16, 1.8],
          'line-opacity': 0.95
        }
      },
      /* 河／運河／湖／通用水體描邊 */
      {
        id: 'water_body_stroke', type: 'line', source: SRC, 'source-layer': 'water',
        filter: ['all', NOT_TUNNEL, classNotIn(WATER_SEA)],
        paint: { 'line-color': P.waterStroke, 'line-width': 0.8, 'line-opacity': 0.9 }
      }
    ].concat(waterwayLayers);

    var waterIdx = s.layers.findIndex(function (l) { return l.id === 'water'; });
    if (waterIdx < 0) waterIdx = s.layers.length;
    Array.prototype.splice.apply(s.layers, [waterIdx, 1].concat(waterGroup));

    /* 9. 道路、鐵路：依 OSM 實際 class 上色，不使用內建灰藍 */
    var secondaryOrTertiary = [
      'match', ['get', 'class'], 'tertiary', P.roadTertiary, P.roadSecondary
    ];
    s.layers.forEach(function (l) {
      if (l.type !== 'line') return;
      var id = l.id;
      if (!/^(road|bridge|tunnel)_/.test(id)) return;
      if (/rail/.test(id)) {                       // 鐵路（含轉乘軌道與斜線紋）
        mergePaint(s, id, { 'line-color': P.railway });
      } else if (/casing$/.test(id)) {             // 道路外框改用陸地色
        mergePaint(s, id, { 'line-color': P.land });
      } else if (id.indexOf('motorway') >= 0) {   // 高速
        mergePaint(s, id, { 'line-color': P.roadMotorway });
      } else if (id.indexOf('trunk_primary') >= 0) { // 一級路
        mergePaint(s, id, { 'line-color': P.roadPrimary });
      } else if (id.indexOf('secondary_tertiary') >= 0) { // 二級／三級路
        mergePaint(s, id, { 'line-color': secondaryOrTertiary });
      } else {                                     // 其餘一般道路
        mergePaint(s, id, { 'line-color': P.road });
      }
    });

    /* 10. 行政界線：沿用 OSM 資料，只把內建色改成中性山脊色 */
    ['boundary_3', 'boundary_2', 'boundary_disputed'].forEach(function (id) {
      mergePaint(s, id, { 'line-color': P.ridge, 'line-opacity': 0.55 });
    });

    /* 11. 建築物：調色板未另列，沿用中性機場色，避免內建灰藍 */
    mergePaint(s, 'building', {
      'fill-color': P.airport.fill,
      'fill-outline-color': P.airport.stroke
    });
    mergePaint(s, 'building-3d', {
      'fill-extrusion-color': P.airport.fill,
      'fill-extrusion-opacity': 0.85,
      /* 上游直接取 render_height／render_min_height，部分要素為 null 會跳出警告 */
      'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
      'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 0]
    });

    /* 12. 山脊（OSM cliff 線）與山峰（OSM peak 點） */
    insertBefore(s, 'waterway_line_label', [
      {
        id: 'ridge', type: 'line', source: SRC, 'source-layer': 'mountain_peak',
        filter: ['all', classIn(['cliff', 'ridge']),
          ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false]],
        paint: { 'line-color': P.ridge, 'line-width': 1.2, 'line-opacity': 0.8 }
      },
      {
        id: 'peak', type: 'circle', source: SRC, 'source-layer': 'mountain_peak',
        filter: ['all', classIn(['peak']),
          ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false]],
        paint: {
          'circle-radius': 3.5,
          'circle-color': P.peak.fill,
          'circle-stroke-color': P.peak.stroke,
          'circle-stroke-width': 1.2
        }
      }
    ]);

    /* 13. 所有標籤文字 */
    s.layers.forEach(function (l) {
      if (l.type !== 'symbol') return;
      var p = l.paint || {};
      if ('text-color' in p) p['text-color'] = P.label;
      if ('text-halo-color' in p || 'text-halo-width' in p) {
        p['text-halo-color'] = P.land;
      }
      l.paint = p;
    });

    /* 14. POI 疊加層：第一版預設關閉 */
    POI_LAYERS.forEach(function (id) { hideLayer(s, id); });

    /* 15. 來源歸屬（不顯示內建控制項，改用頁面上精確文字） */
    if (s.sources[SRC]) s.sources[SRC].attribution = ATTRIBUTION;

    /* 預設過渡（MapLibre 5 用 stylesheet.transition） */
    s.transition = { duration: 700, delay: 0 };

    return s;
  }

  /* 供除錯／檢視使用：可取出實際套用配色後的樣式物件 */
  window.MAP_BUILD_STYLE = buildStyle;

  /* ------------------------------------------------------------------ */
  /* 圖例                                                                */
  /* ------------------------------------------------------------------ */
  function buildLegend() {
    var box = document.getElementById('legend-body');
    box.replaceChildren();
    var items = [
      { name: '陸地／背景', fill: P.land },
      { name: '水體', fill: P.waterFill, stroke: P.seaStroke },
      { name: '海岸光暈', stroke: P.coastglow },
      { name: '公園', fill: P.park.fill, stroke: P.park.stroke },
      { name: '森林', fill: P.forest.fill, stroke: P.forest.stroke },
      { name: '草地', fill: P.grass.fill, stroke: P.grass.stroke },
      { name: '海灘', fill: P.beach.fill, stroke: P.beach.stroke },
      { name: '灌叢', fill: P.scrub.fill, stroke: P.scrub.stroke },
      { name: '岩石', fill: P.rock.fill, stroke: P.rock.stroke },
      { name: '商業', fill: P.commercial.fill, stroke: P.commercial.stroke },
      { name: '工業', fill: P.industrial.fill, stroke: P.industrial.stroke },
      { name: '機場', fill: P.airport.fill, stroke: P.airport.stroke },
      { name: '山峰', fill: P.peak.fill, stroke: P.peak.stroke },
      { name: '河線', stroke: P.riverline },
      { name: '山脊', stroke: P.ridge },
      { name: '鐵路', stroke: P.railway },
      { name: '一般道路', stroke: P.road },
      { name: '三級路', stroke: P.roadTertiary },
      { name: '二級路', stroke: P.roadSecondary },
      { name: '一級路', stroke: P.roadPrimary },
      { name: '高速', stroke: P.roadMotorway },
      { name: '標籤', stroke: P.label }
    ];
    items.forEach(function (item) {
      var row = document.createElement('div');
      row.className = 'legend-row';
      var sw = document.createElement('span');
      sw.className = 'sw' + (item.fill ? '' : ' line');
      if (item.fill) sw.style.background = item.fill;
      if (item.stroke) {
        sw.style.borderColor = item.stroke;
        sw.style.setProperty('--line', item.stroke);
      }
      var text = document.createElement('span');
      text.textContent = item.name;
      row.appendChild(sw);
      row.appendChild(text);
      box.appendChild(row);
    });
  }

  /* ------------------------------------------------------------------ */
  /* 啟動                                                                */
  /* ------------------------------------------------------------------ */
  function fatal(message) {
    var el = document.getElementById('fatal');
    el.textContent = message;
    el.hidden = false;
    document.getElementById('loading').hidden = true;
  }


  /* ------------------------------------------------------------------ */
  /* 圖層組定義                                                          */
  /* ------------------------------------------------------------------ */
  var GROUP_ORDER = ['terrain', 'water', 'green', 'zones', 'buildings', 'streets'];

  var LAYER_GROUPS = {
    terrain: [
      'background', 'landuse_residential', 'landuse_pitch', 'landuse_track',
      'landuse_cemetery', 'landuse_hospital', 'landuse_school',
      'landcover_sand', 'landcover_rock', 'landcover_wetland', 'ridge', 'peak'
    ],
    water: [
      'water_sea', 'water_river', 'water_canal', 'water_lake', 'water_generic',
      'coastglow', 'coast', 'water_body_stroke',
      'waterway_river', 'waterway_other', 'waterway_tunnel',
      'waterway_line_label', 'water_name_point_label', 'water_name_line_label'
    ],
    green: [
      'park', 'park_outline', 'landcover_wood', 'landcover_grass', 'landcover_scrub'
    ],
    zones: [
      'landuse_commercial', 'landuse_industrial',
      'aeroway_fill', 'aeroway_runway', 'aeroway_taxiway'
    ],
    buildings: [
      'building', 'building-3d',
      'msc-podium', 'msc-volumes', 'msc-label'
    ],
    streets: null /* filled dynamically with road/bridge/tunnel/rail ids */
  };

  /* 分拆垂直堆疊（米）：板厚＋間距，關閉時全部歸零 */
  var STACK = {
    terrain:   { base: 0,   top: 35 },
    water:     { base: 110, top: 145 },
    green:     { base: 220, top: 255 },
    zones:     { base: 330, top: 365 },
    buildings: { base: 440, top: 440 }, /* 建築高度另加 render_height */
    streets:   { base: 620, top: 655 }
  };
  var STACK_GAP_ANIM_MS = 900;

  var BOARD_IDS = {
    terrain: 'xboard-terrain',
    water: 'xboard-water',
    green: 'xboard-green',
    zones: 'xboard-zones',
    streets: 'xboard-streets'
  };

  var state = {
    group: 'all',
    deconstruct: false,
    roadBoardReady: false
  };

  function collectStreetLayerIds(map) {
    var ids = [];
    var style = map.getStyle();
    if (!style || !style.layers) return ids;
    style.layers.forEach(function (l) {
      var id = l.id;
      if (/^(road|bridge|tunnel)_/.test(id) || id === 'road_area_pattern') ids.push(id);
    });
    return ids;
  }

  function setLayerVisibility(map, id, visible) {
    if (!map.getLayer(id)) return;
    map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
  }

  function setLayerOpacity(map, id, opacity) {
    if (!map.getLayer(id)) return;
    var layer = map.getLayer(id);
    var t = layer.type;
    try {
      if (t === 'fill') map.setPaintProperty(id, 'fill-opacity', opacity);
      else if (t === 'line') map.setPaintProperty(id, 'line-opacity', opacity);
      else if (t === 'fill-extrusion') map.setPaintProperty(id, 'fill-extrusion-opacity', opacity);
      else if (t === 'circle') map.setPaintProperty(id, 'circle-opacity', opacity);
      else if (t === 'symbol') {
        map.setPaintProperty(id, 'text-opacity', opacity);
        map.setPaintProperty(id, 'icon-opacity', opacity);
      } else if (t === 'background') {
        /* background 無 opacity；略過 */
      }
    } catch (e) { /* 某些屬性未必存在 */ }
  }

  function applyGroupFocus(map) {
    var g = state.group;
    var streets = LAYER_GROUPS.streets || collectStreetLayerIds(map);
    LAYER_GROUPS.streets = streets;

    var allIds = [];
    GROUP_ORDER.forEach(function (key) {
      (LAYER_GROUPS[key] || []).forEach(function (id) { allIds.push(id); });
    });

    var flatFade = state.deconstruct ? 0.05 : 1;
    var streetFade = state.deconstruct ? 0.08 : 1;
    var isFlat = {
      park:1, landcover_wood:1, landcover_grass:1, landcover_scrub:1,
      landcover_sand:1, landcover_rock:1, landcover_wetland:1,
      landuse_residential:1, landuse_commercial:1, landuse_industrial:1,
      aeroway_fill:1,
      water_sea:1, water_river:1, water_canal:1, water_lake:1, water_generic:1
    };

    function opacityFor(id, full) {
      if (streets.indexOf(id) >= 0) return streetFade * full;
      if (isFlat[id]) return flatFade * full;
      if (id === 'building-3d' || id === 'msc-volumes' || id === 'msc-podium') return 0.85 * full;
      return full;
    }

    /* 全部：恢復可見；分拆開啟時平面層保持淡化 */
    if (g === 'all') {
      allIds.forEach(function (id) {
        if (id === 'background') return;
        setLayerVisibility(map, id, true);
        setLayerOpacity(map, id, opacityFor(id, 1));
      });
      return;
    }

    /* 單組：該組全顯；地形弱化保留定位；其他組隱藏 */
    GROUP_ORDER.forEach(function (key) {
      var ids = LAYER_GROUPS[key] || [];
      ids.forEach(function (id) {
        if (id === 'background') return;
        if (key === g) {
          setLayerVisibility(map, id, true);
          setLayerOpacity(map, id, opacityFor(id, 1));
        } else if (key === 'terrain') {
          setLayerVisibility(map, id, true);
          setLayerOpacity(map, id, opacityFor(id, 0.22));
        } else {
          setLayerVisibility(map, id, false);
        }
      });
    });
  }

  /* ---- 道路緩衝板（米制近似；唔用像素 translate） ---- */
  function destPoint(lon, lat, eastM, northM) {
    return [
      lon + eastM / (111320 * Math.cos(lat * Math.PI / 180)),
      lat + northM / 110540
    ];
  }

  function bufferLineString(coords, halfWidthM) {
    if (!coords || coords.length < 2) return null;
    var left = [];
    var right = [];
    for (var i = 0; i < coords.length - 1; i++) {
      var a = coords[i];
      var b = coords[i + 1];
      var dx = (b[0] - a[0]) * (111320 * Math.cos(a[1] * Math.PI / 180));
      var dy = (b[1] - a[1]) * 110540;
      var len = Math.sqrt(dx * dx + dy * dy) || 1;
      var nx = -dy / len;
      var ny = dx / len;
      var e = nx * halfWidthM;
      var n = ny * halfWidthM;
      if (i === 0) {
        left.push(destPoint(a[0], a[1], e, n));
        right.push(destPoint(a[0], a[1], -e, -n));
      }
      left.push(destPoint(b[0], b[1], e, n));
      right.push(destPoint(b[0], b[1], -e, -n));
    }
    var ring = left.concat(right.reverse());
    ring.push(ring[0]);
    return ring;
  }

  function buildRoadBoardGeoJSON(map) {
    var feats = [];
    var seen = {};
    var classesOk = {
      motorway: 9, trunk: 8, primary: 7, secondary: 6, tertiary: 5,
      minor: 4, street: 4, service: 3, path: 2, track: 2, rail: 4, transit: 4
    };
    try {
      var raw = map.querySourceFeatures(SRC, { sourceLayer: 'transportation' }) || [];
      raw.forEach(function (f) {
        if (!f.geometry) return;
        var cls = (f.properties && f.properties.class) || 'minor';
        var half = classesOk[cls];
        if (!half) return;
        var key = (f.properties && (f.properties.osm_id || f.properties.id)) ||
          JSON.stringify(f.geometry.coordinates[0]);
        if (seen[key]) return;
        seen[key] = 1;
        var geom = f.geometry;
        var lines = geom.type === 'LineString' ? [geom.coordinates]
          : geom.type === 'MultiLineString' ? geom.coordinates : [];
        lines.forEach(function (line) {
          if (line.length < 2) return;
          var ring = bufferLineString(line, half);
          if (!ring || ring.length < 4) return;
          feats.push({
            type: 'Feature',
            properties: { class: cls },
            geometry: { type: 'Polygon', coordinates: [ring] }
          });
        });
      });
    } catch (err) {
      console.warn('[地圖] 道路板建立失敗：', err);
    }
    return { type: 'FeatureCollection', features: feats };
  }

  function ensureDeconstructBoards(map) {
    /* 地形／水／綠／區域：由矢量瓦片面狀層擠出板 */
    var boards = [
      {
        id: BOARD_IDS.terrain,
        sourceLayer: 'landuse',
        filter: classIn(['residential', 'suburb', 'neighbourhood', 'quarter',
          'cemetery', 'school', 'hospital', 'pitch', 'track', 'garages']),
        color: P.land
      },
      {
        id: BOARD_IDS.water,
        sourceLayer: 'water',
        filter: null,
        color: P.waterFill
      },
      {
        id: BOARD_IDS.green,
        sourceLayer: 'landcover',
        filter: classIn(['wood', 'forest', 'grass', 'farmland', 'meadow',
          'garden', 'allotments', 'scrub', 'heath', 'park']),
        color: P.park.fill
      },
      {
        id: BOARD_IDS.zones,
        sourceLayer: 'landuse',
        filter: classIn(['commercial', 'retail', 'industrial', 'railway',
          'military', 'quarry', 'utilities']),
        color: P.commercial.fill
      }
    ];

    if (!map.getSource('land-plate')) {
      map.addSource('land-plate', { type: 'geojson', data: 'data/land-plate.geojson' });
    }
    if (!map.getLayer('xboard-terrain-plate')) {
      map.addLayer({
        id: 'xboard-terrain-plate',
        type: 'fill-extrusion',
        source: 'land-plate',
        layout: { visibility: 'none' },
        paint: {
          'fill-extrusion-color': P.land,
          'fill-extrusion-opacity': 0.9,
          'fill-extrusion-base': 0,
          'fill-extrusion-height': 0
        }
      });
    }

    boards.forEach(function (b) {
      if (map.getLayer(b.id)) return;
      var layer = {
        id: b.id,
        type: 'fill-extrusion',
        source: SRC,
        'source-layer': b.sourceLayer,
        layout: { visibility: 'none' },
        paint: {
          'fill-extrusion-color': b.color,
          'fill-extrusion-opacity': 0.88,
          'fill-extrusion-base': 0,
          'fill-extrusion-height': 0
        }
      };
      if (b.filter) layer.filter = b.filter;
      map.addLayer(layer);
    });

    /* 綠地板再補 park 源（若有） */
    if (!map.getLayer('xboard-green-park')) {
      map.addLayer({
        id: 'xboard-green-park',
        type: 'fill-extrusion',
        source: SRC,
        'source-layer': 'park',
        layout: { visibility: 'none' },
        paint: {
          'fill-extrusion-color': P.forest.fill,
          'fill-extrusion-opacity': 0.88,
          'fill-extrusion-base': 0,
          'fill-extrusion-height': 0
        }
      });
    }

    if (!map.getSource('road-boards')) {
      map.addSource('road-boards', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] }
      });
    }
    if (!map.getLayer(BOARD_IDS.streets)) {
      map.addLayer({
        id: BOARD_IDS.streets,
        type: 'fill-extrusion',
        source: 'road-boards',
        layout: { visibility: 'none' },
        paint: {
          'fill-extrusion-color': P.roadPrimary,
          'fill-extrusion-opacity': 0.9,
          'fill-extrusion-base': 0,
          'fill-extrusion-height': 0
        }
      });
    }
  }

  function refreshRoadBoard(map) {
    var data = buildRoadBoardGeoJSON(map);
    if (map.getSource('road-boards')) {
      map.getSource('road-boards').setData(data);
      state.roadBoardReady = data.features.length > 0;
    }
  }

  var _stackAnim = null;

  function setBoardStack(map, on) {
    var boardKeys = [
      [BOARD_IDS.terrain, 'terrain'],
      ['xboard-terrain-plate', 'terrain'],
      [BOARD_IDS.water, 'water'],
      [BOARD_IDS.green, 'green'],
      ['xboard-green-park', 'green'],
      [BOARD_IDS.zones, 'zones'],
      [BOARD_IDS.streets, 'streets']
    ];

    var items = [];
    boardKeys.forEach(function (pair) {
      var id = pair[0];
      var key = pair[1];
      if (!map.getLayer(id)) return;
      var s = STACK[key];
      var fromBase = Number(map.getPaintProperty(id, 'fill-extrusion-base')) || 0;
      var fromTop = Number(map.getPaintProperty(id, 'fill-extrusion-height')) || 0;
      items.push({
        id: id,
        fromBase: fromBase,
        fromTop: fromTop,
        toBase: on ? s.base : 0,
        toTop: on ? s.top : 0
      });
      if (on) map.setLayoutProperty(id, 'visibility', 'visible');
    });

    var bBaseFrom = 0;
    var bBaseTo = on ? STACK.buildings.base : 0;
    /* 讀唔到表達式數值時，由 0／目標起跳 */
    if (!on) bBaseFrom = STACK.buildings.base;

    function applyBuildingBase(base) {
      if (map.getLayer('building-3d')) {
        if (base > 0.5) {
          map.setPaintProperty('building-3d', 'fill-extrusion-base',
            ['+', base, ['coalesce', ['get', 'render_min_height'], 0]]);
          map.setPaintProperty('building-3d', 'fill-extrusion-height',
            ['+', base, ['coalesce', ['get', 'render_height'], 0]]);
        } else {
          map.setPaintProperty('building-3d', 'fill-extrusion-base',
            ['coalesce', ['get', 'render_min_height'], 0]);
          map.setPaintProperty('building-3d', 'fill-extrusion-height',
            ['coalesce', ['get', 'render_height'], 0]);
        }
      }
      ['msc-podium', 'msc-volumes'].forEach(function (id) {
        if (!map.getLayer(id)) return;
        if (base > 0.5) {
          map.setPaintProperty(id, 'fill-extrusion-base',
            ['+', base, ['coalesce', ['get', 'base'], 0]]);
          map.setPaintProperty(id, 'fill-extrusion-height',
            ['+', base, ['coalesce', ['get', 'height'], 0]]);
        } else {
          map.setPaintProperty(id, 'fill-extrusion-base', ['coalesce', ['get', 'base'], 0]);
          map.setPaintProperty(id, 'fill-extrusion-height', ['coalesce', ['get', 'height'], 0]);
        }
      });
      if (map.getLayer('msc-label')) {
        map.setLayoutProperty('msc-label', 'text-offset', base > 0.5 ? [0, -2.5] : [0, -1.2]);
      }
    }

    /* 分拆時淡化平面填色／道路線 */
    var flatIds = [
      'park', 'landcover_wood', 'landcover_grass', 'landcover_scrub',
      'landcover_sand', 'landcover_rock', 'landcover_wetland',
      'landuse_residential', 'landuse_commercial', 'landuse_industrial',
      'aeroway_fill',
      'water_sea', 'water_river', 'water_canal', 'water_lake', 'water_generic'
    ];
    flatIds.forEach(function (id) {
      if (!map.getLayer(id)) return;
      setLayerOpacity(map, id, on ? 0.05 : 1);
    });
    var streetIds = LAYER_GROUPS.streets || collectStreetLayerIds(map);
    streetIds.forEach(function (id) {
      if (!map.getLayer(id)) return;
      setLayerOpacity(map, id, on ? 0.08 : 1);
    });

    if (_stackAnim) cancelAnimationFrame(_stackAnim);
    var t0 = performance.now();
    function ease(u) {
      return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    }
    function tick(now) {
      var u = Math.min(1, (now - t0) / STACK_GAP_ANIM_MS);
      var e = ease(u);
      items.forEach(function (it) {
        if (!map.getLayer(it.id)) return;
        var b = it.fromBase + (it.toBase - it.fromBase) * e;
        var h = it.fromTop + (it.toTop - it.fromTop) * e;
        map.setPaintProperty(it.id, 'fill-extrusion-base', b);
        map.setPaintProperty(it.id, 'fill-extrusion-height', h);
      });
      var bb = bBaseFrom + (bBaseTo - bBaseFrom) * e;
      applyBuildingBase(bb);
      if (u < 1) {
        _stackAnim = requestAnimationFrame(tick);
      } else {
        _stackAnim = null;
        if (!on) {
          items.forEach(function (it) {
            if (map.getLayer(it.id)) map.setLayoutProperty(it.id, 'visibility', 'none');
          });
          applyBuildingBase(0);
        }
      }
    }
    _stackAnim = requestAnimationFrame(tick);
  }

  function setDeconstruct(map, on) {
    /* 第二輪：進入工作室舞台（studio.js），唔再原地抬高海港地圖 */
    state.deconstruct = !!on;
    if (!window.MapStudio) {
      console.warn('[地圖] studio.js 未載入');
      return;
    }
    if (state.deconstruct) {
      MapStudio.enter(map);
    } else {
      MapStudio.exit();
      applyGroupFocus(map);
    }
  }

  window.MAP_STUDIO_ON_EXIT = function () {
    state.deconstruct = false;
    document.getElementById('deconstructToggle').checked = false;
    document.getElementById('deconstructBtn').classList.remove('active');
    applyGroupFocus(mapRef || window.MAP);
  };

  var mapRef = null;

  /* ------------------------------------------------------------------ */
  /* 澳門科學館立體                                                      */
  /* ------------------------------------------------------------------ */
  function addMacaoScienceCenter(map) {
    map.addSource('msc-volumes', {
      type: 'geojson',
      data: 'data/msc-volumes.geojson'
    });

    map.addLayer({
      id: 'msc-podium',
      type: 'fill-extrusion',
      source: 'msc-volumes',
      filter: ['==', ['get', 'part'], 'podium'],
      paint: {
        'fill-extrusion-color': '#C9C3B6',
        'fill-extrusion-opacity': 0.75,
        'fill-extrusion-base': ['get', 'base'],
        'fill-extrusion-height': ['get', 'height']
      }
    });

    map.addLayer({
      id: 'msc-volumes',
      type: 'fill-extrusion',
      source: 'msc-volumes',
      filter: ['!=', ['get', 'part'], 'podium'],
      paint: {
        'fill-extrusion-color': [
          'match', ['get', 'part'],
          'exhibition_cone', '#E6D9B8',
          'exhibition_cap', '#F3EBD2',
          'planetarium', '#A8B88A',
          'planetarium_dome', '#8A9A6A',
          'multipurpose', '#C9A86B',
          '#D8D2C4'
        ],
        'fill-extrusion-opacity': 0.96,
        'fill-extrusion-base': ['get', 'base'],
        'fill-extrusion-height': ['get', 'height']
      }
    });

    map.addLayer({
      id: 'msc-label',
      type: 'symbol',
      source: 'msc-volumes',
      filter: ['all', ['==', ['get', 'part'], 'exhibition_cone'], ['==', ['get', 'level'], 0]],
      layout: {
        'text-field': '澳門科學館',
        'text-size': 13,
        'text-font': ['Noto Sans Regular'],
        'text-offset': [0, -1.2],
        'text-anchor': 'bottom',
        'text-allow-overlap': true
      },
      paint: {
        'text-color': P.label,
        'text-halo-color': P.land,
        'text-halo-width': 1.4
      }
    });

    /* 遮蔽 OSM 扁平 building／building-3d（同座跡印） */
    hideOsmScienceCenterFlat(map);
  }

  function hideOsmScienceCenterFlat(map) {
    var nameban = [
      '澳門科學館', 'Macau Science Centre', 'Macao Science Center',
      'Macau Science Center', 'Macao Science Centre'
    ];
    function andNotName(existing) {
      var notName = ['!', ['in', ['downcase', ['coalesce', ['get', 'name'], '']],
        ['literal', nameban.map(function (s) { return s.toLowerCase(); })]]];
      /* OpenMapTiles 亦可能用 name_en */
      var notEn = ['!', ['in', ['downcase', ['coalesce', ['get', 'name_en'], '']],
        ['literal', ['macau science centre', 'macao science center', 'macau science center', 'macao science centre']]]];
      var excl = ['all', notName, notEn];
      if (!existing || existing.length === 0) return excl;
      return ['all', existing, excl];
    }

    ['building', 'building-3d'].forEach(function (id) {
      if (!map.getLayer(id)) return;
      var prev = map.getFilter(id);
      try {
        map.setFilter(id, andNotName(prev));
      } catch (e) {
        console.warn('[地圖] 無法過濾科學館扁平建築：', e);
      }
    });

    /* 再加一層同範圍的透明「挖空」不需要；若瓦片無名，扁平塊可能仍在。
       以 podium＋volumes 蓋上去；0 高扁平仍可能露邊，故把視窗附近
       building-3d 以幾何近似再濾一次做唔到，改為接受少量殘邊並喺筆記說明。 */
  }

  /* ------------------------------------------------------------------ */
  /* 啟動                                                                */
  /* ------------------------------------------------------------------ */
  function fatal(message) {
    var el = document.getElementById('fatal');
    el.textContent = message;
    el.hidden = false;
    document.getElementById('loading').hidden = true;
  }

  function start() {
    if (!window.maplibregl) {
      fatal('未能載入 MapLibre GL JS，請檢查網絡連線後重新整理頁面。');
      return;
    }
    if (!window.OFM_LIBERTY_STYLE || !window.MAP_PALETTE) {
      fatal('樣式或調色板檔案未能載入，請確認 palette.js 與 style.js 與本頁在同一資料夾。');
      return;
    }

    var style;
    try {
      style = buildStyle();
    } catch (err) {
      fatal('建立地圖樣式時發生錯誤：' + err.message);
      return;
    }
    window.MAP_STYLE = style;

    var map = new maplibregl.Map({
      container: 'map',
      style: style,
      center: INITIAL_VIEW.center,
      zoom: INITIAL_VIEW.zoom,
      bearing: INITIAL_VIEW.bearing,
      pitch: INITIAL_VIEW.pitch,
      attributionControl: false,
      antialias: true,
      maxZoom: 19
    });
    window.MAP = map;
    mapRef = map;
    if (window.MapStudio) MapStudio.bindUi(map);
    AtelierUI.bind(map);
    AtelierSearch.bind(map);

    document.getElementById('attribution').textContent = ATTRIBUTION;

    map.on('load', function () {
      document.getElementById('loading').hidden = true;
      LAYER_GROUPS.streets = collectStreetLayerIds(map);
      addMacaoScienceCenter(map);
      AtelierAppearance.bind(map);
      AtelierUI.mapReady();
    });
    map.on('error', function (e) {
      if (e && e.error) console.warn('[地圖] 載入提示：', e.error.message || e.error);
    });

    document.getElementById('zoomIn').addEventListener('click', function () { map.zoomIn(); });
    document.getElementById('zoomOut').addEventListener('click', function () { map.zoomOut(); });
    document.getElementById('reset').addEventListener('click', function () {
      map.easeTo({
        center: INITIAL_VIEW.center,
        zoom: INITIAL_VIEW.zoom,
        bearing: INITIAL_VIEW.bearing,
        pitch: INITIAL_VIEW.pitch,
        duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 800
      });
      window.ATELIER_LOCATION = '澳門科學館';
      document.getElementById('currentPlace').textContent = window.ATELIER_LOCATION;
      document.dispatchEvent(new CustomEvent('atelier:location', { detail: { name: window.ATELIER_LOCATION } }));
      syncPitch(INITIAL_VIEW.pitch);
    });

    var pitchSlider = document.getElementById('pitch');
    var pitchValue = document.getElementById('pitchValue');
    function syncPitch(v) {
      pitchSlider.value = String(Math.round(v));
      pitchValue.textContent = Math.round(v) + '°';
    }
    pitchSlider.addEventListener('input', function () {
      map.setPitch(Number(this.value));
      pitchValue.textContent = this.value + '°';
    });
    map.on('pitch', function () { syncPitch(map.getPitch()); });
    map.on('moveend', function () { syncPitch(map.getPitch()); });
    syncPitch(INITIAL_VIEW.pitch);

    document.getElementById('poiToggle').addEventListener('change', function () {
      var visible = this.checked ? 'visible' : 'none';
      POI_LAYERS.forEach(function (id) {
        if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible);
      });
    });

    var legend = document.getElementById('legend');
    document.getElementById('legendToggle').addEventListener('change', function () {
      legend.hidden = !this.checked;
    });
    buildLegend();
    document.addEventListener('atelier:appearance', buildLegend);

    /* 圖層組 */
    var chips = document.querySelectorAll('.atlas-bar .chip');
    chips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        chips.forEach(function (c) { c.classList.remove('active'); c.setAttribute('aria-pressed', 'false'); });
        chip.classList.add('active');
        chip.setAttribute('aria-pressed', 'true');
        state.group = chip.getAttribute('data-group') || 'all';
        applyGroupFocus(map);
      });
    });

    function toggleDeconstruct() {
      setDeconstruct(map, !state.deconstruct);
    }
    document.getElementById('deconstructBtn').addEventListener('click', toggleDeconstruct);
    document.getElementById('deconstructToggle').addEventListener('change', function () {
      setDeconstruct(map, this.checked);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
