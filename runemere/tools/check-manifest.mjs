// Check a landmark model manifest against the contract in runemere/README.md.
//   node runemere/tools/check-manifest.mjs runemere/models/<name>.json [...]
// Reads the .glb header too: node count, triangle count, bounds, file size.
import { readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';

const SLOTS = ['waystone', 'hearthstead', 'guildrow', 'pellyard', 'koibridge', 'chronicle', 'moonring', 'beacon', 'weirbridge', 'bellisle', 'jetty', 'inkhold'];
const vec = (v, n = 3) => Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && Number.isFinite(x));
let bad = 0;
const err = (f, m) => { bad++; console.log(`  x ${f}: ${m}`); };
const warn = (f, m) => console.log(`  ! ${f}: ${m}`);

function glbInfo(path) {
  const buf = readFileSync(path);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a glb');
  const len = buf.readUInt32LE(12);
  const j = JSON.parse(buf.subarray(20, 20 + len).toString('utf8'));
  let tris = 0; const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const m of j.meshes || []) for (const p of m.primitives) {
    const a = j.accessors[p.attributes.POSITION];
    tris += (p.indices !== undefined ? j.accessors[p.indices].count : a.count) / 3;
    if (a.min) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], a.min[k]); max[k] = Math.max(max[k], a.max[k]); }
  }
  return { tris: Math.round(tris), min, max, nodes: (j.nodes || []).length, materials: (j.materials || []).map((m) => m.name), ext: j.extensionsRequired || [] };
}

for (const file of process.argv.slice(2)) {
  console.log(file);
  let m;
  try { m = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { err('json', e.message); continue; }
  const name = basename(file, '.json');
  if (!SLOTS.includes(name)) warn('name', `${name} is not a registry model name (${SLOTS.join(', ')}); add a slot in js/landmarks.js or rename`);
  const glb = join(dirname(file), m.file || name + '.glb');
  if (!existsSync(glb)) err('file', `${glb} missing`);
  else {
    const size = statSync(glb).size;
    if (size > 3.2e6) warn('size', `${(size / 1e6).toFixed(1)} MB (aim for under 3 MB)`);
    try {
      const g = glbInfo(glb);
      console.log(`  glb: ${g.tris} tris, ${g.nodes} nodes, bounds [${g.min.map((v) => v.toFixed(2))}] .. [${g.max.map((v) => v.toFixed(2))}], materials ${g.materials.join(', ')}`);
      if (g.ext.length) warn('glb', `requires extensions ${g.ext.join(', ')} (the world's GLTFLoader has no Draco/KTX2/meshopt decoders set up)`);
      if (g.min[1] < -0.5) warn('origin', `model reaches ${g.min[1].toFixed(2)} m below its origin: the origin should be at the ground contact`);
      if (m.tris && Math.abs(m.tris - g.tris) > g.tris * 0.1) warn('tris', `manifest says ${m.tris}, glb has ${g.tris}`);
    } catch (e) { err('glb', e.message); }
  }
  if (m.scale !== undefined && !(m.scale > 0)) err('scale', 'must be > 0');
  if (m.yaw !== undefined && typeof m.yaw !== 'number') err('yaw', 'degrees, a number');
  if (m.offset !== undefined && !vec(m.offset)) err('offset', '[x, y, z]');
  if (m.snap !== undefined && !['table', 'terrain'].includes(m.snap)) err('snap', '"table" or "terrain"');
  for (const key of ['colliders', 'walk']) for (const [i, b] of (m[key] || []).entries()) {
    if (b.type && b.type !== 'box') err(`${key}[${i}]`, 'only "box" is supported');
    if (!vec(b.center) || !vec(b.size)) err(`${key}[${i}]`, 'needs center [x,y,z] and size [w,h,d]');
  }
  for (const [kind, list] of Object.entries(m.anchors || {})) {
    if (!['interact', 'light', 'camera', 'guide'].includes(kind)) warn('anchors', `unknown kind ${kind} (kept, but the world ignores it)`);
    for (const [i, a] of (list || []).entries()) {
      if (!vec(a.pos)) err(`anchors.${kind}[${i}]`, 'needs pos [x,y,z]');
      if (kind === 'camera' && a.target && !vec(a.target)) err(`anchors.camera[${i}]`, 'target [x,y,z]');
      if (kind === 'light' && a.role && !['ember', 'lantern', 'fill'].includes(a.role)) warn(`anchors.light[${i}]`, `role ${a.role}`);
    }
  }
  const G = m.glyph || {};
  if (G.cell !== undefined && !(G.cell > 0.005 && G.cell < 0.5)) warn('glyph.cell', `${G.cell} m is unusual (0.02-0.1 typical)`);
  if (G.density !== undefined && !(G.density >= 0 && G.density <= 1)) err('glyph.density', '0-1');
  console.log(bad ? '' : '  ok');
}
process.exit(bad ? 1 : 0);
