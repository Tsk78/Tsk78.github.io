# Koi Bridge

`runemere/models/koi_bridge.glb` (+ `koi_bridge.json`): the vermilion arched
bridge over the falls river (plan 4.4, map (284, 260)), the K4 hero stop.

- 10 m span, 2.4 m wide, deck rising 1.1 m to its apex (the manifest's origin
  puts the deck ends at z 2.9 so the apex is at z 4.0).
- Two curved lacquered stringers, five cross beams, about 34 deck planks (each with
  its own small warp), curved top and mid rails, 14 posts, black iron caps
  (giboshi) and rail shoes, two lanterns on tall posts on the downstream side
  (the only lamps lit from the start), stone abutments with wing stones.
- Lacquer is Poly Haven `wood_peeling_paint_weathered` with its navy paint
  recoloured to vermilion, so bare wood shows where the paint has flaked.
- `KOI_0`: one ~180-triangle koi (vertex colours, nose along +X) to clone and
  animate on the GPU. It sits under the bridge as a template.

Build: see `../kit/README.md`. The build script is `koi_bridge.py`; cameras in
its scene: `cam_hero`, `cam_k4` (the plan's K4 framing), `cam_side`,
`cam_rail`, `cam_up`.

Budget: 2,384 tris for the bridge (plan 2.5k) + 183 for the koi template, one
shared 2K atlas, 2.7 MB glb. A 1K atlas would roughly quarter the texture weight
if the page budget needs it (`bake.py ... 1024`).
