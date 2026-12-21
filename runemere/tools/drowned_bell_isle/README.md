# Isle of the Drowned Bell: source script

`isle.py` builds the islet, the half-sunk bell tower and the bronze bell (plan §3.8, §4.8).
It uses the shared helpers, bake, render and manifest scripts in `../moonring/`; see `../moonring/README.md`.

```sh
nice -n 10 $B drowned_bell_isle/isle.py work/isle.blend final
nice -n 10 $B moonring/bake.py work/isle.blend work/lo
nice -n 10 $B moonring/manifest.py isle work/isle.blend work/lo ../models
```
