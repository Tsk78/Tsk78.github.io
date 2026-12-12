import * as THREE from 'three';

// Replaces ez-tree's bundler-only texture imports: plain URLs next to this
// file, loaded on first use. Only the bark and leaf sets this site uses.
const loader = new THREE.TextureLoader();
const cache = {};
const url = (f) => new URL(`./assets/${f}`, import.meta.url).href;
function tex(file, srgb) {
  if (!cache[file]) {
    const t = loader.load(url(file));
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    cache[file] = t;
  }
  return cache[file];
}
const BARK = { pine: 'pine', oak: 'oak', birch: 'oak', willow: 'oak' };

export function getBarkTexture(barkType, fileType, scale = { x: 1, y: 1 }) {
  if (fileType !== 'color' && fileType !== 'normal') return null;
  const t = tex(`bark_${BARK[barkType] || 'oak'}_${fileType}.jpg`, fileType === 'color').clone();
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(scale.x, 1 / scale.y);
  t.needsUpdate = true;
  return t;
}

export function getLeafTexture(leafType) { return tex(`leaf_${leafType}.png`, true); }
