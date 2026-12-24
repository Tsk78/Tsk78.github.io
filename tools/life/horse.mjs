// Trim the CC0 Quaternius horse (Ultimate Animated Animals, Horse_White.gltf) to
// the three clips js/life.js uses and write assets/life/horse.glb.
// usage: node tools/life/horse.mjs Horse_White.gltf assets/life/horse.glb
// (needs @gltf-transform/core, /functions and /extensions from npm)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, resample, quantize, weld } from '@gltf-transform/functions';
const [src, out] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(src);
const keep = new Set(['Idle', 'Eating', 'Walk']);
for (const a of doc.getRoot().listAnimations()) if (!keep.has(a.getName())) { a.listChannels().forEach((c) => c.dispose()); a.listSamplers().forEach((x) => x.dispose()); a.dispose(); }
await doc.transform(resample(), dedup(), prune(), quantize({ quantizePosition: 14, quantizeNormal: 10 }));
for (const a of doc.getRoot().listAccessors()) if (a.listParents().every(p => p.propertyType === 'Root')) a.dispose();
await io.write(out, doc);
