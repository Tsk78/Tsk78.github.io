// Plain-script safety net for the 3D world. Runs before (and independently
// of) js/main.js, so the portfolio stays reachable when WebGL is missing, the
// world is slow to load, or a module fails.
(function () {
  var simple = document.getElementById('simple');
  var msg = document.getElementById('simple-msg');
  var loader = document.getElementById('loader');
  var closeBtn = document.getElementById('simple-close');
  var lastFocus = null;

  function hideLoader() { if (loader) { loader.classList.add('done'); setTimeout(function () { if (loader.parentNode) loader.remove(); }, window.__loaderOutMs || 900); } }

  window.showSimple = function (note, opts) {
    opts = opts || {};
    lastFocus = document.activeElement;
    if (note) { msg.textContent = note; msg.hidden = false; }
    simple.hidden = false;
    document.documentElement.classList.add('simple-open');
    // "Back to the world" only makes sense when the world can run
    closeBtn.hidden = !!opts.final;
    if (opts.final) hideLoader();
    var h = document.getElementById('simple-title');
    if (h) h.focus();
    // on a card's address (/#/keyglance): go to that project in the list
    var id = location.hash.slice(1), item = /^\/[\w-]+$/.test(id) && document.getElementById(id);
    if (item) {
      item.scrollIntoView({ block: 'start' });
      var a = item.querySelector('h2, h3 a');
      if (a) a.focus({ preventScroll: true });
    }
  };
  window.hideSimple = function () {
    simple.hidden = true;
    document.documentElement.classList.remove('simple-open');
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  };
  closeBtn.addEventListener('click', window.hideSimple);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !simple.hidden && !closeBtn.hidden) window.hideSimple(); });

  var list = document.getElementById('btn-list');
  if (list) list.addEventListener('click', function () { window.showSimple(); });
  var skip = document.querySelector('.skip-link');
  if (skip) skip.addEventListener('click', function (e) { e.preventDefault(); window.showSimple(); });

  // no WebGL at all: go straight to the plain version
  var gl = null;
  try { var c = document.createElement('canvas'); gl = c.getContext('webgl2') || c.getContext('webgl'); } catch (e) { gl = null; }
  if (!gl) {
    window.__noWebGL = true;
    window.showSimple("This browser can't run the 3D world, so here is the plain version of the portfolio.", { final: true });
    return;
  }

  // slow load: offer the plain version after a while (the loader now holds
  // until the whole valley is in, up to 45 s: js/main.js boot)
  var slowBtn = document.getElementById('loader-simple');
  setTimeout(function () { if (!window.__worldReady && slowBtn) slowBtn.hidden = false; }, 18000);
  if (slowBtn) slowBtn.addEventListener('click', function () { window.showSimple('The world is still loading in the background. You can go back to it once it is ready.'); });
})();
