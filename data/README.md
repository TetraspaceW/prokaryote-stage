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
  "processes": {"hydrogen": {"rate": {"molYear": 2e12}}}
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
use `{"processes":{"hydrothermalIron":null}}`. To change one nested process without
keeping its old optional fields, delete its ID and add one under a new ID.
There is no remote URL loading or JavaScript in mods.

The default game keeps its browser save slot. Each mod has a separate slot
keyed by name. Editing a mod changes the rules used when resuming its save.
Use a different filename to start a separate experiment.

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

Define flows and reactions in the `processes` table. The keys
identify entries for patching. For example, the complete hydrogen escape
entry in the [default model](geology.json) is

```json
{
  "hydrogenEscape": {
    "from": "air", "to": "space", "compound": "h2",
    "name": "hydrogen escaping",
    "rate": {"type": "firstOrder", "lifetimeYears": 27000}
  }
}
```

The rate removes a fraction of the atmospheric H₂ inventory per unit time.
The destination makes it count as escape in the planet's redox budget.
Changing the label alone has no effect on the calculation.

Here is a complete patch that removes that process, adds a finite source
of ferrous iron and adds an oxidation reaction in mud.

```json
{
  "stocks": {"reserve": {"element": "Fe", "modernMol": 1e18, "earlyMol": 5e17}},
  "processes": {
    "hydrogenEscape": null,
    "extraIron": {
      "from": "crust", "to": "site", "stock": "reserve",
      "compound": "fe2", "sites": ["mud", "mat"],
      "rate": {"type": "flux", "molYear": 2e9, "factor": "1 - ice"}
    },
    "mudOxidation": {
      "sites": ["mud"], "reaction": "h2+o2>h2o", "basis": "h2",
      "rate": {"type": "firstOrder", "perStep": "yearsRate(100) * o2"}
    }
  }
}
```

### Routes and chemistry

* Global pools are `air`, `sea`, `crust`, `mantle` and `space`. A `site`
  endpoint expands over `sites`. Use biome IDs from [biomes.js](../js/biomes.js),
  groups such as `@vents`, or `@biomes` for every biome. Reactions can also run
  in `air` or `sea`. Each site may occur once.
* Use `compound` for one chemical. Exchange and first-order transfers also
  accept `compounds` with a list or `all`, `gases`, `nonGases`, and an optional
  `exclude` list. A shared `batch` groups disjoint channels on the same route
  into one solver transfer. Names and batch labels can include `{site}`.
* Use a transfer when a compound moves intact. Use a `reaction` when
  compounds change identity. The solver evaluates kinetic laws at trial
  concentrations. Set `massAction` to true if the law already stops when
  a reactant runs out. Set `report` to `rust` to include it in rust diagnostics.
* A crustal source with a `stock` scales with remaining moles divided by
  `modernMol`. It shares a withdrawal limit with weathering. Earlier eras
  start with `earlyMol`, the oxic era with `modernMol`. Stock units are moles
  of the specified `element`. For example, each vivianite adds three Fe to
  the ferrous stock. An optional `molecule` restricts a stock to one mineral,
  as for pyrite. The cell compounds in ordinary transfers must contain the
  stock element and can only draw from or settle into unrestricted stocks.

Dead cells return their full composition to biome water. Other organisms
can consume the released compounds. Those reaching the deep sea are subject
to `organicBurial`, which credits carbon to the organic stock. To turn
off organic sedimentation, use `{"processes":{"organicBurial":null}}`.

### Adding an abiotic reaction

Use the compound IDs from [chem.js](../js/chem.js) and the geology file's
`molecules` table. List each species once, including water where needed.
The game finds the smallest whole-number coefficients that balance every
element. It rejects missing species, wrong directions and ambiguous balances.
The same coefficients determine the changes in each pool, the solvent budget
and the amount credited to or withdrawn from rock.

For example, `pyriteWeathering` runs in air with
`"reaction": "h2o+o2+pyrite>fe3+so4"`. The game balances it as

**14 H₂O + 15 O₂ + 4 FeS₂ → 4 Fe(OH)₃ + 8 H₂SO₄**

The route `{"fe3":"sea","so4":"sea"}` sends both products to the ocean.
The driver O₂ stays in air. Water always comes from the shared solvent.
For siderite, `{"co2":"carbon"}` draws CO₂ from local water in a biome
and from the buffered atmosphere in the deep sea. Only reactions between
global pools can route a compound directly to `air` or `sea`.

This example mod adds a new mineral and a reaction that turns two units
of rust into one hematite and three waters. It credits two Fe to the
ferric stock. The rate is in units of the product selected by `basis`.

```json
{
  "molecules": {"hematite": {"name": "Hematite", "formula": "Fe2O3"}},
  "processes": {
    "dehydrate": {
      "sites": ["mud"], "name": "hematite formation",
      "reaction": "fe3>h2o+hematite", "basis": "hematite", "stock": "ferric",
      "rate": {"type": "extent", "perStep": "0.001 * fe3"}
    }
  }
}
```

Formulas use element symbols, integer subscripts, single-level groups such
as `(PO4)2`, and optional hydration such as `·8H2O`. Open **Guide → Geological
reactions** to see the resulting equations. These molecules are exclusive to
geology. They have no cell stores, enzymes or local concentration fields.
A mineral without a finite stock is an external source or destination.
Atom balance alone does not establish whether a reaction runs in nature.
The mod supplies its rate law.

### Rate types

`perStep` uses the solver's simulation second as its time unit. The solver
applies the actual step duration. All rates must be finite and nonnegative.

| Type | Calculation |
|---|---|
| `flux` | Distribute a crust or mantle budget in `molYear` across the combined mapped area of the selected sites, or send it to one global pool. Multiply by the optional `factor` before solving. |
| `firstOrder` | Multiply the source inventory or reaction's `basis` reactant by `perStep`, or use the inverse of `lifetimeYears` times an optional `factor`. |
| `exchange` | Relax toward `equal`, gas `solubility` or CO₂ `carbonate` equilibrium at `perStep`. Compound-specific `overrides` replace both fields. |
| `stockPower` | Scale `molYear` by stock availability and the `driver` concentration relative to `reference`, capped at one and raised to `order`. Extrapolate linearly below `floor`. The `basis` is the mineral consumed. The budget is in moles of the stock element per year. |
| `extent` | Use `perStep` in Fe²⁺ concentration units per simulation second for a reaction or mineral. The optional `basis` counts units of a mineral product. Otherwise the rate counts whole balanced reactions. |
| `yield` | Multiply fluid throughput `kgYear` by `molKg` of the selected `product` and a local `factor`. Distribute over the sites' total area. |
| `climateFlux` | Evaluate the CO₂ `molYear` expression for a transfer or a weathering reaction consuming atmospheric CO₂. The carbon step limiter uses the same fluxes. |
| `biology` | Connect every biome to the existing population model once. Cell metabolism stays in the biology code. |

The optional mineral field `"predict": "vivianite"` helps the solver
choose a trial point near the iron–phosphate saturation boundary. The
`perStep` expression still determines the actual rate. Remove the hint with
`"predict": null` when changing that boundary.

### Expressions

Use numbers, parentheses, `+ - * / ^`, unary minus, `exp`, `log` (natural),
`sqrt`, and two-argument `min` and `max`. Expressions are limited to 1024
characters. The parser permits only the variables and functions for that
context. Numeric entries in `constants` are available to chemistry, exchange
and climate rates.

* History uses `ageMa` in millions of years before present. The default
  `land` curve has a 2400 Ma midpoint and 20 Myr smoothing time.
* Supply factors read `ageMa`, `temperature` (K), `ice`, atmospheric `o2`
  and `co2`, deep `sulfate`, remaining reducing fraction `crust`, submarine
  fraction relative to the era start `sea`, and `ventActivity` (that ratio
  at a vent and one elsewhere).
* Exchange reads `renewal`, `gasVelocity`, `exposure`, `iceExposure` and
  the gas ionization multiplier `dissolved`. Climate uses `temperature`,
  `deep` (both K), `pressure` (CO₂), `ice`, their reference values
  `temperature0`, `deep0`, `pressure0`, and reference ice-free share `free0`.
* Kinetic expressions read compound IDs in local simulation units, `pH`,
  `depth`, `sunlight`, `airOxygen`, `dic`, `sulfideIons`, `carbonateFraction`,
  `phosphateFraction` and `oxygenEquilibrium`. See the default expressions
  for saturation constants, conversion factors and thresholds. Use
  `yearsRate(years)` for an inverse lifetime, `ironRate` or `nitrogenRate`
  for mol/year conversions, `clamp01` for fractions, and `shade` or
  `oxidation` for the model's oxygen response curves.

The [schema](geology.schema.json) describes a complete file. Run
`GEOLOGY_MOD=your-name node js/geology.js` to check a merged model.
The [process compiler](../js/processes.js) binds the formulas to the solver.
New compounds, equilibrium functions, pools and rate types require code.
Check custom transfers for elemental and redox balance and test numerical
stability. The [physical rate notes](../tools/physical-rates.md) document
the assumptions behind the defaults.
