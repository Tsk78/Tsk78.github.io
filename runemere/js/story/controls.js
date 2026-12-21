// Keyboard map (§6.1) and focus helpers. Keys become named actions; the
// story shell (index.js) decides what each action does in the current state.

import { isTypingTarget } from './util.js';

export const KEYMAP = [
  { action: 'next', keys: ['ArrowRight', ' ', 'n'], label: '→ / Space / N', text: 'Next stop (follow Folio)' },
  { action: 'prev', keys: ['ArrowLeft', 'b'], label: '← / B', text: 'Previous stop' },
  { action: 'jump', keys: ['1', '2', '3', '4', '5', '6'], label: '1 – 6', text: 'Jump to a stop' },
  { action: 'look', keys: ['w', 'a', 's', 'd', 'ArrowUp', 'ArrowDown'], label: 'W A S D', text: 'Look around (no panel open)' },
  { action: 'zoom', keys: ['+', '=', '-', '_'], label: '+ / −', text: 'Zoom' },
  { action: 'open', keys: ['Enter'], label: 'Enter', text: 'Open the focused landmark' },
  { action: 'escape', keys: ['Escape'], label: 'Esc', text: 'Close a panel, skip the intro, stop travel' },
  { action: 'map', keys: ['m'], label: 'M', text: 'Map' },
  { action: 'codex', keys: ['p'], label: 'P', text: 'Codex, the plain portfolio' },
  { action: 'mute', keys: ['M'], shift: true, label: 'Shift + M', text: 'Sound on / off' },
  { action: 'help', keys: ['?'], label: '?', text: 'This card' },
];

const INTERACTIVE = 'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';

export function actionFor(e) {
  if (e.metaKey || e.ctrlKey || e.altKey) return null;
  const k = e.key.length === 1 && !e.shiftKey ? e.key.toLowerCase() : e.key;
  if (e.shiftKey && (e.key === 'M' || e.key === 'm')) return { action: 'mute' };
  for (const m of KEYMAP) {
    if (m.shift) continue;
    if (m.keys.includes(k) || m.keys.includes(e.key)) {
      const out = { action: m.action, key: e.key };
      if (m.action === 'jump') out.index = +e.key - 1;
      if (m.action === 'zoom') out.dir = e.key === '-' || e.key === '_' ? 1 : -1;
      if (m.action === 'look') out.dir = { w: [0, 1], s: [0, -1], a: [-1, 0], d: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[k];
      return out;
    }
  }
  return null;
}

// dispatch(action, event) returns true when it handled the key.
export function createControls({ dispatch, enabled = () => true }) {
  function onKey(e) {
    if (e.defaultPrevented || !enabled()) return;
    if (isTypingTarget(e.target)) return;
    const a = actionFor(e);
    if (!a) return;
    // Space and Enter keep their native meaning on buttons, links and inside panels.
    const onControl = e.target.closest?.(INTERACTIVE) && e.target !== document.body;
    if ((e.key === ' ' || e.key === 'Enter') && onControl) return;
    if (a.action === 'open') return; // Enter on a focused hotspot is a native button press
    if (dispatch(a.action, a, e)) e.preventDefault();
  }
  addEventListener('keydown', onKey);
  return { destroy: () => removeEventListener('keydown', onKey) };
}

// Help card (?). A small dialog; Esc or the button closes and returns focus.
export function createHelp({ root = document.body } = {}) {
  const d = document.createElement('dialog');
  d.className = 'rm-help';
  d.setAttribute('aria-labelledby', 'rm-help-title');
  d.innerHTML = `<h2 id="rm-help-title" class="rm-title">Keys of the vale</h2>
<dl class="rm-keys">${KEYMAP.map((m) => `<div><dt><kbd>${m.label}</kbd></dt><dd>${m.text}</dd></div>`).join('')}</dl>
<p class="rm-muted rm-small">Touch: tap Folio or ‹ › to travel, drag to look, pinch to zoom.</p>
<form method="dialog"><button class="rm-btn" value="close">Close</button></form>`;
  root.appendChild(d);
  let back = null;
  d.addEventListener('close', () => back?.focus?.());
  return {
    el: d,
    get open() { return d.open; },
    show() { back = document.activeElement; d.showModal(); },
    close() { d.close(); },
    toggle() { d.open ? d.close() : this.show(); },
  };
}

export function focusFirst(container) {
  const el = container.querySelector('[autofocus]') || container.querySelector(INTERACTIVE);
  el?.focus();
  return el;
}
