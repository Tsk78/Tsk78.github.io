import * as THREE from 'three';
import { reducedMotionQuery } from './glyphs.js';

// The context every life module takes. Only scene and camera are required;
// everything else has a harmless default, so a module can be dropped into any
// scene (the world in runemere/js/main.js, or the life-test.html harness).
//
//   scene      THREE.Scene the lights and helpers go in
//   camera     the render camera
//   layer      where glyph sprites go: AsciiPass.fxScene when the glyph
//              pipeline is used (then call setDepthSource(rawUniforms)), else
//              the scene. Default: scene
//   heightAt   (x, z) => ground height in metres
//   waterAt    (x, z) => null on land, or { y, vx, vz } (surface height and
//              flow velocity in m/s) over water
//   player     { position: Vector3 }: the visitor (camera rig or marker)
//   time       { t, dayPhase }: progress 0..1 (read by the schedule if set)
//   tier       'high' | 'medium' | 'low' (§8.4 particle budgets)
//   reducedMotion  boolean; default from prefers-reduced-motion
//   north      Vector3 world direction of map north (default -Z); east is
//              north x up
//   env        shared live state written by the schedule and read by the
//              others ({ night, dawn, light, rain, mist, moonBoost, birds })
//   wind       the wind field (schedule.wind); calm if absent
//   events     a tiny emitter shared by all modules (see Emitter)

export class Emitter {
  constructor() { this.h = new Map(); }
  on(ev, fn) { if (!this.h.has(ev)) this.h.set(ev, new Set()); this.h.get(ev).add(fn); return () => this.off(ev, fn); }
  off(ev, fn) { this.h.get(ev)?.delete(fn); }
  emit(ev, data) { this.h.get(ev)?.forEach((fn) => { try { fn(data); } catch (e) { console.warn(`[life] ${ev} handler`, e); } }); }
}

const TIER_SCALE = { high: 1, medium: 0.38, low: 0.1 };

export function makeCtx(c = {}) {
  if (c.__life) return c;
  const ctx = Object.assign({}, c);
  ctx.__life = true;
  ctx.layer = c.layer || c.scene;
  ctx.heightAt = c.heightAt || (() => 0);
  ctx.waterAt = c.waterAt || (() => null);
  ctx.player = c.player || { position: c.camera ? c.camera.position : new THREE.Vector3() };
  ctx.time = c.time || { t: 0, dayPhase: 0 };
  ctx.tier = c.tier || 'high';
  ctx.reducedMotion = c.reducedMotion ?? reducedMotionQuery();
  // particle count multiplier: tier budget, then 20% with reduced motion (§6.5)
  ctx.scale = (TIER_SCALE[ctx.tier] ?? 1) * (ctx.reducedMotion ? 0.2 : 1);
  ctx.north = (c.north || new THREE.Vector3(0, 0, -1)).clone().normalize();
  ctx.east = new THREE.Vector3().crossVectors(ctx.north, new THREE.Vector3(0, 1, 0)).normalize();
  ctx.env = c.env || { night: 1, dawn: 0, light: 0.3, rain: 0, mist: 0, moonBoost: 0, birds: 0.3, dim: 0 };
  ctx.events = c.events || new Emitter();
  ctx.wind = c.wind || { at: (x, z, out = { x: 0, z: 0, s: 0 }) => { out.x = 0.2; out.z = 0; out.s = 0.2; return out; }, dir: new THREE.Vector2(1, 0) };
  ctx.count = (n) => Math.max(1, Math.round(n * ctx.scale));
  return ctx;
}
