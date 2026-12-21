// Easter-egg logic hooks (§6.4). This module only detects and reports; the
// world plays the reward on the 'egg' event. None holds essential content.

import { emitter, esc, isTypingTarget } from './util.js';

export const EGGS = {
  pell: { name: 'Pell yard', combo: ['q', 'w', 'e', 'e', 'Shift+R'] },
  bell: { name: 'The Drowned Bell' },
  knight: { name: 'Knight Folio', combo: ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'] },
  read: { name: 'Read the ink', combo: ['r', 'e', 'a', 'd'], ms: 5000 },
  moonring: { name: 'Moonring initials' },
  koi: { name: 'Seven koi', need: 7 },
  source: { name: 'View source' },
};

const comboKey = (e) => {
  if (e.key === 'Shift') return null;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  return e.shiftKey && k.length === 1 ? `Shift+${k.toUpperCase()}` : k;
};
const LABEL = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', 'Shift+R': 'SHIFT R' };

export function createEggs({ progress, root = document.body, site = {}, showCombo = true } = {}) {
  const bus = emitter();
  const pos = Object.fromEntries(Object.keys(EGGS).filter((k) => EGGS[k].combo).map((k) => [k, 0]));
  const sets = { moonring: new Set(), koi: new Set() };
  let comboEl = null, comboTimer = 0;

  function found(id, detail = {}) {
    const isNew = progress ? progress.findEgg(id) : true;
    const info = { id, name: EGGS[id]?.name || id, isNew, total: Object.keys(EGGS).length, count: progress?.eggs().length, ...detail };
    bus.emit('egg', info);
    return info;
  }

  // The clip's combo strip: keys appear struck through as they are typed.
  function drawCombo(id, n) {
    if (!showCombo || id !== 'pell') return;
    if (!comboEl) {
      comboEl = document.createElement('p');
      comboEl.className = 'rm-combo';
      comboEl.setAttribute('aria-hidden', 'true');
      root.appendChild(comboEl);
    }
    comboEl.innerHTML = EGGS.pell.combo.map((k, i) => `<span class="${i < n ? 'rm-struck' : ''}">${esc(LABEL[k] || k.toUpperCase())}</span>`).join(' ');
    comboEl.classList.add('rm-in');
    clearTimeout(comboTimer);
    comboTimer = setTimeout(() => comboEl.classList.remove('rm-in'), n >= EGGS.pell.combo.length ? 1600 : 2500);
  }

  function onKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
    const k = comboKey(e);
    if (!k) return;
    for (const id of Object.keys(pos)) {
      const combo = EGGS[id].combo;
      if (combo[pos[id]] === k) pos[id]++;
      else pos[id] = combo[0] === k ? 1 : 0;
      if (pos[id] > 1 || (id === 'pell' && pos[id] > 0)) drawCombo(id, pos[id]);
      if (pos[id] === combo.length) { pos[id] = 0; found(id, { ms: EGGS[id].ms }); }
    }
  }
  addEventListener('keydown', onKey);

  // View source: a console greeting (the ASCII map comment lives in the HTML).
  try {
    const mail = site.email && !/^\[/.test(site.email) ? ` Write to ${site.email}.` : '';
    console.log(`%cRunemere%c\nYou read the source, so you are a Reader too.${mail}\nThe valley was written by ${site.name || 'the Wright'}.`,
      'font: 600 20px serif; letter-spacing: .12em; color: #f2b23a', 'font: 13px monospace; color: #e9e3d6');
  } catch { /* ignore */ }

  return {
    on: bus.on, found,
    // the world calls these from its click handlers
    touchStone(index, total = 9) {
      sets.moonring.add(index);
      bus.emit('progress', { id: 'moonring', count: sets.moonring.size, need: total });
      if (sets.moonring.size === total) return found('moonring');
      return null;
    },
    touchKoi(id, need = EGGS.koi.need) {
      sets.koi.add(id);
      bus.emit('progress', { id: 'koi', count: sets.koi.size, need });
      if (sets.koi.size === need) { sets.koi.clear(); return found('koi', { travelTo: 'F' }); }
      return null;
    },
    ringBell: () => found('bell', { open: 'unfinished' }),
    pell: () => found('pell'),
    destroy() { removeEventListener('keydown', onKey); comboEl?.remove(); },
  };
}
