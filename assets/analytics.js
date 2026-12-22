/* Site analytics for every page: GA4 (traffic), Microsoft Clarity (session recordings, heatmaps),
   PostHog (events, autocapture, heatmaps). One file, loaded with <script defer>.
   Visitors in EEA, UK and Switzerland are asked first: until they allow it, no Clarity, no cookies,
   only cookieless GA pings and in-memory PostHog events. Choice is stored in localStorage. */
(function () {
  if (window.analytics && window.analytics.track) return;

  var PH_KEY = ['phc', 'nioFGgbzJqft35dKUL79', 'MaXnLjynvGTPobmQf3fQFoND'];
  var CFG = Object.assign({
    clarityProjectId: 'wv916p35jj',
    posthogApiKey: PH_KEY[0] + '_' + PH_KEY[1] + PH_KEY[2],
    posthogApiHost: 'https://eu.i.posthog.com',
    gaTrackingId: 'G-8RQ3J37DYE',
    hosts: ['taraspolishchuk.com', 'www.taraspolishchuk.com'],
    storageKey: 'tp-analytics-attribution-v1',
    consentKey: 'tp-consent-v1',
    engagementDelayMs: 30000,
    scrollMarks: [25, 50, 75, 90],
    debug: false
  }, window.ANALYTICS_CONFIG || {});

  var params = new URLSearchParams(location.search);
  var refValue = params.get('ref') || '';
  var variant = refValue === 'frontend' ? 'frontend' : refValue === 'shopify' ? 'shopify' : 'default';
  var startedAt = Date.now();
  /* Only the real domain is measured: preview, localhost and automated browsers stay out of the data. */
  var live = CFG.hosts.indexOf(location.hostname) !== -1 && !navigator.webdriver && !params.has('notrack');

  function compact(o) {
    var r = {};
    Object.keys(o).forEach(function (k) { if (o[k] !== '' && o[k] !== null && o[k] !== undefined) r[k] = o[k]; });
    return r;
  }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  /* ---------- attribution (first and last touch) ---------- */
  var trackingKeys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'fbclid', 'msclkid'];
  function externalReferrer() {
    try { return document.referrer && new URL(document.referrer).hostname !== location.hostname ? document.referrer : ''; } catch (e) { return ''; }
  }
  var attribution = (function () {
    var stored = {};
    try { stored = JSON.parse(lsGet(CFG.storageKey) || '{}') || {}; } catch (e) {}
    var touch = { referrer: externalReferrer(), landing_page: location.href, landing_path: location.pathname };
    trackingKeys.forEach(function (k) { touch[k] = params.get(k) || ''; });
    touch = compact(touch);
    var hasSignal = trackingKeys.some(function (k) { return touch[k]; }) || !!touch.referrer;
    var now = new Date().toISOString();
    var next = {
      firstTouch: stored.firstTouch || null,
      lastTouch: stored.lastTouch || stored.firstTouch || null,
      sessionContext: { ref: refValue, variant: variant, user_agent: navigator.userAgent, locale: navigator.language || '' },
      updated_at: now
    };
    if (hasSignal) {
      if (!next.firstTouch) next.firstTouch = Object.assign({}, touch, { first_seen_at: now });
      next.lastTouch = Object.assign({}, touch, { last_seen_at: now });
    }
    lsSet(CFG.storageKey, JSON.stringify(next));
    return next;
  })();
  function flat(prefix, t) {
    if (!t) return {};
    var r = {};
    trackingKeys.concat(['referrer', 'landing_path']).forEach(function (k) { r[prefix + '_' + k] = t[k]; });
    r[prefix + '_seen_at'] = t.first_seen_at || t.last_seen_at;
    return compact(r);
  }

  /* ---------- consent ---------- */
  var NOT_EEA = /^Europe\/(Kyiv|Kiev|Uzhgorod|Zaporozhye|Simferopol|Moscow|Minsk|Istanbul|Belgrade|Sarajevo|Skopje|Podgorica|Tirane|Chisinau|Tiraspol|Kaliningrad|Samara|Saratov|Ulyanovsk|Volgograd|Astrakhan|Kirov)$/;
  var EEA_OTHER = /^(Atlantic\/(Reykjavik|Canary|Madeira|Azores|Faroe)|Asia\/(Nicosia|Famagusta)|Africa\/Ceuta|Arctic\/Longyearbyen)$/;
  var tz = '';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
  var needsConsent = (/^Europe\//.test(tz) && !NOT_EEA.test(tz)) || EEA_OTHER.test(tz) || params.has('consent_test');
  var choice = lsGet(CFG.consentKey);
  function allowed() { return choice === 'granted' || (!needsConsent && choice !== 'denied'); }

  /* ---------- Google Analytics 4 ---------- */
  function initGA() {
    if (!CFG.gaTrackingId) return;
    window.dataLayer = window.dataLayer || [];
    if (!window.gtag) window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('consent', 'default', {
      analytics_storage: allowed() ? 'granted' : 'denied',
      ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied'
    });
    if (!document.querySelector('script[src*="googletagmanager.com/gtag/js"]')) {
      var s = document.createElement('script');
      s.async = true;
      s.src = 'https://www.googletagmanager.com/gtag/js?id=' + CFG.gaTrackingId;
      document.head.appendChild(s);
      window.gtag('js', new Date());
      window.gtag('config', CFG.gaTrackingId, { send_page_view: false });
    }
  }

  /* ---------- Microsoft Clarity: recordings and heatmaps ---------- */
  var clarityOn = false;
  function initClarity() {
    if (!CFG.clarityProjectId || clarityOn) return;
    clarityOn = true;
    (function (c, l, a, r, i, t, y) {
      c[a] = c[a] || function () { (c[a].q = c[a].q || []).push(arguments); };
      t = l.createElement(r); t.async = 1; t.src = 'https://www.clarity.ms/tag/' + i;
      y = l.getElementsByTagName(r)[0]; y.parentNode.insertBefore(t, y);
    })(window, document, 'clarity', 'script', CFG.clarityProjectId);
    window.clarity('consentv2', { ad_Storage: 'denied', analytics_Storage: 'granted' });
    var tags = compact({
      variant: variant, ref: refValue, page_type: pageType(),
      utm_source: attribution.lastTouch && attribution.lastTouch.utm_source,
      utm_medium: attribution.lastTouch && attribution.lastTouch.utm_medium,
      utm_campaign: attribution.lastTouch && attribution.lastTouch.utm_campaign
    });
    Object.keys(tags).forEach(function (k) { window.clarity('set', k, String(tags[k])); });
  }

  /* ---------- PostHog: events, autocapture, heatmaps ---------- */
  function initPostHog() {
    if (!CFG.posthogApiKey) return;
    !function (t, e) {
      var o, n, p, r;
      if (e.__SV) return;
      window.posthog = e; e._i = [];
      e.init = function (i, s, a) {
        function g(t, e) { var o = e.split('.'); if (o.length === 2) { t = t[o[0]]; e = o[1]; } t[e] = function () { t.push([e].concat(Array.prototype.slice.call(arguments, 0))); }; }
        p = t.createElement('script'); p.type = 'text/javascript'; p.async = true; p.crossOrigin = 'anonymous';
        p.src = s.api_host.replace('.i.posthog.com', '-assets.i.posthog.com') + '/static/array.js';
        r = t.getElementsByTagName('script')[0]; r.parentNode.insertBefore(p, r);
        var u = e;
        if (a !== undefined) u = e[a] = []; else a = 'posthog';
        u.people = u.people || [];
        u.toString = function (t) { var e = 'posthog'; if (a !== 'posthog') e += '.' + a; if (!t) e += ' (stub)'; return e; };
        u.people.toString = function () { return u.toString(1) + '.people (stub)'; };
        o = 'capture identify alias people.set people.set_once register register_once unregister reset opt_in_capturing opt_out_capturing has_opted_in_capturing has_opted_out_capturing set_config onFeatureFlags getFeatureFlag isFeatureEnabled reloadFeatureFlags group startSessionRecording stopSessionRecording'.split(' ');
        for (n = 0; n < o.length; n++) g(u, o[n]);
        e._i.push([i, s, a]);
      };
      e.__SV = 1;
    }(document, window.posthog || []);

    var ok = allowed();
    window.posthog.init(CFG.posthogApiKey, {
      api_host: CFG.posthogApiHost,
      persistence: ok ? 'localStorage+cookie' : 'memory',
      autocapture: ok,
      enable_heatmaps: ok,
      capture_pageview: true,
      capture_pageleave: true,
      disable_session_recording: true,
      cross_subdomain_cookie: false,
      person_profiles: 'identified_only'
    });
    var first = flat('first', attribution.firstTouch);
    var last = Object.assign(compact({ variant: variant, ref: refValue, page_type: pageType() }), flat('last', attribution.lastTouch));
    if (Object.keys(first).length) window.posthog.register_once(first);
    window.posthog.register(last);
  }

  function pageType() {
    var p = location.pathname;
    if (p === '/' || p === '/index.html') return 'home';
    if (/^\/blog\/?(index(\.html)?)?$/.test(p)) return 'blog_index';
    if (p.indexOf('/blog/') === 0) return 'article';
    if (p.indexOf('/case-study') === 0) return 'case_study';
    return 'other';
  }

  function track(name, props) {
    var payload = compact(Object.assign({
      page_path: location.pathname, page_url: location.href, page_title: document.title,
      page_type: pageType(), variant: variant, ref: refValue
    }, props || {}));
    if (CFG.debug) console.info('[analytics]', name, payload);
    if (!live) return;
    if (window.posthog && typeof window.posthog.capture === 'function' && name !== 'page_view') window.posthog.capture(name, payload);
    if (window.gtag && CFG.gaTrackingId) window.gtag('event', name, payload);
    if (clarityOn && window.clarity && name !== 'page_view') window.clarity('event', name);
  }

  function applyConsent(next) {
    choice = next;
    lsSet(CFG.consentKey, next);
    if (!live) return;
    var ok = next === 'granted';
    if (window.gtag) window.gtag('consent', 'update', { analytics_storage: ok ? 'granted' : 'denied' });
    if (window.posthog && window.posthog.set_config) {
      window.posthog.set_config({ persistence: ok ? 'localStorage+cookie' : 'memory', autocapture: ok, enable_heatmaps: ok });
    }
    if (ok) initClarity();
    else if (window.clarity) window.clarity('consentv2', { ad_Storage: 'denied', analytics_Storage: 'denied' });
    track('consent_' + next);
  }

  /* ---------- consent card ---------- */
  function showConsent(force) {
    if (document.getElementById('tp-consent')) return;
    if (!force && (!needsConsent || choice)) return;
    var css = '#tp-consent{position:fixed;z-index:2147482000;left:16px;bottom:16px;max-width:360px;background:#0b0b0c;color:#f3efe6;border:1px solid rgba(243,239,230,.16);border-radius:18px;padding:16px 18px;font:400 14px/1.45 Inter,system-ui,-apple-system,"Segoe UI",sans-serif;box-shadow:0 18px 50px rgba(0,0,0,.35)}' +
      '#tp-consent p{margin:0 0 12px;color:#f3efe6}#tp-consent a{color:#ff8552;text-decoration:underline}' +
      '#tp-consent .row{display:flex;gap:8px}#tp-consent button{flex:1;min-height:40px;border-radius:999px;font:600 14px/1 inherit;font-family:inherit;cursor:pointer;border:1px solid rgba(243,239,230,.3);background:transparent;color:#f3efe6}' +
      '#tp-consent button[data-c="granted"]{background:#ff5b1f;border-color:#ff5b1f;color:#0b0b0c}' +
      '#tp-consent button:focus-visible{outline:2px solid #f3efe6;outline-offset:2px}' +
      '@media (max-width:719px){#tp-consent{left:10px;right:10px;max-width:none;bottom:calc(84px + env(safe-area-inset-bottom))}}' +
      '@media (min-width:720px){#tp-consent{left:50%;transform:translateX(-50%);bottom:12px;max-width:min(860px,calc(100vw - 220px));width:max-content;display:flex;align-items:center;gap:18px;padding:10px 12px 10px 20px;border-radius:999px}#tp-consent p{margin:0}#tp-consent .row{flex:none}#tp-consent button{flex:none;padding:0 18px}}';
    var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    var privacy = (location.pathname.indexOf('/blog/') === 0 ? '../' : './') + 'privacy.html';
    var box = document.createElement('div');
    box.id = 'tp-consent'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Analytics consent');
    box.innerHTML = '<p>May I record anonymous usage of this site (pages, clicks, scrolling) to make it better? What you type is masked. <a href="' + privacy + '">Details</a></p>' +
      '<div class="row"><button type="button" data-c="denied">No thanks</button><button type="button" data-c="granted">Allow</button></div>';
    box.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-c]');
      if (!b) return;
      applyConsent(b.getAttribute('data-c'));
      box.remove();
    });
    document.body.appendChild(box);
  }

  /* ---------- page behaviour: scroll depth, reading, clicks ---------- */
  function initBehaviour() {
    var sent = {};
    var onScroll = function () {
      var h = document.documentElement.scrollHeight - innerHeight;
      if (h <= 0) return;
      var pct = Math.round((scrollY / h) * 100);
      CFG.scrollMarks.forEach(function (m) {
        if (pct >= m && !sent[m]) { sent[m] = 1; track('scroll_depth', { percent: m }); }
      });
    };
    addEventListener('scroll', onScroll, { passive: true });

    var body = document.querySelector('.article-body');
    if (body && 'IntersectionObserver' in window) {
      var end = document.createElement('span'); body.appendChild(end);
      var io = new IntersectionObserver(function (es) {
        if (es[0].isIntersecting) { io.disconnect(); track('article_read', { seconds: Math.round((Date.now() - startedAt) / 1000) }); }
      });
      io.observe(end);
    }

    /* The home page reports its own clicks from top1.js. Other pages get the same event names here. */
    if (!document.querySelector('script[src*="top1.js"]')) {
      document.addEventListener('click', function (e) {
        var a = e.target.closest('a');
        if (!a || !a.href) return;
        var where = pageType();
        if (a.href.indexOf('calendar.app.google') !== -1) track('contact_click', { contact_type: 'booking', location: where });
        else if (a.href.indexOf('mailto:') === 0) track('contact_click', { contact_type: 'email', location: where });
        else if (/t\.me\/|linkedin\.com|github\.com/.test(a.href)) track('social_click', { social_type: a.hostname, location: where });
        else if (a.hostname && a.hostname !== location.hostname) track('outbound_click', { href: a.href, location: where });
        else if (a.closest('.related')) track('related_article_click', { href: a.pathname });
        else if (a.closest('.article-card')) track('article_card_click', { href: a.pathname });
      });
    }
  }

  var engaged = false;
  function maybeEngaged() {
    if (engaged || Date.now() - startedAt < CFG.engagementDelayMs || document.visibilityState !== 'visible') return;
    engaged = true;
    track('engaged_30s', { seconds_engaged: 30 });
  }

  window.analytics = {
    track: track,
    getVariant: function () { return variant; },
    getRef: function () { return refValue; },
    getAttribution: function () { return attribution; },
    getConsent: function () { return { needed: needsConsent, choice: choice, allowed: allowed() }; },
    openConsent: function () { showConsent(true); }
  };

  if (live) {
    initGA();
    initPostHog();
    if (allowed()) initClarity();
  }
  initBehaviour();
  setTimeout(maybeEngaged, CFG.engagementDelayMs);
  document.addEventListener('visibilitychange', maybeEngaged);
  track('page_view');
  if (pageType() === 'home') track('hero_variant_viewed');
  if (document.body) showConsent(false); else document.addEventListener('DOMContentLoaded', function () { showConsent(false); });
})();
