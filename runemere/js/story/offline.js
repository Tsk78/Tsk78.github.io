// Offline support (§8.5): registers runemere/sw.js, scoped to the Runemere
// root. After the first visit the shell, content, models and route pages come
// from the cache, so the valley and the Codex open with no network.
//
// The first visit's own requests happen before the worker controls the page,
// so once it is active the page hands it the list of what it already loaded
// ("warm"), minus audio. Audio is never cached until the visitor unmutes
// (swMessage({ type: 'sound', on: true })).
//
// ?sw=0 unregisters the worker (debugging).

import { ROOT } from './panels.js';

const AUDIO = /\.(mp3|ogg|oga|opus|wav|m4a|aac|flac|webm)(\?|$)/i;

export function swMessage(msg) {
  try { navigator.serviceWorker?.controller?.postMessage(msg); } catch { /* no worker */ }
}

export async function registerServiceWorker({ disabled = false } = {}) {
  const sw = navigator.serviceWorker;
  if (!sw || !globalThis.isSecureContext) return null;
  try {
    if (disabled) {
      for (const r of await sw.getRegistrations()) if (r.scope === ROOT.href) await r.unregister();
      return null;
    }
    const reg = await sw.register(new URL('sw.js', ROOT).href, { scope: ROOT.pathname });
    const warm = () => {
      const urls = performance.getEntriesByType('resource').map((e) => e.name)
        .concat(location.href.split('#')[0])
        .filter((u) => (u.startsWith(location.origin) || /fonts\.(googleapis|gstatic)\.com/.test(u)) && !AUDIO.test(u));
      (sw.controller || reg.active)?.postMessage({ type: 'warm', urls: [...new Set(urls)] });
    };
    // twice: requests still in flight when the worker took over finish later
    const twice = (first) => { setTimeout(warm, first); setTimeout(warm, first + 60000); };
    if (sw.controller) twice(4000);
    else sw.addEventListener('controllerchange', () => twice(500), { once: true });
    return reg;
  } catch (err) {
    console.warn('[story] service worker', err);
    return null;
  }
}
