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

## Geology mods

Serve this directory as a static site, including `data/` and `mods/`.
There is no build step. For local play run `python3 -m http.server 8000`
and open [the default game](http://localhost:8000/) or the
[example mantle mod](http://localhost:8000/?geology=constant-mantle).
The [metamorphism mod](http://localhost:8000/?geology=metamorphism)
turns finite buried kerogen into atmospheric methane and carbon dioxide.
The [wider vents mod](http://localhost:8000/?geology=wider-vents) doubles
the area of vent habitats while preserving total plume flow.

The [molecule catalogue](data/molecules.json) supplies both cell chemistry and
[geological processes](data/geology.json). The [modding guide](data/README.md)
covers their definitions, rate expressions, units, saves and command-line experiments.
