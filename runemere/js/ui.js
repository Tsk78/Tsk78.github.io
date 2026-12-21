// DOM layer (plan §6.2): content lives in real HTML, never in the canvas. The
// panel shows a section of the prerendered codex (so the words exist once, in
// index.html, built from content.json); the codex itself is the plain mode.
const $ = (id) => document.getElementById(id);

export class UI {
  constructor(content) {
    this.content = content;
    this.panel = $('panel'); this.body = $('panel-body');
    this.promptEl = $('prompt'); this.promptBtn = $('prompt-btn');
    this.speechEl = $('speech');
    this.codex = $('codex');
    this.opener = null;
    $('panel-close').addEventListener('click', () => this.onClose && this.onClose());
    const S = content.site;
    document.querySelector('.tc-name').textContent = S.name;
    document.querySelector('.tc-role').textContent = `${S.role} · ${S.city}`;
    $('btn-codex').addEventListener('click', () => this.setPlain(!document.body.classList.contains('plain')));
    const back = $('codex-back');
    if (back) { back.hidden = false; back.addEventListener('click', () => this.setPlain(false)); }
  }

  get open() { return !this.panel.hidden; }
  // section: arrival | about | projects | chronicle | skills | contact; id: project slug
  show(section, id) {
    const C = this.content, S = C.site;
    const frag = document.createElement('div');
    const kicker = { arrival: 'Waystone Arch', about: 'Hearthstead · About', projects: 'Guild Row · Works', chronicle: 'Chronicle Tower · Experience', skills: 'The Moonring · Skills', contact: 'Beacon Keep · Contact' }[section] || '';
    if (section === 'arrival') {
      frag.innerHTML = `<p class="kicker">${kicker}</p><h2 id="panel-title" tabindex="-1"></h2><p class="cx-role"></p><p class="cx-pos"></p>`;
      frag.querySelector('h2').textContent = S.name;
      frag.querySelector('.cx-role').textContent = `${S.role} · ${S.city}`;
      frag.querySelector('.cx-pos').textContent = S.positioning;
    } else {
      const src = this.codex.querySelector(`section[data-section="${section}"]`);
      if (!src) return;
      const copy = src.cloneNode(true);
      copy.removeAttribute('id'); copy.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
      const h = copy.querySelector('h2');
      if (h) { h.id = 'panel-title'; h.tabIndex = -1; }
      frag.innerHTML = `<p class="kicker">${kicker}</p>`;
      frag.appendChild(copy);
      if (section === 'projects' && id) {
        const art = copy.querySelector(`[data-slug="${CSS.escape(id)}"]`);
        if (art) requestAnimationFrame(() => art.scrollIntoView({ block: 'start' }));
      }
    }
    this.body.replaceChildren(frag);
    this.opener = document.activeElement;
    this.panel.hidden = false;
    this.panel.scrollTop = 0;
    const t = this.body.querySelector('#panel-title');
    if (t) t.focus({ preventScroll: true });
  }
  hide() {
    if (this.panel.hidden) return;
    this.panel.hidden = true;
    if (this.opener && this.opener.focus && document.contains(this.opener)) this.opener.focus({ preventScroll: true });
  }

  prompt(slot, onGo) {
    if (!slot) { this.promptEl.hidden = true; this.promptSlot = null; return; }
    if (this.promptSlot === slot) return;
    this.promptSlot = slot;
    const what = { arrival: 'Read the name', about: 'About', projects: 'Works', chronicle: 'Chronicle', skills: 'Skills', contact: 'Contact' }[slot.section] || '';
    this.promptBtn.innerHTML = '';
    this.promptBtn.append(document.createTextNode(`${slot.name}${what ? ' · ' + what : ''}`));
    const small = document.createElement('small'); small.textContent = matchMedia('(pointer: coarse)').matches ? 'tap to read' : 'press Enter or click to read';
    this.promptBtn.append(small);
    this.promptBtn.onclick = onGo;
    this.promptEl.hidden = false;
  }

  speak(text, ms = 2500 + text.length * 60) {
    this.speechEl.textContent = text;
    this.speechEl.classList.add('on');
    clearTimeout(this.speechT);
    this.speechT = setTimeout(() => this.speechEl.classList.remove('on'), ms);
  }
  toast(text) { this.speak(text, 2600); }

  setPlain(on) {
    document.body.classList.toggle('plain', on);
    $('btn-codex').setAttribute('aria-expanded', String(on));
    if (on) { this.codex.scrollTop = 0; this.codex.focus({ preventScroll: true }); }
    this.onPlain && this.onPlain(on);
  }
  markLit(stop) { const b = document.querySelector(`.nav-world [data-stop="${stop}"]`); if (b) b.classList.add('lit'); }
}
