import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneRig } from 'three/addons/utils/SkeletonUtils.js';
import { GlyphSprites, G } from './glyphs.js';
import { lin, mixed } from '../../../js/palette.js';
import { createWorldPrompt, labelRules } from '../story/guidance.js';
import { linesFor, nextProject } from './npc-lines.js';

// The three townsfolk of plan §5.1, each a re-dressed copy of the reader's CC0
// base rig (../assets/knight/body.glb: "Scitizia: people", its idle, walk,
// wave, point and sit clips), printed with surface glyphs:
//   Tinker      a brass clockwork figure in a top hat walking Guild Row's
//               crescent with a ticking gait. Stops at the door of every
//               project the reader has opened and lights a glyph flame there;
//               tips its hat (waves) when the reader or Folio comes close.
//   Scrivener   a pale robed ghost on the Chronicle Tower's gallery, writing;
//               a quill scratches and pages flutter when an entry is chosen.
//   Ferrywoman  hooded, seated in the moored boat at Hearth jetty with a
//               lantern on a pole; the boat rocks, she turns to watch you.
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
  const ready = loader.loadAsync('../assets/knight/body.glb').then((g) => {
    for (const def of [tinker(), scrivener(), ferrywoman()]) {
      try { build(g, def); } catch (e) { console.warn('[life] npc', def.name, e); }
    }
  }).catch((e) => console.warn('[life] npc rig', e));

  function build(g, def) {
    const root = cloneRig(g.scene);
    root.scale.setScalar((def.height || 1.8) / 1.82);
    const mat = new THREE.MeshStandardMaterial({ color: def.color, roughness: def.rough ?? 0.8, metalness: def.metal ?? 0, emissive: def.emissive || new THREE.Color(0) });
    mat.name = 'npc_' + def.name;
    root.traverse((m) => { if (m.isMesh) { m.material = mat; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.userData.fine = true; } });
    const group = new THREE.Group(); group.name = 'npc_' + def.name; group.add(root);
    const bone = (n) => root.getObjectByName(n);
    def.dress?.(root, bone, group);
    group.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.userData.fine = true; } });
    RM.scene.add(group);
    RM.glyph.apply(group, { cell: 0.03, density: 0.9 });
    const mixer = new THREE.AnimationMixer(root);
    const clips = Object.fromEntries(g.animations.map((c) => [c.name, c]));
    const npc = { def, name: def.name, group, root, mixer, clips, act: {}, cur: null, bone, pos: group.position, yaw: 0, st: 'idle', t: 0, line: 0, lineCool: 0, animate: true, acc: 0 };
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

  // --------------------------------------------------------------- Tinker
  function tinker() {
    const ROW = { cx: 178, cy: 230, r: 36 };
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
      name: 'tinker', height: 1.7,
      color: mixed('gold', 'ash', 0.45), metal: 0.3, rough: 0.5, emissive: mixed('amber', 'ink', 0.9),
      dress(root, bone) {
        const hatMat = new THREE.MeshStandardMaterial({ color: mixed('ink', 'haze', 0.5), roughness: 0.7 });
        const hat = new THREE.Group(); hat.name = 'tinker_hat';
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 14), hatMat);
        const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.2, 12), hatMat);
        crown.position.y = 0.11;
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.112, 0.035, 12), new THREE.MeshStandardMaterial({ color: lin('vermilion'), roughness: 0.6 }));
        band.position.y = 0.03;
        hat.add(brim, crown, band);
        const head = bone('Cabeca');
        if (head) { head.add(hat); hat.position.set(0, 0.2, 0); hat.scale.setScalar(1.82 / 1.7 / root.scale.x * 0.95); }
        // the wind-up key on its back
        const keyMat = new THREE.MeshStandardMaterial({ color: lin('gold'), roughness: 0.4, metalness: 0.6 });
        const key = new THREE.Group(); key.name = 'tinker_key';
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.14, 6), keyMat); rod.rotation.x = Math.PI / 2; rod.position.z = -0.07;
        for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.014, 6, 12), keyMat); w.position.set(s * 0.055, 0, -0.15); w.rotation.y = Math.PI / 2; key.add(w); }
        key.add(rod);
        const chest = bone('Peito');
        if (chest) { chest.add(key); key.position.set(0, 0.12, -0.12); key.scale.setScalar(1 / root.scale.x); }
        this.key = key; this.hat = hat;
      },
      init(n) {
        n.a = A0; n.dirA = -1; n.speedA = 0.9 / (ROW.r * Math.PI / 180);   // degrees per second at 0.9 m/s
        const p = at(n.a); n.pos.copy(p); n.yaw = 0; n.play('andar', { speed: 0.8 }); n.st = 'walk';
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
            n.play('andar', { speed: 0.8 });
          }
        } else {
          if (n.face) n.yaw += angTo(n.yaw, Math.atan2(n.face.x - n.pos.x, n.face.z - n.pos.z)) * Math.min(1, dt * 3);
          if (n.st === 'tip' && this.hat) this.hat.position.y = 0.2 + Math.max(0, Math.sin((1.6 - n.t) / 1.6 * Math.PI)) * 0.12;
          if ((n.t -= dt) <= 0) {
            if (n.st === 'light' && n.target) { lit.add(n.target.L.hall); n.target = null; life.magic?.runeBurst?.(n.face.clone(), { count: 14, radius: 0.4, speed: 1.2 }); }
            if (this.hat) this.hat.position.y = 0.2;
            n.st = 'walk'; n.face = null; n.play('andar', { speed: 0.8, fade: 0.5 });
          }
        }
        if (this.key) this.key.rotation.z = Math.floor(now * 4) * 0.5;   // the key turns in ticks
        // the lit door lanterns: a small glyph flame at each
        for (const L of doors().list) if (lit.has(L.hall)) {
          const f = 0.85 + 0.15 * Math.sin(now * 11 + L.pos.x);
          S.push(L.pos.x, L.pos.y + 0.05, L.pos.z, 0.26, lin('amber'), 2.4 * f, 1, G['*']);
          S.push(L.pos.x, L.pos.y + 0.2, L.pos.z, 0.16, lin('gold'), 2.0 * f, 0.8, G["'"]);
        }
        n.moving = true;
      },
      // the clockwork gait: the pose advances in ticks
      tick: 1 / 12,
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
        const robeMat = new THREE.MeshStandardMaterial({ color: mixed('moon', 'haze', 0.5), roughness: 1, emissive: mixed('moon', 'ink', 0.8), side: THREE.DoubleSide });
        const hips = bone('Quadril');
        const robe = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.42, 1.0, 14, 1, true), robeMat);
        if (hips) { hips.add(robe); robe.position.set(0, -0.42, 0); robe.scale.setScalar(1 / root.scale.x); }
        const hood = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 8, 0, TAU, 0, Math.PI * 0.62), robeMat);
        const head = bone('Cabeca');
        if (head) { head.add(hood); hood.position.set(0, 0.11, -0.02); hood.scale.set(1.05 / root.scale.x, 1.15 / root.scale.x, 1.1 / root.scale.x); }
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
    // the lantern pole at the stern, its flame a glyph (no extra light)
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 2.0, 6), new THREE.MeshStandardMaterial({ color: mixed('dusk', 'ink', 0.4), roughness: 0.9 }));
    pole.position.set(-1.55, 1.25, 0.35); pole.rotation.z = 0.12; boat.add(pole);
    const lamp = V(-1.42, 2.2, 0.35);
    let moths = null;
    return {
      name: 'ferrywoman', height: 1.68,
      color: mixed('haze', 'ash', 0.45), rough: 0.9,
      dress(root, bone) {
        const cloakMat = new THREE.MeshStandardMaterial({ color: mixed('haze', 'indigo', 0.3), roughness: 1, side: THREE.DoubleSide });
        const chest = bone('Peito');
        const cloak = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.36, 0.7, 14, 1, true), cloakMat);
        if (chest) { chest.add(cloak); cloak.position.set(0, -0.05, -0.02); cloak.scale.setScalar(1 / root.scale.x); }
        const hood = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 8, 0, TAU, 0, Math.PI * 0.62), cloakMat);
        const head = bone('Cabeca');
        if (head) { head.add(hood); hood.position.set(0, 0.11, -0.02); hood.scale.set(1.05 / root.scale.x, 1.15 / root.scale.x, 1.1 / root.scale.x); }
        this.head = head;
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
        S.push(lp.x, lp.y - 0.16, lp.z, 0.22, lin('ash'), 0.8, 0.8, G['U']);
        // she turns her head to watch the reader inside 14 m; breathes otherwise
        const K = player.position;
        if (this.head) {
          const dk = n.pos.distanceTo(K);
          const local = n.group.worldToLocal(K.clone());
          const look = dk < 14 ? Math.max(-0.9, Math.min(0.9, Math.atan2(local.x, local.z))) : Math.sin(now * 0.25) * 0.35;
          n.look = (n.look || 0) + (look - (n.look || 0)) * Math.min(1, dt * 2);
          this.head.rotation.y = n.look;
        }
        n.moving = true;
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
      if (n.def.tick) { n.acc += dt; if (n.acc >= n.def.tick) { n.mixer.update(n.acc); n.acc = 0; } }
      else n.mixer.update(dt);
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
