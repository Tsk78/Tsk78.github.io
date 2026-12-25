import * as THREE from 'three';
import { SHARED } from './world.js';
import { ENV, setEnvIntensity } from './premium.js';
import { SG, FG } from './ascii.js';
import { lin, mixed, VALUE } from './palette.js';
import { CONFIG } from './config.js';

// Day/night cycle. Phase p runs 0..1: 0 midnight, 0.25 sunrise, 0.5 noon,
// 0.75 sunset. One shadow-casting key light follows whichever of the sun or
// moon is above the horizon.

const lerpC = (a, b, t, out = new THREE.Color()) => out.copy(a).lerp(b, t);
const smooth = THREE.MathUtils.smoothstep;

// every colour comes from js/palette.js: indigo nights, haze-blue days, a
// vermilion-amber afterglow at dusk; the light is warm (amber) where the sun
// or a lamp falls and cool (haze, moon) in the shade. Same hues all day, only
// the value and the temperature balance move.
const PAL = {
  skyTopNight: lin('ink').lerp(lin('indigo'), 0.8), skyTopDay: lin('daySky'),
  horNight: mixed('indigo', 'haze', 0.6), horDay: lin('dayHaze').lerp(lin('bone'), 0.25),
  horDusk: lin('dusk'), topDusk: mixed('indigo', 'haze', 0.8).lerp(lin('vermilion'), 0.06),
  // dawn is cooler and paler than dusk so the two read differently
  horDawn: mixed('dusk', 'bone', 0.55), topDawn: mixed('haze', 'daySky', 0.5), sunDawn: mixed('amber', 'bone', 0.6),
  hemiSkyNight: mixed('moon', 'haze', 0.8), hemiSkyDay: mixed('daySky', 'bone', 0.45), hemiGroundNight: lin('soil'), hemiGroundDay: mixed('moss', 'soil', 0.45),
  sunLow: mixed('amber', 'ember', 0.35), sunHigh: mixed('bone', 'gold', 0.08).multiplyScalar(1.2), moon: lin('moon'),
  teal: lin('teal'), tealDeep: lin('tealDeep'), bone: lin('bone'),
};

export const PHASES = [
  { name: 'Night', p: 0.02 }, { name: 'Dawn', p: 0.26 }, { name: 'Day', p: 0.45 }, { name: 'Dusk', p: 0.752 },   // dusk: twilight just after sunset (lamps lit, afterglow in the sky)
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
    // (0.5 by default: enough to read the far forms as blue-grey air, low
    // enough that the glyphs, not the lit surfaces, carry the dusk frame)
    const q = new URLSearchParams(location.search);
    this.amb = +(q.get('amb') ?? VALUE.amb);
    this.expo = +(q.get('expo') ?? 1);   // ?expo=: scales the exposure (look v2)
    // Look v4 light: at dusk and night the key is a cool moon rim from behind
    // the scene as the camera sees it (high, back and to one side), so faces
    // towards the camera fall to black and edges catch light; it follows the
    // camera's heading slowly (?rimkey=0: the moon where the sky puts it).
    // Exposure adapts by about 15 % to the light on the hero over 1.5 s
    // (desktop; ?adapt=0 off).
    this.rimKey = q.get('rimkey') !== '0';
    this.rimAz = null;
    this.rimOff = THREE.MathUtils.degToRad(+(q.get('rimaz') ?? (CONFIG.mobile ? 75 : 55)));   // ?rimaz=: degrees off the camera's heading
    this.rimEl = THREE.MathUtils.degToRad(+(q.get('rimel') ?? 30));   // ?rimel=: its height in degrees at dusk (higher at night)
    this.adaptOn = !CONFIG.mobile && q.get('adapt') !== '0';
    this.adapt = 1;
    this._v = new THREE.Vector3(); this._w = new THREE.Vector3();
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
      this.base = { black: u.uBlack.value, sky: u.uSky.value, bone: u.uBone.value.clone(), sgBase: SG.base.value, sgBone: SG.bone.value.clone(), fgBase: FG.base.value, fgLeaf: FG.leafBase.value,
        mist: this.mist && this.mist.uniforms.uCol.value.clone(), mistDen: this.mist && this.mist.uniforms.uDen.value };
      this.dayBone = mixed('bone', 'gold', 0.06);
      this.dayHaze = lin('dayHaze').multiplyScalar(1.3);
      // (v4: the haze starts 12 m out, so the near frame keeps its black)
      if (this.mist && SG.v.value > 3.5) this.mist.uniforms.uNear.value = +(new URLSearchParams(location.search).get('mistnear') ?? 12);
    }
    const b = this.base;
    u.uBlack.value = b.black * (1 - 0.45 * d);
    u.uSky.value = b.sky * (1 + 0.75 * d);
    u.uBone.value.copy(b.bone).lerp(this.dayBone, d);
    // surfaces printed with glyphs: the lit stone under the ink shows through more
    // (dusk and night keep the bases low, so day lifts them further to stay readable)
    SG.base.value = b.sgBase * (1 + 1.2 * d);
    FG.base.value = b.fgBase * (1 + 1.5 * d); FG.leafBase.value = b.fgLeaf * (1 + 1.2 * d);
    SG.bone.value.copy(b.sgBone).lerp(this.dayBone, d);
    if (this.mist) {
      this.mist.uniforms.uCol.value.copy(b.mist).lerp(this.dayHaze, d);
      this.mist.uniforms.uDen.value = b.mistDen * (1 - 0.3 * d);
    }
  }

  // Eye adaptation, cheaply: the light falling on the hero (key, fill, the
  // lanterns in reach), estimated on the CPU instead of read back from the
  // GPU, sets a target exposure within 15 % of the base; the exposure eases
  // there over about 1.5 s. Walking into a lantern's pool dims the frame a
  // little; stepping into the dark opens it up.
  adaptExposure(dt, focus, key, day) {
    let e = key.intensity * 0.35 + this.env.hemi.intensity * 0.5;
    for (const l of this.env.lanterns || []) {
      l.getWorldPosition(this._w);
      const r = this._w.distanceTo(focus) + 0.5;
      if (l.distance && r > l.distance) continue;
      e += l.intensity / (r * r) * Math.pow(Math.max(0, 1 - Math.pow(r / (l.distance || 1e9), 4)), 2) * 0.4;
    }
    const ref = 0.9 + 3 * day;                                  // a typical level for this hour
    const target = THREE.MathUtils.clamp(Math.pow(ref / Math.max(e, 0.05), 0.35), 0.87, 1.15);
    this.adapt += (target - this.adapt) * Math.min(1, dt / 1.5);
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
    const sunK = 4.2 * smooth(sunEl, -0.04, 0.22);
    const cam = this.ascii.camera;
    if (this.rimKey && cam && this.ascii.mat.uniforms.uLook.value > 0.5 && sunK < 1.2) {
      // v4: twilight and night key, a cool rim from behind the scene. Its
      // heading eases after the camera's, so shadows drift rather than swing;
      // 55 degrees to one side so walls still get raking light
      cam.getWorldDirection(this._v);
      const az = Math.atan2(this._v.x, this._v.z) + this.rimOff;
      // (a big jump, such as the camera arriving after the intro or a teleport,
      // moves the light at once; ordinary turns ease over about 3 s)
      let d = this.rimAz === null ? 0 : az - this.rimAz; d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
      if (this.rimAz === null || Math.abs(d) > 1.4) this.rimAz = az;
      else this.rimAz += d * Math.min(1, dt / 3);
      const el = this.rimEl + 0.15 * night;
      this._w.set(Math.sin(this.rimAz) * Math.cos(el), Math.sin(el), Math.cos(this.rimAz) * Math.cos(el));
      const rimK = (ENV.night ? 1.25 : 2.2) * (1 - smooth(sunK, 0.2, 1.2));
      if (sunK > rimK) {
        key.position.copy(focus).addScaledVector(sunDir, 60);
        lerpC(rising ? PAL.sunDawn : PAL.sunLow, PAL.sunHigh, smooth(sunEl, 0, 0.4), key.color);
        key.intensity = sunK;
      } else {
        key.position.copy(focus).addScaledVector(this._w, 60);
        key.color.copy(PAL.moon);
        key.intensity = rimK;
      }
    } else if (sunEl > -0.04) {
      this.rimAz = null;
      key.position.copy(focus).addScaledVector(sunDir, 60);
      lerpC(rising ? PAL.sunDawn : PAL.sunLow, PAL.sunHigh, smooth(sunEl, 0, 0.4), key.color);
      key.intensity = sunK;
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
    if (wu.uLook.value > 0.5) {   // look v2 palette: teal water (palette teal over tealDeep; a little paler by day)
      const T = PAL.teal, D = PAL.tealDeep, B = PAL.bone;
      wu.uWaterCol.value.copy(T).lerp(B, 0.12 + 0.1 * day).multiplyScalar(1.3);
      wu.uWaterDeep.value.copy(D).multiplyScalar(3.5 + 8 * day);
      // the water's own glyphs (js/world.js): luminous teal over near-black water
      SHARED.uWaterCol.value.copy(T).lerp(B, 0.04 + 0.1 * day).multiplyScalar(1.2 + 0.15 * day);
      SHARED.uWaterDeep.value.copy(D).multiplyScalar(2.4 + 6 * day);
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
    // (v4: the fill drops to VALUE.hemi of that at dusk and night, so shade is shade)
    const fill = v2 ? VALUE.hemi + (1 - VALUE.hemi) * day : 1;
    this.env.hemi.intensity = ((0.75 + 1.1 * day) * gloom * fill + wx.flash * 7) * (real ? 0.2 + 0.15 * day + 0.25 * lift : 1 + 1.2 * lift);
    if (this.env.ground) this.env.ground.material.color.setScalar(real ? 1 : 1 + 1.0 * day);
    // image-based light from the HDR sky that matches the hour
    if (real) {
      const low = dusk > 0.45 ? (rising ? 'dawn' : 'sunset') : null;
      const name = low || (day > 0.5 ? 'park' : 'night');
      if (this.scene.environment !== ENV[name]) this.scene.environment = ENV[name];
      // (v4: a lower floor, and the sky's light rises with the square of daylight,
      // so the bright sunset sky no longer washes every wall at dusk)
      const envK = v2 ? VALUE.envFloor + 0.06 * lift + 0.95 * day * day + VALUE.envDusk * dusk : 0.035 + 0.06 * lift + 0.95 * day + 0.25 * dusk;
      setEnvIntensity(envK * gloom + wx.flash * 2);
    }

    // raw things, lamps, stars, the ASCII filter and exposure
    SHARED.uLight.value = (1 + 2.6 * day) * gloom + wx.flash * 3;
    SHARED.uNight.value = smooth(night, 0.35, 0.95);
    const lampOn = smooth(night, 0.25, 0.7);
    this.env.lamp.value = lampOn;
    // (look v2 shows the flame in its real colour, so it needs less to glow)
    this.env.flameMat.emissiveIntensity = wu.uLook.value > 0.5 ? 0.3 + 1.9 * lampOn : 0.4 + 2.8 * lampOn;
    if (this.hero) this.hero.intensity = (ENV.night ? 4 : 12) * (0.2 + 0.8 * night);
    // (look v2 keeps more of its glyph gain and exposure by day, so daylight reads as brighter ink)
    this.ascii.mat.uniforms.uGain.value = 3.4 - (v2 ? 0.7 : 1.35) * day;
    if (this.bloom) {
      // less bloom by day, and a higher threshold so sunlit glyphs stay crisp
      this.bloom.strength = this.bloomBase * (1 - 0.55 * day);
      if (this.bloomThr === undefined) this.bloomThr = this.bloom.threshold;
      this.bloom.threshold = this.bloomThr + 0.5 * day;
    }
    if (v2) this.daylight(day * gloom);
    // (look v2: 1.0 at dusk and night so the frame stays glyph-dominant, 1.35 by day as before)
    if (v2 && this.adaptOn) this.adaptExposure(dt, focus, key, day);
    // (v4: dusk and night open up by VALUE.dusk so the dim glyphs in the shade still read)
    this.renderer.toneMappingExposure = v2 ? (1.0 + 0.35 * day) * this.expo * this.adapt * (SG.v.value > 3.5 ? 1 + VALUE.dusk * (1 - day) : 1) : 1.45 - (ENV.night ? 0.4 : 0.2) * day;

    // sun and moon discs, kept far away around the focus point
    this.sunMesh.position.copy(focus).addScaledVector(sunDir, 330);
    this.sunMesh.visible = sunEl > -0.05;
    const mm = this.env.moonMesh;
    if (mm) { mm.position.copy(focus).addScaledVector(moonDir, 330); mm.visible = moonEl > -0.05; }
  }
}
