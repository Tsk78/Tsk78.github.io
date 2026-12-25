// Time of day (plan §1.3): t = 0 blue hour at the arrival, 0.2-0.6 night,
// 0.8 moonset with valley mist, 1 dawn. Drives the sky dome (a glyph sky:
// star dots and the moon as a disc of letters), the key light (moon, then
// the sun at dawn), the ambient light and the fog. t moves with progress
// (lit landmarks / 5), eased over 6 s.
import * as THREE from 'three';
import { rawMaterial, GU, index as gIndex } from './glyphs.js';

const C = (h) => new THREE.Color(h);
// key frames: t, sky top, horizon, fog, ambient sky/ground and strength, key
// light colour and strength, mist amount. The night fog sits a step above
// black, toward the haze (aerial perspective, docs/plans/runemere-landscape.md
// idea 2): each ridge further off reads a little paler, so the planes separate.
const KEYS = [
  { t: 0.0, top: C(0x0b1020), hor: C(0x1d2540), fog: C(0x181d2a), amb: [C(0x5a6a96), C(0x1a1612), 1.7], key: [C(0xb8c8ff), 2.0], fogD: 0.0024, mist: 0.75 },
  { t: 0.3, top: C(0x05060d), hor: C(0x0e1020), fog: C(0x121620), amb: [C(0x45507a), C(0x14110e), 1.45], key: [C(0xb8c8ff), 2.3], fogD: 0.0021, mist: 0.6 },
  { t: 0.6, top: C(0x04040a), hor: C(0x0c0d18), fog: C(0x10131d), amb: [C(0x404a74), C(0x14110e), 1.4], key: [C(0xc0ceff), 2.5], fogD: 0.0020, mist: 0.6 },
  { t: 0.8, top: C(0x070710), hor: C(0x151325), fog: C(0x1a1b28), amb: [C(0x4a4a70), C(0x16120f), 1.45], key: [C(0xb0b8e8), 1.8], fogD: 0.0030, mist: 1.0 },
  { t: 1.0, top: C(0x2a3350), hor: C(0xe98a7a), fog: C(0x5a4a52), amb: [C(0xffd9a8), C(0x2a2018), 1.5], key: [C(0xffc890), 2.2], fogD: 0.0018, mist: 0.35 },
];
const ease = (x) => x * x * (3 - 2 * x);

export class Sky {
  constructor(scene, { mobile = false } = {}) {
    this.scene = scene;
    this.t = 0; this.from = 0; this.to = 0; this.k = 1; this.dur = 6;
    this.moonDir = new THREE.Vector3(); this.sunDir = new THREE.Vector3();
    this.night = 1;
    this.fog = new THREE.FogExp2(0x10131c, 0.006);
    scene.fog = this.fog;
    scene.background = new THREE.Color(0x04040a);

    this.hemi = new THREE.HemisphereLight(0x5a6a96, 0x1a1612, 1.2);
    scene.add(this.hemi);
    this.key = new THREE.DirectionalLight(0xb8c8ff, 1.2);
    this.key.castShadow = true;
    const S = mobile ? 1024 : 2048;
    this.key.shadow.mapSize.set(S, S);
    const sc = this.key.shadow.camera; sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 1; sc.far = 400;
    this.key.shadow.bias = -0.0006; this.key.shadow.normalBias = 0.04;
    scene.add(this.key, this.key.target);

    this.uni = {
      uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uFogC: { value: new THREE.Color() },
      uMoon: { value: this.moonDir }, uSun: { value: this.sunDir }, uDawn: { value: 0 },
      uStarG: { value: [gIndex('.'), gIndex('·'), gIndex('*'), gIndex('+')] },
      uMoonG: { value: [gIndex('.'), gIndex(':'), gIndex('c'), gIndex('s'), gIndex('o'), gIndex('8'), gIndex('#'), gIndex('@')] },
    };
    const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), rawMaterial({
      uniforms: this.uni, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: /* glsl */`varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
      fragmentShader: /* glsl */`
        uniform vec3 uTop, uHor, uFogC, uMoon, uSun; uniform float uDawn; uniform float uStarG[4]; uniform float uMoonG[8];
        varying vec3 vD;
        void main() {
          RM_MASK_CLEAR
          vec3 d = normalize(vD);
          float el = d.y;
          // gradient: fog colour at the horizon, sky colour up high; dawn warms the east
          vec3 col = mix(uHor, uTop, smoothstep(0.0, 0.45, el));
          col = mix(uFogC, col, smoothstep(-0.02, 0.08, el));
          float east = max(0.0, dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(uSun.x, 0.0, uSun.z))));
          col += vec3(0.9, 0.45, 0.35) * uDawn * pow(east, 3.0) * smoothstep(0.35, 0.0, el) * 0.5;
          // bokashi (the printmaker's graded band): a soft lift of the sky just
          // above the horizon, so ridges and ranges stand against it as
          // silhouettes; cool under the moon, warm toward the dawn sun
          vec3 band = mix(vec3(0.03, 0.038, 0.062), vec3(0.06, 0.032, 0.026), uDawn * pow(east, 2.0));
          float moonSide = 0.6 + 0.4 * max(0.0, dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(uMoon.x, 0.0, uMoon.z))));
          col += band * moonSide * uNight * exp(-max(el, 0.0) * 5.0) * smoothstep(-0.03, 0.01, el);
          // stars: one glyph per cell on an az/el grid, gone at dawn
          float az = atan(d.z, d.x), e = asin(clamp(el, -1.0, 1.0));
          vec2 g = vec2(az / 0.0105 * cos(e) , e / 0.0165);
          vec2 cid = vec2(floor(g.x), floor(g.y)), f = fract(g);
          float h = rmHash(cid), h2 = rmHash(cid + 7.3);
          float star = step(0.955, h) * smoothstep(0.03, 0.2, el) * uNight;
          float tw = 0.6 + 0.4 * sin(uTime * (1.0 + h2 * 3.0) + h2 * 40.0);
          float sg = uStarG[h2 < 0.5 ? 0 : h2 < 0.8 ? 1 : h2 < 0.95 ? 2 : 3];
          col += vec3(0.82, 0.85, 1.0) * star * tw * (0.35 + 0.65 * h2) * glyphG(sg, vec2(f.x, 1.0 - f.y), g) * 0.9;
          // the moon: a disc of letters (the clip's ASCII moon), 4 degrees across
          vec3 md = normalize(uMoon);
          float ang = acos(clamp(dot(d, md), -1.0, 1.0));
          const float MR = 0.036;
          if (ang < MR * 1.05 && md.y > -0.05) {
            vec3 mu = normalize(cross(vec3(0.0, 1.0, 0.0), md)), mv = cross(md, mu);
            vec2 mp = vec2(dot(d, mu), dot(d, mv)) / MR;          // -1..1 across the disc
            vec2 mg = mp * vec2(9.0, 6.0) + 20.0;
            vec2 mc = floor(mg), mf = fract(mg);
            float r = length((mc - 20.0 + 0.5) / vec2(9.0, 6.0));
            float lit = (1.0 - smoothstep(0.86, 1.0, r)) * (0.55 + 0.45 * sqrt(max(0.0, 1.0 - r * r)));
            lit *= 0.7 + 0.55 * rmNoise((mc) * 0.55 + 3.0) - 0.25 * step(0.8, rmNoise(mc * 0.9 + 11.0));
            float gi = uMoonG[int(clamp(lit * 8.0, 0.0, 7.0))];
            col += vec3(0.86, 0.88, 0.95) * glyphG(gi, vec2(mf.x, 1.0 - mf.y), mg) * step(0.08, lit) * (0.5 + 0.9 * lit) * (1.0 - uDawn * 0.8);
          }
          col += vec3(0.5, 0.55, 0.7) * exp(-ang * 10.0) * 0.12 * (1.0 - uDawn);
          // the sun at dawn: a ring glyph disc low in the east
          vec3 sd = normalize(uSun);
          float sa = acos(clamp(dot(d, sd), -1.0, 1.0));
          col += vec3(1.0, 0.75, 0.45) * uDawn * (smoothstep(0.03, 0.022, sa) * 1.6 + exp(-sa * 6.0) * 0.5);
          gl_FragColor = vec4(col * uLight, 1.0);
        }`,
    }));
    dome.userData.raw = true; dome.frustumCulled = false; dome.renderOrder = -10;
    dome.name = 'sky';
    this.dome = dome;
    scene.add(dome);
    this.apply(0);
  }

  set(t, seconds = 6) {
    this.from = this.t; this.to = Math.max(0, Math.min(1, t)); this.k = 0; this.dur = Math.max(0.001, seconds);
  }

  apply(t) {
    let a = KEYS[0], b = KEYS[KEYS.length - 1];
    for (let i = 0; i + 1 < KEYS.length; i++) if (t >= KEYS[i].t && t <= KEYS[i + 1].t) { a = KEYS[i]; b = KEYS[i + 1]; break; }
    const u = b.t > a.t ? ease((t - a.t) / (b.t - a.t)) : 0;
    const L = (x, y) => x.clone().lerp(y, u);
    this.uni.uTop.value.copy(L(a.top, b.top)); this.uni.uHor.value.copy(L(a.hor, b.hor));
    const fogC = L(a.fog, b.fog);
    this.uni.uFogC.value.copy(fogC);
    this.fog.color.copy(fogC); this.fog.density = a.fogD + (b.fogD - a.fogD) * u;
    GU.uFogColor.value.copy(fogC); GU.uFogDensity.value = this.fog.density;
    this.hemi.color.copy(L(a.amb[0], b.amb[0])); this.hemi.groundColor.copy(L(a.amb[1], b.amb[1]));
    this.hemi.intensity = a.amb[2] + (b.amb[2] - a.amb[2]) * u;
    this.key.color.copy(L(a.key[0], b.key[0])); this.key.intensity = a.key[1] + (b.key[1] - a.key[1]) * u;
    this.mist = a.mist + (b.mist - a.mist) * u;
    // the moon rises in the ESE, hangs SSE over the keep around t 0.6 and sets
    // in the west; plan azimuth (deg CCW from east) and elevation
    const maz = THREE.MathUtils.degToRad(-25 - 150 * t), mel = THREE.MathUtils.degToRad(12 + 16 * Math.sin(Math.min(1, t / 0.95) * Math.PI) - (t > 0.8 ? (t - 0.8) * 60 : 0));
    this.moonDir.set(Math.cos(maz) * Math.cos(mel), Math.sin(mel), -Math.sin(maz) * Math.cos(mel)).normalize();
    const dawn = THREE.MathUtils.smoothstep(t, 0.82, 1.0);
    const saz = THREE.MathUtils.degToRad(8), sel = THREE.MathUtils.degToRad(-6 + 10 * dawn);
    this.sunDir.set(Math.cos(saz) * Math.cos(sel), Math.sin(sel), -Math.sin(saz) * Math.cos(sel)).normalize();
    this.uni.uDawn.value = dawn;
    this.night = 1 - dawn;
    GU.uNight.value = this.night;
    GU.uMoonDir.value.copy(this.moonDir);
    this.keyDir = this.moonDir.clone().lerp(this.sunDir.clone().setY(Math.max(0.12, this.sunDir.y)), dawn).normalize();
    this.t = t;
  }

  update(dt, focus) {
    if (this.k < 1) {
      this.k = Math.min(1, this.k + dt / this.dur);
      this.apply(this.from + (this.to - this.from) * ease(this.k));
    }
    // the key light and its shadow box follow the reader
    if (focus) {
      this.key.target.position.copy(focus);
      this.key.position.copy(focus).addScaledVector(this.keyDir, 160);
      // a lower moon still lights from at least 14 degrees up, so shadows stay short
      if (this.key.position.y - focus.y < 40) this.key.position.y = focus.y + 40;
    }
  }
}
