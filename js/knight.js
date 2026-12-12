import * as THREE from 'three';
import { heightAt, riverX, RIVER_HW, NODES } from './world.js';

const WEAPONS = ['1H_Sword_Offhand', 'Badge_Shield', 'Rectangle_Shield', 'Round_Shield', 'Spike_Shield', '1H_Sword', '2H_Sword'];
const WALK = 2.1, RUN = 5.0;           // metres / second

function angleLerp(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

// ground height under the knight, with the bridge deck over the river
export function walkHeight(x, z) {
  const B = NODES[8];
  if (Math.abs(z - B.z) < 1.6 && Math.abs(x - riverX(z)) < RIVER_HW + 1.6) {
    const k = 1 - Math.min(1, Math.abs(x - riverX(z)) / (RIVER_HW + 1.6));
    return Math.max(heightAt(x, z), 0.1 + 0.72 * Math.sin(k * Math.PI / 2));
  }
  return heightAt(x, z);
}

export class Knight3D {
  async load(loader) {
    const gltf = await loader.loadAsync('assets/kaykit/Knight.glb');
    const root = gltf.scene;
    this.root = root;
    this.group = new THREE.Group();
    this.group.add(root);
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
      // a faint self-glow keeps the knight readable at night, like the reel's hero
      const m = o.material;
      if (m && m.map) { m.emissive = new THREE.Color(0xb8c8ff); m.emissiveMap = m.map; m.emissiveIntensity = 0.32; }
    });
    WEAPONS.forEach((n) => { const o = root.getObjectByName(n); if (o) o.visible = false; });
    this.handSword = root.getObjectByName('2H_Sword');

    // normalise to 1.8 m in the idle pose
    this.mixer = new THREE.AnimationMixer(root);
    this.clips = Object.fromEntries(gltf.animations.map((c) => [c.name, c]));
    this.actions = {};
    const idle = this.action('Idle'); idle.play(); this.mixer.update(0.01);
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root, true);
    const h = box.max.y - box.min.y;
    this.scale = 1.8 / h;
    root.scale.setScalar(this.scale);
    root.position.y = -box.min.y * this.scale;
    this.current = idle;

    // the sword on his back (a copy of the hand sword parented to the chest)
    // sword-tip helper in hand-sword space (longest bbox axis)
    this.handSword.geometry.computeBoundingBox();
    const bb = this.handSword.geometry.boundingBox;
    const size = new THREE.Vector3(); bb.getSize(size);
    const ax = size.x > size.y && size.x > size.z ? 'x' : size.y > size.z ? 'y' : 'z';
    this.tipLocal = new THREE.Vector3(); this.tipLocal[ax] = Math.abs(bb.max[ax]) > Math.abs(bb.min[ax]) ? bb.max[ax] : bb.min[ax];
    this.bladeAxis = ax;

    // sword on his back: hilt over the right shoulder, blade angled down
    // across the back. Built in knight space, then expressed in chest space.
    root.updateMatrixWorld(true);
    const chest = root.getObjectByName('chest');
    this.backSword = this.handSword.clone();
    const tipDir = this.tipLocal.clone().normalize();
    const want = new THREE.Vector3(0.42, -1, -0.08).normalize();      // knight faces +z, back is -z
    const qWorld = new THREE.Quaternion().setFromUnitVectors(tipDir, want);
    const chestQ = new THREE.Quaternion(); chest.getWorldQuaternion(chestQ);
    this.backSword.quaternion.copy(chestQ.invert().multiply(qWorld));
    const chestP = new THREE.Vector3(); chest.getWorldPosition(chestP);
    const hiltWorld = chestP.clone().add(new THREE.Vector3(-0.2, 0.3, -0.26));
    chest.add(this.backSword);
    // position so the hilt (sword origin) sits behind the shoulder
    this.backSword.position.copy(chest.worldToLocal(hiltWorld));
    const ws = new THREE.Vector3(); this.handSword.getWorldScale(ws);
    const cs = new THREE.Vector3(); chest.getWorldScale(cs);
    this.backSword.scale.setScalar(ws.x / cs.x);
    this.backSword.visible = true;

    this.pos = new THREE.Vector2(NODES[0].x, NODES[0].z);
    this.yaw = 0; this.path = []; this.speed = 0; this.mode = 'idle';
    this.locked = false; // true during scripted sequences
    return this;
  }

  action(name) {
    if (!this.actions[name]) this.actions[name] = this.mixer.clipAction(this.clips[name]);
    return this.actions[name];
  }

  fadeTo(name, dur = 0.25, { once = false, timeScale = 1 } = {}) {
    const next = this.action(name);
    if (next === this.current && !once) { next.timeScale = timeScale; return next; }
    next.reset();
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    next.clampWhenFinished = once;
    next.timeScale = timeScale;
    next.enabled = true;
    next.play();
    if (this.current) this.current.crossFadeTo(next, dur, false);
    this.current = next;
    return next;
  }

  // world-space sword tip (for slash trails)
  swordTip(out = new THREE.Vector3()) {
    return this.handSword.localToWorld(out.copy(this.tipLocal));
  }

  setPath(points) { this.path = points.map((p) => p.clone()); }

  get moving() { return this.path.length > 0; }

  remaining() {
    let d = 0, p = this.pos;
    for (const q of this.path) { d += p.distanceTo(q); p = q; }
    return d;
  }

  update(dt) {
    this.mixer.update(dt);
    if (!this.locked) {
      if (this.path.length) {
        const rem = this.remaining();
        const want = rem > 9 ? RUN : WALK;
        const target = rem < 1.2 ? Math.max(0.9, rem * 1.8) : want;
        this.speed += (target - this.speed) * Math.min(1, dt * 5);
        let step = this.speed * dt;
        while (step > 0 && this.path.length) {
          const q = this.path[0], d = this.pos.distanceTo(q);
          if (d <= step) { this.pos.copy(q); this.path.shift(); step -= d; }
          else {
            const dir = q.clone().sub(this.pos).normalize();
            this.pos.addScaledVector(dir, step); step = 0;
            this.yaw = angleLerp(this.yaw, Math.atan2(dir.x, dir.y), Math.min(1, dt * 10));
          }
        }
        const anim = this.speed > 3.4 ? 'Running_A' : 'Walking_A';
        this.fadeTo(anim, 0.25, { timeScale: anim === 'Running_A' ? this.speed / RUN : this.speed / WALK * 1.05 });
        if (!this.path.length) this.speed = 0;
      } else if (this.current !== this.action('Idle')) {
        this.speed = 0;
        this.fadeTo('Idle', 0.3);
      }
    }
    this.group.position.set(this.pos.x, walkHeight(this.pos.x, this.pos.y), this.pos.y);
    this.group.rotation.y = this.yaw;
  }
}
