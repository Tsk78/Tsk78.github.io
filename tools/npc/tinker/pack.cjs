// Simplifies each part (meshoptimizer), merges them into two meshes (the
// skinned figure and the rigid hat) and writes an uncompressed GLB on the
// site's base rig; gltfpack then Meshopt-compresses it (see README.md).
//   NODE_PATH=<node_modules> node pack.cjs <build dir> <out.glb>
const fs = require('fs');
const { MeshoptSimplifier } = require('meshoptimizer');
const [dir, out] = process.argv.slice(2);
const meta = JSON.parse(fs.readFileSync(dir + '/parts.json')), bin = fs.readFileSync(dir + '/parts.bin');
const RATIO = { head: 0.74, hands: 0.3, suit: 0.56, shoes: 0.42 };
const arr = (T, [off, n]) => new T(bin.buffer.slice(bin.byteOffset + off, bin.byteOffset + off + n * T.BYTES_PER_ELEMENT));
(async () => {
  await MeshoptSimplifier.ready;
  const groups = { tinker_body: [], tinker_hat: [] };
  for (const [name, p] of Object.entries(meta.parts)) {
    const P = arr(Float32Array, p.position), N = arr(Float32Array, p.normal), UV = arr(Float32Array, p.uv), J = arr(Uint16Array, p.joints), W = arr(Float32Array, p.weights), C = arr(Float32Array, p.color);
    let I = arr(Uint32Array, p.index);
    if (RATIO[name]) {
      const at = new Float32Array(p.verts * 5);
      for (let i = 0; i < p.verts; i++) { at.set(N.subarray(i * 3, i * 3 + 3), i * 5); at.set(UV.subarray(i * 2, i * 2 + 2), i * 5 + 3); }
      const target = Math.floor(I.length * RATIO[name] / 3) * 3;
      const [res, err] = MeshoptSimplifier.simplifyWithAttributes(I, P, 3, at, 5, [0.6, 0.6, 0.6, 1.5, 1.5], null, target, 0.02, ['LockBorder']);
      console.log(name, I.length / 3, '->', res.length / 3, 'err', err.toFixed(5));
      I = res;
    }
    // compact
    const map = new Int32Array(p.verts).fill(-1); let n = 0;
    for (const i of I) if (map[i] < 0) map[i] = n++;
    const g = { P: new Float32Array(n * 3), N: new Float32Array(n * 3), UV: new Float32Array(n * 2), J: new Uint8Array(n * 4), W: new Float32Array(n * 4), C: new Uint8Array(n * 4), I: Uint32Array.from(I, (i) => map[i]), n };
    for (let i = 0; i < p.verts; i++) {
      const k = map[i]; if (k < 0) continue;
      for (let c = 0; c < 3; c++) { g.P[k * 3 + c] = P[i * 3 + c]; g.N[k * 3 + c] = N[i * 3 + c]; g.C[k * 4 + c] = Math.round(C[i * 3 + c] * 255); }
      g.C[k * 4 + 3] = 255;
      g.UV[k * 2] = UV[i * 2]; g.UV[k * 2 + 1] = UV[i * 2 + 1];
      for (let c = 0; c < 4; c++) { g.J[k * 4 + c] = J[i * 4 + c]; g.W[k * 4 + c] = W[i * 4 + c]; }
    }
    groups[name === 'hat' ? 'tinker_hat' : 'tinker_body'].push(g);
  }
  const cat = (T, list, key) => { const o = new T(list.reduce((a, g) => a + g[key].length, 0)); let off = 0; for (const g of list) { o.set(g[key], off); off += g[key].length; } return o; };
  const gl = { asset: { version: '2.0', generator: 'tools/npc/tinker' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], accessors: [], bufferViews: [], materials: [{ name: 'tinker', pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.8 }, doubleSided: true }], buffers: [] };
  const chunks = [];
  const acc = (a, type, ctype, extra = {}) => {
    const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength);
    gl.bufferViews.push({ buffer: 0, byteLength: b.length }); chunks.push(b);
    const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
    gl.accessors.push({ bufferView: gl.bufferViews.length - 1, componentType: ctype, count: a.length / comps, type, ...extra });
    return gl.accessors.length - 1;
  };
  // the rig's own nodes (names, rest pose), without its mesh
  const keep = {};
  const copy = (i) => {
    const n = meta.nodes[i]; if (n.mesh !== undefined) return null;
    const o = {}; for (const k of ['name', 'translation', 'rotation', 'scale']) if (n[k]) o[k] = n[k];
    gl.nodes.push(o); const me = gl.nodes.length - 1; keep[i] = me;
    const ch = (n.children || []).map(copy).filter((c) => c !== null); if (ch.length) o.children = ch;
    return me;
  };
  gl.scenes[0].nodes.push(copy(meta.root));
  gl.skins = [{ joints: meta.joints.map((i) => keep[i]), inverseBindMatrices: acc(Float32Array.from(meta.ibm), 'MAT4', 5126) }];
  let total = 0;
  for (const [name, list] of Object.entries(groups)) {
    let off = 0; const I = new Uint32Array(list.reduce((a, g) => a + g.I.length, 0)); let io = 0;
    for (const g of list) { for (const i of g.I) I[io++] = i + off; off += g.n; }
    const P = cat(Float32Array, list, 'P'); const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (let i = 0; i < P.length; i++) { mn[i % 3] = Math.min(mn[i % 3], P[i]); mx[i % 3] = Math.max(mx[i % 3], P[i]); }
    const skinned = name === 'tinker_body';
    const attributes = { POSITION: acc(P, 'VEC3', 5126, { min: mn, max: mx }), NORMAL: acc(cat(Float32Array, list, 'N'), 'VEC3', 5126), TEXCOORD_0: acc(cat(Float32Array, list, 'UV'), 'VEC2', 5126), COLOR_0: acc(cat(Uint8Array, list, 'C'), 'VEC4', 5121, { normalized: true }) };
    if (skinned) { attributes.JOINTS_0 = acc(cat(Uint8Array, list, 'J'), 'VEC4', 5121); attributes.WEIGHTS_0 = acc(cat(Float32Array, list, 'W'), 'VEC4', 5126); }
    gl.meshes.push({ name, primitives: [{ attributes, indices: acc(I, 'SCALAR', 5125), material: 0 }] });
    gl.nodes.push({ name, mesh: gl.meshes.length - 1, ...(skinned ? { skin: 0 } : {}) }); gl.scenes[0].nodes.push(gl.nodes.length - 1);
    console.log(name, 'verts', off, 'tris', I.length / 3); total += I.length / 3;
  }
  gl.extras = { lift: meta.lift, height: meta.height, hatBrim: meta.hat_brim, headTop: meta.head_top, skin: meta.face };
  gl.scenes[0].extras = gl.extras;
  let o = 0; const parts = [];
  for (let i = 0; i < chunks.length; i++) { const pad = (4 - o % 4) % 4; if (pad) { parts.push(Buffer.alloc(pad)); o += pad; } gl.bufferViews[i].byteOffset = o; parts.push(chunks[i]); o += chunks[i].length; }
  if (o % 4) parts.push(Buffer.alloc(4 - o % 4));
  const blob = Buffer.concat(parts); gl.buffers = [{ byteLength: blob.length }];
  let js = Buffer.from(JSON.stringify(gl)); if (js.length % 4) js = Buffer.concat([js, Buffer.alloc(4 - js.length % 4, 0x20)]);
  const head = Buffer.alloc(12); head.writeUInt32LE(0x46546C67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + js.length + 8 + blob.length, 8);
  const h1 = Buffer.alloc(8); h1.writeUInt32LE(js.length, 0); h1.writeUInt32LE(0x4E4F534A, 4);
  const h2 = Buffer.alloc(8); h2.writeUInt32LE(blob.length, 0); h2.writeUInt32LE(0x004E4942, 4);
  fs.writeFileSync(out, Buffer.concat([head, h1, js, h2, blob]));
  console.log('total tris', total, 'bytes', fs.statSync(out).size);
})();
