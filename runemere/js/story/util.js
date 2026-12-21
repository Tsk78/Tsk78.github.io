// Small shared helpers. No DOM access at import time, so render.js and
// content.js can also run in Node (tools/build-codex.mjs).

export function emitter() {
  const map = new Map();
  return {
    on(type, fn) {
      if (!map.has(type)) map.set(type, new Set());
      map.get(type).add(fn);
      return () => map.get(type)?.delete(fn);
    },
    emit(type, detail) {
      for (const fn of map.get(type) || []) {
        try { fn(detail); } catch (err) { console.error(`[story] ${type} handler`, err); }
      }
      for (const fn of map.get('*') || []) {
        try { fn(type, detail); } catch (err) { console.error('[story] * handler', err); }
      }
    },
  };
}

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

// Appendix B placeholders are written as "[LIKE THIS]". They render as a
// visibly unfinished token and are never turned into links.
export const isPlaceholder = (v) => typeof v === 'string' && /^\[[^\]]*\]$/.test(v.trim());
export const hasValue = (v) => v != null && v !== '' && !isPlaceholder(v);

export function safeUrl(url) {
  if (!hasValue(url)) return '';
  const s = String(url).trim();
  if (/^(https?:|mailto:|\.{0,2}\/|#)/i.test(s) || /^[\w.-]+\.(pdf|html?)$/i.test(s)) return s;
  return '';
}

export const isExternal = (url) => /^https?:/i.test(url);

// localStorage wrapped so private windows and blocked storage never throw.
export const store = {
  get(key, fallback = null) {
    try {
      const raw = globalThis.localStorage?.getItem(key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch { return fallback; }
  },
  set(key, value) {
    try { globalThis.localStorage?.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
  },
  remove(key) {
    try { globalThis.localStorage?.removeItem(key); } catch { /* ignore */ }
  },
};

export function prefersReducedMotion() {
  try { return !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// True when a key event should be left alone (typing in a field, or a chord
// that belongs to the browser).
export function isTypingTarget(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}
