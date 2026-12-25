// Road names: every open card has an address (/#/keyglance), so it can be
// shared, reloaded and left with the browser's Back button.
// The address keeps one entry for "a card" above the plain world: opening a
// card adds it, opening another replaces it, closing goes back off it.
const HASH = /^#\/([\w-]+)\/?$/;

export function createRoute({ slugs, onRoute }) {
  let open = null;       // the card showing now
  let heading = null;    // the card an address asked for, on its way
  let leaving = false;   // a history.back() of ours is in flight
  let leaveTimer = 0;
  const read = () => { const m = HASH.exec(location.hash); return m && slugs.includes(m[1]) ? m[1] : null; };
  const base = () => location.pathname + location.search;
  const onCard = () => !!history.state?.card;

  function sync() {
    if (leaving) return;
    const want = open || heading;
    if (want) {
      if (!onCard()) history.pushState({ card: want, ours: true }, '', `#/${want}`);
      else if (read() !== want) history.replaceState({ ...history.state, card: want }, '', `#/${want}`);
    } else if (onCard()) {
      if (!history.state.ours) { history.replaceState(null, '', base()); return; }   // came in on the link: nothing of ours behind it
      leaving = true;
      leaveTimer = setTimeout(() => { leaving = false; if (!open && !heading && onCard()) history.replaceState(null, '', base()); }, 600);
      history.back();
    }
  }
  addEventListener('popstate', () => {
    const slug = read();
    if (leaving) { leaving = false; clearTimeout(leaveTimer); sync(); return; }
    // typed or linked while the world was up: make it a card entry of ours
    if (slug && !onCard()) history.replaceState({ card: slug, ours: true }, '');
    if (slug === open) return;
    heading = slug;
    onRoute(slug);
  });

  const first = read();   // the card this page was opened on
  if (first && !onCard()) history.replaceState({ card: first, ours: false }, '');
  return {
    get first() { return read(); },
    href: (slug) => location.origin + location.pathname + `#/${slug}`,
    opened(slug) { open = slug; heading = null; sync(); },
    // (a tick later: one card closing for the next is a single change)
    closed() { open = null; setTimeout(() => { if (!open) sync(); }, 0); },
    cancelled() { if (heading) { heading = null; sync(); } },
  };
}
