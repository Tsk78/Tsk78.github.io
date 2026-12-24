import * as THREE from 'three';
import { mixed } from './palette.js';

// The guide: a pocket-sized pixie with pale-gold butterfly wings, a small
// warm halo, a sparkle trail and a little light of her own (warm, like the
// lanterns, so she fits the amber and cyan palette but still reads as the guide). She flies on a
// spring towards whatever target she is given, so she swoops, overshoots a
// touch and settles rather than sliding.
//
// For the ASCII pass: her body is userData.clear (real colour, never
// dithered); wings, halo and sparkles are userData.noMask (left out of the
// mask render, so their glow picks up the glyph texture of what's behind).

function canvasTex(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// one butterfly wing, root at the left edge middle: a big upper lobe and a
// smaller lower one, cream at the root fading through pale gold to a faint
// cyan edge, white veins
function wingTex() {
  return canvasTex(256, (g, s) => {
    const lobe = (cx, cy, rx, ry, rot) => { g.beginPath(); g.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2); };
    const grad = g.createRadialGradient(0, s / 2, 4, 0, s / 2, s * 0.95);
    grad.addColorStop(0, 'rgba(255,248,232,1)');
    grad.addColorStop(0.35, 'rgba(255,214,150,0.9)');
    grad.addColorStop(0.75, 'rgba(200,226,214,0.6)');
    grad.addColorStop(1, 'rgba(140,220,230,0.0)');
    g.fillStyle = grad;
    lobe(s * 0.46, s * 0.33, s * 0.44, s * 0.27, -0.5); g.fill();
    lobe(s * 0.34, s * 0.7, s * 0.3, s * 0.2, 0.55); g.fill();
    // rim light
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 3;
    lobe(s * 0.46, s * 0.33, s * 0.44, s * 0.27, -0.5); g.stroke();
    lobe(s * 0.34, s * 0.7, s * 0.3, s * 0.2, 0.55); g.stroke();
    // veins
    g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 1.5;
    for (const [x, y] of [[0.85, 0.12], [0.9, 0.3], [0.7, 0.05], [0.6, 0.85], [0.5, 0.62], [0.25, 0.88]]) {
      g.beginPath(); g.moveTo(2, s / 2); g.quadraticCurveTo(s * x * 0.5, s * (0.5 + (y - 0.5) * 0.4), s * x, s * y); g.stroke();
    }
    // two spots
    g.fillStyle = 'rgba(255,255,255,0.7)';
    lobe(s * 0.62, s * 0.26, s * 0.05, s * 0.035, -0.5); g.fill();
    lobe(s * 0.4, s * 0.72, s * 0.035, s * 0.025, 0.5); g.fill();
  });
}

function glowTex(inner, outer) {
  return canvasTex(128, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, inner); r.addColorStop(0.25, outer); r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s);
  });
}

function starTex() {
  return canvasTex(64, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.2, 'rgba(255,232,190,0.8)'); r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s);
    g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(s / 2, 4); g.lineTo(s / 2, s - 4); g.moveTo(4, s / 2); g.lineTo(s - 4, s / 2); g.stroke();
  });
}

const TRAIL = 90;

export class Pixie {
  constructor(scene, camera) {
    this.scene = scene; this.camera = camera;
    this.group = new THREE.Group();
    this.body = new THREE.Group();
    this.group.add(this.body);
    this.pos = this.group.position;
    this.vel = new THREE.Vector3();
    this.target = new THREE.Vector3();
    this.t = 0;
    this.speedK = 1;

    // body: glowing head, slim torso and a petal skirt (unlit, brighter than
    // white so the bloom picks them up)
    const glow = (r, g, b) => new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace), fog: false });
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.045, 20, 14), glow(2.2, 2.0, 1.7));
    head.position.y = 0.075;
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.05, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), glow(2.0, 1.2, 0.45));
    hair.position.y = 0.082; hair.rotation.x = -0.35;
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.02, 0.05, 4, 10), glow(1.9, 1.6, 1.15));
    const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.075, 12, 1, true), glow(1.6, 1.4, 0.8));
    skirt.material.side = THREE.DoubleSide;
    skirt.position.y = -0.045;
    for (const m of [head, hair, torso, skirt]) { m.userData.clear = true; this.body.add(m); }

    // wings: two pairs on the back, each plane hinged at the spine
    const wtex = wingTex();
    // normal blending (additive vanishes against a bright sky), pushed past white so the bloom catches the edges
    const wmat = new THREE.MeshBasicMaterial({ map: wtex, color: new THREE.Color().setRGB(1.35, 1.25, 1.1, THREE.LinearSRGBColorSpace), transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const wgeo = new THREE.PlaneGeometry(0.2, 0.2).translate(0.1, 0, 0);
    this.wings = [];
    for (const side of [-1, 1]) {
      for (const [y, s, tilt] of [[0.035, 1.0, 0.35], [-0.01, 0.7, -0.5]]) {
        const hinge = new THREE.Group();
        hinge.position.set(0, y, -0.015);
        const w = new THREE.Mesh(wgeo, wmat);
        w.scale.set(side * s, s, s);
        w.rotation.z = side * tilt;
        w.userData.noMask = true;
        hinge.add(w);
        hinge.userData = { side, phase: s < 1 ? 0.5 : 0 };
        this.body.add(hinge);
        this.wings.push(hinge);
      }
    }

    // halo, always facing the camera: small and warm, a lantern's glow rather than a pink cloud
    this.halo = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5),
      new THREE.MeshBasicMaterial({ map: glowTex('rgba(255,246,226,0.55)', 'rgba(255,196,110,0.16)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.halo.userData.noMask = true;
    this.group.add(this.halo);

    // her own light (warm, so she tints the ground at night)
    this.light = new THREE.PointLight(mixed('gold', 'bone', 0.45), 2.5, 5, 2);   // warm pale gold
    this.light.position.y = 0.05;
    this.group.add(this.light);

    // sparkle trail: a ring buffer of points that drift down and fade
    const g = new THREE.BufferGeometry();
    this.tp = new Float32Array(TRAIL * 3); this.tc = new Float32Array(TRAIL * 3);
    this.tv = new Float32Array(TRAIL * 3); this.tl = new Float32Array(TRAIL);
    g.setAttribute('position', new THREE.BufferAttribute(this.tp, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.tc, 3));
    this.trail = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.09, map: starTex(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.trail.frustumCulled = false;
    this.trail.userData.noMask = true;
    this.ti = 0; this.spawnAcc = 0;

    this.group.scale.setScalar(2.3);
    scene.add(this.group, this.trail);
  }

  setTarget(v, snap = false) {
    this.target.copy(v);
    if (snap) { this.pos.copy(v); this.vel.set(0, 0, 0); }
  }

  set visible(v) { this.group.visible = v; this.trail.visible = v; }
  get visible() { return this.group.visible; }

  update(dt) {
    if (dt <= 0) return;
    this.t += dt;
    const t = this.t;
    // spring-damper flight, with a gentle bob and figure-eight wobble on top
    const k = 7 * this.speedK, c = 4.2 * Math.sqrt(this.speedK);
    const want = this.target.clone();
    want.y += Math.sin(t * 2.3) * 0.07;
    want.x += Math.sin(t * 1.3) * 0.06; want.z += Math.sin(t * 2.6) * 0.04;
    const acc = want.sub(this.pos).multiplyScalar(k).addScaledVector(this.vel, -c);
    this.vel.addScaledVector(acc, dt);
    const vmax = 9;
    if (this.vel.length() > vmax) this.vel.setLength(vmax);
    this.pos.addScaledVector(this.vel, dt);
    const speed = this.vel.length();

    // face where she flies when moving, otherwise half-turn towards the camera
    const cam = this.camera.position;
    const faceYaw = speed > 0.6 ? Math.atan2(this.vel.x, this.vel.z) : Math.atan2(cam.x - this.pos.x, cam.z - this.pos.z);
    let d = faceYaw - this.body.rotation.y; d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
    this.body.rotation.y += d * Math.min(1, dt * 5);
    this.body.rotation.x = THREE.MathUtils.lerp(this.body.rotation.x, Math.min(0.6, speed * 0.12), Math.min(1, dt * 4));
    this.body.rotation.z = Math.sin(t * 1.7) * 0.12;

    // wings: fast flutter, quicker when flying
    const rate = 18 + Math.min(14, speed * 4);
    for (const w of this.wings) {
      const f = Math.sin(t * rate + w.userData.phase);
      w.rotation.y = -w.userData.side * (0.35 + 0.75 * (0.5 + 0.5 * f));
    }

    // halo breathes
    this.halo.quaternion.copy(this.camera.quaternion);
    const pulse = 0.85 + 0.15 * Math.sin(t * 3.1);
    this.halo.scale.setScalar(pulse);
    this.light.intensity = 2.2 + 0.7 * Math.sin(t * 3.1);

    // sparkles: more while flying
    this.spawnAcc += dt * (10 + speed * 14);
    while (this.spawnAcc > 1) {
      this.spawnAcc -= 1;
      const i = this.ti = (this.ti + 1) % TRAIL, j = i * 3;
      this.tp[j] = this.pos.x + (Math.random() - 0.5) * 0.12;
      this.tp[j + 1] = this.pos.y + (Math.random() - 0.5) * 0.12;
      this.tp[j + 2] = this.pos.z + (Math.random() - 0.5) * 0.12;
      this.tv[j] = (Math.random() - 0.5) * 0.25 - this.vel.x * 0.08;
      this.tv[j + 1] = -0.15 - Math.random() * 0.25;
      this.tv[j + 2] = (Math.random() - 0.5) * 0.25 - this.vel.z * 0.08;
      this.tl[i] = 1;
    }
    const pinks = [[1.0, 0.82, 0.5], [0.8, 0.95, 1.0], [1.0, 0.95, 0.8]];   // gold, pale cyan, white
    for (let i = 0; i < TRAIL; i++) {
      const j = i * 3;
      if (this.tl[i] <= 0) { this.tc[j] = this.tc[j + 1] = this.tc[j + 2] = 0; continue; }
      this.tl[i] -= dt * 0.9;
      this.tp[j] += this.tv[j] * dt; this.tp[j + 1] += this.tv[j + 1] * dt; this.tp[j + 2] += this.tv[j + 2] * dt;
      const a = Math.max(0, this.tl[i]) * (0.6 + 0.4 * Math.sin(t * 20 + i));   // twinkle
      const p = pinks[i % 3];
      this.tc[j] = p[0] * a; this.tc[j + 1] = p[1] * a; this.tc[j + 2] = p[2] * a;
    }
    this.trail.geometry.attributes.position.needsUpdate = true;
    this.trail.geometry.attributes.color.needsUpdate = true;
  }

  // where she is on screen (CSS px), or null when behind the camera
  screen(out = { x: 0, y: 0 }) {
    const v = this.pos.clone().project(this.camera);
    if (v.z > 1 || v.z < -1) return null;
    out.x = (v.x * 0.5 + 0.5) * innerWidth; out.y = (-v.y * 0.5 + 0.5) * innerHeight;
    return out;
  }
}
