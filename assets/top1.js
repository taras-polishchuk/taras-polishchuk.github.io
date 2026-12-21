/* Portfolio "Signal": hero flow field, pinned results reel, nav surface, reveals, filters, analytics hooks. No dependencies. */
(function () {
  'use strict';
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var fine = window.matchMedia('(pointer: fine)').matches;
  function track(name, props) { if (window.analytics && analytics.track) analytics.track(name, props || {}); }

  /* ---------- Hero flow: chaos on the left settles into ordered lanes on the right ---------- */
  (function flow() {
    var cv = document.getElementById('flow');
    if (!cv || !cv.getContext) return;
    var ctx = cv.getContext('2d'), hero = cv.parentNode;
    var W = 0, H = 0, dpr = 1, parts = [], lanes = [], t = 0, raf = 0, visible = true, vertical = false;
    var ptr = { x: -9999, y: -9999, on: false };
    function size() {
      var r = hero.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = Math.max(320, r.width); H = Math.max(420, r.height);
      vertical = W < 760;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#0b0b0c'; ctx.fillRect(0, 0, W, H);
      var n = vertical ? 7 : 11, i;
      lanes = [];
      for (i = 0; i < n; i++) lanes.push(vertical ? W * (0.1 + 0.8 * i / (n - 1)) : H * (0.16 + 0.68 * i / (n - 1)));
      var count = Math.round(Math.min(760, Math.max(190, W * H / 1700)));
      parts = [];
      for (i = 0; i < count; i++) parts.push(spawn({}, true));
    }
    function spawn(p, anywhere) {
      var a = anywhere ? Math.random() : -0.04;          /* position along the main axis, 0..1 */
      var c = Math.random();                              /* cross axis, 0..1 */
      if (vertical) { p.x = c * W; p.y = a * H; } else { p.x = a * W; p.y = c * H; }
      p.px = p.x; p.py = p.y;
      p.lane = lanes[(Math.random() * lanes.length) | 0];
      p.sp = 0.55 + Math.random() * 0.9;
      p.hot = Math.random() < 0.17;
      p.w = p.hot ? 2 : (Math.random() < 0.25 ? 1.5 : 0.9);
      p.vx = 0; p.vy = 0;
      return p;
    }
    function smooth(e0, e1, x) { var k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return k * k * (3 - 2 * k); }
    function step() {
      t += 0.0042;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = 'rgba(11,11,12,0.06)';
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i];
        var main = vertical ? p.y / H : p.x / W;
        var order = smooth(0.3, 0.66, main), chaos = 1 - order;
        var ang = (Math.sin(p.x * 0.0105 + t * 6) + Math.cos(p.y * 0.0125 - t * 4.4) + Math.sin((p.x + p.y) * 0.0062 + t * 2.3)) * 1.9;
        var ax = Math.cos(ang) * chaos * 0.42, ay = Math.sin(ang) * chaos * 0.42;
        var drive = (0.16 + order * 0.5) * p.sp;
        if (vertical) { ay += drive * 0.5; ax += (p.lane - p.x) * 0.012 * order; }
        else { ax += drive * 0.5; ay += (p.lane - p.y) * 0.012 * order; }
        if (ptr.on) {
          var dx = p.x - ptr.x, dy = p.y - ptr.y, d2 = dx * dx + dy * dy;
          if (d2 < 26000) { var f = (1 - d2 / 26000) * 1.5, d = Math.sqrt(d2) + 0.01; ax += dx / d * f; ay += dy / d * f; }
        }
        p.vx = (p.vx + ax) * (0.9 - order * 0.05); p.vy = (p.vy + ay) * (0.9 - order * 0.05);
        p.px = p.x; p.py = p.y; p.x += p.vx; p.y += p.vy;
        var alpha = (p.hot ? 0.95 : 0.42) * (0.55 + order * 0.45);
        ctx.strokeStyle = p.hot ? 'rgba(255,91,31,' + alpha + ')' : 'rgba(243,239,230,' + alpha + ')';
        ctx.lineWidth = p.w;
        ctx.beginPath(); ctx.moveTo(p.px, p.py); ctx.lineTo(p.x, p.y); ctx.stroke();
        if (p.x > W + 12 || p.y > H + 12 || p.x < -40 || p.y < -40) spawn(p, false);
      }
    }
    function loop() { raf = 0; if (!visible) return; step(); raf = requestAnimationFrame(loop); }
    function start() { if (!raf && visible && !reduce) raf = requestAnimationFrame(loop); }
    size();
    if (reduce) { for (var k = 0; k < 260; k++) step(); }
    else {
      for (var w = 0; w < 90; w++) step();
      start();
      if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { visible = e[0].isIntersecting; start(); }).observe(hero);
      document.addEventListener('visibilitychange', function () { visible = !document.hidden; start(); });
      hero.addEventListener('pointermove', function (e) { var r = hero.getBoundingClientRect(); ptr.x = e.clientX - r.left; ptr.y = e.clientY - r.top; ptr.on = true; }, { passive: true });
      hero.addEventListener('pointerleave', function () { ptr.on = false; });
    }
    var rt = 0, lastW = window.innerWidth;
    window.addEventListener('resize', function () { if (window.innerWidth === lastW) return; lastW = window.innerWidth; clearTimeout(rt); rt = setTimeout(function () { size(); if (reduce) for (var k = 0; k < 260; k++) step(); }, 180); });
  })();

  /* ---------- Nav surface + chat widget surface flag + mobile dock ---------- */
  var nav = document.querySelector('.nav'), dock = document.querySelector('.dock');
  var darkZones = [].slice.call(document.querySelectorAll('[data-dark]'));
  function inDark(y) { for (var i = 0; i < darkZones.length; i++) { var r = darkZones[i].getBoundingClientRect(); if (y >= r.top && y < r.bottom) return true; } return false; }

  /* ---------- Results reel: vertical scroll drives a horizontal track on desktop ---------- */
  var results = document.getElementById('results'), reel = results && results.querySelector('.reel');
  var reelBar = results && results.querySelector('.reel-bar i'), pinned = false, travel = 0;
  function setupReel() {
    if (!results) return;
    var want = fine && !reduce && window.innerWidth >= 1000 && window.innerHeight >= 620;
    if (want) {
      results.classList.add('pinned'); pinned = true;
      reel.style.transform = 'none';
      travel = Math.max(0, reel.scrollWidth - window.innerWidth);
      results.style.height = (window.innerHeight + travel) + 'px';
    } else {
      results.classList.remove('pinned'); pinned = false; results.style.height = ''; reel.style.transform = '';
    }
  }
  function syncReel() {
    if (!results) return;
    if (pinned) {
      var r = results.getBoundingClientRect();
      var p = travel ? Math.min(1, Math.max(0, -r.top / travel)) : 0;
      reel.style.transform = 'translate3d(' + (-p * travel).toFixed(1) + 'px,0,0)';
      if (reelBar) reelBar.style.transform = 'scaleX(' + (0.12 + 0.88 * p).toFixed(3) + ')';
    }
  }
  if (reel) reel.addEventListener('scroll', function () {
    if (pinned || !reelBar) return;
    var m = reel.scrollWidth - reel.clientWidth;
    reelBar.style.transform = 'scaleX(' + (0.12 + 0.88 * (m ? reel.scrollLeft / m : 0)).toFixed(3) + ')';
  }, { passive: true });

  var ticking = false;
  function sync() {
    ticking = false;
    if (nav) nav.classList.toggle('on-light', !inDark(44));
    document.documentElement.setAttribute('data-surface', inDark(window.innerHeight * 0.6) ? 'dark' : 'light');
    if (dock) dock.classList.toggle('show', window.scrollY > window.innerHeight * 0.7);
    syncReel();
  }
  function req() { if (!ticking) { ticking = true; requestAnimationFrame(sync); } }
  setupReel(); sync();
  window.addEventListener('scroll', req, { passive: true });
  window.addEventListener('resize', function () { setupReel(); req(); });
  window.addEventListener('load', function () { setupReel(); req(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { setupReel(); req(); });

  /* ---------- Reveal on scroll ---------- */
  var items = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.04 });
    items.forEach(function (el) { io.observe(el); });
  } else items.forEach(function (el) { el.classList.add('in'); });

  /* ---------- Count-up for hero numbers (final values are in the HTML) ---------- */
  if (!reduce && 'IntersectionObserver' in window) {
    var cio = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        cio.unobserve(e.target);
        var el = e.target, m = /^(\D*)(\d+)(.*)$/.exec(el.textContent.trim());
        if (!m) return;
        var end = +m[2], t0 = performance.now(), dur = 1300;
        (function tick(now) {
          var k = Math.min(1, (now - t0) / dur), v = Math.round(end * (1 - Math.pow(1 - k, 4)));
          el.textContent = m[1] + v + m[3];
          if (k < 1) requestAnimationFrame(tick);
        })(t0);
      });
    }, { threshold: 0.6 });
    document.querySelectorAll('[data-count]').forEach(function (el) { cio.observe(el); });
  }

  /* ---------- Magnetic primary buttons (desktop) ---------- */
  if (fine && !reduce) document.querySelectorAll('[data-magnet]').forEach(function (b) {
    b.addEventListener('pointermove', function (e) { var r = b.getBoundingClientRect(); b.style.transform = 'translate(' + ((e.clientX - r.left - r.width / 2) * 0.18).toFixed(1) + 'px,' + ((e.clientY - r.top - r.height / 2) * 0.3).toFixed(1) + 'px)'; });
    b.addEventListener('pointerleave', function () { b.style.transform = ''; });
  });

  /* ---------- Work filters ---------- */
  var buttons = document.querySelectorAll('.filters button');
  var cases = document.querySelectorAll('#workGrid .case');
  buttons.forEach(function (b) {
    b.addEventListener('click', function () {
      var f = b.getAttribute('data-filter');
      buttons.forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      cases.forEach(function (c) { var show = f === 'all' || c.getAttribute('data-cat') === f; c.hidden = !show; if (show) c.classList.add('in'); });
      track('work_filter', { filter: f });
    });
  });

  /* ---------- Phones: show six cases first, the rest on demand ---------- */
  var grid = document.getElementById('workGrid');
  if (grid && cases.length > 6 && window.matchMedia('(max-width: 719px)').matches) {
    grid.classList.add('short');
    var more = document.createElement('button');
    more.type = 'button'; more.className = 'btn btn-dark show-all';
    more.textContent = 'Show all ' + cases.length + ' projects';
    grid.parentNode.insertBefore(more, grid.nextSibling);
    var openAll = function () { grid.classList.remove('short'); more.hidden = true; cases.forEach(function (c) { c.classList.add('in'); }); };
    more.addEventListener('click', function () { openAll(); track('work_show_all'); });
    buttons.forEach(function (b) { b.addEventListener('click', openAll); });
  }

  /* ---------- Click analytics ---------- */
  document.addEventListener('click', function (e) {
    var a = e.target.closest('a, button');
    if (!a) return;
    var zone = a.closest('section, header, nav, .dock');
    var where = zone ? (zone.id || zone.className) : '';
    if (a.dataset.analyticsContact) track('contact_click', { contact_type: a.dataset.analyticsContact, location: where });
    else if (a.dataset.analyticsSocial) track('social_click', { social_type: a.dataset.analyticsSocial, location: where });
    else if (a.id === 'audioToggle') track('audio_toggled', { active: a.classList.contains('active') });
    else if (a.hasAttribute('data-open-ai-chat')) track('ai_chat_opened', { source: where });
    else if (a.dataset.reader) track('reader_door', { reader: a.dataset.reader });
    else if (a.closest('.case') && a.tagName === 'A') track('project_link_clicked', { project: a.closest('.case').querySelector('h3').textContent.trim(), href: a.href });
  });
  document.querySelectorAll('.faq details').forEach(function (d) {
    d.addEventListener('toggle', function () { if (d.open) track('faq_opened', { question: d.querySelector('summary').textContent.trim() }); });
  });
})();
