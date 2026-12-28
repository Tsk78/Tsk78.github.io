import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneRig } from 'three/addons/utils/SkeletonUtils.js';
import { GlyphSprites, G } from './glyphs.js';
import { lin, mixed } from '../../../js/palette.js';
import { createWorldPrompt, labelRules } from '../story/guidance.js';
import { linesFor, nextProject } from './npc-lines.js';
import { dressScrivener, dressFerrywoman, lanternPole } from './npc-dress.js';
import { loadTinker, tinkerGlyphs } from './tinker.js';

// The three townsfolk of plan §5.1, on the reader's CC0 base rig
// (../assets/knight/body.glb: "Scitizia: people", its idle, walk, wave, point
// and sit clips), printed with surface glyphs:
//   Tinker      a gentleman in a tailcoat and top hat (his own realistic
//               model on the same rig, tinker.js) strolling Guild Row's
//               crescent. Stops at the door of every project the reader has
//               opened and lights a glyph flame there; tips his hat (and
//               waves) when the reader or Folio comes close.
//   Scrivener   a pale robed ghost on the Chronicle Tower's gallery, writing;
//               a quill scratches and pages flutter when an entry is chosen.
//   Ferrywoman  hooded, seated in the moored boat at Hearth jetty with a
//               lantern on a pole; the boat rocks, she turns to watch you.
// The other two are re-dressed copies of the rig itself; their clothes are
// cut in npc-dress.js: skinned garments on the same rig.
// Each has two short lines (npc-lines.js): one that is true of the reader's
// progress, one of flavour. They float by them in the story's prompt style
// when the reader comes near, one voice at a time. The Tinker also points at
// the door it names.
// Phones: only the NPC nearest the reader is animated.
//
//   const npcs = createNPCs(RM, life);  npcs.update(dt); npcs.dispose();

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;
const angTo = (a, b) => { let d = b - a; d -= Math.round(d / TAU) * TAU; return d; };


export function createNPCs(RM, life, opts = {}) {
  const ctx = life.ctx;
  const mobile = RM.mobile;
  const ground = (X, Z) => RM.terrain.heightAt(X, Z);
  const planW = (x, y) => RM.coords.toWorld(x, y);
  const player = RM.player;
  const S = new GlyphSprites({ max: 160, name: 'npc-fx', minPx: 2 });
  ctx.layer.add(S.mesh);
  const moving = new Map();
  const N = {};
  const out = { npcs: N, moving, sprites: S, lines: (name) => linesFor(name, reader()) };
  // what this reader has read, from the story (all blank until it is up)
  function reader() {
    const st = RM.story, pr = st?.progress, projects = st?.content?.projects || [];
    return {
      projects, opened: new Set(projects.filter((p) => pr?.hasOpened(p.slug)).map((p) => p.slug)),
      stops: (st?.content?.stops || []).filter((x) => 'BCDEF'.includes(x.id)), lit: new Set(pr?.lit() || []), beacon: !!pr?.beaconLit,
    };
  }

  // ------------------------------------------------------------- the rig
  const loader = new GLTFLoader();
  // (the Tinker's own model loads alongside; without it he is left out)
  const tinkerModel = loadTinker({ mobile }).catch((e) => { console.warn('[life] tinker model', e); return null; });
  const ready = Promise.all([loader.loadAsync('../assets/knight/body.glb'), tinkerModel]).then(([g, tm]) => {
    for (const def of [tm && tinker(tm), scrivener(), ferrywoman()]) {
      if (!def) continue;
      try { build(g, def); } catch (e) { console.warn('[life] npc', def.name, e); }
    }
  }).catch((e) => console.warn('[life] npc rig', e));

  function build(g, def) {
    // (a def with its own model brings its root, on the same bones, and keeps its materials)
    const root = def.model ? def.model.root : cloneRig(g.scene);
    root.scale.setScalar(def.model ? def.height / def.model.crown : (def.height || 1.8) / 1.82);
    if (def.model) root.position.y = def.model.lift * root.scale.y;
    else {
      const mat = new THREE.MeshStandardMaterial({ color: def.color, roughness: def.rough ?? 0.8, metalness: def.metal ?? 0, emissive: def.emissive || new THREE.Color(0) });
      mat.name = 'npc_' + def.name;
      root.traverse((m) => { if (m.isMesh) { m.material = mat; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.userData.fine = true; } });
    }
    const group = new THREE.Group(); group.name = 'npc_' + def.name; group.add(root);
    const bone = (n) => root.getObjectByName(n);
    def.dress?.(root, bone, group);
    group.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.userData.fine = true; } });
    RM.scene.add(group);
    RM.glyph.apply(group, { cell: def.cell || 0.03, density: def.density ?? 0.9 });
    def.printed?.(group);
    const mixer = new THREE.AnimationMixer(root);
    const clips = Object.fromEntries(g.animations.map((c) => [c.name, c]));
    const npc = { def, name: def.name, group, root, mixer, clips, act: {}, cur: null, bone, pos: group.position, yaw: 0, st: 'idle', t: 0, line: 0, lineCool: 0, animate: true };
    npc.play = (name, { fade = 0.4, once = false, speed = 1 } = {}) => {
      const c = clips[name]; if (!c) return null;
      const a = npc.act[name] || (npc.act[name] = mixer.clipAction(c));
      a.setEffectiveTimeScale(speed);
      if (npc.cur === a && !once) return a;
      a.reset(); a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = once; a.play();
      if (npc.cur && npc.cur !== a) npc.cur.crossFadeTo(a, fade, false); else a.setEffectiveWeight(1);
      npc.cur = a; return a;
    };
    def.init?.(npc);
    N[def.name] = npc;
  }

  // two glyph glints for eyes, on the head bone (they read through the
  // glyph pass at any distance, where a modelled eye would be a pixel)
  const _e = new THREE.Vector3(), EYE_GHOST = lin('moon');
  function eyes(n, head, list, colour, k) {
    if (!head || !list || !n.group.visible) return;
    for (const e of list) { head.localToWorld(_e.copy(e)); S.push(_e.x, _e.y, _e.z, 0.07, colour, k, 1, G['·']); }
  }

  // --------------------------------------------------------------- Tinker
  function tinker(model) {
    const ROW = { cx: 178, cy: 230, r: 36 };
    // the walk clip's planted foot travels 1.38 m a cycle at his size: 0.8 of its speed is a stroll of 1.1 m/s
    const STEP = 0.8, WALK = 1.38 * STEP;
    const at = (deg) => planW(ROW.cx + ROW.r * Math.cos(deg * Math.PI / 180), ROW.cy + ROW.r * Math.sin(deg * Math.PI / 180));
    const A0 = 154, A1 = 52;
    const lit = new Set();      // halls whose door lantern the Tinker has lit
    const want = new Set();     // halls whose project has been read
    const doors = () => {
      const C = RM.landmarks.get('C');
      const list = (C?.anchors?.light || []).filter((l) => l.hall);
      const proj = Object.fromEntries((C?.anchors?.interact || []).filter((a) => a.project).map((a) => [a.project, a.id]));
      return { list, proj };
    };
    const hallOf = (slug) => {
      const { proj } = doors();
      // the hall that carries this project, else the one in its content order
      let hall = proj[slug];
      if (!hall) { const i = (RM.content?.projects || []).findIndex((p) => (p.slug || p.id) === slug); if (i >= 0) hall = 'P' + (i + 1); }
      return hall;
    };
    const onOpen = (d) => {
      if (!d || d.kind !== 'project') return;
      const hall = hallOf(d.slug || d.project?.slug || d.project?.id);
      if (hall) want.add(hall);
    };
    RM.on?.('story:open', onOpen);
    out._offs = (out._offs || []).concat(() => RM.off?.('story:open', onOpen));
    return {
      // a man of 1.77 m to the crown (the hat stands 14 cm above that)
      name: 'tinker', height: 1.77, model,
      // printed in the hero's tier (density 1), then toned for a face and fine cloth (tinker.js)
      cell: 0.02, density: 1,
      dress() {
        // the hat sits level on the brow, on a pivot at the middle of its brim
        this.hat = model.hat; this.hatY = model.hat.position.y; this.hatZ = model.hat.position.z; this.hatRx = model.hat.rotation.x; this.head = model.head;
      },
      printed() { tinkerGlyphs(model.material, { base: +(RM.params.get('tkb') || 0.9), ink: +(RM.params.get('tki') || 0.55) }); },
      init(n) {
        n.speedA = WALK / (ROW.r * Math.PI / 180);   // degrees per second
        n.a = A0; n.dirA = -1;
        const p = at(n.a); n.pos.copy(p); n.yaw = 0; n.play('andar', { speed: STEP }); n.st = 'walk';
        n.def.doors = doors; n.def.lit = lit; n.def.want = want;
      },
      update(n, dt, now) {
        const K = player.position;
        const dk = Math.hypot(K.x - n.pos.x, K.z - n.pos.z);
        const folio = life.folio?.position;
        const df = folio ? Math.hypot(folio.x - n.pos.x, folio.z - n.pos.z) : 99;
        n.cool = Math.max(0, (n.cool || 0) - dt);
        // projects read on an earlier visit: their lamps are already burning
        if (!n.recalled && RM.story && doors().list.length) { n.recalled = true; for (const slug of reader().opened) { const h = hallOf(slug); if (h) lit.add(h); } }
        if (n.st === 'walk') {
          // tip the hat to the reader or Folio
          if ((dk < 4 || df < 3) && !n.cool) { n.st = 'tip'; n.t = 1.6; n.cool = 25; n.face = dk < 4 ? K : folio; n.play('acenar', { once: true }); }
          else {
            // a read project's door not yet lit: go there and light it
            const { list } = doors();
            if (!n.target) {
              for (const L of list) if (want.has(L.hall) && !lit.has(L.hall)) {
                const pl = RM.coords.toPlan(L.pos);
                n.target = { L, a: Math.atan2(pl.y - ROW.cy, pl.x - ROW.cx) * 180 / Math.PI };
                break;
              }
            }
            if (n.target) n.dirA = Math.sign(n.target.a - n.a) || 1;
            n.a += n.dirA * n.speedA * dt;
            if (n.target && Math.abs(n.target.a - n.a) < 0.6) { n.st = 'light'; n.t = 2.4; n.face = n.target.L.pos; n.play('apontar', { once: true }); }
            if (!n.target && (n.a < A1 || n.a > A0)) { n.a = Math.min(A0, Math.max(A1, n.a)); n.dirA *= -1; }
            const p = at(n.a), q = at(n.a + n.dirA);
            n.pos.set(p.x, ground(p.x, p.z), p.z);
            const yaw = Math.atan2(q.x - p.x, q.z - p.z);
            n.yaw += angTo(n.yaw, yaw) * Math.min(1, dt * 4);
            n.play('andar', { speed: STEP });
          }
        } else {
          if (n.face) n.yaw += angTo(n.yaw, Math.atan2(n.face.x - n.pos.x, n.face.z - n.pos.z)) * Math.min(1, dt * 3);
          if (n.st === 'tip' && this.hat) this.tip(Math.max(0, Math.sin((1.6 - n.t) / 1.6 * Math.PI)));
          if ((n.t -= dt) <= 0) {
            if (n.st === 'light' && n.target) { lit.add(n.target.L.hall); n.target = null; life.magic?.runeBurst?.(n.face.clone(), { count: 14, radius: 0.4, speed: 1.2 }); }
            if (this.hat) this.tip(0);
            n.st = 'walk'; n.face = null; n.play('andar', { speed: STEP, fade: 0.5 });
          }
        }
        // the lit door lanterns: a small glyph flame at each
        for (const L of doors().list) if (lit.has(L.hall)) {
          const f = 0.85 + 0.15 * Math.sin(now * 11 + L.pos.x);
          S.push(L.pos.x, L.pos.y + 0.05, L.pos.z, 0.26, lin('amber'), 2.4 * f, 1, G['*']);
          S.push(L.pos.x, L.pos.y + 0.2, L.pos.z, 0.16, lin('gold'), 2.0 * f, 0.8, G["'"]);
        }
        n.moving = true;
      },
      // (k 0..1: the hat off the crown and tilted forward, a tip of the hat as he waves)
      tip(k) { const h = this.hat; h.position.y = this.hatY + k * 0.045; h.position.z = this.hatZ + k * 0.035; h.rotation.x = this.hatRx + k * 0.42; },
      // after the mixer: his head turns a little toward whoever he greets or the door he lights
      post(n, dt) {
        if (!this.head) return;
        let want = 0;
        if (n.face) { const l = n.group.worldToLocal(_e.copy(n.face)); want = Math.max(-0.6, Math.min(0.6, Math.atan2(l.x, l.z))); }
        n.look = (n.look || 0) + (want - (n.look || 0)) * Math.min(1, dt * 4);
        this.head.rotation.y += n.look * 0.6;
      },
      lineAt: (n) => n.pos, lineRadius: 6,
      // naming a dark lamp, it turns and points at that door
      onLine(n) {
        const next = nextProject(reader()), door = next && doors().list.find((l) => l.hall === hallOf(next.slug));
        if (!door || n.st === 'light') return;
        n.st = 'show'; n.t = 2.4; n.face = door.pos; n.cool = 25; n.play('apontar', { once: true });
      },
    };
  }

  // ------------------------------------------------------------ Scrivener
  function scrivener() {
    const D = () => RM.landmarks.get('D');
    const place = (n) => {
      const s = D();
      const g = s?.manifest?.extra?.gallery, q = s?.manifest?.extra?.quill;
      if (!s?.real || !s.modelRoot || !g) { n.group.visible = false; return false; }
      s.modelRoot.updateMatrixWorld(true);
      const p = s.modelRoot.localToWorld(V(...g));
      const qp = q ? s.modelRoot.localToWorld(V(...q)) : p.clone().add(V(0.5, 1.2, 0));
      n.pos.copy(p); n.quill = qp;
      n.yaw = Math.atan2(qp.x - p.x, qp.z - p.z);
      n.group.visible = true; n.placed = true;
      return true;
    };
    const onModel = (s) => { if (s?.id === 'D' && N.scrivener) place(N.scrivener); };
    const onEntry = () => { const n = N.scrivener; if (n?.placed) { n.st = 'page'; n.t = 1.6; n.play('acenar', { once: true, speed: 0.8 }); n.flutter = 1.6; } };
    RM.on?.('modelLoaded', onModel);
    RM.on?.('story:chronicle', onEntry);
    out._offs = (out._offs || []).concat(() => { RM.off?.('modelLoaded', onModel); RM.off?.('story:chronicle', onEntry); });
    return {
      name: 'scrivener', height: 1.78,
      color: mixed('moon', 'haze', 0.35), rough: 0.95, emissive: mixed('moon', 'ink', 0.72),
      dress(root, bone) {
        const d = dressScrivener(root);
        this.eyes = d.eyes; this.head = bone('Cabeca');
      },
      init(n) { n.play('parado', { speed: 0.6 }); place(n); },
      update(n, dt, now) {
        if (!n.placed && !place(n)) return;
        if (n.st === 'page' && (n.t -= dt) <= 0) { n.st = 'idle'; n.play('parado', { speed: 0.6, fade: 0.6 }); }
        // writing: the quill scratches, ink rises as glyphs; spectral wisps drift
        const q = n.quill;
        const w = Math.sin(now * 7) * 0.05, h = Math.sin(now * 13) * 0.02;
        S.push(q.x + w, q.y + h, q.z, 0.22, lin('bone'), 1.6, 0.9, G['/']);
        for (let i = 0; i < 4; i++) {
          const u = (now * 0.35 + i / 4) % 1;
          S.push(q.x + Math.sin(i * 2.1 + now) * 0.2, q.y + u * 1.6, q.z + Math.cos(i * 1.7) * 0.2, 0.14, lin('moon'), 1.3 * (1 - u), 1, G[['·', '~', '.', ','][i]]);
        }
        for (let i = 0; i < 6; i++) {
          const a = now * 0.4 + i * TAU / 6, u = (now * 0.2 + i / 6) % 1;
          S.push(n.pos.x + Math.cos(a) * 0.5, n.pos.y + 0.3 + u * 1.8, n.pos.z + Math.sin(a) * 0.5, 0.12, lin('moon'), 1.2 * Math.sin(u * Math.PI), 1, G['·']);
        }
        if (n.flutter > 0) {   // a page turned
          n.flutter -= dt;
          const u = 1 - n.flutter / 1.6;
          S.push(q.x, q.y + 0.2 + u * 1.2, q.z + Math.sin(u * 9) * 0.3, 0.3, lin('bone'), 1.8 * (1 - u), 1, G['¶'], u * 6);
        }
        eyes(n, this.head, this.eyes, EYE_GHOST, 1.4);
        n.moving = true;
      },
      lineAt: (n) => n.pos.clone().add(V(0, 0.5, 0)),
      // the reader stands at the tower's foot; the line is offered there
      lineRadius: 16, lineFrom: () => D()?.trigger?.pos || D()?.position,
    };
  }

  // ----------------------------------------------------------- Ferrywoman
  function ferrywoman() {
    // moored on the south side of the jetty's end (plan (161, 174.3)), bow east
    const moor = planW(161, 174.3);
    const boat = new THREE.Group(); boat.name = 'ferry_boat';
    boat.position.set(moor.x, -0.3, moor.z);
    RM.scene.add(boat);
    const boatMat = new THREE.MeshStandardMaterial({ color: mixed('dusk', 'ink', 0.55), roughness: 0.9, side: THREE.DoubleSide });
    loader.loadAsync('models/life/boat.glb').then((g) => {
      g.scene.traverse((m) => { if (m.isMesh) { m.material = boatMat; m.castShadow = true; m.receiveShadow = true; } });
      boat.add(g.scene);
      RM.glyph.apply(boat, { cell: 0.035, density: 0.8 });
    }).catch((e) => console.warn('[life] boat', e));
    // the lantern pole at the stern: a crook with a hanging cage lantern,
    // its flame a glyph (no extra light)
    const pole = lanternPole(V(-1.42, 2.2, 0.35));
    boat.add(pole.mesh);
    const lamp = pole.lamp;
    let moths = null;
    return {
      name: 'ferrywoman', height: 1.68,
      // her face and hands keep a little of the lantern's warmth after dark
      color: mixed('haze', 'ash', 0.45), rough: 0.9, emissive: mixed('amber', 'ink', 0.9),
      dress(root, bone) {
        dressFerrywoman(root);
        this.head = bone('Cabeca');
      },
      init(n) {
        boat.add(n.group);
        n.group.position.set(-0.9, 0.42, 0);   // the stern seat (props manifest anchor 0)
        n.group.rotation.y = Math.PI / 2;      // facing the bow
        // the sit clip, held at its seated pose
        const a = n.play('sentar', { once: true });
        if (a) { a.time = a.getClip().duration * 0.98; a.paused = true; }
        n.pos = new THREE.Vector3();
        boat.updateMatrixWorld(true); n.group.getWorldPosition(n.pos);
        n.st = 'sit';
        try { moths = life.ambient?.moths?.addLantern(boat.localToWorld(lamp.clone()), { count: 4 }); } catch (e) { /* optional */ }
      },
      update(n, dt, now) {
        // the boat rocks on the Mere
        boat.position.y = -0.3 + Math.sin(now * 1.1) * 0.035;
        boat.rotation.x = Math.sin(now * 0.9) * 0.035; boat.rotation.z = Math.sin(now * 0.7 + 1) * 0.025;
        boat.rotation.y = Math.sin(now * 0.13) * 0.05;
        boat.updateMatrixWorld(true);
        n.group.getWorldPosition(n.pos);
        const lp = boat.localToWorld(lamp.clone());
        if (moths) moths.pos.copy(lp);
        const f = 0.85 + 0.15 * Math.sin(now * 9) * Math.sin(now * 5.3);
        S.push(lp.x, lp.y, lp.z, 0.3, lin('amber'), 2.6 * f, 1, G['*']);
        S.push(lp.x, lp.y + 0.16, lp.z, 0.18, lin('gold'), 2.2 * f, 0.8, G["'"]);
        n.moving = true;
      },
      // after the mixer has posed her (the held sit clip carries the head too)
      post(n, dt, now) {
        // she turns her head to watch the reader inside 14 m; breathes otherwise
        const K = player.position;
        if (this.head) {
          const dk = n.pos.distanceTo(K);
          const local = n.group.worldToLocal(K.clone());
          const look = dk < 14 ? Math.max(-0.9, Math.min(0.9, Math.atan2(local.x, local.z))) : Math.sin(now * 0.25) * 0.35;
          n.look = (n.look || 0) + (look - (n.look || 0)) * Math.min(1, dt * 2);
          this.head.rotation.y = n.look;
        }
      },
      lineAt: (n) => n.pos.clone().add(V(0, 1.3, 0)), lineRadius: 10,
      lineFrom: () => moor,
    };
  }

  // --------------------------------------------------------------- lines
  let prompt = null, promptT = 0, promptN = null, globalCool = 0;
  function sayLine(n) {
    const lines = linesFor(n.name, reader()), i = n.line++ % lines.length, text = lines[i];
    if (i === 0) n.def.onLine?.(n);
    if (!prompt) prompt = createWorldPrompt({ className: 'rm-prompt-say rm-prompt-npc', text });
    prompt.set(text).attach(() => n.def.lineAt(n), RM.camera).show();
    promptT = 2.5 + text.length * 0.06; promptN = n;
    n.lineCool = 30; globalCool = 6;
    try { RM.story?.announce?.(`${n.name[0].toUpperCase() + n.name.slice(1)}: ${text}`); } catch (e) { /* optional */ }
  }

  let now = 0;
  out.update = (dt) => {
    now += dt;
    moving.clear();
    S.begin();
    const K = player.position;
    // phones: animate only the nearest
    let nearest = null, nd = Infinity;
    for (const n of Object.values(N)) { const d = n.pos.distanceTo(K); n.dist = d; if (d < nd) { nd = d; nearest = n; } }
    for (const n of Object.values(N)) {
      n.moving = false;
      const animate = mobile ? n === nearest : n.dist < 160;
      if (!animate) continue;
      n.def.update(n, dt, now);
      n.mixer.update(dt);
      n.def.post?.(n, dt, now);
      if (n.group.parent === RM.scene) { n.group.position.copy(n.pos); n.group.rotation.y = n.yaw; }
      if (n.moving && n.group.visible) moving.set(n.name, n.pos.clone());
      // lines when the reader comes near
      n.lineCool = Math.max(0, n.lineCool - dt);
      const from = n.def.lineFrom ? n.def.lineFrom() : n.pos;
      if (from && !RM.intro?.running && !n.lineCool && globalCool <= 0 && !promptN && !labelRules.speaking.size && RM.story && !RM.story.panels.isOpen && Math.hypot(from.x - K.x, from.z - K.z) < n.def.lineRadius && n.group.visible) sayLine(n);
    }
    S.end();
    globalCool -= dt;
    if (promptN) {
      prompt.update(RM.camera);
      if ((promptT -= dt) <= 0 || promptN.dist > promptN.def.lineRadius * 2.5) { prompt.hide(); promptN = null; }
    }
  };
  out.ready = ready;
  out.dispose = () => {
    for (const f of out._offs || []) f();
    prompt?.remove();
    S.dispose();
    for (const n of Object.values(N)) n.group.removeFromParent();
  };
  return out;
}
