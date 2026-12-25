// Converts the main valley's photo textures (assets/tex, assets/tex/hq) from
// JPEG to WebP, at most 1024 px (fast-loading, idea 1). Behind the glyph pass
// 2k maps printed the same glyphs as 1k ones, at four times the bytes.
// Needs sharp, which this repo does not install:
//   (cd /tmp && npm i sharp) && NODE_PATH=/tmp/node_modules node tools/compress/textures.mjs
// Run from the repo root. Each .jpg is replaced by a .webp of the same name.
import { createRequire } from 'module';
import fs from 'fs';
const sharp = createRequire(process.env.NODE_PATH + '/')('sharp');
const files = process.argv.slice(2).length ? process.argv.slice(2)
  : ['assets/tex', 'assets/tex/hq'].flatMap((d) => fs.readdirSync(d).filter((f) => f.endsWith('.jpg')).map((f) => `${d}/${f}`));
for (const f of files) {
  const out = f.replace(/\.jpg$/, '.webp');
  const normal = /_n\.jpg$/.test(f);
  const before = fs.statSync(f).size;
  await sharp(f).resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: normal ? 90 : 84, effort: 6 }).toFile(out);
  fs.unlinkSync(f);
  console.log(`${(before / 1024) | 0} KB -> ${(fs.statSync(out).size / 1024) | 0} KB  ${out}`);
}
