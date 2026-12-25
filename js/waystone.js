import * as THREE from 'three';
import { heightAt } from './world.js';
import { lin } from './palette.js';
import { liteUrl, upgrade } from './lite.js';

// The Waystone Arch: two weathered monoliths and a lintel carved with
// "SURAJ KUMAR / CS & DESIGN · SUTD" in Elder Futhark, whose runes glow at
// night. Baked from a Blender sculpt (tools/waystone/) to one ~1.8k-triangle
// mesh with one MeshStandardMaterial, so the world's glyph shading treats it
// like any other stone prop.
//
// It stands on open ground east of the first stretch of road, between the
// sword in the stone and the crossroads, turned so the inscription faces the
// start camera. The source model is 8.6 m tall; at s = 0.5 it is about
// 4.3 m, below the castle gatehouse (~5.5 m), with an opening 1.8 m wide and
// 3.5 m high the knight fits through. Full size it dwarfed the gate.
export const WAYSTONE = { x: 5.9, z: 7.0, rot: -0.5, s: 0.5 };

const PX = 2.6;                     // pier centres at x = +-2.6 m in the model
const PLINTH = { hx: 1.25, hz: 1.05 };   // half-size of the lower plinth stones

// Adds the arch to the scene. Its colliders go into world.obstacles at once
// (before the scatter and navigation need them); the mesh streams in, and
// world.more() waits for it so the glyph masks and camera colliders, which
// are refreshed after more(), include it.
export function addWaystone(scene, loader, world) {
  const { x, z, rot, s } = WAYSTONE;
  const c = Math.cos(rot), sn = Math.sin(rot);
  const toWorld = (lx, lz) => ({ x: x + (lx * c + lz * sn) * s, z: z + (-lx * sn + lz * c) * s });
  const toLocal = (wx, wz) => { const dx = (wx - x) / s, dz = (wz - z) / s; return { lx: dx * c - dz * sn, lz: dx * sn + dz * c }; };

  // one circle per pier: covers the plinth, leaves the opening walkable
  for (const sx of [-1, 1]) { const p = toWorld(sx * PX, 0); world.obstacles.push({ x: p.x, z: p.z, r: 0.92 * s / 0.6 }); }

  // grass was sown before the arch existed: drop the blades under the plinths
  const grass = world.env && world.env.grass;
  const off = grass && grass.geometry.getAttribute('iOff');
  if (off) {
    for (let i = 0; i < grass.geometry.instanceCount; i++) {
      const { lx, lz } = toLocal(off.getX(i), off.getZ(i));
      if (Math.abs(Math.abs(lx) - PX) < PLINTH.hx + 0.1 && Math.abs(lz) < PLINTH.hz + 0.1) off.setW(i, 0);
    }
    off.needsUpdate = true;
  }

  // a stand-in first (256 px textures, js/lite.js); world.upgrades brings the
  // full textures in once the valley is up
  const SRC = 'assets/waystone/waystone.glb';
  const ready = loader.loadAsync(liteUrl(SRC)).then((g) => {
    const arch = g.scene;
    arch.name = 'waystone';
    arch.scale.setScalar(s);
    arch.rotation.y = rot;
    // stand on the lowest ground under the plinths; they reach down into it
    let y = Infinity;
    for (const sx of [-1, 1]) for (const [ax, az] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) {
      const p = toWorld(sx * PX + ax * PLINTH.hx, az * PLINTH.hz);
      y = Math.min(y, heightAt(p.x, p.z));
    }
    const box = new THREE.Box3().setFromObject(arch);
    arch.position.set(x, y - box.min.y - 0.06, z);
    const lamp = world.env && world.env.lamp;
    arch.traverse((m) => {
      if (!m.isMesh) return;
      m.castShadow = m.receiveShadow = true;
      const mat = m.material;
      if (mat.emissiveMap) {
        // the runes: a faint ember by day, a warm amber glow at night (they
        // used to go white-hot and bloom into a bar; now they read as letters)
        mat.emissive.copy(lin('amber'));
        m.onBeforeRender = () => { mat.emissiveIntensity = 0.35 + 1.6 * (lamp ? lamp.value : 1); };
      }
    });
    scene.add(arch);
    (world.upgrades = world.upgrades || []).push(() => upgrade(loader, arch, SRC));
    return arch;
  }).catch((e) => { console.warn('waystone', e); return null; });

  const more = world.more;
  world.more = () => Promise.all([more ? more() : null, ready]);
  return ready;
}
