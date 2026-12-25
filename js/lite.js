// Stand-in models (fast-loading, idea 2). A big model is first loaded as
// <name>.lite.glb: the same file with the same geometry, nodes and materials,
// only its textures cut to 256 px (tools/compress/models.sh --lite). Behind the
// glyph pass it reads almost the same, at a fraction of the bytes. Later the
// full file is fetched and its textures are moved onto the stand-in's
// materials, so nothing in the scene is rebuilt: meshes, colliders, glyph
// patches and material settings all stay as they are.

const SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap', 'bumpMap'];

export const liteUrl = (url) => url.replace(/\.glb$/, '.lite.glb');
export const fullUrl = (url) => url.replace(/\.lite\.glb$/, '.glb');

// the materials of a loaded model, unique, in traversal order (the stand-in
// and the full file share their structure, so the orders match)
function materialsOf(root) {
  const out = [], seen = new Set();
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) if (m && !seen.has(m)) { seen.add(m); out.push(m); }
  });
  return out;
}

// moves the full model's textures onto the stand-in's materials (the lists
// are the stand-in's materials, as used in the scene, and the full model's)
export function takeTextures(liteMats, fullMats) {
  if (liteMats.length !== fullMats.length) { console.warn('stand-in: material lists differ', liteMats.length, fullMats.length); return false; }
  for (let i = 0; i < liteMats.length; i++) {
    const a = liteMats[i], b = fullMats[i];
    if (a.name && b.name && a.name !== b.name) { console.warn('stand-in: material mismatch', a.name, b.name); return false; }
  }
  for (let i = 0; i < liteMats.length; i++) {
    const a = liteMats[i], b = fullMats[i];
    for (const k of SLOTS) {
      if (!a[k] || !b[k]) continue;
      const old = a[k];
      a[k] = b[k];
      // (a texture can sit in two slots of one material: AO and roughness share the ORM map)
      if (!SLOTS.some((s) => a[s] === old)) old.dispose();
    }
  }
  return true;
}

// loads the full model behind `liteRoot` and moves its textures over
export async function upgrade(loader, liteRoot, url, mats = materialsOf(liteRoot)) {
  const g = await loader.loadAsync(url);
  const ok = takeTextures(mats, materialsOf(g.scene));
  g.scene.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
  return ok;
}

export { materialsOf };
