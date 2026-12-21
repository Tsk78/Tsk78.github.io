# glyphview

`index.html` shows a baked `.glb` through the site's glyph pass (`js/ascii.js`).
Serve a folder that holds this page, a `js` link to the site's `js/`, a
`vendor` link to the site's `vendor/` and a `lo` link to the folder with the
`.glb` files, then:

```sh
NODE_PATH=/path/to/global/node_modules node shot.js out.png "?m=moonring&cam=k6&idle=2&hover=4&stone=3" 960 540
```

`?m=` moonring | drowned_bell_isle | inkhold_ruin, `?cam=` a preset, `?raw` plain
PBR, `?idle=` teal night glow, `?hover=` gold rune glow (`&stone=N` for one
stone), `?light=` light multiplier. The page splits the emissive map into its
teal and gold strokes by colour, as the Moonring manifest's `emissiveSplit` describes.
