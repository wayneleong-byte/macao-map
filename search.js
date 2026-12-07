(function (root) {
  'use strict';

  var DEFAULT_ENDPOINT = 'https://nominatim.openstreetmap.org/search';
  var SETTLEMENTS = ['city', 'town', 'village', 'municipality', 'borough'];
  var activeBinding = null;
  var pageClient = null;

  function text(value) { return typeof value === 'string' ? value.trim() : ''; }
  function number(value) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value.trim()))) return NaN;
    return Number(value);
  }
  function normalizeResults(data) {
    if (!Array.isArray(data)) return [];
    var seen = new Set();
    var places = new Set();
    var results = [];
    data.forEach(function (item) {
      if (!item || typeof item !== 'object') return;
      var category = item.category || item.class;
      var kind = item.addresstype || item.type;
      if (SETTLEMENTS.indexOf(kind) < 0) return;
      if (category && category !== 'place' && category !== 'boundary') return;
      if (item.type !== 'administrative' && SETTLEMENTS.indexOf(item.type) < 0) return;
      var lat = number(item.lat), lon = number(item.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return;
      var bounds = null;
      if (item.boundingbox !== undefined) {
        if (!Array.isArray(item.boundingbox) || item.boundingbox.length !== 4) return;
        var b = item.boundingbox.map(number);
        if (!b.every(Number.isFinite) || b[0] < -90 || b[1] > 90 || b[2] < -180 || b[3] > 180 || b[0] > b[1] || b[2] > b[3]) return;
        bounds = [[b[2], b[0]], [b[3], b[1]]];
      }
      var address = item.address || {};
      var details = item.namedetails || {};
      var name = text(details['name:en']) || text(details.name) || text(item.name) || text(address.city) || text(address.town) || text(address.village) || text(address.municipality) || text(address.borough);
      if (!name) return;
      var regions = [];
      var names = new Set([name.toLowerCase()]);
      [address.state || address.region || address.county, address.country].forEach(function (part) {
        part = text(part);
        if (part && !names.has(part.toLowerCase())) { regions.push(part); names.add(part.toLowerCase()); }
      });
      if (!regions.length && text(item.display_name)) {
        text(item.display_name).split(',').slice(1).forEach(function (part) {
          part = part.trim();
          if (part && !names.has(part.toLowerCase())) { regions.push(part); names.add(part.toLowerCase()); }
        });
      }
      var label = name + (regions.length ? ' — ' + regions.join(', ') : '');
      var id = item.osm_type && item.osm_id != null ? item.osm_type + ':' + item.osm_id : (item.place_id != null ? 'place:' + item.place_id : label + ':' + lon + ',' + lat);
      var placeKey = label.toLowerCase() + ':' + lon.toFixed(2) + ',' + lat.toFixed(2);
      if (seen.has(id) || places.has(placeKey)) return;
      seen.add(id);
      places.add(placeKey);
      results.push({ id: id, name: name, label: label, region: regions.join(', '), country: text(address.country), center: [lon, lat], bounds: bounds, type: kind });
    });
    return results.slice(0, 6);
  }

  function abortError() { var error = new Error('搜尋已取消'); error.name = 'AbortError'; return error; }
  function wait(ms, signal) {
    return new Promise(function (resolve, reject) {
      if (signal.aborted) { reject(abortError()); return; }
      var timer = setTimeout(function () { signal.removeEventListener('abort', abort); resolve(); }, ms);
      function abort() { clearTimeout(timer); signal.removeEventListener('abort', abort); reject(abortError()); }
      signal.addEventListener('abort', abort, { once: true });
    });
  }
  function createClient(options) {
    options = options || {};
    var fetcher = options.fetch || function (url, init) { return root.fetch(url, init); };
    var notify = options.onState || function () {};
    var cache = new Map();
    var lastStart = -Infinity;
    var version = 0;
    var active = null;
    function cancel() {
      version++;
      if (active) {
        clearTimeout(active.timeout);
        active.controller.abort();
        active = null;
      }
      notify({ phase: 'idle' });
    }
    function search(query) {
      query = text(query).replace(/\s+/g, ' ');
      var endpoint = typeof options.endpoint === 'function' ? options.endpoint() : options.endpoint || root.ATELIER_GEOCODER_URL || DEFAULT_ENDPOINT;
      var key = endpoint + '\n' + query.toLowerCase();
      if (active && active.key === key) return active.promise;
      cancel();
      if (query.length < 2 || query.length > 120) {
        var invalid = new Error('請輸入 2 至 120 個字元的城市名稱。');
        invalid.code = 'query';
        return Promise.reject(invalid);
      }
      if (cache.has(key)) return Promise.resolve(cache.get(key));
      var token = { key: key, version: version, controller: new AbortController(), timeout: null, timedOut: false };
      active = token;
      token.promise = (async function () {
        try {
          var remaining = lastStart + 1000 - Date.now();
          while (remaining > 0) {
            notify({ phase: 'waiting', waitMs: remaining });
            await wait(remaining, token.controller.signal);
            remaining = lastStart + 1000 - Date.now();
          }
          if (token.version !== version) return null;
          var url = new URL(endpoint, root.location && root.location.href);
          if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('搜尋服務網址無效。');
          url.searchParams.delete('q');
          url.searchParams.set('format', 'jsonv2');
          url.searchParams.set('city', query);
          url.searchParams.set('limit', '6');
          url.searchParams.set('addressdetails', '1');
          url.searchParams.set('namedetails', '1');
          url.searchParams.set('accept-language', 'en');
          notify({ phase: 'loading' });
          lastStart = Date.now();
          token.timeout = setTimeout(function () { token.timedOut = true; token.controller.abort(); }, 12000);
          var response = await fetcher(url.toString(), { signal: token.controller.signal, credentials: 'omit', referrerPolicy: 'strict-origin-when-cross-origin', headers: { Accept: 'application/json' } });
          if (token.version !== version) return null;
          if (!response.ok) {
            var failed = new Error('搜尋服務暫時無法使用。');
            failed.status = response.status;
            throw failed;
          }
          var data = await response.json();
          if (token.version !== version) return null;
          if (!Array.isArray(data)) throw new Error('搜尋服務回傳格式異常。');
          var rows = normalizeResults(data);
          if (cache.size >= 100) cache.delete(cache.keys().next().value);
          cache.set(key, rows);
          return rows;
        } catch (error) {
          if (token.version !== version) return null;
          if (token.timedOut) { var timeout = new Error('搜尋逾時，請重試。'); timeout.code = 'timeout'; throw timeout; }
          if (error.name === 'AbortError') return null;
          throw error;
        } finally {
          clearTimeout(token.timeout);
          if (active === token) { active = null; notify({ phase: 'idle' }); }
        }
      })();
      return token.promise;
    }
    return { search: search, cancel: cancel };
  }
  function flightOptions(result, reduced) {
    return { center: result.center.slice(), zoom: 12.8, duration: reduced ? 0 : 1100, essential: false };
  }
  function selectPlace(map, place, reduced, env) {
    map.flyTo(flightOptions(place, reduced));
    env.ATELIER_LOCATION = place.name;
    return { name: place.name, label: place.label, country: place.country, center: place.center.slice(), type: place.type };
  }

  function createResultOption(doc, place, index) {
    var option = doc.createElement('button');
    option.type = 'button';
    option.tabIndex = -1;
    option.id = 'city-search-option-' + index;
    option.className = 'search-result';
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', 'false');
    option.textContent = place.label;
    return option;
  }

  function bind(map) {
    if (activeBinding && activeBinding.map === map) return activeBinding;
    if (activeBinding) activeBinding.destroy();
    var doc = root.document;
    var form = doc.getElementById('citySearchForm');
    var input = doc.getElementById('citySearch');
    var submit = doc.getElementById('searchSubmit');
    var results = doc.getElementById('searchResults');
    var status = doc.getElementById('searchStatus');
    if (!form || !input || !results || !status) return null;
    var rows = [], selected = -1, revision = 0, renderedRevision = -1;
    var listeners = [];
    function listen(node, type, handler) { node.addEventListener(type, handler); listeners.push([node, type, handler]); }
    if (!pageClient) pageClient = createClient({ onState: function (state) { if (activeBinding) activeBinding.onState(state); } });
    function close() {
      results.hidden = true;
      selected = -1;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
    }
    function invalidate() {
      revision++;
      pageClient.cancel();
      rows = [];
      renderedRevision = -1;
      results.replaceChildren();
      close();
    }
    function highlight(index) {
      selected = index;
      Array.from(results.children).forEach(function (node, i) {
        node.classList.toggle('active', i === index);
        node.setAttribute('aria-selected', String(i === index));
      });
      var node = results.children[index];
      if (node) {
        input.setAttribute('aria-activedescendant', node.id);
        node.scrollIntoView({ block: 'nearest' });
      }
    }
    function choose(index) {
      if (renderedRevision !== revision || !rows[index]) return;
      var place = rows[index];
      var reduced = root.matchMedia('(prefers-reduced-motion: reduce)').matches;
      var detail;
      try { detail = selectPlace(map, place, reduced, root); }
      catch (error) { status.textContent = '地圖尚未準備好，請稍後再選取城市。'; return; }
      var current = doc.getElementById('currentPlace');
      if (current) current.textContent = place.name;
      input.value = place.name;
      invalidate();
      status.textContent = '已前往 ' + place.label + '。';
      doc.dispatchEvent(new root.CustomEvent('atelier:location', { detail: detail }));
      input.focus();
    }
    function render(found) {
      rows = found;
      renderedRevision = revision;
      results.replaceChildren();
      found.forEach(function (place, index) {
        var option = createResultOption(doc, place, index);
        option.addEventListener('mousedown', function (event) { event.preventDefault(); });
        option.addEventListener('click', function () { choose(index); });
        results.appendChild(option);
      });
      results.hidden = !found.length;
      input.setAttribute('aria-expanded', String(!!found.length));
      status.textContent = found.length ? '找到 ' + found.length + ' 個城市。請選擇國家／地區；可用上下鍵及 Enter 確認。資料：OpenStreetMap／Nominatim。' : '找不到符合的城市。請用英文城市名稱重試，例如 London 或 Tokyo。';
    }
    async function run(query) {
      invalidate();
      var ownRevision = revision;
      try {
        var found = await pageClient.search(query);
        if (revision !== ownRevision || found === null) return;
        render(found);
      } catch (error) {
        if (revision !== ownRevision) return;
        close();
        if (error.code === 'query') status.textContent = error.message;
        else if (error.code === 'timeout') status.textContent = '搜尋逾時，位置未變更。請再試一次。';
        else if (error.status === 429) status.textContent = '搜尋服務繁忙，位置未變更。請稍後重試。';
        else status.textContent = '暫時無法連線至城市搜尋服務，位置未變更。請檢查網絡後重試。';
      }
    }
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-controls', results.id);
    input.setAttribute('aria-autocomplete', 'none');
    input.setAttribute('aria-haspopup', 'listbox');
    input.setAttribute('autocomplete', 'off');
    if (!input.hasAttribute('aria-label') && !input.hasAttribute('aria-labelledby') && (!input.labels || !input.labels.length)) input.setAttribute('aria-label', '以英文城市名稱搜尋');
    results.setAttribute('role', 'listbox');
    results.setAttribute('aria-label', '城市搜尋結果（含國家及地區）');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    close();
    listen(form, 'submit', function (event) { event.preventDefault(); run(input.value); });
    listen(input, 'input', function () { invalidate(); status.textContent = '輸入城市名稱後按 Enter 搜尋。'; });
    listen(input, 'keydown', function (event) {
      if (event.isComposing) return;
      if (event.key === 'Escape') { event.preventDefault(); invalidate(); status.textContent = '已關閉搜尋結果。'; return; }
      if (results.hidden || !rows.length) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        var index = selected < 0 ? (event.key === 'ArrowDown' ? 0 : rows.length - 1) : (selected + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
        highlight(index);
      } else if (event.key === 'Enter' && selected >= 0) { event.preventDefault(); choose(selected); }
    });
    doc.querySelectorAll('[data-city-query]').forEach(function (button) {
      listen(button, 'click', function (event) {
        event.preventDefault();
        input.value = button.getAttribute('data-city-query') || '';
        input.focus();
        run(input.value);
      });
    });
    listen(doc, 'click', function (event) {
      var path = event.composedPath();
      if (!path.includes(form) && !path.includes(results)) {
        invalidate();
        status.textContent = '';
      }
    });
    listen(doc, 'atelier:view', function (event) {
      if (event.detail && event.detail.view !== 'map') {
        invalidate();
        status.textContent = '';
      }
    });
    listen(doc, 'atelier:location', function (event) {
      if (!event.detail || !event.detail.name) return;
      invalidate();
      var current = doc.getElementById('currentPlace');
      if (current) current.textContent = event.detail.name;
      root.ATELIER_LOCATION = event.detail.name;
    });
    var binding = {
      map: map,
      onState: function (state) {
        var busy = state.phase !== 'idle';
        if (submit) submit.disabled = busy;
        form.setAttribute('aria-busy', String(busy));
        if (state.phase === 'waiting') status.textContent = '請稍候，搜尋服務每秒最多查詢一次。';
        if (state.phase === 'loading') status.textContent = '正在搜尋城市（OpenStreetMap／Nominatim）…';
      },
      destroy: function () {
        invalidate();
        listeners.forEach(function (item) { item[0].removeEventListener(item[1], item[2]); });
        if (map.off) map.off('remove', binding.destroy);
        if (activeBinding === binding) activeBinding = null;
      }
    };
    activeBinding = binding;
    if (map.on) map.on('remove', binding.destroy);
    return binding;
  }
  var api = { bind: bind, normalizeResults: normalizeResults, createClient: createClient, flightOptions: flightOptions, selectPlace: selectPlace, createResultOption: createResultOption };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AtelierSearch = api;
})(typeof window !== 'undefined' ? window : globalThis);
