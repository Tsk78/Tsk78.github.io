// Writes the stand-ins (fast-loading, idea 2; js/lite.js): <name>.lite.glb
// next to each big model, the same file with its textures cut to 256 px WebP,
// except emissive maps (the waystone's runes, lit windows), which keep their
// size so lettering stays legible. Run from the repo root after
// tools/compress/models.sh, with @gltf-transform and sharp from npm:
//   (cd /tmp && npm i @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp)
//   NODE_PATH=/tmp/node_modules node tools/compress/lite.mjs
import { createRequire } from 'module';
import fs from 'fs';
const req = createRequire(process.env.NODE_PATH + '/');
const { NodeIO } = req('@gltf-transform/core');
const { ALL_EXTENSIONS } = req('@gltf-transform/extensions');
const { textureCompress } = req('@gltf-transform/functions');
const { MeshoptDecoder, MeshoptEncoder } = req('meshoptimizer');
const sharp = req('sharp');
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const FILES = process.argv.slice(2).length ? process.argv.slice(2) : ['assets/real/modular_fort_01.glb', 'assets/real/large_castle_door.glb', 'assets/waystone/waystone.glb',
  ...['beacon_keep', 'chronicle_tower', 'drowned_bell_isle', 'hearthstead', 'inkhold_ruin', 'koi_bridge', 'moonring'].map((n) => `runemere/models/${n}.glb`)];
for (const f of FILES) {
  const doc = await io.read(f);
  await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 80, resize: [256, 256], slots: /^(?!emissiveTexture).*$/ }));
  const out = f.replace(/\.glb$/, '.lite.glb');
  await io.write(out, doc);
  console.log(`${(fs.statSync(f).size / 1024) | 0} KB -> ${(fs.statSync(out).size / 1024) | 0} KB  ${out}`);
}
