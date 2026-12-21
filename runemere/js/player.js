// The reader: the current site's knight rig (../assets/knight/knight.glb,
// its walk / run / idle clips) walking the valley. Click or tap the ground to
// walk there, WASD / arrows to steer (camera-relative), Shift to run
// (plan §6.1). Collisions: deep water, cliffs, landmark colliders, the map edge.
import * as THREE from 'three';

const CLIP = { idle: 'parado', walk: 'andar', run: 'correr', wave: 'acenar', point: 'apontar' };
const WALK = 2.0, RUN = 5.0, FAST = 7.5;   // m/s (plan free roam: walk 5, run 9; the rig's stride reads best a little slower)
const HEIGHT = 1.86, RIG_HEIGHT = 1.82;
const angleLerp = (a, b, t) => { let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI; if (d < -Math.PI) d += Math.PI * 2; return a + d * t; };

export class Player {
  constructor({ terrain, landmarks }) {
    this.terrain = terrain; this.landmarks = landmarks;
    this.object = new THREE.Group(); this.object.name = 'reader';
    this.position = this.object.position;
    this.yaw = 0; this.speed = 0;
    this.path = [];                         // Vector2 (X, Z) waypoints
    this.input = { x: 0, z: 0, run: false };
    this.locked = false;
    this.ready = false;
    // a simple stand-in until the rig loads (and if it fails)
    const stand = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 1.2, 4, 8), new THREE.MeshStandardMaterial({ color: 0xc8c2b4, roughness: 0.8 }));
    stand.position.y = 0.88; stand.castShadow = true; stand.userData.fine = true;
    this.stand = stand; this.object.add(stand);
  }

  async load(loader, url) {
    const gltf = await loader.loadAsync(url);
    const root = gltf.scene;
    root.scale.setScalar(HEIGHT / RIG_HEIGHT);
    root.traverse((m) => {
      if (!m.isMesh) return;
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      if (/^glow/.test(m.material.name)) m.userData.raw = true; else m.userData.fine = true;
    });
    const hand = root.getObjectByName('Sword_Hand'); if (hand) hand.visible = false;
    // no environment map here: give the plate a diffuse silver base (as the site does)
    const lift = { steel: [0x8a9098, 0x15181d], edge: [0xc8ccd2, 0x262a30], engrave: [0xc8ccd2, 0x262a30], chain: [0x4a4d52, 0x0b0c0e], mail: [0x24272f, 0x07080b] };
    const seen = new Set();
    root.traverse((m) => {
      if (!m.isMesh || seen.has(m.material)) return; seen.add(m.material);
      const l = lift[m.material.name];
      if (l) { m.material.color.setHex(l[0]); m.material.emissive.setHex(l[1]); m.material.metalness = 0.3; }
      // the cape and cloth: heraldic red (plan palette, accent 3)
      if (/cape|cloth|tabard/i.test(m.material.name)) { m.material.color.setHex(0xc8262c); m.material.emissive.setHex(0x2a0508); }
    });
    this.object.remove(this.stand);
    this.object.add(root);
    this.root = root;
    this.mixer = new THREE.AnimationMixer(root);
    this.clips = Object.fromEntries(gltf.animations.map((c) => [c.name, c]));
    this.actions = {};
    this.current = this.action(CLIP.idle); this.current.play();
    this.ready = true;
    return this;
  }
  action(name) {
    if (!this.clips || !this.clips[name]) return null;
    if (!this.actions[name]) this.actions[name] = this.mixer.clipAction(this.clips[name]);
    return this.actions[name];
  }
  fadeTo(name, dur = 0.25, timeScale = 1) {
    const next = this.action(CLIP[name] || name);
    if (!next) return;
    next.timeScale = timeScale;
    if (next === this.current) return;
    next.reset(); next.setLoop(THREE.LoopRepeat, Infinity); next.enabled = true; next.play();
    if (this.current) this.current.crossFadeTo(next, dur, false);
    this.current = next;
  }

  setVisible(v) { this.object.visible = v; }
  teleport(X, Z, yaw) {
    this.position.set(X, this.terrain.walkHeightAt(X, Z), Z);
    if (yaw !== undefined) this.yaw = yaw;
    this.path = []; this.speed = 0;
  }
  moveTo(X, Z, fast = false) {
    this.path = [new THREE.Vector2(X, Z)]; this.fast = fast;
  }
  stop() { this.path = []; }
  get moving() { return this.speed > 0.05; }

  // one step from (x, z) to (nx, nz), sliding along whatever blocks it
  tryMove(nx, nz) {
    const T = this.terrain, p = this.position;
    if (T.canStand(nx, nz, p.y)) { p.x = nx; p.z = nz; return true; }
    if (T.canStand(nx, p.z, p.y)) { p.x = nx; return true; }
    if (T.canStand(p.x, nz, p.y)) { p.z = nz; return true; }
    return false;
  }

  update(dt) {
    if (this.mixer) this.mixer.update(dt);
    const il = Math.hypot(this.input.x, this.input.z);
    let moving = false;
    if (!this.locked && il > 0.01) {
      this.path = [];
      const dx = this.input.x / il, dz = this.input.z / il;
      this.speed += ((this.input.run ? RUN : WALK) - this.speed) * Math.min(1, dt * 5);
      const step = this.speed * dt;
      moving = this.tryMove(this.position.x + dx * step, this.position.z + dz * step);
      this.yaw = angleLerp(this.yaw, Math.atan2(dx, dz), Math.min(1, dt * 10));
    } else if (!this.locked && this.path.length) {
      const q = this.path[0];
      const ddx = q.x - this.position.x, ddz = q.y - this.position.z, d = Math.hypot(ddx, ddz);
      const want = d > 30 ? (this.fast ? FAST : RUN) : d > 6 ? RUN * 0.8 : WALK;
      const target = d < 1.2 ? Math.max(0.8, d * 1.5) : want;
      this.speed += (target - this.speed) * Math.min(1, dt * 4);
      const step = Math.min(d, this.speed * dt);
      if (d < 0.15) { this.path.shift(); }
      else {
        moving = this.tryMove(this.position.x + (ddx / d) * step, this.position.z + (ddz / d) * step);
        this.yaw = angleLerp(this.yaw, Math.atan2(ddx, ddz), Math.min(1, dt * 9));
        if (!moving) { this.stuck = (this.stuck || 0) + dt; if (this.stuck > 0.4) { this.path = []; this.stuck = 0; } } else this.stuck = 0;
      }
    }
    if (!moving) this.speed = Math.max(0, this.speed - dt * 12);
    if (moving && this.speed > 0.1) {
      const running = this.speed > 3.2;
      this.fadeTo(running ? 'run' : 'walk', 0.25, running ? this.speed / 3.3 : this.speed / 1.76);
    } else this.fadeTo('idle', 0.35);
    // feet on the ground (or a deck), eased so steps up and down don't snap
    const gy = this.terrain.walkHeightAt(this.position.x, this.position.z, this.position.y);
    this.position.y += (gy - this.position.y) * Math.min(1, dt * 14);
    this.object.rotation.y = this.yaw;
  }
}
