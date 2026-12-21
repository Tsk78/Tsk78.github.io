import * as THREE from 'three';
import { GlyphSprites, PAL, G, rng, clamp } from './glyphs.js';
import { makeCtx } from './context.js';
import { FolioFSM, Speech, DEFAULT_LINES } from './folio-fsm.js';

// Folio, the marginalia hare (plan §1.2, §5.3). The behaviour lives in
// folio-fsm.js; this file gives it a body (a placeholder drawn in glyph
// sprites: '|' ears, '@' head, '(8)' body, a vermilion '~=' scarf and an amber
// lantern on a stick), moves it along paths in hop arcs, and exposes hooks for
// the story module.
//
//   const folio = createFolio(ctx, { scale, lines, light })
//   folio.placeAt(v3)                       put Folio down (no travel)
//   folio.lead(pathOrTarget, { speed })     Lead: hop along a path of Vector3s
//                                           (or straight to one point), keeping
//                                           6-12 m ahead of ctx.player; 'arrive'
//   folio.present(landmarkPos)              stand and gesture at a landmark
//   folio.setPanel(open)                    Read while a panel is open
//   folio.celebrate()  folio.tuck(on)  folio.hush(on)  folio.intro(plinthPos)
//   folio.input()                           any visitor input (wakes, resets idle)
//   folio.say(textOrBag)                    a speech tag (rate-limited)
//   folio.nextStop = v3                     where Wait points the lantern
//   folio.state, folio.position, folio.fsm
//   events on ctx.events: 'folio:state' {from,to}, 'folio:arrive' {position},
//   'folio:speak' {text, duration}, 'folio:point' {at}, 'folio:chime' {name},
//   'folio:confetti' {position}

const V = () => new THREE.Vector3();
const MIRROR = { [G['(']]: G[')'], [G[')']]: G['('], [G['/']]: G['\\'], [G['\\']]: G['/'], [G['[']]: G[']'], [G[']']]: G['['], [G['<']]: G['>'], [G['>']]: G['<'] };

export function createFolio(rawCtx, opts = {}) {
  const ctx = makeCtx(rawCtx);
  const rm = ctx.reducedMotion, rnd = rng(131);
  const scale = opts.scale ?? 1;               // 1 = 45 cm tall (plan)
  const S = new GlyphSprites({ max: 40, name: 'folio', minPx: 3 });
  ctx.layer.add(S.mesh);
  const fsm = new FolioFSM({ hush: !!opts.hush, rand: rnd });
  const speech = new Speech(Object.assign({}, DEFAULT_LINES, opts.lines || {}), { rand: rnd });
  const light = opts.light === false ? null : new THREE.PointLight(PAL.amber, 0.8, 3 * scale + 1, 2);
  if (light) { light.name = 'folio-lantern'; ctx.scene.add(light); }

  const f = {
    fsm, speech, ctx, light, scale,
    position: V().copy(opts.position || ctx.player.position),
    facing: 1,                     // +1 faces camera-right, -1 camera-left
    nextStop: null,
    path: null, seg: 0, speed: opts.speed ?? 5,
    leadMax: 12, leadResume: 8,
    hop: 0, hopH: 0, moving: false, paused: false,
    pointT: 0, glanceT: 0, shakeT: 0,
    visitorIdle: 0, panelOpen: false, now: 0,
    get state() { return fsm.state; },
  };
  const emit = (ev, d) => ctx.events.emit(ev, d);
  const run = (acts) => {
    for (const a of acts) {
      if (a.type === 'state') { emit('folio:state', { from: a.from, to: a.to }); if (light) light.visible = a.to !== 'tuck'; }
      else if (a.type === 'speak') f.say(a.bag);
      else if (a.type === 'point') { f.pointT = 2.5; emit('folio:point', { at: f.nextStop ? f.nextStop.clone() : null }); }
      else if (a.type === 'glance') f.glanceT = 0.8;
      else if (a.type === 'chime') { emit('folio:chime', { name: a.name }); f.say('wake'); }
      else if (a.type === 'confetti') { const p = f.position.clone(); p.y += 0.35 * scale; ctx.magic?.confetti(p, { count: 36, speed: 2.4, up: 2.4, size: 0.1 * scale + 0.04 }); emit('folio:confetti', { position: p }); }
    }
  };

  f.placeAt = (p) => { f.position.copy(p); f.position.y = ctx.heightAt(p.x, p.z); f.path = null; f.moving = false; return f; };
  f.lead = (target, { speed } = {}) => {
    const pts = Array.isArray(target) ? target.map((q) => q.clone()) : [target.clone()];
    f.path = [f.position.clone(), ...pts]; f.seg = 0; f.segT = 0; f.moving = true; f.paused = false;
    if (speed) f.speed = speed;
    run(fsm.send('travel'));
    return f;
  };
  f.goTo = f.lead;
  f.present = (landmark) => { f.moving = false; f.path = null; f.landmark = landmark ? landmark.clone() : null; run(fsm.enter('present', { landmark })); return f; };
  f.setPanel = (open) => { f.panelOpen = open; run(fsm.send(open ? 'panelOpen' : 'panelClose')); return f; };
  f.celebrate = () => { run(fsm.send('celebrate')); f.say('celebrate'); return f; };
  f.tuck = (on = true) => { run(fsm.send(on ? 'tuck' : 'resume')); return f; };
  f.hush = (on = true) => { fsm.hush = on; return f; };
  f.input = () => { f.visitorIdle = 0; run(fsm.send('input')); return f; };
  f.setState = (name) => { run(fsm.enter(name)); return f; };   // story override
  f.say = (textOrBag) => {
    if (fsm.hush || fsm.state === 'tuck') return null;
    const line = speech.say(textOrBag, f.now);
    if (line) emit('folio:speak', line);
    return line;
  };
  f.intro = (plinth) => {
    run(fsm.send('introStart'));
    const from = plinth.clone().add(V().set(-1.6 * scale, 0, 0.8 * scale));
    f.placeAt(from);
    f.path = [from, plinth.clone()]; f.seg = 0; f.segT = 0; f.moving = true;
    f.introT = 0;
    return f;
  };

  // ------------------------------------------------------------ movement
  const tmp = V(), camR = V(), toCam = V();
  const hopLen = 1.4 * scale + 0.4, hopDur = 0.38;
  const move = (dt) => {
    if (!f.moving || !f.path) { f.hopH *= Math.max(0, 1 - dt * 10); return; }
    const pl = ctx.player.position;
    const dPl = Math.hypot(pl.x - f.position.x, pl.z - f.position.z);
    // Lead: wait at 12 m ahead until the visitor closes to 8 m
    if (fsm.state === 'lead') {
      if (!f.paused && dPl > f.leadMax) f.paused = true;
      else if (f.paused && dPl < f.leadResume) f.paused = false;
    } else f.paused = false;
    if (f.paused && f.hop <= 0.02) { f.hopH = 0; return; }
    const a = f.path[f.seg], b = f.path[f.seg + 1];
    if (!b) { f.moving = false; f.hopH = 0; arrive(); return; }
    const segLen = Math.max(1e-3, Math.hypot(b.x - a.x, b.z - a.z));
    f.hop += dt / hopDur;
    if (f.hop >= 1) f.hop = f.paused ? 0 : f.hop - 1;
    const sp = rm ? f.speed * 1.5 : f.speed;
    f.segT += (sp * dt) / segLen;
    if (f.segT >= 1) { f.seg++; f.segT = 0; if (!f.path[f.seg + 1]) { f.position.set(b.x, ctx.heightAt(b.x, b.z), b.z); f.moving = false; f.hopH = 0; f.lookBack = 0.8; arrive(); return; } f.lookBack = 0.6; }
    tmp.copy(a).lerp(b, f.segT);
    f.position.set(tmp.x, ctx.heightAt(tmp.x, tmp.z), tmp.z);
    f.hopH = Math.sin(Math.PI * clamp(f.hop, 0, 1)) * 0.32 * scale * (hopLen / 1.8);
    const dir = tmp.set(b.x - a.x, 0, b.z - a.z);
    f.facing = dir.dot(camR) >= 0 ? 1 : -1;
  };
  const arrive = () => {
    if (fsm.state === 'intro') return;
    emit('folio:arrive', { position: f.position.clone() });
    run(fsm.send('arrive', { landmark: f.landmark }));
    f.say('arrive');
  };

  // ---------------------------------------------------------------- body
  // parts in metres at scale 1, facing +x (camera right), y up from the feet
  const parts = [];
  const P = (x, y, g, size, col = PAL.bone, k = 1, rot = 0) => parts.push({ x, y, g, size, col, k, rot });
  const pose = (now) => {
    parts.length = 0;
    const st = fsm.state;
    const breathe = Math.sin(now * 2.1) * 0.004;
    let earRot = 0.15, earDrop = 0, sit = 0, lantern = 'hold', book = false, z = false, tall = 1;
    const twitch = Math.sin(now * 0.9) > 0.985 ? Math.sin(now * 60) * 0.25 : 0;
    if (st === 'lead' || f.moving) earRot = 0.55 + (f.hop < 0.5 ? 0.1 : -0.1);
    if (st === 'wait') { sit = 0.03; if (f.pointT > 0) lantern = 'raise'; }
    if (st === 'present') { tall = 1.12; lantern = 'raise'; earRot = 0.05; }
    if (st === 'read') { sit = 0.035; lantern = 'down'; book = true; }
    if (st === 'sleep') { lantern = 'down'; z = true; }
    if (st === 'intro' && !f.moving) earRot = 0.15 + Math.sin(now * 28) * 0.5 * (f.introT < 1.2 ? 1 : 0);
    if (f.pointT > 0 && st !== 'present') lantern = 'raise';
    const s = 1 * tall;
    if (st === 'sleep') {   // curled up, ears flat along the back
      P(0.045, 0.085, G['@'], 0.085);
      P(-0.03, 0.13, G['|'], 0.1, PAL.bone, 0.9, 1.35);
      P(-0.055, 0.125, G['|'], 0.1, PAL.bone, 0.8, 1.45);
      P(-0.045, 0.065, G['('], 0.12); P(0.0, 0.06, G['0'], 0.09, PAL.bone, 0.7);
      P(-0.1, 0.06, G['*'], 0.06);
      P(0.02, 0.105, G['~'], 0.07, PAL.red, 1.1);
    } else {
      const y0 = -sit;
      P(-0.03, (0.40 + y0) * s, G['|'], 0.11, PAL.bone, 1, earRot + 0.12 + twitch);
      P(0.0, (0.41 + y0) * s, G['|'], 0.11, PAL.bone, 1, earRot - 0.02);
      P(0.012, (0.30 + y0 + breathe) * s, f.glanceT > 0 ? G['o'] : G['@'], 0.1);
      if (f.glanceT > 0) P(0.012, (0.30 + y0) * s, G['·'], 0.05, PAL.white, 1.4);   // looks into the lens
      P(-0.004, (0.232 + y0) * s, G['~'], 0.08, PAL.red, 1.25);
      P(0.026, (0.228 + y0) * s, G['='], 0.06, PAL.red, 1.25);
      const flutter = st === 'celebrate' ? Math.sin(now * 30) * 0.6 : Math.sin(now * 3) * 0.15 + (f.moving ? 0.4 : 0);
      P(-0.06, (0.222 + y0) * s, G['~'], 0.07, PAL.red, 1.15, flutter);
      P(-0.05, (0.14 + y0 + breathe) * s, G['('], 0.14);
      P(0.046, (0.14 + y0 + breathe) * s, G[')'], 0.14);
      P(-0.002, (0.15 + y0) * s, G['8'], 0.1, PAL.bone, 0.55);
      P(-0.098, (0.075 + y0) * s, G['*'], 0.07);
      const tap = st === 'wait' && Math.sin(now * 9) > 0.5 ? 0.012 : 0;
      P(0.004, 0.024 + tap, G['m'], 0.07, PAL.bone, 0.9);
      if (book) { const flip = Math.sin(now * 1.3) > 0.8; P(0.07, 0.15, flip ? G['|'] : G['['], 0.08, PAL.bone, 0.9); P(0.098, 0.15, flip ? G['|'] : G[']'], 0.08, PAL.bone, 0.9); }
    }
    // lantern on its stick
    const lp = lantern === 'raise' ? [0.14, 0.43, -0.75] : lantern === 'down' ? [0.13, 0.04, 0] : [0.12, 0.27, -0.25];
    if (lantern !== 'down') P(lp[0] - 0.04, lp[1] - 0.08, G['/'], 0.15, PAL.oak, 0.9, lp[2] + 0.2);
    const flame = 0.85 + 0.15 * Math.sin(now * 11) * Math.sin(now * 7.3);
    P(lp[0], lp[1], G['o'], 0.075, PAL.amber, (st === 'sleep' ? 1.0 : 2.6) * flame);
    P(lp[0], lp[1] + 0.003, G['·'], 0.05, PAL.amberBloom, (st === 'sleep' ? 1.2 : 3.4) * flame);
    f.lanternLocal = lp;
    if (z) for (let i = 0; i < 3; i++) {
      const u = (now * 0.35 + i / 3) % 1;
      P(0.05 + u * 0.08 + Math.sin(u * 6 + i) * 0.02, 0.16 + u * 0.35, u > 0.5 ? G['Z'] : G['z'], 0.06 + u * 0.05, PAL.bone, 1.1 * (1 - u));
    }
  };

  // -------------------------------------------------------------- update
  f.update = (dt) => {
    f.now += dt;
    const now = f.now;
    camR.set(1, 0, 0).applyQuaternion(ctx.camera.quaternion); camR.y = 0; camR.normalize();
    f.visitorIdle += dt;
    f.pointT = Math.max(0, f.pointT - dt); f.glanceT = Math.max(0, f.glanceT - dt);
    if (f.introT !== undefined && fsm.state === 'intro') {
      f.introT += f.moving ? 0 : dt;
      if (!f.moving && f.introT > 0.01 && !f.introSaid) { f.introSaid = true; f.glanceT = 1.6; f.say('greet'); ctx.magic?.emit && ctx.magic.emit({ p: f.position.clone().add(V().set(0, 0.42 * scale, 0)), v: V().set(0, 0.6, 0), life: 0.6, size: 0.06, k: 1.2, col: PAL.bone, g: G[','] }); }
      if (f.introT > 2.4) { run(fsm.send('introEnd')); f.introT = undefined; }
    }
    move(dt);
    const pl = ctx.player.position;
    const lag = Math.hypot(pl.x - f.position.x, pl.z - f.position.z);
    run(fsm.tick(dt, { lag: opts.freeRoam ? lag : 0, visitorIdle: f.visitorIdle, worldIdle: f.visitorIdle, panelOpen: f.panelOpen }));
    // facing: toward the travel direction, the next stop when pointing, or
    // turn to look back at the visitor at waypoints
    if (!f.moving) {
      const look = f.pointT > 0 && f.nextStop ? f.nextStop : f.landmark && fsm.state === 'present' ? f.landmark : null;
      if (look) f.facing = (look.x - f.position.x) * camR.x + (look.z - f.position.z) * camR.z >= 0 ? 1 : -1;
    }
    if (fsm.state === 'celebrate' && !rm) f.facing = Math.sin(now * 12) > 0 ? 1 : -1;
    f.lookBack = Math.max(0, (f.lookBack || 0) - dt);
    let face = f.facing;
    if (f.lookBack > 0) { toCam.subVectors(pl, f.position); face = toCam.dot(camR) >= 0 ? 1 : -1; }
    const jump = fsm.state === 'celebrate' && !rm ? Math.abs(Math.sin(now * 6)) * 0.25 * scale : 0;
    pose(now);
    S.begin();
    if (fsm.state !== 'tuck') {
      const base = f.position, yb = base.y + f.hopH + jump + 0.01;
      for (const p of parts) {
        const x = p.x * face * scale, y = p.y * scale;
        const g = face < 0 ? (MIRROR[p.g] ?? p.g) : p.g;   // turned round: ( <-> ), / <-> \
        S.push(base.x + camR.x * x, yb + y, base.z + camR.z * x, p.size * scale, p.col, p.k, 1, g, p.rot * -face);
      }
      if (light) {
        const lp = f.lanternLocal;
        light.position.set(base.x + camR.x * lp[0] * face * scale, yb + lp[1] * scale, base.z + camR.z * lp[0] * face * scale);
        light.intensity = (fsm.state === 'sleep' ? 0.3 : 0.9) * (opts.lightIntensity ?? 1);
      }
    }
    S.end();
  };
  f.dispose = () => { S.dispose(); light?.removeFromParent(); };
  return f;
}

// A minimal DOM speech tag for Folio (the story module, r6, can replace it):
// one aria-live="polite" element that follows Folio's head on screen.
export function attachSpeechTag(folio, { camera, container = document.body, className = 'folio-tag' } = {}) {
  const el = document.createElement('div');
  el.className = className; el.setAttribute('aria-live', 'polite'); el.setAttribute('role', 'status');
  Object.assign(el.style, { position: 'fixed', left: '0', top: '0', transform: 'translate(-50%, -100%)', pointerEvents: 'none', opacity: '0', transition: 'opacity 200ms' });
  container.appendChild(el);
  let until = 0;
  const off = folio.ctx.events.on('folio:speak', ({ text, duration }) => { el.textContent = text; el.style.opacity = '1'; until = performance.now() + duration * 1000; });
  const v = new THREE.Vector3();
  return {
    el,
    update() {
      if (performance.now() > until) el.style.opacity = '0';
      v.copy(folio.position); v.y += 0.6 * folio.scale; v.project(camera);
      const vis = v.z < 1 && Math.abs(v.x) < 1.2 && Math.abs(v.y) < 1.2;
      el.style.left = `${(v.x * 0.5 + 0.5) * innerWidth}px`; el.style.top = `${(-v.y * 0.5 + 0.5) * innerHeight}px`;
      el.style.visibility = vis ? 'visible' : 'hidden';
    },
    dispose() { off(); el.remove(); },
  };
}
