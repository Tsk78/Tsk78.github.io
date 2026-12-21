# Inkhold Ruin: source scripts

`inkhold.py` builds the skyline ruin (plan §3.9): a clean low-poly silhouette (`inkhold_lo`, the web mesh) and a remeshed, weathered copy baked onto it.
`card.py` renders the 2-triangle impostor card from the same model.
Shared helpers, bake, render and manifest scripts are in `../moonring/`; see `../moonring/README.md`.

```sh
nice -n 10 $B inkhold_ruin/inkhold.py work/inkhold.blend final
nice -n 10 $B moonring/bake.py work/inkhold.blend work/lo
nice -n 10 $B inkhold_ruin/card.py work/inkhold.blend work/lo
nice -n 10 $B moonring/manifest.py inkhold work/inkhold.blend work/lo ../models
```
