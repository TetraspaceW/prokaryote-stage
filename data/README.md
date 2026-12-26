# Modding planetary geology

Start with a small JSON file in `mods/`. The browser and the Node tools
load [geology.json](geology.json) and apply one optional patch before building
the planet. No installation, server code, directory listing or rebuild is needed.
Deploy the whole site over HTTP or HTTPS. Paths are relative to the JavaScript
module, so a subdirectory such as a project on GitHub Pages works too.

For example, save the following as `mods/early-rise.json` and append
`?geology=early-rise` to the game URL. Refresh after edits.

```json
{
  "history": {"land": "0.2 + 0.5 / (1 + exp((ageMa - 2700) / 60))"},
  "sources": {"hydrogen": {"molYear": 2e12}}
}
```

This changes only the timing and width of the volcanic transition and
the initial annual hydrogen supply. It is an experiment, not a calibrated fit.
For an example that changes the source reservoir too, see
[constant-mantle](../mods/constant-mantle.json). Only its hydrogen supply
is independent of the crustal oxidation factor. The submarine factor still applies.

## Selection and reproducibility

Names use letters, digits, underscores and hyphens. Objects merge recursively,
arrays replace whole lists and `null` removes a key. To disable the iron source
use `{"sources":{"hydrothermalIron":null}}`. To change one nested process without
keeping its old optional fields, delete its ID and add one under a new ID.
There is no remote URL loading or JavaScript in mods.

The default game retains the old browser save slot. Mods use separate slots
keyed by the merged configuration fingerprint. Changing a mod can change its
slot. Restore the previous file to resume its save. Pre-refactor saves load in
the default game only. New saves check the fingerprint before restoring stocks.

Use the same mod name in Node. Run these commands from the repository root.

```sh
GEOLOGY_MOD=constant-mantle node js/geology.js
GEOLOGY_MOD=constant-mantle node tools/planet.mjs /tmp/mantle.json --era hadean --seeds hadean-01 --seconds 90 --trace-o2 --ptc
GEOLOGY_MOD=constant-mantle node tools/ensemble.mjs --out /tmp/mantle-study --jobs 4 > /tmp/mantle-study.log 2>&1
```

Follow an ensemble with `tail -f /tmp/mantle-study.log`. Use a fresh
directory for each experiment. The ensemble workers inherit the selection.
Pass the same environment variable to `--analyse`. Modded output includes
the name and fingerprint. Default output retains the previous format.
Existing numerical CLI overrides such as `--volc` still apply after loading.
For the default tests, leave `GEOLOGY_MOD` unset.

## Process definitions

The [JSON Schema](geology.schema.json) describes a complete model for editors.
Patches can omit any inherited fields. The loader checks the merged file,
including references to the game's chemistry and biomes. Use `node js/geology.js`
to validate the default without starting a simulation. Runtime checks also
reject non-finite expression results and negative rates.

### Sources, sites and stocks

Each source distributes its single global budget in mol/year across the
combined area of the listed biomes. The budget is not multiplied by site count.
Sites with no mapped area receive nothing. An alternative is a single global
destination, `["air"]` or `["sea"]`. Named groups such as `@vents` expand
to biome IDs. Do not list a site twice. The biome IDs are `shallows`, `open`,
`mud`, `mat`, `seep`, `ice`, `alkaline`, `smoker`, `spring`, `acid` and `soda`.

```json
{
  "stocks": {"reserve": {"modernMol": 1e18, "earlyMol": 5e17}},
  "sources": {
    "extraIron": {
      "from": "crust", "stock": "reserve", "compound": "fe2",
      "molYear": 2e9, "sites": ["mud", "mat"], "factor": "1 - ice"
    }
  }
}
```

Sources may overlap. Each uses its own reservoir, formula and area normalization.
`from` selects the external `mantle` or `crust` pool. Only an explicit `stock`
makes a crustal supply finite. Its rate is multiplied by current moles divided
by `modernMol`. One mole emitted spends one mole of stock. Weathering and
emissions share a cap so they cannot independently spend the same stock.
The oxic start uses `modernMol`, earlier starts use `earlyMol`. Extra stocks
are saved with the four standard inventories. The legacy `hydrothermalIron`
ID is reserved for the deep Fe²⁺ flux controlled by `--volc`.

### Expressions

Use numeric literals, parentheses, `+ - * / ^`, unary minus, `exp`, `log`
(natural), `sqrt`, and two-argument `min` and `max`. Expressions are compiled
once without executing source code. The maximum length is 1024 characters.

* History expressions take `ageMa` in millions of years before present.
  `land` must return a fraction in [0,1), `luminosity` a positive solar ratio.
* Source `factor` defaults to 1. It is evaluated once per planetary step
  before the implicit chemistry solve. `crust` is the remaining fraction of
  the hydrogen escape budget. `sea` is the submarine fraction divided by its
  value at the start of the era. `ventActivity` is that ratio at a biome with
  a physical vent and 1 elsewhere. Other variables are `ageMa`, `temperature`
  (global kelvin), `ice` (fraction), atmospheric `o2` and `co2`, and deep
  `sulfate`. Concentrations use the game's internal units.
* Additional `reactions` use a balanced reaction key from [chem.js](../js/chem.js).
  The `perYear` expression is an inverse-year rate applied to the first
  non-oxygen reactant. Here variables are compound IDs in the local pool.
  Rates respond to trial concentrations during the solve. For example,
  `{"reactions":{"mudOxidation":{"sites":["mud"],"reaction":"h2+o2>h2o","perYear":"0.01 * o2"}}}`
  adds a local hydrogen oxidation pathway.

### Other tables

| Section | Meaning |
|---|---|
| `weathering` | Each mole of stock consumed takes `oxygen` moles of atmospheric O₂. Positive `water` produces solvent. Products use `air.id` or `sea.id`. `molYear` is the modern rate and `order` the oxygen exponent. |
| `minerals` | Signed terms consume negative and release positive amounts. `carbon.co2` uses the buffered carbon pool in the deep ocean. The four existing kinetic laws accept a multiplier `scale` and optional water `sites`. Stock credits count iron atoms removed. |
| `sediment` | Settling, scavenging, retention and precipitation constants. Deep burial entries specify a named law or a positive lifetime in years. Rust credits ferric iron and buried organics credit carbon. |
| `ocean` | Volume, area, mixed depth, initial water chemistry, upwelling, gas transfer and rain timescale. |
| `carbon` | Volcanic CO₂ and the land and seafloor weathering coefficients. Initial reference weathering balances the specified volcanic flux. |
| `waterChemistry` | Aqueous oxidation, photo-oxidation and vent synthesis. Yields are mol of first product per kg of fluid. |
| `atmosphere` | Escape by compound, chemical lifetimes, oxidation and photolysis by reaction key, and lightning fixation. Photolysis booleans select ozone shielding. |

The default numbers reproduce the [physical rate assumptions](../tools/physical-rates.md).
For example, the sulfate budget combines 1.5 × 10¹² mol/year from evaporites
and 8 × 10¹¹ from volcanic sulfur. Changing gypsum burial does not change that input.

The solver, pool topology, chemistry catalogue, equilibrium functions, stock
accounting conventions and specialized kinetic laws remain JavaScript. Adding
a new compound or a new type of mineral kinetics requires code. Validation
checks structure and references. Authors must still check the elemental and
redox balance of custom transfers and the numerical stability of their rates.
