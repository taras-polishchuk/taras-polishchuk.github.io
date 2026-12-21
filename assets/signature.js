/* Signature: the portrait as a living engineering drawing.
   Taras's own photo is sampled into a field of hatch strokes. Each stroke is a
   spring that rotates toward the pointer's swirl field; a press sends a
   shock ring through the drawing; a drafting loupe reveals the photograph.
   No dependencies. Falls back to the plain photo without JS or canvas.
   Reduced motion: one static frame, redrawn only when the user moves a pointer. */
(function () {
  'use strict';
  var stage = document.getElementById('sigStage');
  if (!stage) return;
  var canvas = stage.querySelector('canvas');
  var img = stage.querySelector('img');
  var modeBtn = document.getElementById('sigMode');
  var readout = document.getElementById('sigReadout');
  var dimW = document.getElementById('sigDimW');
  var dimH = document.getElementById('sigDimH');
  var ctx = canvas && canvas.getContext && canvas.getContext('2d');
  if (!ctx) return;

  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var PI = Math.PI, TAU = PI * 2;
  var W = 0, H = 0, dpr = 1, cell = 7;
  var cols = 0, rows = 0, n = 0;
  var px, py, lum, bucket, ang, vel, wob;
  var photo = null;              // offscreen duotone photo at canvas size
  var sample = null;             // luminance grid
  var BUCKETS = 6;
  var COLORS = ['#6d4410', '#9a6212', '#c98314', '#eba21b', '#ffbe45', '#ffe0a0'];
  var paths = [];
  var mode = 'draw';             // draw | photo
  var ptr = { x: 0, y: 0, active: false, down: false };
  var lens = { x: 0, y: 0, r: 80, a: 1 };
  var pulses = [];
  var running = false, visible = true, raf = 0, t0 = performance.now(), ready = false;
  var lastRead = 0;
  var scrollV = 0, lastY = window.scrollY;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function smooth(a, b, x) { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }

  /* amber duotone: graphite -> deep amber -> cream, applied to a luminance value 0..1 */
  function duotone(l) {
    var r, g, b;
    if (l < 0.5) { var k = l / 0.5; r = 18 + k * (190 - 18); g = 16 + k * (110 - 16); b = 14 + k * (18 - 14); }
    else { var m = (l - 0.5) / 0.5; r = 190 + m * (255 - 190); g = 110 + m * (232 - 110); b = 18 + m * (186 - 18); }
    return [r | 0, g | 0, b | 0];
  }

  /* hand-traced silhouette of head, neck, shoulder and arm (fractions of the 4:5 crop) */
  var SIL = [[0.366,0.159],[0.43,0.11],[0.52,0.089],[0.628,0.102],[0.728,0.145],[0.796,0.215],[0.824,0.294],[0.806,0.375],[0.764,0.438],[0.723,0.487],[0.714,0.562],[0.798,0.594],[0.908,0.675],[0.951,0.787],[1.02,0.85],[1.02,1.05],[-0.05,1.05],[-0.05,0.9],[0.0,0.838],[0.11,0.762],[0.149,0.688],[0.094,0.619],[0.125,0.588],[0.235,0.562],[0.297,0.537],[0.274,0.487],[0.274,0.45],[0.297,0.412],[0.272,0.362],[0.247,0.34],[0.254,0.323],[0.291,0.3],[0.307,0.25],[0.341,0.188]];
  function silhouette(cw, ch) {
    var c = document.createElement('canvas'); c.width = cw; c.height = ch;
    var x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, cw, ch);
    x.fillStyle = '#fff'; x.beginPath();
    for (var i = 0; i < SIL.length; i++) { var px_ = SIL[i][0] * cw, py_ = SIL[i][1] * ch; i ? x.lineTo(px_, py_) : x.moveTo(px_, py_); }
    x.closePath(); x.fill();
    var d = x.getImageData(0, 0, cw, ch).data, m = new Float32Array(cw * ch), t = new Float32Array(cw * ch);
    for (var k = 0; k < m.length; k++) m[k] = d[k * 4] / 255;
    for (var pass = 0; pass < 2; pass++) {            /* feather the edge: two box-blur passes */
      for (var j = 0; j < ch; j++) for (var i2 = 0; i2 < cw; i2++) {
        var a = 0, n = 0;
        for (var dx = -1; dx <= 1; dx++) { var xx = i2 + dx; if (xx >= 0 && xx < cw) { a += m[j * cw + xx]; n++; } }
        t[j * cw + i2] = a / n;
      }
      for (var j2 = 0; j2 < ch; j2++) for (var i3 = 0; i3 < cw; i3++) {
        var a2 = 0, n2 = 0;
        for (var dy = -1; dy <= 1; dy++) { var yy = j2 + dy; if (yy >= 0 && yy < ch) { a2 += t[yy * cw + i3]; n2++; } }
        m[j2 * cw + i3] = a2 / n2;
      }
    }
    return m;
  }

  function buildPhoto() {
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(W * dpr)); c.height = Math.max(1, Math.round(H * dpr));
    var x = c.getContext('2d');
    x.drawImage(img, 0, 0, c.width, c.height);
    var d = x.getImageData(0, 0, c.width, c.height), p = d.data;
    var palette = Array.from({length:256}, (_,v)=>duotone(Math.pow(clamp((v/255-0.04)/0.9,0,1),0.92)));
    for (var i = 0; i < p.length; i += 4) {
      var rgb = palette[p[i]];
      p[i] = rgb[0]; p[i + 1] = rgb[1]; p[i + 2] = rgb[2];
    }
    x.putImageData(d, 0, 0);
    photo = c;
  }

  function build() {
    var r = stage.getBoundingClientRect();
    if (ready && W===Math.round(r.width) && H===Math.round(r.height) && dpr===Math.min(devicePixelRatio||1,2)) return;
    W = Math.round(r.width); H = Math.round(r.height);
    if (W < 40 || H < 40) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    cell = clamp(W / 66, 5, 9);
    cols = Math.ceil(W / cell); rows = Math.ceil(H / (cell * 0.86));
    n = cols * rows;
    px = new Float32Array(n); py = new Float32Array(n); lum = new Float32Array(n);
    bucket = new Uint8Array(n); ang = new Float32Array(n); vel = new Float32Array(n); wob = new Float32Array(n);

    /* sample the photo at grid resolution */
    var s = document.createElement('canvas'); s.width = cols; s.height = rows;
    var sx = s.getContext('2d'); sx.drawImage(img, 0, 0, cols, rows);
    var d = sx.getImageData(0, 0, cols, rows).data;
    var mask = silhouette(cols, rows);
    for (var j = 0; j < rows; j++) {
      for (var i = 0; i < cols; i++) {
        var k = j * cols + i;
        var u = (i + 0.5) / cols, v = (j + 0.5) / rows;
        px[k] = (i + 0.5 + (j & 1 ? 0.5 : 0)) * cell; py[k] = (j + 0.5) * cell * 0.86;
        var l = d[k * 4] / 255;
        l = smooth(0.05, 0.85, l);
        l = mask[k] * (0.2 + 0.8 * Math.pow(l, 0.8));
        lum[k] = l;
        bucket[k] = Math.min(BUCKETS - 1, Math.floor(l * BUCKETS * 1.08));
        wob[k] = Math.sin(i * 0.37) * 0.5 + Math.cos(j * 0.29) * 0.5;
        ang[k] = -0.62 + wob[k] * 0.2; vel[k] = 0;
      }
    }
    sample = true;
    buildPhoto();
    lens.r = clamp(W * 0.19, 56, 104);
    if (!ptr.active) { lens.x = W * 0.37; lens.y = H * 0.33; }
    if (dimW) dimW.textContent = W + ' px';
    if (dimH) dimH.textContent = H + ' px';
    paths = []; for (var b = 0; b < BUCKETS; b++) paths.push(new Path2D());
    ready = true;
    stage.classList.add('is-live');
    frame(performance.now(), true);
  }

  function idleTarget(t) {
    /* the loupe wanders across the face and shoulder when nobody is steering */
    return { x: W * (0.39 + 0.075 * Math.sin(t * 0.00027) + 0.03 * Math.sin(t * 0.0011)), y: H * (0.325 + 0.03 * Math.sin(t * 0.00019 + 1.0)) };
  }

  function step(t, dt) {
    var tx, ty, follow;
    if (ptr.active) { tx = ptr.x; ty = ptr.y; follow = 0.22; }
    else { var q = idleTarget(t); tx = q.x; ty = q.y; follow = 0.04; }
    if (reduce.matches) { if (ptr.active) { lens.x = tx; lens.y = ty; } }
    else { lens.x += (tx - lens.x) * follow; lens.y += (ty - lens.y) * follow; }

    var R = Math.max(70, W * 0.24), R2 = R * R;
    var time = t * 0.001;
    scrollV *= 0.93;
    for (var p = pulses.length - 1; p >= 0; p--) { if (t - pulses[p].t > 1500) pulses.splice(p, 1); }

    for (var k = 0; k < n; k++) {
      var base = -0.62 + wob[k] * 0.2;
      if (!reduce.matches) base += 0.22 * Math.sin(time * 0.55 + px[k] * 0.011 + py[k] * 0.016) + scrollV;
      var target = base;
      var dx = px[k] - lens.x, dy = py[k] - lens.y;
      var d2 = dx * dx + dy * dy;
      if (d2 < R2 * 4) {
        var f = Math.exp(-d2 / R2);
        var sw = Math.atan2(dy, dx) + PI / 2;
        var dd = ((sw - base + PI / 2) % PI + PI) % PI - PI / 2;
        target = base + dd * f;
      }
      for (var q2 = 0; q2 < pulses.length; q2++) {
        var pu = pulses[q2], age = (t - pu.t) / 1000;
        var rr = age * W * 0.9, ex = px[k] - pu.x, ey = py[k] - pu.y;
        var dist = Math.sqrt(ex * ex + ey * ey), band = Math.abs(dist - rr);
        if (band < 38) target += (PI / 2) * (1 - band / 38) * (1 - age / 1.5);
      }
      var diff = ((target - ang[k] + PI / 2) % PI + PI) % PI - PI / 2;
      if (reduce.matches) { ang[k] = target; }
      else { vel[k] += diff * 0.16; vel[k] *= 0.8; ang[k] += vel[k]; }
    }
  }

  function draw(t) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (mode === 'photo') {
      ctx.drawImage(photo, 0, 0, W, H);
    } else {
      for (var b = 0; b < BUCKETS; b++) paths[b] = new Path2D();
      var half = cell * 0.5;
      for (var k = 0; k < n; k++) {
        var l = lum[k];
        if (l < 0.045) continue;
        var len = half * (0.35 + 1.5 * l);
        var c = Math.cos(ang[k]) * len, s = Math.sin(ang[k]) * len;
        var P = paths[bucket[k]];
        P.moveTo(px[k] - c, py[k] - s); P.lineTo(px[k] + c, py[k] + s);
      }
      ctx.lineCap = 'round';
      for (var j = 0; j < BUCKETS; j++) {
        ctx.strokeStyle = COLORS[j];
        ctx.lineWidth = 0.7 + j * 0.22;
        ctx.stroke(paths[j]);
      }
    }
    /* drafting loupe: the real photograph under a ring and crosshair */
    if (mode === 'draw') {
      var r = lens.r;
      ctx.save();
      ctx.beginPath(); ctx.arc(lens.x, lens.y, r, 0, TAU); ctx.clip();
      ctx.fillStyle = '#12100d'; ctx.fillRect(lens.x - r, lens.y - r, r * 2, r * 2);
      ctx.drawImage(photo, 0, 0, W, H);
      ctx.restore();
      ctx.lineWidth = 1.25; ctx.strokeStyle = '#ffbe45';
      ctx.beginPath(); ctx.arc(lens.x, lens.y, r, 0, TAU); ctx.stroke();
      ctx.lineWidth = 0.75; ctx.strokeStyle = 'rgba(255,190,69,0.55)';
      ctx.beginPath(); ctx.arc(lens.x, lens.y, r + 7, 0, TAU); ctx.setLineDash([2, 5]); ctx.stroke(); ctx.setLineDash([]);
      ctx.strokeStyle = '#ffbe45'; ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(lens.x - r - 16, lens.y); ctx.lineTo(lens.x - r + 10, lens.y);
      ctx.moveTo(lens.x + r - 10, lens.y); ctx.lineTo(lens.x + r + 16, lens.y);
      ctx.moveTo(lens.x, lens.y - r - 16); ctx.lineTo(lens.x, lens.y - r + 10);
      ctx.moveTo(lens.x, lens.y + r - 10); ctx.lineTo(lens.x, lens.y + r + 16);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,190,69,0.5)';
      ctx.beginPath(); ctx.moveTo(lens.x - 5, lens.y); ctx.lineTo(lens.x + 5, lens.y); ctx.moveTo(lens.x, lens.y - 5); ctx.lineTo(lens.x, lens.y + 5); ctx.stroke();
    }
    /* shock rings */
    for (var p = 0; p < pulses.length; p++) {
      var age = (t - pulses[p].t) / 1500;
      ctx.strokeStyle = 'rgba(255,190,69,' + (0.5 * (1 - age)).toFixed(3) + ')';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(pulses[p].x, pulses[p].y, (age * 1.5) * W * 0.9, 0, TAU); ctx.stroke();
    }
    if (readout && t - lastRead > 90) {
      lastRead = t;
      readout.textContent = 'x ' + (lens.x / W).toFixed(3) + '  y ' + (lens.y / H).toFixed(3) + '  r ' + Math.round(lens.r) + 'px';
    }
  }

  function frame(t, once) {
    if (!ready) return;
    var dt = 16;
    step(t, dt);
    draw(t);
  }

  var lastDraw = 0, activeUntil = performance.now() + 4800;
  function wake() { activeUntil=performance.now()+2400; start(); }
  ['pointermove','pointerdown','pointerleave'].forEach(name => stage.addEventListener(name,wake,{passive:true}));
  function loop(t) {
    raf = 0;
    if (!running) return;
    if (t > activeUntil) { stop(); return; }
    if (t-lastDraw>=(ptr.active ? 15 : 32)) { frame(t); lastDraw=t; }
    raf = requestAnimationFrame(loop);
  }
  function start() { if (!ready || reduce.matches || running || !visible || document.hidden) return; running = true; raf = requestAnimationFrame(loop); }
  function stop() { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }

  function local(e) {
    var r = stage.getBoundingClientRect();
    ptr.x = clamp(e.clientX - r.left, 0, r.width); ptr.y = clamp(e.clientY - r.top, 0, r.height);
  }
  stage.addEventListener('pointermove', function (e) { local(e); ptr.active = true; if (reduce.matches) frame(performance.now()); });
  stage.addEventListener('pointerdown', function (e) {
    local(e); ptr.active = true;
    if (e.target.closest('button')) return;
    pulses.push({ x: ptr.x, y: ptr.y, t: performance.now() });
    if (reduce.matches) frame(performance.now());
  });
  stage.addEventListener('pointerleave', function () { ptr.active = false; if (reduce.matches) frame(performance.now()); });
  stage.addEventListener('pointercancel', function () { ptr.active = false; });

  if (modeBtn) {
    modeBtn.addEventListener('click', function () {
      mode = mode === 'draw' ? 'photo' : 'draw';
      modeBtn.setAttribute('aria-pressed', String(mode === 'photo'));
      modeBtn.querySelector('span').textContent = mode === 'photo' ? 'Show drawing' : 'Show photo';
      frame(performance.now());
      if (window.analytics && window.analytics.track) window.analytics.track('signature_mode', { mode: mode });
    });
  }

  window.addEventListener('scroll', function () { var y = window.scrollY; scrollV = clamp(scrollV + (y - lastY) * 0.0022, -0.9, 0.9); lastY = y; if(visible) wake(); }, { passive: true });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (es) { visible = es[0].isIntersecting; visible ? start() : stop(); }, { threshold: 0.01 }).observe(stage);
  }
  document.addEventListener('visibilitychange', function () { document.hidden ? stop() : start(); });
  if (reduce.addEventListener) reduce.addEventListener('change', function () { reduce.matches ? stop() : start(); });
  if ('ResizeObserver' in window) {
    var rt = 0;
    new ResizeObserver(function () { clearTimeout(rt); rt = setTimeout(function () { if (ready && img.complete) { build(); start(); } }, 120); }).observe(stage);
  }

  function init() {
    try { build(); start(); } catch (err) { stage.classList.remove('is-live'); }
  }
  function afterPaint(){
    // Let font layout and the actual portrait paint before building the canvas.
    const begin = () => { if (!ready) init(); };
    stage.addEventListener('pointerdown', begin, {once:true, passive:true});
    setTimeout(() => { if ('requestIdleCallback' in window) requestIdleCallback(begin,{timeout:350}); else begin(); }, 600);
  }
  if (img.complete && img.naturalWidth) afterPaint();
  else img.addEventListener('load', afterPaint, { once: true });
})();
