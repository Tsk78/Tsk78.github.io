// Visited / lit / found state, saved in localStorage (every access wrapped).
// "Lit" counts the five readable stops B–F; t = lit / 5 drives time of day.

import { store, emitter } from './util.js';

const KEY = 'runemere.progress.v1';
const blank = () => ({
  introSeen: false, visited: [], lit: [], projectsOpened: [], eggs: [], hintsShown: [],
  beaconLit: false, freeRoam: false, settings: { reducedMotion: null, sound: false, hints: true },
});

export function createProgress({ key = KEY, readableStops = ['B', 'C', 'D', 'E', 'F'] } = {}) {
  const bus = emitter();
  let s = { ...blank(), ...store.get(key, {}) };
  s.settings = { ...blank().settings, ...(s.settings || {}) };
  const save = () => store.set(key, s);
  const add = (list, v) => { if (s[list].includes(v)) return false; s[list].push(v); save(); return true; };

  const api = {
    get state() { return structuredCloneSafe(s); },
    on: bus.on,
    isReturning: () => s.introSeen,
    markIntroSeen() { if (!s.introSeen) { s.introSeen = true; save(); } },
    visit(stopId) { if (add('visited', stopId)) bus.emit('visit', stopId); },
    hasVisited: (id) => s.visited.includes(id),
    light(stopId) {
      if (!readableStops.includes(stopId)) return false;
      if (!add('lit', stopId)) return false;
      bus.emit('lit', { stop: stopId, t: api.timeOfDay() });
      return true;
    },
    isLit: (id) => s.lit.includes(id),
    lit: () => [...s.lit],
    timeOfDay: () => Math.min(1, s.lit.length / readableStops.length),
    openedProject(slug) { if (add('projectsOpened', slug)) bus.emit('project', slug); },
    hasOpened: (slug) => s.projectsOpened.includes(slug),
    // first stop (in tour order) not yet visited, or null when all are
    nextUnvisited(stops) { return stops.find((st) => st.id !== 'A' && !s.visited.includes(st.id)) || null; },
    nextUnlit(stops) { return stops.find((st) => readableStops.includes(st.id) && !s.lit.includes(st.id)) || null; },
    findEgg(id) { const isNew = add('eggs', id); if (isNew) bus.emit('egg', id); return isNew; },
    eggs: () => [...s.eggs],
    hintShown(id) { return s.hintsShown.includes(id); },
    markHint(id) { add('hintsShown', id); },
    setBeaconLit() { if (!s.beaconLit) { s.beaconLit = true; save(); } },
    get beaconLit() { return s.beaconLit; },
    setFreeRoam(v = true) { s.freeRoam = !!v; save(); },
    setting(name, value) {
      if (value === undefined) return s.settings[name];
      s.settings[name] = value; save(); bus.emit('setting', { name, value });
      return value;
    },
    reset() { s = blank(); store.remove(key); bus.emit('reset'); },
  };
  return api;
}

function structuredCloneSafe(o) { return JSON.parse(JSON.stringify(o)); }
