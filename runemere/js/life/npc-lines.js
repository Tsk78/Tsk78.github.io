// What the townsfolk say. The first line is always true of this reader's
// progress and points at something; the second is the old flavour line, and
// they take turns. Pure, so tests/npc-lines.test.mjs can read it in Node.
// The works list and the map carry the same facts in plain words.
//
//   s: { projects: [{ slug, title }], opened: Set of slugs,
//        stops: [{ id, name }] (the readable ones), lit: Set of ids, beacon }

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];
export const count = (n) => WORDS[n] || String(n);

export const FLAVOUR = {
  tinker: 'Tick, tock. Mind the cobbles.',
  scrivener: 'The quill writes on without me.',
  ferrywoman: 'The Mere keeps its own time.',
};

export const nextProject = (s) => s.projects.find((p) => !s.opened.has(p.slug)) || null;
export const nextStop = (s) => s.stops.find((p) => !s.lit.has(p.id)) || null;

const TRUE = {
  tinker(s) {
    const left = s.projects.filter((p) => !s.opened.has(p.slug)).length, next = nextProject(s);
    if (!next) return 'Every lamp on the Row is lit.';
    return left === 1 ? `One lamp still dark: ${next.title}.` : `${count(left)} lamps still dark. ${next.title} is next.`;
  },
  scrivener: (s) => (s.lit.has('D') ? 'You have read what I keep up here.' : 'The Chronicle is open. Read it at the door.'),
  ferrywoman(s) {
    const next = nextStop(s);
    if (next) return `No light yet at ${next.name}.`;
    return s.beacon ? 'The beacon is burning. Nothing is left dark.' : 'Every landmark is lit. The beacon waits.';
  },
};

export const linesFor = (name, s) => [TRUE[name](s), FLAVOUR[name]];
