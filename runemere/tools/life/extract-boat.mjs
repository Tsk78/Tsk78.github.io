// Pull the props kit's boat (node "boat", 556 tris) out of
// runemere/models/props/props_timber.glb into runemere/models/life/boat.glb,
// so the Ferrywoman's boat does not need the whole 1.5 MB timber kit.
// The props kit is CC0 work (see runemere/tools/props/README.md).
// usage: node runemere/tools/life/extract-boat.mjs <props_timber.glb> <boat.glb>
// (needs @gltf-transform/core, /functions and /extensions from npm)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup } from '@gltf-transform/functions';
const [src, out] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(src);
const root = doc.getRoot();
const boat = root.listNodes().find((n) => n.getName() === 'boat');
if (!boat) throw new Error('no boat node');
const scene = root.listScenes()[0];
for (const n of scene.listChildren()) if (n !== boat) scene.removeChild(n);
if (!scene.listChildren().includes(boat)) { boat.getParentNode()?.removeChild(boat); scene.addChild(boat); }
boat.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]);
for (const s of root.listScenes()) if (s !== scene) s.dispose();
// keep only the boat's meshes; drop the kit's texture atlas (the boat is
// recoloured in code and printed with surface glyphs, so the 1.4 MB atlas
// would buy nothing)
const keep = new Set();
boat.traverse((n) => { if (n.getMesh()) keep.add(n.getMesh()); });
for (const m of root.listMeshes()) if (!keep.has(m)) m.dispose();
for (const t of root.listTextures()) t.dispose();
await doc.transform(prune(), dedup());
await io.write(out, doc);
console.log('wrote', out, root.listMeshes().length, 'meshes', root.listTextures().length, 'textures');
