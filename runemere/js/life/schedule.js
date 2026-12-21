import * as THREE from 'three';
import { GlyphSprites, PAL, G, gi, rng, clamp, smooth, lerp, noise3 } from './glyphs.js';
import { makeCtx } from './context.js';

// Day/night and weather (plan §1.3, §5.4). The time of day is driven by
// progress, not the clock: t = litLandmarks / 5, eased over 6 s whenever it
// changes (1 s crossfade with reduced motion). Glyph rain is a random overlay.
//
//   const sch = createSchedule(ctx, { lights, fog, background, uniforms, sky, rain })
//   sch.setProgress(t, { instant })     target time of day 0..1
//   sch.state                            the values for this frame (see KEYS)
//   sch.weather.set('rain' | 'clear')   / sch.weather.auto = true (25% of
//                                        sessions, never first visit, never
//                                        with reduced motion)
//   sch.wind.at(x, z, out)               wind (m/s) with gusts every 20-40 s
//   sch.uniforms                         shared uniforms for other shaders
//   sch.update(dt) / sch.dispose()
//
// What it drives, when given: lights.ambient (Ambient or Hemisphere light),
// lights.moon and lights.sun (DirectionalLights, positioned around
// ctx.player), fog (THREE.Fog / FogExp2: colour and density), background
// (a THREE.Color, usually scene.background), and ctx.env (night, dawn, light,
// rain, mist, birds) for the other life modules.

const C = (h) => new THREE.Color(h);

// keyframes from the §1.3 table. moon: azimuth (deg clockwise from north) and
// elevation; sun likewise. Intensities are the plan's relative values: scale
// them with opts.intensity to suit the renderer's exposure.
export const KEYS = [
  { t: 0.0, name: 'blue hour', top: C(0x0b1020), hor: C(0x141a30), ambient: 0.12, moon: [112, 4, 0.0], sun: [90, -12, 0], fog: C(0x6f7076), fogD: 0.010, stars: 0.35, mist: 0, birds: 0.25 },
  { t: 0.2, name: 'night', top: C(0x04040a), hor: C(0x0a0a14), ambient: 0.10, moon: [112, 15, 0.35], sun: [90, -25, 0], fog: C(0x3d3f43), fogD: 0.008, stars: 1, mist: 0, birds: 0.05 },
  { t: 0.6, name: 'night', top: C(0x04040a), hor: C(0x0b0b16), ambient: 0.10, moon: [180, 50, 0.35], sun: [90, -40, 0], fog: C(0x3d3f43), fogD: 0.008, stars: 1, mist: 0, birds: 0.0 },
  { t: 0.8, name: 'moonset', top: C(0x07060e), hor: C(0x151325), ambient: 0.11, moon: [255, 20, 0.28], sun: [88, -10, 0], fog: C(0x4a4a55), fogD: 0.012, stars: 0.7, mist: 1, birds: 0.6 },
  { t: 1.0, name: 'dawn', top: C(0x2a2440), hor: C(0xe98a7a), ambient: 0.22, moon: [270, -4, 0.0], sun: [90, 4, 0.9], fog: C(0x8a7476), fogD: 0.004, stars: 0.0, mist: 0.3, birds: 1 },
];

// For the world's own shaders (grass, thatch): the same wind as wind.at()
// without the small noise term. Needs uWind and uWindGust from sch.uniforms.
export const WIND_GLSL = /* glsl */`
  uniform vec4 uWind;       // dir.x, dir.z, base speed (m/s), seconds since the last gust began
  uniform vec4 uWindGust;   // amplitude (m/s), front speed (m/s), duration (s), unused
  vec2 windAt(vec2 xz) {
    float ph = uWind.w - (dot(xz, uWind.xy) + 60.0) / uWindGust.y;
    float env = (ph > 0.0 && ph < uWindGust.z) ? sin(3.14159265 * ph / uWindGust.z) : 0.0;
    return uWind.xy * (uWind.z + uWindGust.x * env);
  }`;

function sample(t) {
  let i = 0;
  while (i < KEYS.length - 2 && t > KEYS[i + 1].t) i++;
  const a = KEYS[i], b = KEYS[i + 1], u = smooth(0, 1, (t - a.t) / (b.t - a.t));
  const L = (k) => lerp(a[k], b[k], u);
  const A = (k, j) => lerp(a[k][j], b[k][j], u);
  return {
    top: a.top.clone().lerp(b.top, u), hor: a.hor.clone().lerp(b.hor, u), fog: a.fog.clone().lerp(b.fog, u),
    ambient: L('ambient'), fogD: L('fogD'), stars: L('stars'), mist: L('mist'), birds: L('birds'),
    moonAz: A('moon', 0), moonEl: A('moon', 1), moonI: A('moon', 2), sunAz: A('sun', 0), sunEl: A('sun', 1), sunI: A('sun', 2),
    name: u < 0.5 ? a.name : b.name,
  };
}

export function createSchedule(rawCtx, opts = {}) {
  const ctx = makeCtx(rawCtx);
  const rm = ctx.reducedMotion, rnd = rng(opts.seed ?? 151);
  const lights = opts.lights || {}, intensity = Object.assign({ ambient: 1, moon: 1, sun: 1 }, opts.intensity || {});
  const sch = { ctx, t: opts.t ?? ctx.time.t ?? 0, target: opts.t ?? ctx.time.t ?? 0, state: null };
  const dirFrom = (az, el, out) => {   // azimuth clockwise from north, elevation, in degrees
    const a = THREE.MathUtils.degToRad(az), e = THREE.MathUtils.degToRad(el);
    return out.copy(ctx.north).multiplyScalar(Math.cos(a) * Math.cos(e)).addScaledVector(ctx.east, Math.sin(a) * Math.cos(e)).setY(Math.sin(e)).normalize();
  };
  sch.uniforms = opts.uniforms || {};
  const U = sch.uniforms;
  const def = (k, v) => { if (!U[k]) U[k] = { value: v }; return U[k]; };
  def('uSkyTop', new THREE.Color()); def('uSkyHorizon', new THREE.Color()); def('uMoonDir', new THREE.Vector3()); def('uSunDir', new THREE.Vector3());
  def('uNight', 1); def('uDawn', 0); def('uRain', 0); def('uValleyMist', 0); def('uWind', new THREE.Vector4(1, 0, 0.3, 0)); def('uWindGust', new THREE.Vector4(0, 9, 3, 0)); def('uTimeOfDay', 0);

  // ----------------------------------------------------------------- wind
  // steady breeze from the WSW (wind vector 255° -> 75°, plan §7.5) with a gust
  // every 20-40 s that runs through the valley as a 3 s wave.
  const wind = {
    dir: new THREE.Vector2(), base: opts.windBase ?? 0.6, gust: { t0: -99, amp: 0, speed: 9, dur: 3 }, next: 8 + rnd() * 12, now: 0,
    at(x, z, out = { x: 0, z: 0, s: 0 }) {
      const g = wind.gust, along = x * wind.dir.x + z * wind.dir.y;
      const ph = (wind.now - g.t0) - (along + 60) / g.speed;   // the front travels downwind
      const env = ph > 0 && ph < g.dur ? Math.sin(Math.PI * ph / g.dur) : 0;
      const s = wind.base * (0.8 + 0.4 * noise3(x * 0.05, z * 0.05, wind.now * 0.1)) + g.amp * env;
      out.x = wind.dir.x * s; out.z = wind.dir.y * s; out.s = s;
      return out;
    },
  };
  { const d = dirFrom(75, 0, new THREE.Vector3()); wind.dir.set(d.x, d.z).normalize(); }
  sch.wind = wind; ctx.wind = wind;
  const updWind = (dt) => {
    wind.now += dt;
    if ((wind.next -= dt) <= 0) {
      wind.next = 20 + rnd() * 20;
      wind.gust.t0 = wind.now; wind.gust.amp = (1.6 + rnd() * 1.6) * (rm ? 0.5 : 1);
      ctx.events.emit('wind:gust', { amp: wind.gust.amp });
    }
    U.uWind.value.set(wind.dir.x, wind.dir.y, wind.base, wind.now - wind.gust.t0);
    U.uWindGust.value.set(wind.gust.amp, wind.gust.speed, wind.gust.dur, 0);
  };

  // -------------------------------------------------------------- weather
  // glyph rain: 60-90 s, then a brighter moon for a while
  const firstVisit = (() => { try { const k = 'runemere-visited'; const v = !localStorage.getItem(k); localStorage.setItem(k, '1'); return v; } catch { return true; } })();
  const weather = {
    state: 'clear', rain: 0, target: 0, timer: 0, moonBoost: 0, auto: opts.autoRain ?? false,
    sessionRain: !firstVisit && !rm && rnd() < 0.25, startIn: 40 + rnd() * 80,
    set(s, { duration } = {}) {
      if (s === 'rain' && rm) return;   // never with reduced motion
      if (s === weather.state) return;
      weather.state = s; weather.target = s === 'rain' ? 1 : 0;
      weather.timer = s === 'rain' ? (duration ?? 60 + rnd() * 30) : 0;
      if (s === 'clear' && weather.rain > 0.3) weather.moonBoost = 1;   // rain ends with a brighter moon
      ctx.events.emit('weather', { state: s });
    },
  };
  sch.weather = weather;
  const updWeather = (dt) => {
    if (weather.auto && weather.sessionRain && weather.startIn > 0 && (weather.startIn -= dt) <= 0) weather.set('rain');
    if (weather.state === 'rain' && weather.timer > 0 && (weather.timer -= dt) <= 0) weather.set('clear');
    weather.rain += clamp(weather.target - weather.rain, -dt / 6, dt / 4);
    weather.moonBoost = Math.max(0, weather.moonBoost - dt / 25);
  };

  // ------------------------------------------------------------------ sky
  // glyph stars ('.' '·' '*'), the moon as a glyph disc of '@ # 8 s c :'
  // lit on one side, the dawn sun '◉' with rays, and a slow comet '*~~~'.
  const R = opts.skyRadius ?? Math.min(ctx.camera.far * 0.85, 420);
  const SK = opts.sky === false ? null : new GlyphSprites({ max: 1400, name: 'sky', minPx: 2 });
  if (SK) ctx.layer.add(SK.mesh);
  const stars = [];
  for (let i = 0; i < 520; i++) {
    const az = rnd() * 360, el = 4 + Math.pow(rnd(), 0.7) * 84, d = dirFrom(az, el, new THREE.Vector3());
    stars.push({ d, g: rnd() < 0.08 ? G['*'] : rnd() < 0.5 ? G['·'] : G['.'], k: 0.45 + rnd() * rnd() * 1.9, ph: rnd() * 6 });
  }
  const MOON_RAMP = gi(':cs8#@');
  const disc = [];
  { const N = 6; for (let j = -N; j <= N; j++) for (let i = -N; i <= N; i++) { const r = Math.hypot(i, j * 1.0) / N; if (r <= 1) disc.push({ i: i / N, j: j / N, r }); } }
  const comet = { next: 20, t: -1 };
  const v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), right = new THREE.Vector3(), upv = new THREE.Vector3();
  const drawSky = (st, dt) => {
    if (!SK) return;
    SK.begin();
    const c = ctx.camera.position;
    const vis = st.stars * (1 - weather.rain * 0.85);
    if (vis > 0.01) for (const s of stars) {
      const tw = 0.75 + 0.25 * Math.sin(sch.now * (1.5 + s.k) + s.ph);
      v.copy(s.d).multiplyScalar(R).add(c);
      SK.push(v.x, v.y, v.z, R * 0.0042 * (s.g === G['*'] ? 1.6 : 1), PAL.bone, s.k * tw * vis, 1, s.g);
    }
    // moon disc, facing the camera, shaded from the lit side
    const moonA = smooth(-4, 6, st.moonEl) * (1 - weather.rain * 0.7) * (1 + 0.5 * weather.moonBoost);
    if (moonA > 0.01) {
      const md = U.uMoonDir.value, mc = v.copy(md).multiplyScalar(R * 0.92).add(c);
      right.crossVectors(md, up).normalize(); upv.crossVectors(right, md).normalize();
      const rad = R * Math.tan(THREE.MathUtils.degToRad(2.5)) * 0.92;   // ~5 degrees across (plan: deliberately oversized)
      const cell = rad / 6 * 1.2;
      for (const q of disc) {
        const lit = clamp(0.55 + 0.6 * (q.i * 0.7 + q.j * 0.5) - q.r * q.r * 0.35 + noise3(q.i * 3, q.j * 3, 1) * 0.25, 0, 1);
        const g = MOON_RAMP[Math.min(MOON_RAMP.length - 1, Math.floor(lit * MOON_RAMP.length))];
        SK.push(mc.x + right.x * q.i * rad + upv.x * q.j * rad, mc.y + right.y * q.i * rad + upv.y * q.j * rad, mc.z + right.z * q.i * rad + upv.z * q.j * rad, cell, PAL.moon, (0.5 + 1.4 * lit) * moonA, 1, g);
      }
    }
    // dawn sun '◉' with a ring of rays behind the keep (t -> 1)
    const sunA = smooth(-2, 3, st.sunEl);
    if (sunA > 0.01) {
      const sd = U.uSunDir.value, sc = v.copy(sd).multiplyScalar(R * 0.9).add(c);
      right.crossVectors(sd, up).normalize(); upv.crossVectors(right, sd).normalize();
      SK.push(sc.x, sc.y, sc.z, R * 0.06, PAL.dawnHi, 4 * sunA, 1, G['◉']);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * 6.283 + sch.now * 0.05, rr = R * 0.055;
        SK.push(sc.x + (right.x * Math.cos(a) + upv.x * Math.sin(a)) * rr, sc.y + (right.y * Math.cos(a) + upv.y * Math.sin(a)) * rr, sc.z + (right.z * Math.cos(a) + upv.z * Math.sin(a)) * rr, R * 0.014, PAL.dawn, 2.2 * sunA, 1, G['-'], -a);
      }
    }
    // comet every 30 s across the southern sky (§3.1), night only
    if (opts.comet !== false && !rm) {
      comet.next -= dt;
      if (comet.next <= 0 && comet.t < 0 && st.stars > 0.5) { comet.t = 0; comet.az = 140 + rnd() * 80; comet.next = 30; }
      if (comet.t >= 0) {
        comet.t += dt / 6;
        const az = comet.az + comet.t * 50, el = 30 - comet.t * 18;
        const tail = gi('*~~~');
        tail.forEach((g, k) => { dirFrom(az - k * 1.1, el + k * 0.4, v).multiplyScalar(R * 0.95).add(c); SK.push(v.x, v.y, v.z, R * 0.012, PAL.bone, (k ? 1.2 : 2.6) * Math.sin(Math.PI * comet.t) * (1 - k * 0.2), 1, g); });
        if (comet.t >= 1) comet.t = -1;
      }
    }
    SK.end();
  };

  // ------------------------------------------------------------------ rain
  // falling ',' and "'" in a box round the camera (the plan's 40/m²/s is
  // capped to the particle budget), ripples of 'o' where drops land on water
  const nRain = ctx.count(opts.rainCount ?? 2600);
  const RN = opts.rain === false ? null : new GlyphSprites({ max: nRain, name: 'rain', minPx: 2 });
  if (RN) ctx.layer.add(RN.mesh);
  const BOX = 22, TOP = 14;
  const drops = Array.from({ length: nRain }, () => ({ x: (rnd() - 0.5) * BOX * 2, z: (rnd() - 0.5) * BOX * 2, y: rnd() * TOP, sp: 9 + rnd() * 4, g: rnd() < 0.5 ? G[','] : G["'"], gate: rnd() }));
  let splashAcc = 0;
  const drawRain = (dt) => {
    if (!RN) return;
    RN.begin();
    const c = ctx.camera.position, r = weather.rain;
    if (r > 0.01) {
      ctx.wind.at(c.x, c.z, _w);
      for (const d of drops) {
        // d.y is height above the ground (or water) under the drop
        d.y -= d.sp * dt; d.x += _w.x * 0.6 * dt; d.z += _w.z * 0.6 * dt;
        let x = c.x + d.x, z = c.z + d.z;
        if (d.y < 0) {
          const w = ctx.waterAt(x, z);
          if (d.gate < r && w && (splashAcc += 1) % 3 === 0) ctx.magic?.ripple(x, z, { kind: 'rain', life: 0.7, strength: 0.6 });
          d.y += TOP; d.x = (rnd() - 0.5) * BOX * 2; d.z = (rnd() - 0.5) * BOX * 2; x = c.x + d.x; z = c.z + d.z;
        }
        if (d.gate > r) continue;
        const w = ctx.waterAt(x, z), y = (w ? w.y : ctx.heightAt(x, z)) + d.y;
        const near = Math.hypot(d.x, d.z, y - c.y);
        if (near < 2.5) continue;   // no giant glyphs on the lens
        RN.push(x, y, z, 0.26, PAL.stone, 1.15 + 0.4 * ctx.env.light, smooth(2.5, 6, near) * smooth(0, 1.5, d.y), d.g, Math.atan2(_w.x, d.sp) * 0.6);
      }
    }
    RN.end();
  };
  const _w = { x: 0, z: 0, s: 0 };

  // ----------------------------------------------------------- valley mist
  // a ground-hugging band of dim '~ - =' glyphs at about 1.5 m round the
  // camera (t ~ 0.8), plus uValleyMist for fog shaders
  const nMist = ctx.count(opts.mistCount ?? 500);
  const MS = opts.valleyMist === false ? null : new GlyphSprites({ max: nMist, name: 'valleyMist' });
  if (MS) ctx.layer.add(MS.mesh);
  const mistP = Array.from({ length: nMist }, () => ({ x: (rnd() - 0.5) * 70, z: (rnd() - 0.5) * 70, h: 0.6 + rnd() * 1.8, g: gi('~-=~')[Math.floor(rnd() * 4)], ph: rnd() * 6 }));
  const drawMist = (dt, amount) => {
    if (!MS) return;
    MS.begin();
    if (amount > 0.01) {
      const c = ctx.camera.position;
      ctx.wind.at(c.x, c.z, _w);
      for (const p of mistP) {
        p.x += _w.x * 0.25 * dt; p.z += _w.z * 0.25 * dt;
        if (p.x > 35) p.x -= 70; if (p.x < -35) p.x += 70; if (p.z > 35) p.z -= 70; if (p.z < -35) p.z += 70;
        const x = c.x + p.x, z = c.z + p.z, d = Math.hypot(p.x, p.z);
        const a = amount * smooth(3, 8, d) * (1 - smooth(25, 35, d)) * (0.6 + 0.4 * Math.sin(sch.now * 0.3 + p.ph));
        MS.push(x, ctx.heightAt(x, z) + p.h, z, 0.5, PAL.fog2, 0.55, a, p.g);
      }
    }
    MS.end();
  };

  // ---------------------------------------------------------------- driver
  sch.setProgress = (t, { instant = false } = {}) => { sch.target = clamp(t, 0, 1); if (instant) sch.t = sch.target; };
  sch.now = 0;
  const tmpC = new THREE.Color();
  sch.update = (dt) => {
    sch.now += dt;
    if (ctx.time && ctx.time.t !== undefined && opts.followTime) sch.target = ctx.time.t;
    // ease toward the target: 6 s, or a 1 s crossfade with reduced motion
    if (sch.lastTarget !== sch.target) { sch.from = sch.t; sch.ease = 0; sch.lastTarget = sch.target; }
    if (sch.t !== sch.target) { sch.ease = Math.min(1, sch.ease + dt / (rm ? 1 : 6)); sch.t = sch.ease >= 1 ? sch.target : lerp(sch.from, sch.target, smooth(0, 1, sch.ease)); }
    updWind(dt); updWeather(dt);
    const st = sample(sch.t);
    // rain darkens and thickens the air
    const r = weather.rain;
    st.ambient *= 1 - 0.25 * r; st.fogD *= 1 + 0.8 * r; st.fog.lerp(PAL.fog1, 0.5 * r);
    st.moonI *= (1 - 0.6 * r) * (1 + 0.4 * weather.moonBoost);
    st.rain = r; st.dawn = smooth(0.82, 1, sch.t); st.night = 1 - st.dawn;
    st.light = clamp(st.ambient * 2 + st.moonI * 1.2 + st.sunI * 0.8, 0, 1);
    sch.state = st;
    dirFrom(st.moonAz, st.moonEl, U.uMoonDir.value); dirFrom(st.sunAz, st.sunEl, U.uSunDir.value);
    U.uSkyTop.value.copy(st.top); U.uSkyHorizon.value.copy(st.hor);
    U.uNight.value = st.night; U.uDawn.value = st.dawn; U.uRain.value = r; U.uValleyMist.value = st.mist; U.uTimeOfDay.value = sch.t;
    // lights
    const focus = ctx.player.position;
    if (lights.ambient) {
      lights.ambient.intensity = st.ambient * intensity.ambient;
      if (lights.ambient.isHemisphereLight) { lights.ambient.color.copy(st.top).lerp(PAL.moon, 0.6); lights.ambient.groundColor.copy(PAL.ink0); }
      else lights.ambient.color.copy(tmpC.copy(PAL.moon).lerp(st.hor, 0.4));
    }
    if (lights.moon) {
      lights.moon.color.copy(PAL.moon); lights.moon.intensity = st.moonI * smooth(-2, 5, st.moonEl) * intensity.moon;
      lights.moon.position.copy(focus).addScaledVector(U.uMoonDir.value, 80);
      if (lights.moon.target) { lights.moon.target.position.copy(focus); lights.moon.target.updateMatrixWorld(); }
    }
    if (lights.sun) {
      lights.sun.color.copy(PAL.dawnHi); lights.sun.intensity = st.sunI * smooth(-2, 4, st.sunEl) * intensity.sun;
      lights.sun.position.copy(focus).addScaledVector(U.uSunDir.value, 80);
      if (lights.sun.target) { lights.sun.target.position.copy(focus); lights.sun.target.updateMatrixWorld(); }
    }
    const fog = opts.fog;
    if (fog) {
      fog.color.copy(st.fog).multiplyScalar(0.25);   // fog colour is light scattered in the dark: keep it low-key
      if (fog.isFogExp2) fog.density = st.fogD * (1 + 1.5 * st.mist * 0.3);
      else { fog.near = 2; fog.far = 3 / Math.max(st.fogD, 1e-4); }
    }
    if (opts.background) opts.background.copy(st.top);
    // shared env for the other modules
    Object.assign(ctx.env, { night: st.night, dawn: st.dawn, light: st.light, rain: r, mist: st.mist, moonBoost: weather.moonBoost, birds: st.birds });
    drawSky(st, dt); drawRain(dt); drawMist(dt, st.mist);
  };
  sch.dispose = () => { SK?.dispose(); RN?.dispose(); MS?.dispose(); };
  sch.update(0);
  return sch;
}
