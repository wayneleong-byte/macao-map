(function (root) {
  'use strict';

  var THEMES = { classic: '經典地圖', antique: '古典羊皮紙', oil: '油畫色彩', blueprint: '建築藍圖', mono: '黑白素描' };
  var LIGHTS = { day: '日光', dusk: '暮色', night: '夜色' };
  var WEATHER = { clear: '晴朗', mist: '薄霧', rain: '細雨', snow: '飄雪' };
  var activeBinding = null;
  var clone = function (value) { return JSON.parse(JSON.stringify(value)); };

  function rgb(hex) {
    if (typeof hex !== 'string' || !/^#[\da-f]{6}$/i.test(hex)) return null;
    return hex.slice(1).match(/../g).map(function (v) { return parseInt(v, 16); });
  }
  function mix(a, b, weight) {
    return a.map(function (v, i) { return v * (1 - weight) + b[i] * weight; });
  }
  function hex(values) {
    return '#' + values.map(function (v) { return Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'); }).join('').toUpperCase();
  }
  function grade(color, theme, light, key) {
    var c = rgb(color);
    if (!c || (theme === 'classic' && light === 'day')) return color;
    var y = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
    var surface = key === 'land' || key === 'waterFill' || /fill$/.test(key);
    if (theme === 'antique') c = mix(c, mix([66, 43, 25], [242, 222, 180], y / 255), 0.88);
    if (theme === 'oil') {
      c = c.map(function (v) { return y * 0.92 + (v - y) * 1.65; });
      if (key === 'land') c = [232, 217, 182];
      if (key === 'waterFill') c = [120, 173, 168];
    }
    if (theme === 'blueprint') {
      c = surface ? mix([14, 36, 58], [38, 74, 104], y / 255) : mix([116, 166, 194], [210, 234, 235], 1 - y / 255);
      if (key === 'waterFill') c = [9, 27, 45];
    }
    if (theme === 'mono') c = [y, y, y];
    if (light === 'dusk') c = mix(c, theme === 'blueprint' ? [90, 60, 98] : [183, 111, 99], surface ? 0.26 : 0.15);
    if (light === 'night') c = surface ? mix(c, [12, 23, 38], 0.84) : mix(c, [118, 151, 163], 0.55);
    return hex(c);
  }
  function composePalette(base, theme, light) {
    theme = Object.hasOwn(THEMES, theme) ? theme : 'classic';
    light = Object.hasOwn(LIGHTS, light) ? light : 'day';
    function walk(obj, path) {
      var result = {};
      Object.keys(obj).forEach(function (key) {
        var name = path ? path + '.' + key : key;
        result[key] = typeof obj[key] === 'object' ? walk(obj[key], name) : grade(obj[key], theme, light, name);
      });
      return result;
    }
    var palette = walk(base, '');
    if (light === 'night' || theme === 'blueprint') palette.label = '#F3F1E7';
    else if (light === 'dusk') palette.label = '#291E28';
    else if (theme === 'antique') palette.label = '#382A20';
    else if (theme === 'oil') palette.label = '#252A22';
    else if (theme === 'mono') palette.label = '#202020';
    return palette;
  }
  function mutatePalette(target, source) {
    Object.keys(source).forEach(function (key) {
      if (source[key] && typeof source[key] === 'object') mutatePalette(target[key], source[key]);
      else target[key] = source[key];
    });
  }
  function replacements(base, next, result) {
    Object.keys(base).forEach(function (key) {
      if (typeof base[key] === 'object') replacements(base[key], next[key], result);
      else result[base[key].toUpperCase()] = next[key];
    });
    return result;
  }
  function recolor(value, colors, theme, light, property) {
    if (Array.isArray(value)) return value.map(function (item) { return recolor(item, colors, theme, light, property); });
    if (value && typeof value === 'object') {
      var result = {};
      Object.keys(value).forEach(function (key) { result[key] = recolor(value[key], colors, theme, light, property); });
      return result;
    }
    if (!rgb(value)) return value;
    return colors[value.toUpperCase()] || grade(value, theme, light, /^(fill|background|circle)-/.test(property) ? 'surface.fill' : 'stroke');
  }
  function lightSpec(light) {
    if (light === 'night') return { anchor: 'map', color: '#BCCFE8', intensity: 0.3, position: [1.5, 330, 35] };
    if (light === 'dusk') return { anchor: 'map', color: '#FFD1A3', intensity: 0.55, position: [1.5, 260, 78] };
    return { anchor: 'map', color: '#FFFFFF', intensity: 0.45, position: [1.5, 160, 35] };
  }
  function createController(map, palette) {
    var original = clone(palette);
    var paints = [];
    (map.getStyle().layers || []).forEach(function (layer) {
      Object.keys(layer.paint || {}).forEach(function (property) {
        if (/-color$/.test(property)) paints.push({ id: layer.id, property: property, value: clone(layer.paint[property]) });
      });
    });
    return {
      set: function (theme, light) {
        theme = Object.hasOwn(THEMES, theme) ? theme : 'classic';
        light = Object.hasOwn(LIGHTS, light) ? light : 'day';
        var next = composePalette(original, theme, light);
        var colors = replacements(original, next, {});
        mutatePalette(palette, next);
        paints.forEach(function (paint) {
          if (!map.getLayer(paint.id)) return;
          var value;
          if (theme === 'classic' && light === 'day') value = clone(paint.value);
          else if (paint.property === 'text-color') value = next.label;
          else if (paint.property === 'text-halo-color') value = next.land;
          else value = recolor(paint.value, colors, theme, light, paint.property);
          map.setPaintProperty(paint.id, paint.property, value);
        });
        map.setLight(lightSpec(light));
        return palette;
      }
    };
  }

  function weatherMode(state) {
    if (state.weather === 'clear' || state.hidden || state.view !== 'map') return 'none';
    return state.reduced ? 'static' : 'animate';
  }
  function createWeather(canvas, env) {
    if (!canvas) return { set: function () {}, destroy: function () {} };
    var doc = env.document;
    var ctx = canvas.getContext('2d');
    if (!ctx) return { set: function () {}, destroy: function () {} };
    var media = env.matchMedia('(prefers-reduced-motion: reduce)');
    var weather = 'clear', view = 'map', frame = null, width = 1, height = 1, particles = [], last = 0;
    var disposed = false;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.pointerEvents = 'none';
    function currentView() {
      if (doc.body.classList.contains('studio-mode')) return 'studio';
      if (doc.body.classList.contains('home-mode')) return 'home';
      return view;
    }
    function mode() { return weatherMode({ weather: weather, view: currentView(), hidden: doc.hidden, reduced: media.matches }); }
    function stop() {
      if (frame !== null) env.cancelAnimationFrame(frame);
      frame = null;
      last = 0;
    }
    function resize() {
      width = Math.max(1, env.innerWidth);
      height = Math.max(1, env.innerHeight);
      var dpr = Math.min(env.devicePixelRatio || 1, 1.5, Math.sqrt(4000000 / (width * height)));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      particles = Array.from({ length: Math.min(110, Math.max(35, Math.round(width * height / 14000))) }, function () {
        return { x: Math.random() * width, y: Math.random() * height, speed: 0.5 + Math.random(), radius: 0.8 + Math.random() * 1.8 };
      });
      refresh();
    }
    function draw(dt, time) {
      ctx.clearRect(0, 0, width, height);
      if (weather === 'mist') {
        ctx.fillStyle = 'rgba(213,226,226,0.07)';
        ctx.fillRect(0, 0, width, height);
        for (var i = 0; i < 5; i++) {
          var x = width * (i / 4) + Math.sin(time / 12000 + i) * width * 0.1;
          var y = height * (0.2 + i * 0.15);
          var radius = Math.max(width * 0.38, height * 0.45);
          var fog = ctx.createRadialGradient(x, y, 0, x, y, radius);
          fog.addColorStop(0, 'rgba(225,235,233,0.19)');
          fog.addColorStop(1, 'rgba(225,235,233,0)');
          ctx.fillStyle = fog;
          ctx.fillRect(0, 0, width, height);
        }
        return;
      }
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(93,136,159,0.55)';
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      particles.forEach(function (p) {
        p.y = (p.y + dt * p.speed * (weather === 'rain' ? 0.58 : 0.043)) % (height + 20);
        p.x = (p.x + dt * (weather === 'rain' ? -0.12 : 0.012) + width) % width;
        ctx.beginPath();
        if (weather === 'rain') {
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - 4, p.y + 13 * p.speed);
          ctx.stroke();
        } else {
          ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          ctx.fill();
        }
      });
    }
    function tick(time) {
      frame = null;
      if (disposed || mode() !== 'animate') return;
      draw(last ? Math.min(40, time - last) : 0, time);
      last = time;
      frame = env.requestAnimationFrame(tick);
    }
    function refresh() {
      stop();
      ctx.clearRect(0, 0, width, height);
      if (disposed || mode() === 'none') return;
      draw(0, 0);
      if (mode() === 'animate') frame = env.requestAnimationFrame(tick);
    }
    function onView(event) { view = event.detail && event.detail.view || 'map'; refresh(); }
    // The class observer also covers the studio's independently controlled view.
    var observer = env.MutationObserver ? new env.MutationObserver(function () {
      if (!doc.body.classList.contains('home-mode') && !doc.body.classList.contains('studio-mode')) view = 'map';
      refresh();
    }) : null;
    if (observer) observer.observe(doc.body, { attributes: true, attributeFilter: ['class'] });
    env.addEventListener('resize', resize);
    doc.addEventListener('visibilitychange', refresh);
    doc.addEventListener('atelier:view', onView);
    media.addEventListener('change', refresh);
    resize();
    return {
      set: function (value) { weather = Object.hasOwn(WEATHER, value) ? value : 'clear'; refresh(); },
      destroy: function () {
        disposed = true;
        stop();
        ctx.clearRect(0, 0, width, height);
        if (observer) observer.disconnect();
        env.removeEventListener('resize', resize);
        doc.removeEventListener('visibilitychange', refresh);
        doc.removeEventListener('atelier:view', onView);
        media.removeEventListener('change', refresh);
      }
    };
  }

  function bind(map) {
    if (activeBinding && activeBinding.map === map) return activeBinding;
    if (activeBinding) activeBinding.destroy();
    var doc = root.document;
    var controller = createController(map, root.MAP_PALETTE);
    var state = {
      theme: Object.hasOwn(THEMES, doc.body.dataset.mapStyle) ? doc.body.dataset.mapStyle : 'classic',
      light: Object.hasOwn(LIGHTS, doc.body.dataset.light) ? doc.body.dataset.light : 'day',
      weather: Object.hasOwn(WEATHER, doc.body.dataset.weather) ? doc.body.dataset.weather : 'clear'
    };
    var effects = createWeather(doc.getElementById('weatherCanvas'), root);
    var listeners = [];
    function render(repaint) {
      if (repaint) controller.set(state.theme, state.light);
      doc.body.dataset.mapStyle = state.theme;
      doc.body.dataset.light = state.light;
      doc.body.dataset.weather = state.weather;
      [['map-style', state.theme], ['light', state.light], ['weather', state.weather]].forEach(function (pair) {
        doc.querySelectorAll('[data-' + pair[0] + ']').forEach(function (button) {
          if (button === doc.body) return;
          var selected = button.getAttribute('data-' + pair[0]) === pair[1];
          button.classList.toggle('active', selected);
          button.setAttribute('aria-pressed', String(selected));
        });
      });
      var caption = doc.getElementById('appearanceCaption');
      if (caption) caption.textContent = THEMES[state.theme] + ' · ' + LIGHTS[state.light] + ' · ' + WEATHER[state.weather] + '（視覺效果，非即時天氣）';
      effects.set(state.weather);
      doc.dispatchEvent(new root.CustomEvent('atelier:appearance', { detail: { theme: state.theme, light: state.light, palette: root.MAP_PALETTE } }));
    }
    [['map-style', 'theme', THEMES], ['light', 'light', LIGHTS], ['weather', 'weather', WEATHER]].forEach(function (item) {
      doc.querySelectorAll('button[data-' + item[0] + ']').forEach(function (button) {
        var handler = function () {
          var value = button.getAttribute('data-' + item[0]);
          if (!Object.hasOwn(item[2], value)) return;
          state[item[1]] = value;
          render(item[1] !== 'weather');
        };
        button.addEventListener('click', handler);
        listeners.push([button, handler]);
      });
    });
    var binding = {
      map: map,
      destroy: function () {
        effects.destroy();
        listeners.forEach(function (pair) { pair[0].removeEventListener('click', pair[1]); });
        if (map.off) map.off('remove', binding.destroy);
        if (activeBinding === binding) activeBinding = null;
      }
    };
    activeBinding = binding;
    if (map.on) map.on('remove', binding.destroy);
    render(true);
    return binding;
  }
  var api = { bind: bind, getPalette: function () { return root.MAP_PALETTE; }, composePalette: composePalette, createController: createController, weatherMode: weatherMode, createWeather: createWeather };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AtelierAppearance = api;
})(typeof window !== 'undefined' ? window : globalThis);
