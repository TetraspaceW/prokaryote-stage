# prokaryote-stage

Browse the [scientific references by process](REFERENCES.md) or import the
[BibTeX bibliography](REFERENCES.bib). The [planetary rate notes](tools/physical-rates.md)
explain the physical assumptions. The [oxygenation study](tools/goe.md)
documents the calibration target and historical runs.

Keep simulation output in the ignored `results/` directory or a temporary
directory. The study links to the archived runs. Tests use a small
calibration fixture in `tests/fixtures/`.

When adding a source, give it a stable key such as `Millero1987` in
`REFERENCES.bib`, link it under the relevant process in `REFERENCES.md`,
and cite the author and year beside the assumption it informs.

## Serving the game

Serve the directory as static files, including `refresh.js` next to
`index.html`. On HTTPS or localhost the game revalidates its own modules
and data before using them. Unchanged files can use HTTP 304. A player
coming from an older cached launch page may need one ordinary reload.
This leaves saves and preferences alone.

On hosts without service workers, set `Cache-Control: no-cache` for HTML,
JavaScript, CSS and JSON so a browser checks for updates on launch.

## Testing during development

For a quick check of the planet, run `node tests/integration.test.mjs`.
It covers competition for scarce food, recovery from starvation and
oxygen travelling between habitats. For a short simulation with the
normal founders, run
`node tools/planet.mjs --era oxic --seeds hadean-01 --seconds 15`.
This covers the initial oxygen drawdown, before the first evolutionary turn.

Run the affected file directly, for example `node tests/growth.test.mjs`.
To run a single case, put the filter before the filename.

```sh
node --test-name-pattern='parental metabolism' tests/reservoirs.test.mjs
```

Use `tests/geology.test.mjs` for configuration and reaction bindings.
`tests/geology-mods.test.mjs` exercises full mod loading in isolated
processes. For a full integration check, run
`node --test --test-concurrency=4 tests/*.test.mjs`.
Run planetary ensembles separately when evaluating balance. Preview the
63-world calibration with `python3 tools/batch.py --era all`. See
[running planetary batches](tools/compute.md) for local and cloud pilots,
cost estimates and how to compare the results.

Use small controlled inputs for mechanics such as uptake, mutation and
turnover. Check conservation, units and behavior as inputs change.
Keep historical save and scientific reference checks explicit. When a
test needs an actual game, map or worker, exercise that path directly.

## Geology mods

Open the [planetary cycles map](http://localhost:8000/geology.html) or
follow the link in the game's Guide. Pick a compound, reservoir or arrow
to see the equations, rate laws and routes in the selected model. For an
offline copy, run `node tools/geology-map.mjs /tmp/planet.html`. The
[static analysis guide](data/README.md#inspect-a-model-without-running-a-planet)
also covers JSON export and biology callbacks.

Serve this directory as a static site, including `data/` and `mods/`.
There is no build step. For local play run `python3 -m http.server 8000`
and open [the default game](http://localhost:8000/) or the
[example mantle mod](http://localhost:8000/?geology=constant-mantle).
The [metamorphism mod](http://localhost:8000/?geology=metamorphism)
turns finite buried kerogen into atmospheric methane and carbon dioxide.
The [wider vents mod](http://localhost:8000/?geology=wider-vents) doubles
the area of vent habitats while preserving total plume flow.
[Combine mods with commas](http://localhost:8000/?geology=gradual-emergence,wider-vents)
to vary geological history and habitat size independently. Later patches
take precedence.

The [molecule catalogue](data/molecules.json) supplies both cell chemistry and
[geological processes](data/geology.json). The [modding guide](data/README.md)
covers their definitions, rate expressions, units, saves and command-line experiments.
