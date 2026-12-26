// Prefetch Runemere before the visitor asks for it (fast-loading, idea 4).
// main.js calls prefetchRunemere() when the knight comes near the Waystone
// Arch or the stamp book opens (its last line is the way across). The files
// (runemere/prefetch.json, written by tools/prefetch-list.mjs) go into the
// HTTP cache at idle priority, as <link rel="prefetch">, so they never hold up
// the valley's own loads; Runemere's own fetches, and its service worker's,
// then find them there. Not on a data saver, a slow connection, or a phone on
// a cellular connection.

let started = false;

export function mayPrefetch() {
  const c = navigator.connection;
  if (!c) return true;   // (Safari and Firefox don't say; their visitors get it)
  if (c.saveData) return false;
  if (/(^|-)2g$|^3g$/.test(c.effectiveType || '')) return false;
  if (c.type === 'cellular' && matchMedia('(pointer: coarse)').matches) return false;
  return true;
}

export function prefetchRunemere(why) {
  if (started || !mayPrefetch()) return;
  started = true;
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 200));
  idle(async () => {
    let files = [];
    try { files = (await (await fetch('runemere/prefetch.json')).json()).files || []; } catch (e) { return; }
    window.__rmPrefetch = { why, n: files.length };   // (for tests)
    const link = document.createElement('link');
    if (link.relList && link.relList.supports && link.relList.supports('prefetch')) {
      for (const href of files) document.head.append(Object.assign(document.createElement('link'), { rel: 'prefetch', href }));
    } else {
      // no rel=prefetch (Safari): one low-priority fetch at a time
      for (const href of files) { try { await fetch(href, { priority: 'low' }); } catch (e) { /* offline: skip */ } }
    }
  }, { timeout: 4000 });
}
