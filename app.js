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

  /* 初始相機：數值必須精確使用指定值 */
  var INITIAL_VIEW = {
    center: [113.55495697091533, 22.187275475472518],
    zoom: 14.674781404588755,
    bearing: 0,
    pitch: 35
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

    return s;
  }

  /* 供除錯／檢視使用：可取出實際套用配色後的樣式物件 */
  window.MAP_BUILD_STYLE = buildStyle;

  /* ------------------------------------------------------------------ */
  /* 圖例                                                                */
  /* ------------------------------------------------------------------ */
  var LEGEND_ITEMS = [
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

  function buildLegend() {
    var box = document.getElementById('legend-body');
    LEGEND_ITEMS.forEach(function (item) {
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

    /* 歸屬說明：內容精確，固定顯示 */
    document.getElementById('attribution').textContent = ATTRIBUTION;

    map.on('load', function () {
      document.getElementById('loading').hidden = true;
    });
    map.on('error', function (e) {
      /* 單一瓦片載入失敗不應令整張地圖空白，只記錄於主控台 */
      if (e && e.error) console.warn('[地圖] 載入提示：', e.error.message || e.error);
    });

    /* 控制項（繁體中文） */
    document.getElementById('zoomIn').addEventListener('click', function () { map.zoomIn(); });
    document.getElementById('zoomOut').addEventListener('click', function () { map.zoomOut(); });
    document.getElementById('reset').addEventListener('click', function () {
      map.easeTo({
        center: INITIAL_VIEW.center,
        zoom: INITIAL_VIEW.zoom,
        bearing: INITIAL_VIEW.bearing,
        pitch: INITIAL_VIEW.pitch,
        duration: 800
      });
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
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
