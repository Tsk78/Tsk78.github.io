import * as THREE from 'three';
import { lin, mixed } from './palette.js';

// The guide: a mote of warm light with two bone wing strokes, a faint halo and
// a thin trail of glyph sparks, not a lamp. She flies on a spring towards
// whatever target she is given, so she swoops, overshoots a touch and settles
// rather than sliding.
//
// Size is held on screen: at 1280x720 the core stays under 10 px across and
// the halo under 40 px, however near the camera she flies (the whole mote
// shrinks when she comes close), so she never covers the hero.
//
// For the ASCII pass: her core is userData.clear (real colour, never
// dithered); wings, halo and sparks are userData.noMask (left out of the mask
// render, so they draw over the glyphs of whatever is behind).

function canvasTex(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// a soft round glow that falls off quickly (most of its energy in the middle
// third, so the visible disc is far smaller than the plane)
function glowTex() {
  return canvasTex(64, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.18, 'rgba(255,255,255,0.45)');
    r.addColorStop(0.45, 'rgba(255,255,255,0.1)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s);
  });
}

// one wing: a single curved stroke, like a bracket drawn with a brush,
// thick at the root and tapering to the tip (root at the left edge, middle)
function wingTex() {
  return canvasTex(64, (g, s) => {
    g.strokeStyle = '#fff'; g.lineCap = 'round';
    for (let i = 0; i < 10; i++) {
      const u = i / 10, u2 = (i + 1) / 10;
      g.lineWidth = s * (0.11 - 0.08 * u);
      g.beginPath();
      const P = (v) => [s * (0.06 + 0.86 * v), s * (0.52 - 0.42 * Math.sin(v * 2.4))];
      g.moveTo(...P(u)); g.lineTo(...P(u2)); g.stroke();
    }
  });
}

// a spark: a small '+' with a bright centre
function sparkTex() {
  return canvasTex(32, (g, s) => {
    g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineWidth = s * 0.12; g.lineCap = 'round';
    g.beginPath(); g.moveTo(s / 2, s * 0.18); g.lineTo(s / 2, s * 0.82); g.moveTo(s * 0.18, s / 2); g.lineTo(s * 0.82, s / 2); g.stroke();
  });
}

const TRAIL = 36;
const CORE_PX = 8, HALO_PX = 34;          // on-screen ceilings at 720 px of height (scaled with the viewport)
const CORE_M = 0.042, HALO_M = 0.2;      // their size in metres when far enough away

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

    // the core: a warm gold-bone point, HDR 1.6 so the bloom gives it a small rim
    const coreCol = mixed('gold', 'bone', 0.45).multiplyScalar(1.6);
    this.core = new THREE.Mesh(new THREE.SphereGeometry(CORE_M / 2, 12, 8), new THREE.MeshBasicMaterial({ color: coreCol, fog: false }));
    this.core.userData.clear = true;
    this.body.add(this.core);

    // wings: two bone strokes hinged at her back, flickering
    const wmat = new THREE.MeshBasicMaterial({ map: wingTex(), color: lin('bone').multiplyScalar(0.95), transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const wgeo = new THREE.PlaneGeometry(0.075, 0.075).translate(0.0375, 0, 0);
    this.wings = [];
    for (const side of [-1, 1]) {
      const hinge = new THREE.Group();
      hinge.position.set(0, 0.006, -0.006);
      const w = new THREE.Mesh(wgeo, wmat);
      w.scale.set(side, 1, 1);
      w.userData.noMask = true;
      hinge.add(w);
      hinge.userData = { side, phase: side > 0 ? 0 : 0.15 };
      this.body.add(hinge);
      this.wings.push(hinge);
    }

    // halo, always facing the camera: small, warm and mostly transparent
    this.halo = new THREE.Mesh(new THREE.PlaneGeometry(HALO_M, HALO_M),
      new THREE.MeshBasicMaterial({ map: glowTex(), color: mixed('amber', 'bone', 0.5).multiplyScalar(0.55), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.halo.userData.noMask = true;
    this.group.add(this.halo);

    // her own light, warm and short-reaching: a touch of gold on the grass at night
    this.light = new THREE.PointLight(mixed('gold', 'bone', 0.45), 1.1, 3, 2);
    this.group.add(this.light);

    // spark trail: a ring buffer of small '+' glyphs that drift down and fade
    const g = new THREE.BufferGeometry();
    this.tp = new Float32Array(TRAIL * 3); this.tc = new Float32Array(TRAIL * 3);
    this.tv = new Float32Array(TRAIL * 3); this.tl = new Float32Array(TRAIL);
    g.setAttribute('position', new THREE.BufferAttribute(this.tp, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.tc, 3));
    this.trail = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.035, map: sparkTex(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.trail.frustumCulled = false;
    this.trail.userData.noMask = true;
    this.ti = 0; this.spawnAcc = 0;
    this.sparkCols = [lin('gold'), lin('bone'), mixed('teal', 'bone', 0.5)].map((c) => [c.r, c.g, c.b]);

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

    // hold her size on screen: shrink the whole mote when she comes close
    const cam = this.camera, dist = Math.max(0.05, this.pos.distanceTo(cam.position));
    const pxPerM = Math.max(1, innerHeight) / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) * dist);
    const k720 = Math.max(1, innerHeight) / 720;
    const sc = Math.min(1, (HALO_PX * k720) / (HALO_M * pxPerM), (CORE_PX * k720) / (CORE_M * pxPerM));
    this.group.scale.setScalar(sc);

    // face where she flies when moving, otherwise half-turn towards the camera
    const faceYaw = speed > 0.6 ? Math.atan2(this.vel.x, this.vel.z) : Math.atan2(cam.position.x - this.pos.x, cam.position.z - this.pos.z);
    let d = faceYaw - this.body.rotation.y; d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
    this.body.rotation.y += d * Math.min(1, dt * 5);
    this.body.rotation.z = Math.sin(t * 1.7) * 0.12;

    // wings: a fast flicker, quicker when flying
    const rate = 22 + Math.min(14, speed * 4);
    for (const w of this.wings) {
      const f = Math.sin(t * rate + w.userData.phase * 6.28);
      w.rotation.y = -w.userData.side * (0.25 + 0.9 * (0.5 + 0.5 * f));
    }

    // the halo breathes a little
    this.halo.quaternion.copy(cam.quaternion);
    const pulse = 0.88 + 0.12 * Math.sin(t * 3.1);
    this.halo.scale.setScalar(pulse);
    this.light.intensity = 0.9 + 0.3 * Math.sin(t * 3.1);

    // sparks: a few while hovering, more while flying
    this.spawnAcc += dt * (3 + speed * 6);
    while (this.spawnAcc > 1) {
      this.spawnAcc -= 1;
      const i = this.ti = (this.ti + 1) % TRAIL, j = i * 3;
      this.tp[j] = this.pos.x + (Math.random() - 0.5) * 0.05;
      this.tp[j + 1] = this.pos.y + (Math.random() - 0.5) * 0.05;
      this.tp[j + 2] = this.pos.z + (Math.random() - 0.5) * 0.05;
      this.tv[j] = (Math.random() - 0.5) * 0.12 - this.vel.x * 0.05;
      this.tv[j + 1] = -0.1 - Math.random() * 0.15;
      this.tv[j + 2] = (Math.random() - 0.5) * 0.12 - this.vel.z * 0.05;
      this.tl[i] = 1;
    }
    this.trail.material.size = 0.035 * sc;
    for (let i = 0; i < TRAIL; i++) {
      const j = i * 3;
      if (this.tl[i] <= 0) { this.tc[j] = this.tc[j + 1] = this.tc[j + 2] = 0; continue; }
      this.tl[i] -= dt * 1.1;
      this.tp[j] += this.tv[j] * dt; this.tp[j + 1] += this.tv[j + 1] * dt; this.tp[j + 2] += this.tv[j + 2] * dt;
      const a = Math.max(0, this.tl[i]) * (0.5 + 0.5 * Math.sin(t * 20 + i)) * 0.9;   // twinkle
      const p = this.sparkCols[i % 3];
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
