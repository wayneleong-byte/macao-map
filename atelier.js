(function (global) {
  'use strict';

  var map;
  var ready = false;
  var reduced = global.matchMedia('(prefers-reduced-motion: reduce)');
  var mobile = global.matchMedia('(max-width: 900px)');
  var home = document.getElementById('home');
  var shell = document.getElementById('mapShell');
  var studio = document.getElementById('studio');
  var lastView = 'home';
  var mapControls = document.querySelectorAll('.design-panel button, .design-panel input, .atlas-bar button');

  function publishView(view) {
    if (view === lastView) return;
    lastView = view;
    document.dispatchEvent(new CustomEvent('atelier:view', { detail: { view: view } }));
  }

  function setPanel(open) {
    if (!open && document.getElementById('designPanel').contains(document.activeElement)) {
      document.getElementById('panelToggle').focus({ preventScroll: true });
    }
    document.body.classList.toggle('panel-collapsed', !open);
    document.getElementById('panelToggle').setAttribute('aria-expanded', String(open));
  }

  function showMap() {
    if (global.MapStudio.stopHero) global.MapStudio.stopHero();
    document.body.classList.remove('home-mode');
    home.hidden = true;
    home.inert = true;
    shell.inert = false;
    publishView('map');
    map.resize();
    document.getElementById('citySearch').focus({ preventScroll: true });
  }

  function showHome() {
    if (global.MapStudio.isOn()) global.MapStudio.exit();
    home.hidden = false;
    home.inert = false;
    shell.inert = true;
    document.body.classList.add('home-mode');
    publishView('home');
    document.getElementById('heroPlace').textContent = '此刻，探索 ' + global.ATELIER_LOCATION;
    if (ready && global.MapStudio.startHero) global.MapStudio.startHero(map, document.getElementById('heroCanvas'));
    document.getElementById('enterMap').focus({ preventScroll: true });
  }

  function updateCoordinates() {
    var center = map.getCenter();
    document.getElementById('coordinates').textContent =
      Math.abs(center.lat).toFixed(4) + '° ' + (center.lat >= 0 ? 'N' : 'S') + ' · ' +
      Math.abs(center.lng).toFixed(4) + '° ' + (center.lng >= 0 ? 'E' : 'W');
    document.getElementById('northNeedle').style.transform = 'rotate(' + (-map.getBearing()) + 'deg)';
  }

  function bind(instance) {
    map = instance;
    global.ATELIER_LOCATION = '澳門科學館';
    mapControls.forEach(function (control) { control.disabled = true; });
    document.getElementById('enterMap').addEventListener('click', showMap);
    document.getElementById('skipHome').addEventListener('click', showMap);
    document.getElementById('openHome').addEventListener('click', showHome);
    document.getElementById('panelToggle').addEventListener('click', function () {
      setPanel(document.body.classList.contains('panel-collapsed'));
    });
    setPanel(!mobile.matches);
    mobile.addEventListener('change', function (event) { setPanel(!event.matches); });
    document.getElementById('north').addEventListener('click', function () {
      map.easeTo({ bearing: 0, duration: reduced.matches ? 0 : 500 });
    });
    map.on('moveend', updateCoordinates);
    map.on('rotate', updateCoordinates);
    updateCoordinates();
    new MutationObserver(function () {
      var inStudio = document.body.classList.contains('studio-mode');
      studio.inert = !inStudio;
      shell.inert = inStudio || document.body.classList.contains('home-mode');
      if (inStudio) {
        publishView('studio');
        document.getElementById('studioCanvas').focus({ preventScroll: true });
      } else if (!document.body.classList.contains('home-mode')) {
        if (lastView === 'studio') document.getElementById('deconstructBtn').focus({ preventScroll: true });
        publishView('map');
      }
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      if (global.MapStudio.isOn()) global.MapStudio.exit();
      else if (mobile.matches && !document.body.classList.contains('panel-collapsed')) setPanel(false);
    });
  }

  function mapReady() {
    ready = true;
    mapControls.forEach(function (control) { control.disabled = false; });
    if (document.body.classList.contains('home-mode') && global.MapStudio.startHero) {
      global.MapStudio.startHero(map, document.getElementById('heroCanvas'));
    }
  }

  global.AtelierUI = { bind: bind, mapReady: mapReady };
})(window);
