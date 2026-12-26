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
