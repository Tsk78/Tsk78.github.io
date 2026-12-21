import * as THREE from 'three';
import { SHARED } from './world.js';
import { ENV, setEnvIntensity } from './premium.js';
import { SG } from './ascii.js';

// Day/night cycle. Phase p runs 0..1: 0 midnight, 0.25 sunrise, 0.5 noon,
// 0.75 sunset. One shadow-casting key light follows whichever of the sun or
// moon is above the horizon.

const C = (hex) => new THREE.Color(hex);
const lerpC = (a, b, t, out = new THREE.Color()) => out.copy(a).lerp(b, t);
const smooth = THREE.MathUtils.smoothstep;

const PAL = {
  skyTopNight: new THREE.Color(0.01, 0.015, 0.04), skyTopDay: new THREE.Color(0.16, 0.33, 0.72),
  horNight: new THREE.Color(0.045, 0.035, 0.075), horDay: new THREE.Color(0.52, 0.66, 0.84),
  horDusk: new THREE.Color(0.95, 0.42, 0.22), topDusk: new THREE.Color(0.32, 0.18, 0.42),
  // dawn is cooler and pinker than dusk so the two read differently
  horDawn: new THREE.Color(0.92, 0.62, 0.66), topDawn: new THREE.Color(0.30, 0.38, 0.62), sunDawn: C(0xffc4b4),
  hemiSkyNight: C(0x4a5c9a), hemiSkyDay: C(0xb4d0ff), hemiGroundNight: C(0x10140c), hemiGroundDay: C(0x3c4a2c),
  sunLow: C(0xffa060), sunHigh: C(0xfff3e0), moon: C(0xb4c4ff),
};

export const PHASES = [
  { name: 'Night', p: 0.02 }, { name: 'Dawn', p: 0.26 }, { name: 'Day', p: 0.45 }, { name: 'Dusk', p: 0.74 },
];

export class DayNight {
  constructor({ scene, renderer, env, ascii, hero, period = 300, start = 0.06 }) {
    Object.assign(this, { scene, renderer, env, ascii, hero, period });
    this.p = start;
    this.mode = 'auto';            // 'auto', 'hold' (frozen, for the intro) or a fixed phase name
    this.sunDir = new THREE.Vector3(); this.moonDir = new THREE.Vector3();
    this.sunMesh = new THREE.Mesh(new THREE.SphereGeometry(14, 24, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.4, 1.6), fog: false }));
    this.sunMesh.userData.raw = true;
    scene.add(this.sunMesh);
    this.tmp = { a: new THREE.Color(), b: new THREE.Color() };
    // ambient floor at night and dusk (look v2 lifts it so the dark reads as
    // blue-grey air rather than a void; ?amb= scales it)
    this.amb = +(new URLSearchParams(location.search).get('amb') ?? 1);
  }

  setMode(mode) { this.mode = mode; }

  // look v2 by day: still glyphs, but daylight. More of each surface carries
  // ink (a lower black point) and the shaded stone under the glyphs shows
  // through, the sky's dither is bright, the low mist turns to a pale blue
  // haze instead of darkness, and the bone ink warms a touch.
  // Bases are read once, so other tuning of the night look carries through.
  daylight(d) {
    const u = this.ascii.mat.uniforms;
    if (!this.base) {
      this.base = { black: u.uBlack.value, sky: u.uSky.value, bone: u.uBone.value.clone(), sgBase: SG.base.value, sgBone: SG.bone.value.clone(),
        mist: this.mist && this.mist.uniforms.uCol.value.clone(), mistDen: this.mist && this.mist.uniforms.uDen.value };
      this.dayBone = new THREE.Color(0.92, 0.88, 0.76);
      this.dayHaze = new THREE.Color(0.34, 0.40, 0.46);
    }
    const b = this.base;
    u.uBlack.value = b.black * (1 - 0.45 * d);
    u.uSky.value = b.sky * (1 + 0.75 * d);
    u.uBone.value.copy(b.bone).lerp(this.dayBone, d);
    // surfaces printed with glyphs: the lit stone under the ink shows through more
    SG.base.value = b.sgBase * (1 + 0.6 * d);
    SG.bone.value.copy(b.sgBone).lerp(this.dayBone, d);
    if (this.mist) {
      this.mist.uniforms.uCol.value.copy(b.mist).lerp(this.dayHaze, d);
      this.mist.uniforms.uDen.value = b.mistDen * (1 - 0.3 * d);
    }
  }

  // the visitor's local time: phase p lines up with the clock (6:00 is 0.25)
  fromClock(d = new Date()) { this.p = (d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600) / 24; }

  get label() {
    const p = this.p;
    if (p < 0.2 || p > 0.82) return 'Night';
    if (p < 0.32) return 'Dawn';
    if (p < 0.68) return 'Day';
    return 'Dusk';
  }

  update(dt, focus) {
    if (this.mode === 'auto') this.p = (this.p + dt / this.period) % 1;
    else if (this.mode !== 'hold') {
      // glide to the chosen time along the shorter way round
      const target = PHASES.find((q) => q.name === this.mode).p;
      let d = target - this.p; d -= Math.round(d);
      this.p = (this.p + Math.sign(d) * Math.min(Math.abs(d), dt * 0.25) + 1) % 1;
    }
    const a = Math.PI * 2 * (this.p - 0.25);
    const sunDir = new THREE.Vector3(Math.cos(a) * 0.85, Math.sin(a), -0.42).normalize();
    const moonDir = new THREE.Vector3(-sunDir.x, -sunDir.y, -0.5).normalize();
    const sunEl = sunDir.y, moonEl = moonDir.y;
    this.sunDir.copy(sunDir); this.moonDir.copy(moonDir);
    const day = smooth(sunEl, -0.1, 0.28);
    const night = 1 - day;
    const dusk = Math.max(0, 1 - Math.abs(sunEl) * 4.5);          // strongest at the horizon
    const rising = this.p < 0.5;

    // key light: sun by day, moon by night
    const key = this.env.key;
    if (sunEl > -0.04) {
      key.position.copy(focus).addScaledVector(sunDir, 60);
      lerpC(rising ? PAL.sunDawn : PAL.sunLow, PAL.sunHigh, smooth(sunEl, 0, 0.4), key.color);
      key.intensity = 4.2 * smooth(sunEl, -0.04, 0.22);
    } else {
      key.position.copy(focus).addScaledVector(moonDir, 60);
      key.color.copy(PAL.moon);
      key.intensity = (ENV.night ? 0.9 : 2.2) * smooth(moonEl, 0.0, 0.3);
    }
    key.target.position.copy(focus); key.target.updateMatrixWorld();

    // sky, sun glow, fog
    const top = lerpC(PAL.skyTopNight, PAL.skyTopDay, day, SHARED.uSkyTop.value).lerp(rising ? PAL.topDawn : PAL.topDusk, dusk * 0.5);
    const hor = lerpC(PAL.horNight, PAL.horDay, day, SHARED.uSkyHorizon.value).lerp(rising ? PAL.horDawn : PAL.horDusk, dusk * 0.75);
    SHARED.uSunDir.value.copy(sunDir);
    // the moon the river reflects: kept high in the north so it shows in the
    // water under a camera that looks down; it drifts east to west at night
    SHARED.uMoonDir.value.set(-moonDir.x * 0.55, 0.62, -0.78).normalize();
    SHARED.uPathGlow.value = 0.15 + 0.85 * night;
    const wu = this.ascii.mat.uniforms;
    if (wu.uLook.value > 0.5) {   // look v2 palette: teal water
      wu.uWaterCol.value.setRGB(0.24 + 0.1 * day, 0.9 + 0.08 * day, 0.8 + 0.1 * day);
      wu.uWaterDeep.value.setRGB(0.0, 0.02 + 0.04 * day, 0.025 + 0.05 * day);
      // the water's own glyphs (js/world.js): luminous cyan over near-black water
      SHARED.uWaterCol.value.setRGB(0.1 + 0.08 * day, 0.82 + 0.1 * day, 0.76 + 0.12 * day);
      SHARED.uWaterDeep.value.setRGB(0.0, 0.012 + 0.03 * day, 0.018 + 0.04 * day);
    } else {
      wu.uWaterCol.value.setRGB(0.62 + 0.1 * day, 0.76 + 0.14 * day, 1.0);
      wu.uWaterDeep.value.setRGB(0.006 + 0.03 * day, 0.014 + 0.06 * day, 0.04 + 0.1 * day);
    }
    SHARED.uSunCol.value.copy(rising ? PAL.sunDawn : PAL.sunLow).lerp(PAL.sunHigh, smooth(sunEl, 0, 0.5)).multiplyScalar(smooth(sunEl, -0.08, 0.05));
    const fog = lerpC(PAL.horNight, hor, 0.85, this.tmp.a).multiplyScalar(0.55 + 0.25 * day);
    SHARED.uFogColor.value.copy(fog);
    SHARED.uFogDensity.value = ENV.night ? 0.014 - 0.0085 * day : 0.016 - 0.005 * day;
    this.scene.fog.color.copy(fog); this.scene.fog.density = SHARED.uFogDensity.value;
    this.scene.background.copy(fog);

    // ambient fill
    lerpC(PAL.hemiSkyNight, PAL.hemiSkyDay, day, this.env.hemi.color);
    lerpC(PAL.hemiGroundNight, PAL.hemiGroundDay, day, this.env.hemi.groundColor);
    const wx = this.weather || { flash: 0, rain: 0 };
    const gloom = 1 - 0.3 * smooth(wx.rain, 0.3, 0.8);              // storms darken the valley
    const real = !!ENV.night;
    const v2 = this.ascii.mat.uniforms.uLook.value > 0.5;
    const lift = v2 ? this.amb * (1 - day) : 0;                       // night and dusk only; day is unchanged
    this.env.hemi.intensity = ((0.75 + 1.1 * day) * gloom + wx.flash * 7) * (real ? 0.2 + 0.15 * day + 0.25 * lift : 1 + 1.2 * lift);
    if (this.env.ground) this.env.ground.material.color.setScalar(real ? 1 : 1 + 1.0 * day);
    // image-based light from the HDR sky that matches the hour
    if (real) {
      const low = dusk > 0.45 ? (rising ? 'dawn' : 'sunset') : null;
      const name = low || (day > 0.5 ? 'park' : 'night');
      if (this.scene.environment !== ENV[name]) this.scene.environment = ENV[name];
      setEnvIntensity((0.035 + 0.06 * lift + 0.95 * day + 0.25 * dusk) * gloom + wx.flash * 2);
    }

    // raw things, lamps, stars, the ASCII filter and exposure
    SHARED.uLight.value = (1 + 2.6 * day) * gloom + wx.flash * 3;
    SHARED.uNight.value = smooth(night, 0.35, 0.95);
    const lampOn = smooth(night, 0.25, 0.7);
    this.env.lamp.value = lampOn;
    // (look v2 shows the flame in its real colour, so it needs less to glow)
    this.env.flameMat.emissiveIntensity = wu.uLook.value > 0.5 ? 0.3 + 1.9 * lampOn : 0.4 + 2.8 * lampOn;
    if (this.hero) this.hero.intensity = (ENV.night ? 4 : 12) * (0.2 + 0.8 * night);
    const v2 = wu.uLook.value > 0.5;
    // (look v2 keeps more of its glyph gain and exposure by day, so daylight reads as brighter ink)
    this.ascii.mat.uniforms.uGain.value = 3.4 - (v2 ? 0.7 : 1.35) * day;
    if (this.bloom) {
      // less bloom by day, and a higher threshold so sunlit glyphs stay crisp
      this.bloom.strength = this.bloomBase * (1 - 0.55 * day);
      if (this.bloomThr === undefined) this.bloomThr = this.bloom.threshold;
      this.bloom.threshold = this.bloomThr + 0.5 * day;
    }
    if (v2) this.daylight(day * gloom);
    this.renderer.toneMappingExposure = 1.45 - (v2 ? 0.1 : ENV.night ? 0.4 : 0.2) * day;

    // sun and moon discs, kept far away around the focus point
    this.sunMesh.position.copy(focus).addScaledVector(sunDir, 330);
    this.sunMesh.visible = sunEl > -0.05;
    const mm = this.env.moonMesh;
    if (mm) { mm.position.copy(focus).addScaledVector(moonDir, 330); mm.visible = moonEl > -0.05; }
  }
}
