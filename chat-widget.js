/* ============================================================
   AI Portfolio Assistant, chat widget v3 "cosmos" (three.js particle stage)
   Connects to n8n Chat Trigger webhook.
   Hardened v2 (2026-06-21):
     - domain-restricted prompts (no company/role/Shopify quick prompts)
     - prompt-injection resistance (pre-LLM guard on server)
     - session isolation (crypto-strong session ID, 128-bit)
     - cost protection (input cap 500, rate limit 5/min & 30/hr, max 50 msgs/session)
     - identity protection (system message armor + post-LLM guard)
   Webhook ID (regenerated on n8n restart): 0c620ad2-9b69-4484-a56f-5c1eddc47ead
   // Tunnel URL rotated 2026-07-02 (was: finishing-smart-celebs-graduates: DEAD/NXDOMAIN)
   ============================================================ */
(function () {
  'use strict';

  // ============================================================
  // Versioning & localStorage migration
  // ============================================================
  // WIDGET_VERSION is exposed on window so support code (e.g. bug reports)
  // can read which build is loaded. Bump it whenever the widget changes
  // in a user-visible way, AND whenever STORAGE_KEY / STORAGE_RATE_KEY /
  // STORAGE_COUNT_KEY schema changes: that triggers a flush-and-restart.
  const WIDGET_VERSION = '3.1.0';
  const STORAGE_VERSION_KEY = 'taras-ai-widget-version';

  // If the on-disk widget version differs from the running version, nuke
  // history / rate / count state so the user immediately sees the new
  // welcome message and fresh limits: instead of being stuck on a stale
  // "Why Rentberry?" placeholder or out-of-date quick prompts that were
  // stored before the v2 hardening.
  function _migrateStorage() {
    try {
      const onDisk = localStorage.getItem(STORAGE_VERSION_KEY);
      if (onDisk === WIDGET_VERSION) return;
      // Different version → flush user-visible state.
      // (Keep SESSION_ID: it's safe to carry across widget builds.)
      localStorage.removeItem('taras-ai-chat-history-v1');
      localStorage.removeItem('taras-ai-rate-v2');
      localStorage.removeItem('taras-ai-msgcount-v2');
      // Also nuke legacy v1 keys that the pre-hardening widget used.
      localStorage.removeItem('taras-ai-history');
      localStorage.removeItem('taras-ai-rate');
      localStorage.removeItem('taras-ai-msgcount');
      localStorage.setItem(STORAGE_VERSION_KEY, WIDGET_VERSION);
    } catch (e) {
      /* private mode / quota: ignore */
    }
  }
  _migrateStorage();

  // ============================================================
  // n8n Chat Trigger webhook URL
  // ============================================================
  // The Cloudflare Named Tunnel routes chat.taraspolishchuk.com -> n8n:5678.
  // This URL is STABLE: no more rotating trycloudflare.com subdomains.
  // Migration completed 2026-07-10 (mission portfolio-chat-production-2026-07-10).
  // See homelab/scripts/healthcheck-chat-tunnel.sh for liveness probe.
  const N8N_WEBHOOK_URL =
    'https://chat.taraspolishchuk.com/webhook/0c620ad2-9b69-4484-a56f-5c1eddc47ead/chat';

  const STORAGE_KEY = 'taras-ai-chat-history-v1';
  // ----- Hardening constants (v2: production hardening, 2026-06-21) -----
  // Cost protection: cap input size, rate-limit per session, max messages per session.
  const MAX_INPUT = 500;
  const MAX_MESSAGES_PER_SESSION = 50;
  const RATE_LIMIT_PER_MIN = 5;
  const RATE_LIMIT_PER_HOUR = 30;
  const RATE_WINDOW_MIN_MS = 60 * 1000;
  const RATE_WINDOW_HOUR_MS = 60 * 60 * 1000;
  const STORAGE_RATE_KEY = 'taras-ai-rate-v2';
  const STORAGE_COUNT_KEY = 'taras-ai-msgcount-v2';

  // Session ID: cryptographically random 128-bit value, base36.
  // Replaces prior Math.random (weak) generator.
  function _newSessionId() {
    const arr = new Uint8Array(16);
    (self.crypto || self.msCrypto).getRandomValues(arr);
    return 'sess-' + Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  const SESSION_ID = (() => {
    let v = localStorage.getItem('taras-ai-session');
    if (!v || !/^sess-[0-9a-f]{32}$/.test(v)) {
      v = _newSessionId();
      localStorage.setItem('taras-ai-session', v);
    }
    return v;
  })();

  // Rate-limit state (windowed counters, per session).
  function _loadRate() {
    try {
      const raw = localStorage.getItem(STORAGE_RATE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  }
  function _saveRate(arr) {
    try {
      localStorage.setItem(STORAGE_RATE_KEY, JSON.stringify(arr.slice(-200)));
    } catch (e) {
      /* quota or private mode: ignore */
    }
  }
  function _rateCheck(now) {
    const log = _loadRate();
    // drop entries outside both windows
    const fresh = log.filter((t) => now - t < RATE_WINDOW_HOUR_MS);
    const minCount = fresh.filter((t) => now - t < RATE_WINDOW_MIN_MS).length;
    const hourCount = fresh.length;
    if (minCount >= RATE_LIMIT_PER_MIN) {
      return { ok: false, reason: 'rate_limit_min', retryMs: RATE_WINDOW_MIN_MS - (now - fresh[fresh.length - RATE_LIMIT_PER_MIN]) };
    }
    if (hourCount >= RATE_LIMIT_PER_HOUR) {
      return { ok: false, reason: 'rate_limit_hour', retryMs: RATE_WINDOW_HOUR_MS - (now - fresh[0]) };
    }
    return { ok: true, log: fresh };
  }
  function _rateRecord(now, log) {
    log.push(now);
    _saveRate(log);
  }
  function _getMsgCount() {
    try {
      return parseInt(localStorage.getItem(STORAGE_COUNT_KEY) || '0', 10) || 0;
    } catch (e) {
      return 0;
    }
  }
  function _setMsgCount(n) {
    try {
      localStorage.setItem(STORAGE_COUNT_KEY, String(n));
    } catch (e) {
      /* ignore */
    }
  }

  /* ---------- styles (injected, scoped under #ai-assistant-root) ----------
     v3 "cosmos": dark cinematic stage, three.js particle cloud, glass panel.
     Palette: bg #0b0b0c, text #f3efe6, muted #a39e93, lines rgba(255,255,255,.09),
     glass rgba(14,18,30,.55) + blur, accent #ff8552, second accent #ff5b1f. */
const CSS = `
  #ai-assistant-root { all: initial; }
  #ai-assistant-root, #ai-assistant-root * { box-sizing: border-box; }
  #ai-assistant-root {
    --c-bg: #0b0b0c;
    --c-text: #f3efe6;
    --c-muted: #a39e93;
    --c-line: rgba(255, 255, 255, 0.09);
    --c-glass: rgba(22, 22, 24, 0.55);
    --c-glass-strong: rgba(22, 22, 24, 0.82);
    --c-blue: #ff8552;
    --c-gold: #ff5b1f;
    --c-err: #ff8a80;
    --ease: cubic-bezier(0.22, 1, 0.36, 1);
    --font: "Inter", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
    font-family: var(--font);
    -webkit-font-smoothing: antialiased;
    color: var(--c-text);
  }

  /* ---------- FAB ---------- */
  #ai-assistant-root .ai-fab {
    position: fixed; right: 22px; bottom: 22px; z-index: 2147483000;
    width: 60px; height: 60px; border-radius: 50%;
    display: flex; align-items: center; justify-content: center;
    background: rgba(8, 11, 20, 0.72);
    -webkit-backdrop-filter: blur(18px) saturate(160%); backdrop-filter: blur(18px) saturate(160%);
    border: 1px solid rgba(255, 133, 82, 0.38);
    color: var(--c-blue); cursor: pointer; padding: 0;
    box-shadow: 0 0 0 6px rgba(255, 133, 82, 0.06), 0 10px 30px rgba(0, 0, 0, 0.35), 0 0 28px rgba(255, 133, 82, 0.22);
    transition: transform 220ms var(--ease), box-shadow 220ms var(--ease), opacity 200ms;
  }
  #ai-assistant-root .ai-fab::after {
    content: ""; position: absolute; inset: -7px; border-radius: 50%;
    border: 1px solid rgba(255, 133, 82, 0.25);
    animation: ai-orbit 3.2s var(--ease) infinite;
  }
  @keyframes ai-orbit { 0% { transform: scale(0.92); opacity: 0.9; } 100% { transform: scale(1.35); opacity: 0; } }
  #ai-assistant-root .ai-fab:hover { transform: translateY(-2px) scale(1.04); box-shadow: 0 0 0 6px rgba(255, 91, 31, 0.08), 0 14px 34px rgba(0, 0, 0, 0.4), 0 0 34px rgba(255, 91, 31, 0.3); border-color: rgba(255, 91, 31, 0.6); color: var(--c-gold); }
  #ai-assistant-root .ai-fab:focus-visible { outline: 2px solid var(--c-blue); outline-offset: 4px; }
  #ai-assistant-root .ai-fab-icon { display: flex; line-height: 0; }
  #ai-assistant-root .ai-fab-icon svg { width: 27px; height: 27px; }
  #ai-assistant-root .ai-fab-badge {
    position: absolute; top: 3px; right: 3px; width: 14px; height: 14px; border-radius: 50%;
    background: #ff5b1f; border: 2px solid #0b0b0c; box-shadow: 0 0 10px rgba(255, 91, 31, 0.6);
  }
  #ai-assistant-root[data-open="true"] .ai-fab { opacity: 0; pointer-events: none; transform: scale(0.8); }
  #ai-assistant-root .ai-fab-label {
    position: fixed; right: 92px; bottom: 36px; z-index: 2147483000;
    padding: 7px 12px; border-radius: 999px; font: 500 12px/1 var(--font); letter-spacing: 0.08em; text-transform: uppercase;
    color: var(--c-text); background: rgba(8, 11, 20, 0.8); border: 1px solid var(--c-line);
    -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px);
    opacity: 0; transform: translateX(8px); transition: opacity 300ms var(--ease), transform 300ms var(--ease); pointer-events: none;
  }
  #ai-assistant-root .ai-fab-label.visible { opacity: 1; transform: none; }

  /* ---------- Stage (full screen) ---------- */
  #ai-assistant-root .ai-stage {
    position: fixed; inset: 0; z-index: 2147483001; background: var(--c-bg); overflow: hidden;
    opacity: 0; visibility: hidden; transition: opacity 420ms var(--ease), visibility 0s linear 420ms;
  }
  #ai-assistant-root .ai-stage[data-open="true"] { opacity: 1; visibility: visible; transition: opacity 420ms var(--ease), visibility 0s; }
  #ai-assistant-root .ai-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
  #ai-assistant-root .ai-static-bg {
    position: absolute; inset: 0;
    background:
      radial-gradient(60% 45% at 50% 34%, rgba(255, 133, 82, 0.22), transparent 70%),
      radial-gradient(30% 25% at 62% 30%, rgba(255, 91, 31, 0.12), transparent 70%),
      radial-gradient(120% 90% at 50% 120%, #1d120c, var(--c-bg));
  }
  #ai-assistant-root .ai-vignette { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(120% 90% at 50% 45%, transparent 55%, rgba(0, 0, 0, 0.7) 100%); }
  #ai-assistant-root .ai-grain {
    position: absolute; inset: -50%; pointer-events: none; opacity: 0.05;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
    animation: ai-grain 0.9s steps(4) infinite;
  }
  @keyframes ai-grain { 0% { transform: translate(0, 0); } 25% { transform: translate(-4%, 3%); } 50% { transform: translate(3%, -5%); } 75% { transform: translate(-2%, -3%); } 100% { transform: translate(0, 0); } }

  #ai-assistant-root .ai-backdrop { position: fixed; left: 0; right: 0; top: -100vh; bottom: -100vh; z-index: 2147483000; background: var(--c-bg); display: none; }
  #ai-assistant-root[data-open="true"] .ai-backdrop { display: block; }
  #ai-assistant-root .ai-stage { touch-action: none; }
  #ai-assistant-root .ai-messages { touch-action: pan-y; }
  #ai-assistant-root .ai-quick { touch-action: pan-x; }
  #ai-assistant-root .ai-top { transform: translateY(var(--ai-vv-top, 0px)); }
  #ai-assistant-root .ai-stage[data-kb="true"] .ai-center { bottom: calc(var(--ai-kb, 0px) + 8px); }
  #ai-assistant-root .ai-stage[data-kb="true"] .ai-messages { max-height: max(90px, calc(var(--ai-vv-h, 100vh) - 250px)); }
  #ai-assistant-root .ai-stage[data-kb="true"] .ai-hint,
  #ai-assistant-root .ai-stage[data-kb="true"] .ai-cta-row,
  #ai-assistant-root .ai-stage[data-kb="true"] .ai-rail,
  #ai-assistant-root .ai-stage[data-kb="true"] .ai-title,
  #ai-assistant-root .ai-stage[data-kb="true"] .ai-sub { display: none; }

  /* ---------- Top bar ---------- */
  #ai-assistant-root .ai-top {
    position: absolute; top: 0; left: 0; right: 0; z-index: 3;
    display: flex; align-items: center; gap: 14px;
    padding: calc(18px + env(safe-area-inset-top)) 28px 18px;
  }
  #ai-assistant-root .ai-who { display: flex; align-items: center; gap: 12px; min-width: 0; margin-right: auto; }
  #ai-assistant-root .ai-avatar {
    position: relative; flex: 0 0 38px; width: 38px; height: 38px; border-radius: 50%; overflow: hidden;
    border: 1px solid rgba(255, 133, 82, 0.4); background: #1b1b1e;
    display: flex; align-items: center; justify-content: center; font: 500 13px/1 var(--font); color: var(--c-blue);
  }
  #ai-assistant-root .ai-avatar img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 60% 30%; }
  #ai-assistant-root .ai-name { font: 500 15px/1.2 var(--font); color: var(--c-text); margin: 0; }
  #ai-assistant-root .ai-role { font: 500 11px/1.4 var(--font); letter-spacing: 0.08em; text-transform: uppercase; color: var(--c-muted); margin: 2px 0 0; display: flex; align-items: center; gap: 7px; }
  #ai-assistant-root .ai-role::before { content: ""; flex: 0 0 6px; width: 6px; height: 6px; border-radius: 50%; background: #5be49b; box-shadow: 0 0 8px #5be49b; }
  #ai-assistant-root .ai-role[data-state="thinking"]::before { background: var(--c-gold); box-shadow: 0 0 8px var(--c-gold); }
  #ai-assistant-root .ai-role[data-state="error"]::before { background: var(--c-err); box-shadow: 0 0 8px var(--c-err); }
  #ai-assistant-root .ai-book {
    display: inline-flex; align-items: center; gap: 8px; height: 38px; padding: 0 16px; border-radius: 999px;
    font: 500 13px/1 var(--font); color: var(--c-gold); text-decoration: none; white-space: nowrap;
    border: 1px solid rgba(255, 91, 31, 0.45); background: rgba(255, 91, 31, 0.06);
    transition: background 200ms, border-color 200ms, color 200ms;
  }
  #ai-assistant-root .ai-book:hover { background: rgba(255, 91, 31, 0.16); border-color: var(--c-gold); }
  #ai-assistant-root .ai-iconbtn {
    flex: 0 0 38px; width: 38px; height: 38px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
    background: var(--c-glass); border: 1px solid var(--c-line); color: var(--c-text); cursor: pointer; padding: 0;
    -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px); transition: border-color 200ms, color 200ms;
    text-decoration: none;
  }
  #ai-assistant-root .ai-iconbtn:hover { border-color: rgba(255, 133, 82, 0.5); color: var(--c-blue); }
  #ai-assistant-root .ai-iconbtn svg { width: 17px; height: 17px; }
  #ai-assistant-root .ai-iconbtn.ai-tg svg { width: 16px; height: 16px; }

  /* ---------- Shape rail ---------- */
  #ai-assistant-root .ai-rail {
    position: absolute; left: 28px; top: 50%; transform: translateY(-50%); z-index: 3;
    display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; list-style: none;
  }
  #ai-assistant-root .ai-rail button {
    display: flex; align-items: center; gap: 12px; padding: 8px 0; background: none; border: 0; cursor: pointer;
    font: 500 11px/1 var(--font); letter-spacing: 0.08em; text-transform: uppercase; color: var(--c-muted);
    transition: color 220ms;
  }
  #ai-assistant-root .ai-rail button::before { content: ""; width: 16px; height: 1px; background: currentColor; opacity: 0.5; transition: width 300ms var(--ease), opacity 300ms; }
  #ai-assistant-root .ai-rail button:hover { color: var(--c-text); }
  #ai-assistant-root .ai-rail button[aria-pressed="true"] { color: var(--c-blue); }
  #ai-assistant-root .ai-rail button[aria-pressed="true"]::before { width: 34px; opacity: 1; }
  #ai-assistant-root .ai-rail button:focus-visible { outline: 1px solid var(--c-blue); outline-offset: 4px; }

  /* ---------- Center column ---------- */
  #ai-assistant-root .ai-center {
    position: absolute; left: 50%; bottom: calc(46px + env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 3;
    width: min(720px, calc(100vw - 40px)); display: flex; flex-direction: column; align-items: stretch; gap: 14px;
  }
  #ai-assistant-root .ai-title { margin: 0; text-align: center; font: 300 clamp(30px, 4.4vw, 54px)/1.05 var(--font); letter-spacing: -0.02em; color: var(--c-text); }
  #ai-assistant-root .ai-title, #ai-assistant-root .ai-sub { text-shadow: 0 0 18px rgba(11, 11, 12, 0.95), 0 0 4px rgba(11, 11, 12, 0.9); }
  #ai-assistant-root .ai-title em { font-style: normal; color: var(--c-blue); }
  #ai-assistant-root .ai-sub { margin: -4px auto 4px; max-width: 560px; text-align: center; font: 400 15px/1.5 var(--font); color: var(--c-muted); }
  #ai-assistant-root .ai-stage[data-chatting="true"] .ai-title,
  #ai-assistant-root .ai-stage[data-chatting="true"] .ai-sub { display: none; }

  #ai-assistant-root .ai-panel {
    position: relative; display: flex; flex-direction: column; border-radius: 22px; overflow: hidden;
    background: var(--c-glass); border: 1px solid var(--c-line);
    -webkit-backdrop-filter: blur(24px) saturate(150%); backdrop-filter: blur(24px) saturate(150%);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
  }
  @supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
    #ai-assistant-root .ai-panel { background: var(--c-glass-strong); }
  }
  #ai-assistant-root .ai-panel-label { display: flex; justify-content: space-between; align-items: center; padding: 14px 18px 0; font: 500 11px/1 var(--font); letter-spacing: 0.08em; text-transform: uppercase; color: var(--c-muted); }
  #ai-assistant-root .ai-panel-label button { background: none; border: 0; padding: 0; font: inherit; letter-spacing: inherit; text-transform: inherit; color: var(--c-muted); cursor: pointer; }
  #ai-assistant-root .ai-panel-label button:hover { color: var(--c-blue); }

  #ai-assistant-root .ai-messages {
    display: flex; flex-direction: column; gap: 10px; padding: 14px 18px 6px;
    max-height: min(40vh, 380px); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.15) transparent;
  }
  #ai-assistant-root .ai-messages::-webkit-scrollbar { width: 6px; }
  #ai-assistant-root .ai-messages::-webkit-scrollbar-thumb { background: rgba(255,255,255,.15); border-radius: 6px; }
  #ai-assistant-root .ai-msg {
    max-width: 86%; padding: 10px 14px; border-radius: 16px; font: 400 14px/1.5 var(--font); color: var(--c-text);
    white-space: pre-wrap; word-wrap: break-word; overflow-wrap: anywhere; animation: ai-in 380ms var(--ease);
  }
  @keyframes ai-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
  #ai-assistant-root .ai-msg-bot { align-self: flex-start; background: rgba(255, 255, 255, 0.04); border: 1px solid var(--c-line); border-bottom-left-radius: 6px; }
  #ai-assistant-root .ai-msg-user { align-self: flex-end; background: rgba(255, 133, 82, 0.12); border: 1px solid rgba(255, 133, 82, 0.28); border-bottom-right-radius: 6px; }
  #ai-assistant-root .ai-msg-error { align-self: flex-start; background: rgba(255, 138, 128, 0.08); border: 1px solid rgba(255, 138, 128, 0.3); color: #ffd2cd; }
  #ai-assistant-root .ai-msg strong { font-weight: 600; color: #fff; }
  #ai-assistant-root .ai-msg-link { color: var(--c-blue); text-decoration: underline; text-decoration-color: rgba(255, 133, 82, 0.4); text-underline-offset: 2px; word-break: break-all; }
  #ai-assistant-root .ai-msg-link:hover { color: var(--c-gold); text-decoration-color: var(--c-gold); }
  #ai-assistant-root .ai-msg-meta { margin-top: 4px; font: 400 10px/1 var(--font); letter-spacing: 0.06em; color: var(--c-muted); opacity: 0.8; }
  #ai-assistant-root .ai-typing { align-self: flex-start; display: flex; gap: 5px; padding: 12px 14px; border-radius: 16px; background: rgba(255,255,255,.04); border: 1px solid var(--c-line); }
  #ai-assistant-root .ai-typing-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--c-blue); animation: ai-dot 1.2s infinite ease-in-out; }
  #ai-assistant-root .ai-typing-dot:nth-child(2) { animation-delay: 0.15s; }
  #ai-assistant-root .ai-typing-dot:nth-child(3) { animation-delay: 0.3s; background: var(--c-gold); }
  @keyframes ai-dot { 0%, 80%, 100% { opacity: 0.25; transform: scale(0.8); } 40% { opacity: 1; transform: scale(1); } }

  #ai-assistant-root .ai-quick { display: flex; flex-wrap: wrap; gap: 8px; padding: 6px 18px 4px; }
  #ai-assistant-root .ai-quick[hidden] { display: none; }
  #ai-assistant-root .ai-quick-btn {
    padding: 8px 13px; border-radius: 999px; cursor: pointer; font: 400 13px/1.2 var(--font); color: var(--c-text);
    background: rgba(255, 255, 255, 0.04); border: 1px solid var(--c-line); transition: border-color 200ms, color 200ms, background 200ms;
  }
  #ai-assistant-root .ai-quick-btn:hover { border-color: rgba(255, 133, 82, 0.5); color: var(--c-blue); background: rgba(255, 133, 82, 0.06); }

  #ai-assistant-root .ai-input-row { display: flex; align-items: flex-end; gap: 10px; padding: 10px 12px 12px 18px; border-top: 1px solid var(--c-line); margin-top: 6px; }
  #ai-assistant-root .ai-input {
    flex: 1; min-width: 0; resize: none; overflow: hidden; max-height: 120px; padding: 10px 0; margin: 0;
    background: transparent; border: 0; outline: none; color: var(--c-text); font: 400 16px/1.3 var(--font);
  }
  #ai-assistant-root .ai-input::placeholder { color: var(--c-muted); font-size: 14px; }
  #ai-assistant-root .ai-input::-webkit-scrollbar { width: 0; height: 0; display: none; }
  #ai-assistant-root .ai-input { scrollbar-width: none; }
  #ai-assistant-root .ai-input:disabled { opacity: 0.55; }
  #ai-assistant-root .ai-send {
    flex: 0 0 42px; width: 42px; height: 42px; border-radius: 50%; padding: 0; cursor: pointer;
    display: flex; align-items: center; justify-content: center; color: #140700;
    background: var(--c-gold); border: 0; box-shadow: 0 0 22px rgba(255, 133, 82, 0.35);
    transition: background 200ms, transform 150ms, box-shadow 200ms, opacity 150ms;
  }
  #ai-assistant-root .ai-send:hover:not(:disabled) { background: var(--c-blue); box-shadow: 0 0 22px rgba(255, 91, 31, 0.45); }
  #ai-assistant-root .ai-send:active:not(:disabled) { transform: scale(0.94); }
  #ai-assistant-root .ai-send:disabled { opacity: 0.35; box-shadow: none; }
  #ai-assistant-root .ai-send:focus-visible { outline: 2px solid var(--c-text); outline-offset: 3px; }
  #ai-assistant-root .ai-send svg { width: 17px; height: 17px; }

  #ai-assistant-root .ai-cta-row { display: flex; justify-content: center; }
  #ai-assistant-root .ai-cta {
    display: inline-flex; align-items: center; gap: 8px; padding: 12px 22px; border-radius: 999px; text-decoration: none;
    font: 500 14px/1 var(--font); color: #0b0b0c; background: var(--c-gold); box-shadow: 0 0 26px rgba(255, 91, 31, 0.3);
    transition: transform 200ms var(--ease), box-shadow 200ms;
  }
  #ai-assistant-root .ai-cta:hover { transform: translateY(-1px); box-shadow: 0 0 36px rgba(255, 91, 31, 0.5); }
  #ai-assistant-root .ai-stage[data-chatting="true"] .ai-cta-row { display: none; }

  #ai-assistant-root .ai-hint {
    position: absolute; left: 0; right: 0; bottom: calc(14px + env(safe-area-inset-bottom)); z-index: 3; text-align: center;
    font: 500 11px/1.4 var(--font); letter-spacing: 0.08em; text-transform: uppercase; color: var(--c-muted); opacity: 0.75; pointer-events: none;
  }
  #ai-assistant-root .ai-hint a { color: var(--c-muted); text-decoration: none; pointer-events: auto; }
  #ai-assistant-root .ai-hint a:hover { color: var(--c-blue); }

  /* ---------- Custom cursor (fine pointers only) ---------- */
  #ai-assistant-root .ai-cursor {
    position: fixed; left: 0; top: 0; z-index: 2147483002; width: 34px; height: 34px; margin: -17px 0 0 -17px; border-radius: 50%;
    border: 1px solid rgba(255, 133, 82, 0.85); pointer-events: none; opacity: 0;
    transition: width 220ms var(--ease), height 220ms var(--ease), margin 220ms var(--ease), border-color 220ms, background 220ms, opacity 200ms;
  }
  #ai-assistant-root .ai-cursor[data-hot="true"] { width: 64px; height: 64px; margin: -32px 0 0 -32px; border-color: var(--c-gold); background: rgba(255, 91, 31, 0.07); }
  @media (pointer: fine) {
    #ai-assistant-root .ai-stage[data-open="true"] ~ .ai-cursor[data-on="true"] { opacity: 1; }
    #ai-assistant-root .ai-stage, #ai-assistant-root .ai-stage button, #ai-assistant-root .ai-stage a { cursor: none; }
    #ai-assistant-root .ai-stage .ai-input { cursor: text; }
  }

  /* ---------- Mobile ---------- */
  @media (max-width: 720px) {
    #ai-assistant-root .ai-top { padding: calc(12px + env(safe-area-inset-top)) 14px 10px; gap: 8px; }
    #ai-assistant-root .ai-book { display: none; }
    #ai-assistant-root .ai-rail {
      top: calc(64px + env(safe-area-inset-top)); left: 0; right: 0; transform: none;
      flex-direction: row; justify-content: center; gap: 18px;
    }
    #ai-assistant-root .ai-rail button::before { display: none; }
    #ai-assistant-root .ai-rail button[aria-pressed="true"] { text-decoration: underline; text-underline-offset: 6px; }
    #ai-assistant-root .ai-center { width: calc(100vw - 20px); bottom: calc(34px + env(safe-area-inset-bottom)); gap: 10px; }
    #ai-assistant-root .ai-sub { font-size: 14px; }
    #ai-assistant-root .ai-messages { max-height: 38dvh; padding: 12px 14px 4px; }
    #ai-assistant-root .ai-quick { padding: 4px 14px 2px; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }
    #ai-assistant-root .ai-quick::-webkit-scrollbar { display: none; }
    #ai-assistant-root .ai-quick-btn { flex: 0 0 auto; }
    #ai-assistant-root .ai-input-row { padding: 8px 10px 10px 14px; }
    #ai-assistant-root .ai-hint { font-size: 10px; }
    #ai-assistant-root .ai-fab { right: 16px; bottom: 16px; }
    #ai-assistant-root .ai-fab-label { display:none; }
  }
  @media (prefers-reduced-motion: reduce) {
    #ai-assistant-root .ai-stage, #ai-assistant-root .ai-msg, #ai-assistant-root .ai-fab, #ai-assistant-root .ai-fab-label { transition: none; animation: none; }
    #ai-assistant-root .ai-fab::after, #ai-assistant-root .ai-grain { animation: none; display: none; }
  }
  `;

  // Welcome: portfolio-only topics, no company/Shopify mention (hardening v2).
  const BOOKING_URL = 'https://calendar.app.google/VN55jao7H4GcvMqq5';
  const TELEGRAM_URL = 'https://t.me/taras_pie';
  const LINKEDIN_URL = 'https://www.linkedin.com/in/taras-p-349902213/';
  const SITE_ORIGIN = 'https://taraspolishchuk.com/';
  const AVATAR_URL = new URL('assets/Taras-Polishchuk-128.webp', SITE_ORIGIN).href;
  // three.js r171, vendored (no third-party CDN). Lazy-loaded on first open.
  const SCRIPT_BASE = (document.currentScript && document.currentScript.src) ? new URL('.', document.currentScript.src).href : SITE_ORIGIN;
  const THREE_URL = new URL('assets/vendor/three.module.min.js', SCRIPT_BASE).href;
  const WELCOME_MESSAGE = `Hi 👋 I'm Taras's AI assistant. Taras builds AI agents and automation that run in production.
Tell me what you want to automate, or ask about his projects and experience. To talk to Taras directly, book a call: ${BOOKING_URL}`;

  // Quick prompts: portfolio-focused only (hardening v2).
  const QUICK_PROMPTS = [
    'What can you build for my business?',
    'Do you have real client results?',
    'How much does a project cost?',
    'How do I book a call?',
  ];

  // Particle shapes, switched from the rail, by scroll, or by keys 1-4.
  const SHAPES = [
    { id: 'ai', label: 'AI' },
    { id: 'systems', label: 'Systems' },
    { id: 'taras', label: 'Taras' },
    { id: 'data', label: 'Data' },
  ];

  /* ---------- helpers ---------- */
  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === 'class') node.className = v;
        else if (k === 'dataset') Object.assign(node.dataset, v);
        else if (k.startsWith('on') && typeof v === 'function') {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (k === 'html') {
          node.innerHTML = v;
        } else if (v === false || v == null) {
          /* skip */
        } else if (v === true) {
          node.setAttribute(k, '');
        } else {
          node.setAttribute(k, v);
        }
      }
    }
    if (children) {
      (Array.isArray(children) ? children : [children]).forEach((c) => {
        if (c == null) return;
        node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
      });
    }
    return node;
  }

  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  }

  function saveHistory(messages) {
    try {
      const trimmed = messages.slice(-40); // cap at 40
      localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
    } catch (e) {
      /* quota or private mode, ignore */
    }
  }

  const REDUCED_MOTION = (() => {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  })();
  const FINE_POINTER = (() => {
    try { return window.matchMedia('(pointer: fine)').matches; } catch (e) { return false; }
  })();

  /* ---------- state ---------- */
  let isOpen = false;
  let isBusy = false;
  let history = loadHistory();
  let rootEl, stageEl, messagesEl, inputEl, sendBtn, panelEl, fabEl, quickEl, statusEl, cursorEl, railEl;
  let cosmos = null;          // particle engine once loaded
  let cosmosLoading = false;
  let shapeIndex = 0;
  let prevOverflow = '';
  let lockY = 0, prevBody = null, prevHtmlBg = '';
  // Touch devices: overflow:hidden on <html> does not stop iOS Safari from scrolling the page
  // under an open keyboard. Pin <body> instead and restore the scroll position on close.
  function lockPage() {
    prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    if (FINE_POINTER) return;
    const b = document.body.style;
    lockY = window.scrollY;
    prevBody = { position: b.position, top: b.top, left: b.left, right: b.right, width: b.width };
    prevHtmlBg = document.documentElement.style.backgroundColor;
    b.position = 'fixed'; b.top = (-lockY) + 'px'; b.left = '0'; b.right = '0'; b.width = '100%';
    document.documentElement.style.backgroundColor = '#0b0b0c';
  }
  function unlockPage() {
    document.documentElement.style.overflow = prevOverflow;
    if (!prevBody) return;
    Object.assign(document.body.style, prevBody); prevBody = null;
    document.documentElement.style.backgroundColor = prevHtmlBg;
    const root = document.documentElement, sb = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto'; window.scrollTo(0, lockY); root.style.scrollBehavior = sb;
  }
  // Keep the panel above the on-screen keyboard: iOS shrinks only the visual viewport.
  function syncViewport() {
    if (!stageEl) return;
    const vv = window.visualViewport;
    if (!vv || !isOpen) { stageEl.dataset.kb = 'false'; return; }
    const full = stageEl.clientHeight || window.innerHeight;
    const kb = Math.max(0, Math.round(full - vv.height - vv.offsetTop));
    const on = kb > 120;
    stageEl.style.setProperty('--ai-kb', (on ? kb : 0) + 'px');
    stageEl.style.setProperty('--ai-vv-top', Math.max(0, Math.round(vv.offsetTop)) + 'px');
    stageEl.style.setProperty('--ai-vv-h', Math.round(vv.height) + 'px');
    if (stageEl.dataset.kb !== String(on)) { stageEl.dataset.kb = String(on); if (on) scrollToBottom(); }
  }

  const ICON_CHAT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><circle cx="9" cy="10" r="0.6" fill="currentColor"/><circle cx="13" cy="10" r="0.6" fill="currentColor"/><circle cx="17" cy="10" r="0.6" fill="currentColor"/></svg>';
  const ICON_CLOSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  const ICON_SEND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7"/></svg>';
  const ICON_TG = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21.9 4.6 18.7 19.7c-.2 1.1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.4-5 9.1-8.2c.4-.4-.1-.6-.6-.2L6.2 13.3l-4.8-1.5c-1-.3-1.1-1 .2-1.5L20.5 3c.9-.3 1.6.2 1.4 1.6z"/></svg>';
  const ICON_IN = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM3 9h4v12H3zM9 9h3.8v1.7h.1c.5-1 1.8-2 3.8-2 4 0 4.8 2.6 4.8 6V21h-4v-5.6c0-1.3 0-3.1-1.9-3.1s-2.2 1.5-2.2 3V21H9z"/></svg>';

  /* ---------- mount ---------- */
  function mount() {
    const style = el('style', { id: 'ai-assistant-styles' }, CSS);
    document.head.appendChild(style);

    rootEl = el('div', { id: 'ai-assistant-root' });
    document.body.appendChild(rootEl);

    // FAB. Icons go in via innerHTML: document.createElement('svg') makes an HTML element, which never renders.
    fabEl = el('button', {
      class: 'ai-fab',
      type: 'button',
      'aria-label': 'Open AI Portfolio Assistant',
      'aria-expanded': 'false',
      'aria-controls': 'ai-assistant-panel',
      title: 'Chat with Taras\'s AI Assistant',
      onclick: toggleOpen,
    }, el('span', { class: 'ai-fab-icon', 'aria-hidden': 'true', html: ICON_CHAT }));
    fabEl.appendChild(el('span', { class: 'ai-fab-badge', 'aria-hidden': 'true' }));
    rootEl.appendChild(fabEl);

    const fabLabel = el('div', { class: 'ai-fab-label', 'aria-hidden': 'true' }, 'Ask my AI');
    rootEl.appendChild(fabLabel);
    if (!localStorage.getItem('taras-ai-fab-label-seen')) {
      setTimeout(() => {
        fabLabel.classList.add('visible');
        setTimeout(() => {
          fabLabel.classList.remove('visible');
          localStorage.setItem('taras-ai-fab-label-seen', '1');
        }, 8000);
      }, 1800);
      fabEl.addEventListener('click', () => {
        fabLabel.classList.remove('visible');
        localStorage.setItem('taras-ai-fab-label-seen', '1');
      }, { once: true });
    }

    // Stage
    stageEl = el('div', {
      class: 'ai-stage',
      id: 'ai-assistant-panel',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': 'AI Portfolio Assistant',
      'aria-hidden': 'true',
      dataset: { open: 'false', chatting: 'false' },
    });
    stageEl.appendChild(el('div', { class: 'ai-static-bg', 'aria-hidden': 'true' }));
    stageEl.appendChild(el('canvas', { class: 'ai-canvas', 'aria-hidden': 'true' }));
    stageEl.appendChild(el('div', { class: 'ai-vignette', 'aria-hidden': 'true' }));
    stageEl.appendChild(el('div', { class: 'ai-grain', 'aria-hidden': 'true' }));

    // Top bar
    statusEl = el('p', { class: 'ai-role', dataset: { state: 'online' } }, 'AI assistant · online');
    stageEl.appendChild(el('header', { class: 'ai-top' }, [
      el('div', { class: 'ai-who' }, [
        el('div', { class: 'ai-avatar' }, [
          'TP',
          el('img', { src: AVATAR_URL, alt: 'Taras Polishchuk', width: '38', height: '38', loading: 'lazy', decoding: 'async',
            onerror: function () { this.remove(); } }),
        ]),
        el('div', null, [el('h2', { class: 'ai-name' }, 'Taras Polishchuk'), statusEl]),
      ]),
      el('a', { class: 'ai-book', href: BOOKING_URL, target: '_blank', rel: 'noopener noreferrer' }, 'Book a call →'),
      el('a', { class: 'ai-iconbtn ai-in', href: LINKEDIN_URL, target: '_blank', rel: 'noopener noreferrer', 'aria-label': 'LinkedIn', html: ICON_IN }),
      el('a', { class: 'ai-iconbtn ai-tg', href: TELEGRAM_URL, target: '_blank', rel: 'noopener noreferrer', 'aria-label': 'Telegram', html: ICON_TG }),
      el('button', { class: 'ai-iconbtn ai-close', type: 'button', 'aria-label': 'Close AI assistant', onclick: closePanel, html: ICON_CLOSE }),
    ]));

    // Shape rail
    railEl = el('div', { class: 'ai-rail', role: 'group', 'aria-label': 'Particle shape' },
      SHAPES.map((s, i) => el('button', {
        type: 'button', 'aria-pressed': i === 0 ? 'true' : 'false', dataset: { shape: s.id },
        onclick: () => setShape(i),
      }, s.label))
    );
    stageEl.appendChild(railEl);

    // Center column: title, panel, CTA
    const center = el('div', { class: 'ai-center' });
    center.appendChild(el('p', { class: 'ai-title', role: 'heading', 'aria-level': '2', html: 'Ask my <em>AI</em>' }));
    center.appendChild(el('p', { class: 'ai-sub' }, 'AI agents and automation that run in production. Ask about projects, stack, results or price.'));

    panelEl = el('section', { class: 'ai-panel', 'aria-label': 'Chat' });
    panelEl.appendChild(el('div', { class: 'ai-panel-label' }, [
      el('span', null, 'Ask me'),
      el('button', { type: 'button', onclick: resetChat, title: 'Clear this conversation' }, 'New chat'),
    ]));
    messagesEl = el('div', { class: 'ai-messages', role: 'log', 'aria-live': 'polite', 'aria-relevant': 'additions', id: 'ai-messages' });
    panelEl.appendChild(messagesEl);
    quickEl = el('div', { class: 'ai-quick', role: 'group', 'aria-label': 'Suggested questions' },
      QUICK_PROMPTS.map((q) => el('button', { class: 'ai-quick-btn', type: 'button', onclick: () => sendMessage(q) }, q))
    );
    panelEl.appendChild(quickEl);
    inputEl = el('textarea', {
      class: 'ai-input', id: 'ai-input', rows: 1,
      placeholder: 'Describe your project or ask a question…',
      'aria-label': 'Message', onkeydown: handleInputKey, oninput: autosizeInput,
    });
    sendBtn = el('button', { class: 'ai-send', type: 'button', 'aria-label': 'Send message', onclick: () => sendMessage(inputEl.value), html: ICON_SEND });
    panelEl.appendChild(el('div', { class: 'ai-input-row' }, [inputEl, sendBtn]));
    center.appendChild(panelEl);
    center.appendChild(el('div', { class: 'ai-cta-row' },
      el('a', { class: 'ai-cta', href: BOOKING_URL, target: '_blank', rel: 'noopener noreferrer' }, 'Book a call →')));
    stageEl.appendChild(center);

    stageEl.appendChild(el('div', { class: 'ai-hint' }, [
      FINE_POINTER ? 'Move: attract · Scroll: shape · Click: pulse · It reacts as you type' : 'Tap: pulse · It reacts as you type',
      ' · ',
      el('a', { href: 'https://github.com/taras-polishchuk', target: '_blank', rel: 'noopener noreferrer' }, 'n8n + three.js'),
    ]));

    rootEl.appendChild(el('div', { class: 'ai-backdrop', 'aria-hidden': 'true' }));
    rootEl.appendChild(stageEl);

    cursorEl = el('div', { class: 'ai-cursor', 'aria-hidden': 'true', dataset: { on: 'false', hot: 'false' } });
    rootEl.appendChild(cursorEl);

    bindStageEvents();
    renderAll();
  }

  function bindStageEvents() {
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', syncViewport);
      window.visualViewport.addEventListener('scroll', syncViewport);
    }
    // A finger drag outside the message list must not pan the page behind the chat.
    stageEl.addEventListener('touchmove', (e) => {
      if (e.target.closest && e.target.closest('.ai-messages, .ai-quick')) return;
      if (e.cancelable) e.preventDefault();
    }, { passive: false });
    inputEl.addEventListener('focus', () => { setTimeout(syncViewport, 60); setTimeout(syncViewport, 350); });
    inputEl.addEventListener('blur', () => { setTimeout(syncViewport, 120); });

    // Esc closes, keys 1-4 switch shape (not while typing).
    document.addEventListener('keydown', (e) => {
      if (!isOpen) return;
      if (e.key === 'Escape') { e.preventDefault(); closePanel(); return; }
      if (e.target === inputEl) return;
      const n = parseInt(e.key, 10);
      if (n >= 1 && n <= SHAPES.length) setShape(n - 1);
    });

    // Custom cursor
    if (FINE_POINTER) {
      stageEl.addEventListener('pointermove', (e) => {
        cursorEl.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
        cursorEl.dataset.on = 'true';
        const hot = e.target.closest && e.target.closest('button, a, .ai-quick-btn');
        cursorEl.dataset.hot = hot ? 'true' : 'false';
      });
      stageEl.addEventListener('pointerleave', () => { cursorEl.dataset.on = 'false'; });
    }

    // Pointer drives particle attraction; a click on empty space sends a pulse.
    stageEl.addEventListener('pointermove', (e) => { if (cosmos) cosmos.pointer(e.clientX, e.clientY, true); });
    stageEl.addEventListener('pointerleave', () => { if (cosmos) cosmos.pointer(0, 0, false); });
    stageEl.addEventListener('pointerdown', (e) => {
      if (!cosmos) return;
      if (e.target.closest && e.target.closest('.ai-panel, .ai-top, .ai-rail, .ai-cta-row, a, button')) return;
      cosmos.pulse(e.clientX, e.clientY);
    });

    // Scroll over the stage (not over the message list) changes the shape.
    let wheelLock = 0;
    stageEl.addEventListener('wheel', (e) => {
      if (e.target.closest && e.target.closest('.ai-messages')) return;
      e.preventDefault();
      const now = performance.now();
      if (now < wheelLock || Math.abs(e.deltaY) < 8) return;
      wheelLock = now + 900;
      setShape((shapeIndex + (e.deltaY > 0 ? 1 : -1) + SHAPES.length) % SHAPES.length);
    }, { passive: false });
  }

  function setShape(i) {
    shapeIndex = i;
    railEl.querySelectorAll('button').forEach((b, j) => b.setAttribute('aria-pressed', j === i ? 'true' : 'false'));
    if (cosmos) cosmos.shape(SHAPES[i].id);
  }

  function renderAll() {
    messagesEl.innerHTML = '';
    if (history.length === 0) {
      // Single source of truth for initial chat state. The welcome message
      // is both rendered to the DOM AND saved to history, so subsequent
      // opens, refreshes, and state restorations all see exactly one entry.
      const welcomeMsg = { role: 'bot', text: WELCOME_MESSAGE, ts: Date.now() };
      history = [welcomeMsg];
      saveHistory(history);
      addMessage('bot', WELCOME_MESSAGE, { ts: welcomeMsg.ts, skipSave: true });
    } else {
      history.forEach((m) => addMessage(m.role, m.text, { ts: m.ts, skipSave: true }));
    }
    const chatting = history.some((m) => m.role === 'user');
    stageEl.dataset.chatting = chatting ? 'true' : 'false';
    quickEl.hidden = chatting;
    scrollToBottom();
  }

  function resetChat() {
    if (isBusy) return;
    history = [];
    saveHistory(history);
    renderAll();
    inputEl.focus();
  }

  // Render message text with clickable links (https URLs and emails) and
  // **bold**. DOM nodes only, never innerHTML: model output stays untrusted.
  function appendRichText(parent, text) {
    const re = /(https:\/\/[^\s<>"')]+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|\*\*[^*\n]+\*\*)/g;
    let last = 0;
    let m;
    const str = String(text == null ? '' : text);
    while ((m = re.exec(str)) !== null) {
      if (m.index > last) parent.appendChild(document.createTextNode(str.slice(last, m.index)));
      let tok = m[0];
      if (tok.startsWith('**')) {
        parent.appendChild(el('strong', null, tok.slice(2, -2)));
      } else {
        let tail = '';
        const tm = /[.,;:!?*]+$/.exec(tok);
        if (tm) { tail = tm[0]; tok = tok.slice(0, -tail.length); }
        const href = tok.startsWith('https://') ? tok : 'mailto:' + tok;
        parent.appendChild(el('a', { href: href, target: '_blank', rel: 'noopener noreferrer', class: 'ai-msg-link' }, tok));
        if (tail) parent.appendChild(document.createTextNode(tail));
      }
      last = m.index + m[0].length;
    }
    if (last < str.length) parent.appendChild(document.createTextNode(str.slice(last)));
  }

  function addMessage(role, text, opts) {
    opts = opts || {};
    const msg = el('div', { class: `ai-msg ai-msg-${role}`, role: 'article' });
    appendRichText(msg, text);
    if (opts.ts) {
      msg.appendChild(el('div', { class: 'ai-msg-meta' }, new Date(opts.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })));
    }
    messagesEl.appendChild(msg);
    if (!opts.skipSave) {
      scrollToBottom();
    }
    return msg;
  }

  function scrollToBottom() {
    requestAnimationFrame(() => {
      messagesEl.scrollTop = messagesEl.scrollHeight;
    });
  }

  function setStatus(state, text) {
    statusEl.dataset.state = state;
    statusEl.textContent = text;
    if (cosmos) cosmos.mood(state);
  }

  /* ---------- particle cosmos (three.js, lazy) ---------- */
  function webglOk() {
    try {
      const c = document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
    } catch (e) { return false; }
  }

  function startCosmos() {
    if (cosmos) { cosmos.run(true); return; }
    if (cosmosLoading || REDUCED_MOTION || !webglOk()) return; // static gradient stays
    cosmosLoading = true;
    import(THREE_URL).then((THREE) => {
      cosmos = createCosmos(THREE, stageEl.querySelector('.ai-canvas'));
      cosmos.shape(SHAPES[shapeIndex].id, true);
      cosmos.run(isOpen);
    }).catch(() => { /* static gradient stays */ }).finally(() => { cosmosLoading = false; });
  }

  function createCosmos(THREE, canvas) {
    const mobile = Math.min(window.innerWidth, window.innerHeight) < 720 || !FINE_POINTER;
    const COUNT = mobile ? 9000 : 32000;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2));
    renderer.setClearColor(0x000000, 0);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.set(0, 0, 7);
    const group = new THREE.Group();
    scene.add(group);

    // ---- shape generators: each fills Float32Array(COUNT*3) ----
    const rnd = Math.random;
    function gauss() { return (rnd() + rnd() + rnd() - 1.5) / 1.5; }
    const gen = {
      ai(a) { // neural sphere: fibonacci shell + dense core + synapse arcs
        const golden = Math.PI * (3 - Math.sqrt(5));
        for (let i = 0; i < COUNT; i++) {
          let x, y, z;
          const k = rnd();
          if (k < 0.62) {
            const t = i / COUNT, yy = 1 - 2 * t, r = Math.sqrt(1 - yy * yy), th = golden * i;
            const R = 2.05 + gauss() * 0.08;
            x = Math.cos(th) * r * R; y = yy * R; z = Math.sin(th) * r * R;
          } else if (k < 0.85) {
            const R = Math.pow(rnd(), 0.6) * 0.9;
            const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u);
            x = s * Math.cos(th) * R; y = u * R; z = s * Math.sin(th) * R;
          } else {
            const th = rnd() * Math.PI * 2, ph = Math.acos(rnd() * 2 - 1), R = 0.9 + rnd() * 1.15;
            x = Math.sin(ph) * Math.cos(th) * R; y = Math.cos(ph) * R; z = Math.sin(ph) * Math.sin(th) * R;
          }
          a[i * 3] = x; a[i * 3 + 1] = y; a[i * 3 + 2] = z;
        }
      },
      systems(a) { // torus knot (2,3) with a thin tube
        for (let i = 0; i < COUNT; i++) {
          const t = rnd() * Math.PI * 2, p = 2, q = 3;
          const r = 1.25 + 0.55 * Math.cos(q * t);
          const cx = r * Math.cos(p * t), cy = r * Math.sin(p * t), cz = 0.55 * Math.sin(q * t);
          const rr = 0.16 * Math.sqrt(rnd()), ang = rnd() * Math.PI * 2;
          a[i * 3] = cx + Math.cos(ang) * rr; a[i * 3 + 1] = cy + Math.sin(ang) * rr; a[i * 3 + 2] = cz + gauss() * 0.12;
        }
      },
      taras(a) { // original helper bot: rounded head with wide visor, antenna, barrel torso, arms, hover ring
        const parts = [
          ['head', 0.26], ['visor', 0.14], ['antenna', 0.04], ['neck', 0.03],
          ['torso', 0.25], ['chest', 0.05], ['armL', 0.06], ['armR', 0.06], ['ring', 0.11],
        ];
        const cum = []; let acc = 0; for (const p of parts) { acc += p[1]; cum.push(acc); }
        for (let i = 0; i < COUNT; i++) {
          const k = rnd() * acc; let part = parts[parts.length - 1][0];
          for (let j = 0; j < cum.length; j++) if (k < cum[j]) { part = parts[j][0]; break; }
          let x = 0, y = 0, z = 0;
          const th = rnd() * Math.PI * 2;
          if (part === 'head') { // squashed sphere shell
            const u = rnd() * 2 - 1, s = Math.sqrt(1 - u * u);
            x = s * Math.cos(th) * 0.95; y = 1.35 + u * 0.62; z = s * Math.sin(th) * 0.78;
          } else if (part === 'visor') { // wide glowing band on the front of the head
            const ang = (rnd() - 0.5) * 2.1, hh = (rnd() - 0.5) * 0.36;
            x = Math.sin(ang) * 0.99; z = Math.cos(ang) * 0.82; y = 1.38 + hh;
          } else if (part === 'antenna') {
            if (rnd() < 0.6) { x = gauss() * 0.02; z = gauss() * 0.02; y = 1.95 + rnd() * 0.42; }
            else { const u = rnd() * 2 - 1, s = Math.sqrt(1 - u * u); x = s * Math.cos(th) * 0.1; y = 2.42 + u * 0.1; z = s * Math.sin(th) * 0.1; }
          } else if (part === 'neck') {
            x = Math.cos(th) * 0.22; z = Math.sin(th) * 0.22; y = 0.62 + rnd() * 0.2;
          } else if (part === 'torso') { // barrel: wider in the middle
            const h = rnd(), r = 0.72 + 0.14 * Math.sin(h * Math.PI);
            x = Math.cos(th) * r; z = Math.sin(th) * r * 0.85; y = -0.75 + h * 1.35;
            if (rnd() < 0.18) { const rr = Math.sqrt(rnd()) * r; x = Math.cos(th) * rr; z = Math.sin(th) * rr * 0.85; y = rnd() < 0.5 ? -0.75 : 0.6; }
          } else if (part === 'chest') { // round light on the chest
            const rr = Math.sqrt(rnd()) * 0.2; x = Math.cos(th) * rr; y = -0.05 + Math.sin(th) * rr; z = 0.8;
          } else if (part === 'armL' || part === 'armR') { // arm raised in a wave (L) or hanging (R)
            const sgn = part === 'armL' ? -1 : 1, t = rnd();
            const r = 0.13 * Math.sqrt(rnd()) + 0.03;
            if (part === 'armL') { x = sgn * (0.88 + t * 0.55); y = 0.25 + t * 0.75; }
            else { x = sgn * (0.9 + t * 0.15); y = 0.25 - t * 0.85; }
            x += Math.cos(th) * r; z = Math.sin(th) * r;
            if (t > 0.92) { x *= 1.02; y += part === 'armL' ? 0.06 : -0.06; }
          } else { // hover ring under the body
            const R = 0.9 + gauss() * 0.06;
            x = Math.cos(th) * R; z = Math.sin(th) * R * 0.85; y = -1.12 + gauss() * 0.04;
          }
          a[i * 3] = x; a[i * 3 + 1] = y - 0.35; a[i * 3 + 2] = z;
        }
      },
      data(a) { // flowing wave field + double helix spine
        for (let i = 0; i < COUNT; i++) {
          if (rnd() < 0.72) {
            const x = (rnd() * 2 - 1) * 3.2, z = (rnd() * 2 - 1) * 1.8;
            const y = 0.45 * Math.sin(x * 1.4) * Math.cos(z * 1.7) - 0.4;
            a[i * 3] = x; a[i * 3 + 1] = y; a[i * 3 + 2] = z;
          } else {
            const t = (rnd() * 2 - 1) * Math.PI * 2.2, strand = rnd() < 0.5 ? 0 : Math.PI;
            a[i * 3] = Math.cos(t * 1.3 + strand) * 0.55 + gauss() * 0.03;
            a[i * 3 + 1] = t * 0.32 + 0.4;
            a[i * 3 + 2] = Math.sin(t * 1.3 + strand) * 0.55 + gauss() * 0.03;
          }
        }
      },
    };
    const cache = {};
    function shapeArr(id) {
      if (!cache[id]) { cache[id] = new Float32Array(COUNT * 3); gen[id](cache[id]); }
      return cache[id];
    }

    const geo = new THREE.BufferGeometry();
    const from = new Float32Array(COUNT * 3);
    const to = new Float32Array(COUNT * 3);
    const seed = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i++) seed[i] = rnd();
    geo.setAttribute('position', new THREE.BufferAttribute(from, 3));
    geo.setAttribute('aTo', new THREE.BufferAttribute(to, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));

    const uniforms = {
      uTime: { value: 0 }, uMix: { value: 1 }, uPR: { value: renderer.getPixelRatio() },
      uSize: { value: mobile ? 34 : 26 },
      uMouse: { value: new THREE.Vector3(99, 99, 0) }, uMouseOn: { value: 0 },
      uPulseO: { value: new THREE.Vector3() }, uPulseT: { value: -10 },
      uGold: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `
        uniform float uTime, uMix, uPR, uSize, uMouseOn, uPulseT, uGold;
        uniform vec3 uMouse, uPulseO;
        attribute vec3 aTo; attribute float aSeed;
        varying vec3 vCol; varying float vA;
        void main() {
          float m = smoothstep(0.0, 1.0, uMix);
          float stagger = clamp(m * 1.6 - aSeed * 0.6, 0.0, 1.0);
          vec3 p = mix(position, aTo, stagger);
          // breathing + drift
          p *= 1.0 + 0.035 * sin(uTime * 0.55 + aSeed * 6.2831);
          p += 0.035 * vec3(sin(uTime * 0.7 + aSeed * 40.0), cos(uTime * 0.6 + aSeed * 23.0), sin(uTime * 0.5 + aSeed * 31.0));
          // mouse attraction (local space)
          vec3 d = uMouse - p; float dist = length(d.xy);
          p.xy += d.xy * 0.42 * exp(-dist * dist * 0.9) * uMouseOn;
          // click pulse: expanding shell
          float t = uTime - uPulseT;
          vec3 q = p - uPulseO; float r = length(q);
          float ring = exp(-pow((r - t * 3.2) * 2.2, 2.0)) * exp(-t * 1.1);
          p += normalize(q + 1e-4) * ring * 0.55;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = uSize * uPR * (0.35 + aSeed * 0.85) / -mv.z;
          vec3 blue = vec3(0.953, 0.937, 0.902);
          vec3 gold = vec3(1.0, 0.357, 0.122);
          float g = step(0.86 - uGold * 0.2, aSeed);
          vCol = mix(blue, gold, g) + ring * 0.6;
          vA = (0.35 + 0.65 * fract(aSeed * 13.7)) * (0.75 + ring);
        }`,
      fragmentShader: `
        varying vec3 vCol; varying float vA;
        void main() {
          vec2 c = gl_PointCoord - 0.5; float d = dot(c, c);
          if (d > 0.25) discard;
          float a = smoothstep(0.25, 0.0, d) * vA;
          gl_FragColor = vec4(vCol * a, a);
        }`,
    });
    const points = new THREE.Points(geo, mat);
    group.add(points);

    let running = false, raf = 0, last = performance.now(), morphStart = 0, morphDur = 1.8;
    const target = { rx: 0, ry: 0 }, cur = { rx: 0, ry: 0 };
    const mouseNDC = new THREE.Vector2(), ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    const hit = new THREE.Vector3();
    let mouseOnTarget = 0;

    function layout() {
      const w = stageEl.clientWidth || window.innerWidth, h = stageEl.clientHeight || window.innerHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      fit();
    }
    // Fit the cloud into the free band between the top bar and the chat column.
    // The band may overlap the column top a little; the text has a shadow.
    const fitTarget = { y: 1, s: 0.9 };
    function fit() {
      const w = stageEl.clientWidth || window.innerWidth, h = stageEl.clientHeight || window.innerHeight;
      const centerEl = stageEl.querySelector('.ai-center');
      const topEl = stageEl.querySelector(w < 720 ? '.ai-rail' : '.ai-top');
      const bandTop = topEl ? topEl.getBoundingClientRect().bottom + 6 : 70;
      const cr = centerEl ? centerEl.getBoundingClientRect() : { top: h * 0.55, height: 0 };
      const bandBottom = Math.max(bandTop + 160, cr.top + Math.min(90, cr.height * 0.25));
      const worldH = 2 * camera.position.z * Math.tan((camera.fov * Math.PI) / 360);
      const pxToWorld = worldH / h;
      const bandH = (bandBottom - bandTop) * pxToWorld, bandW = w * pxToWorld;
      fitTarget.s = Math.min(bandH / 4.3, bandW / 4.6, 1.15);
      fitTarget.y = (h / 2 - (bandTop + bandBottom) / 2) * pxToWorld;
    }
    layout();
    group.position.y = fitTarget.y; group.scale.setScalar(fitTarget.s);
    window.addEventListener('resize', layout);
    if (window.ResizeObserver) new ResizeObserver(fit).observe(stageEl.querySelector('.ai-center'));

    function toLocal(cx, cy) {
      const r = canvas.getBoundingClientRect();
      mouseNDC.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(mouseNDC, camera);
      if (!ray.ray.intersectPlane(plane, hit)) return null;
      return group.worldToLocal(hit.clone());
    }

    function frame(now) {
      if (!running) return;
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      uniforms.uTime.value += dt;
      const mt = (uniforms.uTime.value - morphStart) / morphDur;
      uniforms.uMix.value = Math.min(1, Math.max(0, mt));
      uniforms.uMouseOn.value += (mouseOnTarget - uniforms.uMouseOn.value) * 0.08;
      cur.rx += (target.rx - cur.rx) * 0.04; cur.ry += (target.ry - cur.ry) * 0.04;
      group.rotation.y = uniforms.uTime.value * 0.06 + cur.ry;
      group.rotation.x = cur.rx;
      group.position.y += (fitTarget.y - group.position.y) * 0.06;
      group.scale.setScalar(group.scale.x + (fitTarget.s - group.scale.x) * 0.06);
      renderer.render(scene, camera);
    }

    return {
      run(on) {
        if (on && !running) { running = true; last = performance.now(); raf = requestAnimationFrame(frame); }
        if (!on && running) { running = false; cancelAnimationFrame(raf); }
      },
      shape(id, instant) {
        // freeze the current blend into "from", then morph to the new target
        const m = instant ? 1 : uniforms.uMix.value;
        for (let i = 0; i < COUNT * 3; i++) {
          const s = Math.min(1, Math.max(0, (m * 1.6 - seed[(i / 3) | 0] * 0.6)));
          const e = s * s * (3 - 2 * s);
          from[i] = from[i] + (to[i] - from[i]) * e;
        }
        const next = shapeArr(id);
        if (instant) from.set(next);
        to.set(next);
        geo.attributes.position.needsUpdate = true;
        geo.attributes.aTo.needsUpdate = true;
        morphStart = uniforms.uTime.value;
        uniforms.uMix.value = instant ? 1 : 0;
        if (instant) morphStart = -10;
        uniforms.uGold.value = id === 'taras' ? 1 : 0;
      },
      pointer(cx, cy, on) {
        mouseOnTarget = on ? 1 : 0;
        if (!on) return;
        const p = toLocal(cx, cy);
        if (p) uniforms.uMouse.value.copy(p);
        const w = window.innerWidth, h = window.innerHeight;
        target.ry = ((cx / w) - 0.5) * 0.5;
        target.rx = ((cy / h) - 0.5) * 0.25;
      },
      pulse(cx, cy) {
        const p = toLocal(cx, cy);
        uniforms.uPulseO.value.copy(p || new THREE.Vector3());
        uniforms.uPulseT.value = uniforms.uTime.value;
      },
      mood(state) {
        // thinking = slow golden pulse from the center
        if (state === 'thinking') { uniforms.uPulseO.value.set(0, 0, 0); uniforms.uPulseT.value = uniforms.uTime.value; }
      },
    };
  }

  /* ---------- panel toggle ---------- */
  function openPanel() {
    if (isOpen) return;
    isOpen = true;
    rootEl.dataset.open = 'true';
    stageEl.dataset.open = 'true';
    stageEl.setAttribute('aria-hidden', 'false');
    fabEl.setAttribute('aria-expanded', 'true');
    lockPage();
    syncViewport();
    startCosmos();
    setTimeout(() => { if (FINE_POINTER) inputEl.focus(); }, 60);
    scrollToBottom();
    try { if (window.analytics && window.analytics.track) window.analytics.track('ai_chat_open', { v: WIDGET_VERSION }); } catch (e) {}
    // Note: the welcome message is injected (and saved to history) by
    // renderAll() during mount, never here. Injecting here would cause
    // a duplicate welcome on first open (RCA-2026-06-21 / decision.md #6).
  }

  function closePanel() {
    if (!isOpen) return;
    isOpen = false;
    rootEl.dataset.open = 'false';
    stageEl.dataset.open = 'false';
    stageEl.setAttribute('aria-hidden', 'true');
    fabEl.setAttribute('aria-expanded', 'false');
    cursorEl.dataset.on = 'false';
    if (inputEl) inputEl.blur();
    unlockPage();
    stageEl.dataset.kb = 'false';
    if (cosmos) cosmos.run(false);
    fabEl.focus({ preventScroll: true });
  }

  function toggleOpen() {
    isOpen ? closePanel() : openPanel();
  }

  /* ---------- input ---------- */
  function handleInputKey(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage(inputEl.value);
    }
  }

  /* Autosize the textarea: one line until the user pastes multi-line text
     or types a hard newline (Shift+Enter). Reset to one line on send. */
  let typePulseAt = 0;
  function typingRipple() {
    if (!cosmos || !inputEl) return;
    const now = performance.now();
    if (now - typePulseAt < 220) return;
    typePulseAt = now;
    const r = inputEl.getBoundingClientRect();
    const x = r.left + Math.min(r.width - 8, 12 + inputEl.value.length * 7.5 % Math.max(40, r.width));
    cosmos.pulse(x, r.top - 40 - Math.random() * 120);
  }
  const TOPIC_SHAPES = [
    ['taras', /\b(taras|who are you|experience|background|cv|resume|hire|hiring|role|team|salary|rate)\b/i],
    ['data', /\b(data|crm|lead|leads|report|dashboard|analytics|database|numbers|price|cost|budget)\b/i],
    ['systems', /\b(system|systems|automat\w*|workflow|n8n|integrat\w*|process|pipeline|agent|agents|bot|chatbot)\b/i],
  ];
  function shapeForTopic(text) {
    for (const [id, re] of TOPIC_SHAPES) {
      if (!re.test(text)) continue;
      const i = SHAPES.findIndex((s) => s.id === id);
      if (i >= 0 && i !== shapeIndex) setShape(i);
      return;
    }
  }
  function autosizeInput() {
    typingRipple();
    if (!inputEl) return;
    inputEl.style.height = 'auto';
    const next = Math.min(inputEl.scrollHeight, 120);
    inputEl.style.height = next + 'px';
  }

  /* ---------- send ---------- */
  function nbAttribution() {
    try {
      const touch = window.analytics?.getAttribution?.()?.lastTouch;
      if (touch?.utm_source !== 'youtube' || touch.utm_campaign !== 'neuralbrief') return {};
      const age = Date.now() - Date.parse(touch.last_seen_at);
      if (!(age >= 0 && age < 7 * 86400000)) return {};
      const code = touch.utm_content;
      return { campaign: 'neuralbrief', placement: typeof code === 'string' && /^NB-[A-F0-9]{10}$/.test(code) ? code : 'profile' };
    } catch { return {}; }
  }

  function recordChatResponse(source) {
    if (!source.campaign) return;
    try {
      const key = 'nb-chat-response:' + source.placement;
      if (window.sessionStorage.getItem(key)) return;
      window.analytics.track('nb_chat_response', source);
      window.sessionStorage.setItem(key, '1');
    } catch { /* Analytics must never interrupt chat. */ }
  }

  async function sendMessage(text) {
    text = (text || '').trim();
    if (!text || isBusy) return;

    // --- Hardening v2: client-side guards (cost protection + abuse) ---

    // 1. Length cap
    if (text.length > MAX_INPUT) {
      const errText = `Your message is too long (${text.length} characters). Please keep it under ${MAX_INPUT} characters.`;
      addMessage('error', errText);
      history.push({ role: 'error', text: errText, ts: Date.now() });
      saveHistory(history);
      setStatus('error', 'Too long');
      return;
    }

    // 2. Max messages per session
    const msgCount = _getMsgCount();
    if (msgCount >= MAX_MESSAGES_PER_SESSION) {
      const errText = `You've reached the message limit for this session (${MAX_MESSAGES_PER_SESSION}). Start a new session by clearing site data to continue.`;
      addMessage('error', errText);
      history.push({ role: 'error', text: errText, ts: Date.now() });
      saveHistory(history);
      setStatus('error', 'Limit reached');
      return;
    }

    // 3. Rate limit
    const now = Date.now();
    const rate = _rateCheck(now);
    if (!rate.ok) {
      const secs = Math.ceil(rate.retryMs / 1000);
      const errText = `You're sending messages too quickly. Please wait ${secs} second${secs === 1 ? '' : 's'} before trying again.`;
      addMessage('error', errText);
      history.push({ role: 'error', text: errText, ts: Date.now() });
      saveHistory(history);
      setStatus('error', 'Slow down');
      return;
    }

    // --- Pass guards: proceed ---
    isBusy = true;
    inputEl.value = '';
    inputEl.style.height = 'auto';
    inputEl.disabled = true;
    sendBtn.disabled = true;

    addMessage('user', text);
    history.push({ role: 'user', text, ts: Date.now() });
    saveHistory(history);
    stageEl.dataset.chatting = 'true';

    // Record rate + message count (after pass)
    _rateRecord(now, rate.log);
    _setMsgCount(msgCount + 1);

    // hide quick prompts after first user message
    if (!quickEl.hidden) quickEl.hidden = true;

    const typing = el(
      'div',
      { class: 'ai-typing', 'aria-label': 'Assistant is typing' },
      [el('span', { class: 'ai-typing-dot' }), el('span', { class: 'ai-typing-dot' }), el('span', { class: 'ai-typing-dot' })]
    );
    messagesEl.appendChild(typing);
    scrollToBottom();

    setStatus('thinking', 'Thinking…');
    shapeForTopic(text);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 60_000);

    try {
      const source = nbAttribution();
      const res = await fetch(N8N_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatInput: text, sessionId: SESSION_ID, ...source }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      typing.remove();

      if (!res.ok) {
        const errText = `Sorry, the assistant is temporarily unavailable (HTTP ${res.status}). Please try again in a moment.`;
        addMessage('error', errText);
        history.push({ role: 'error', text: errText, ts: Date.now() });
        saveHistory(history);
        setStatus('error', `Error · HTTP ${res.status}`);
        return;
      }

      const data = await res.json();
      if (typeof data?.output === 'string' && data.output.trim()) recordChatResponse(source);
      const reply = (data && (data.output || data.response || data.text)) || 'I have no answer for that right now.';
      addMessage('bot', reply);
      if (cosmos) cosmos.pulse(window.innerWidth / 2, window.innerHeight * 0.3);
      history.push({ role: 'bot', text: reply, ts: Date.now() });
      saveHistory(history);
      setStatus('online', 'AI assistant · online');
    } catch (err) {
      clearTimeout(timeoutId);
      typing.remove();
      const isAbort = err.name === 'AbortError';
      let errText;
      if (isAbort) {
        errText = 'Request timed out. The assistant took too long to respond. Please try again.';
      } else if (err && err.name === 'TypeError' && /fetch/i.test(err.message || '')) {
        errText = 'Network error: the chat assistant is temporarily unavailable. Please retry, or write to Taras on Telegram: ' + TELEGRAM_URL;
      } else {
        errText = 'Network error. Please check your connection and try again.';
      }
      addMessage('error', errText);
      history.push({ role: 'error', text: errText, ts: Date.now() });
      saveHistory(history);
      setStatus('error', isAbort ? 'Timeout' : 'Offline');
    } finally {
      isBusy = false;
      inputEl.disabled = false;
      sendBtn.disabled = false;
      if (FINE_POINTER) inputEl.focus();
    }
  }

  /* ---------- boot ---------- */
  try { window.__aiWidget = { version: WIDGET_VERSION, sessionId: SESSION_ID, open: () => openPanel(), close: () => closePanel() }; } catch (e) {}

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }

  /* CTA hook: any element with [data-open-ai-chat] opens the panel */
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-open-ai-chat], #aiCtaOpen');
    if (t) {
      e.preventDefault();
      openPanel();
    }
  });
})();
