# Hearthstead

`runemere/models/hearthstead.glb` (+ `hearthstead.json`): the "about" cottage
on the western shore (plan 3.2, 4.2, map (112, 182)).

- Cruck-framed cottage, 10 x 7 m, a 1 m rubble ground course, oak framing
  with daub panels, a 50-degree thatched roof with its ridge at 7.5 m, a
  hazel-bound ridge, low lumpy eaves.
- A crooked stone chimney on the west gable, 9 m, sooted at the top.
- An undershot mill wheel, 6 m across, on its own node `mill_wheel` whose
  origin is the axle (spin it about its glTF local Z, the axle), with a stone pier and a
  revetment along the Millrace bank.
- The door stands open with the hearth glowing behind it, a lit window with
  open shutters, a loft window in the east gable, a lantern on an iron hook
  by the door, a bench under it, a ladder against the eave, a lean-to log
  store with a chopping block and axe, and two raised vegetable beds.

The plan's text puts the wheel "on the north side", but its map coordinates
put the Millrace south of the cottage (wheel (107, 175), cottage (112, 182)),
so the wheel, door and race all face south here. The manifest's `millrace`
anchor gives the channel the world should cut (4 m wide, water 0.62 m below
the threshold).

Budget: 4,123 tris (main 3,123 + mill_wheel 1,000; plan allows 9k), one shared
2K atlas (colour, normal, AO, emission), 2.8 MB glb.

Not built yet: the interior diorama (plan 4.2, 7k tris) and the palfrey.

Build: see `../kit/README.md`. Cameras in the scene: `cam_hero`, `cam_front`,
`cam_wheel`, `cam_back`, `cam_door`, `cam_east`.
