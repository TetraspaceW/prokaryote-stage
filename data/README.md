# Modding planetary geology

Start with a small JSON file in `mods/`. The browser and the Node tools
load [molecules.json](molecules.json) and [geology.json](geology.json) together.
They apply the selected patches before building cell chemistry and the planet.
No installation, server code, directory listing or rebuild is needed.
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
[constant-mantle](../mods/constant-mantle.json). It replaces serpentinization
with an external mantle H₂ supply. The submarine factor still applies.

## Calibration controls

Use one mod for all three starting eras. The following settings in
[geology.json](geology.json) represent different uncertainties. Their
effects can interact as species evolve and reservoirs fill or empty.
The [calibration runs](../tools/goe.md) use the same settings at all
starts. A local census represents 0.15 times the reference global density.
Fully exposed ice-free land supplies 20 Gmol of reactive phosphate per
year. Uneaten organics have a whole-ocean burial time of 2,000 years
at uniform concentration.

| Setting | Meaning | What to compare across matched seeds |
|---|---|---|
| `ecology.swimSecondsPerMyr` | Seconds of active swimming per million years | Geological age reached at division in live play |
| `ecology.biologyMultiplier` | Number of planetary cells represented by a swimming cell at fixed water volume | Standing biomass and uptake per year. The biological clock stays fixed. |
| `processes.riverPhosphate.rate.molYear` | Phosphorus delivery at full ice-free land exposure | Nutrient supply, new production and O₂ |
| `processes.hydrogen.rate.molYear` | Reference H₂ output from serpentinization | Reducing power, iron depletion and timing of oxygenation |
| `processes.sulfide.rate.molYear` | Reference H₂S supply to water | Archean sulfate, pyrite and elemental sulfur |
| `constants.erosionPgYear` | Exposure of weatherable rock in Pg/yr | River iron, O₂ consumed on land and late O₂ |
| `constants.anoxicPReleaseRatio` | Phosphates released per phosphate retained in anoxic water | P recycling from buried nucleotides, retention on rust and apatite formation |
| `constants.organicBurialYears` | Whole-ocean inventory divided by burial flux, in years | Food available to deep cells before burial and oxygen variability |

To isolate the feedback from settling iron alone, remove
`* phosphateRetention` from `kinetics.rustBinding` in a mod. Setting
`anoxicPReleaseRatio` to zero instead turns off the oxygen response
of all three phosphate pathways. Neither change sets the oxygen level.

For example, this `mods/exposure.json` experiment changes two settings.

```json
{
  "constants": {"erosionPgYear": 6.1},
  "processes": {"hydrogen": {"rate": {"molYear": 4.5e12}}}
}
```

For sensitivity tests change one setting at a time first. Use a new
output directory per setting and era. From the repository root run

```sh
GEOLOGY_MOD=exposure node tools/ensemble.mjs --out /tmp/exposure-neo --era archean --count 3 --jobs 3
```

Compare the same seeds against the unmodified model. Score the three
starts separately, including failed or missing histories. A setting
that improves one seed can shift another era in the opposite direction.
See the [physical assumptions](../tools/physical-rates.md) and
[ensemble criteria](../tools/goe.md).

## Inspect a model without running a planet

Visit [geology.html](../geology.html) on the same server as the game.
The Guide carries your current mods across. Try
[a mantle source and metamorphic degassing](../geology.html?geology=constant-mantle,metamorphism).
Select an arrow for its processes, a reservoir for its connections or
the oxygen–ozone symbol for the rules that read UV. The filters work
together. For example, select hydrogen and alkaline vents to trace which
processes supply and consume H₂ there.

The Node command can also write a self-contained interactive page or
the graph as JSON. Without a filename it writes JSON to standard output.

```sh
node tools/geology-map.mjs /tmp/planet.html
GEOLOGY_MOD=constant-mantle node tools/geology-map.mjs /tmp/mantle.json
```

[analyse()](../js/geology-graph.js) takes the merged model from
[data.js](../js/data.js). It uses the [same compiler](../js/geology-model.js)
as the game to expand groups, reaction families, mixture components and
stock routes. It balances only the equations the file requests. No cell
web, world, solver or time step is needed.

* `nodes` lists the reservoirs and individual habitats. `processes`
  retains the source rules. Each entry in `operations` binds one expanded
  rule to a site. Batching in the live solver can combine several entries.
* Reaction terms have a compound, signed coefficient `n` and full
  reservoir or stock `path`. Negative terms supply the reaction. Positive
  terms receive its products. `retained` identifies element-only stocks.
  `site` controls the rate. The map uses `at` to position the conversion,
  for example at the rock for weathering driven by atmospheric CO₂.
* Transfers have a source and destination per compound. Exchange runs
  both ways. The map hides channels the expression proves are zero, such
  as direct gas exchange without sky exposure. The JSON keeps these
  channels with `zero: true`. A visible channel may still have zero flow.
* The cross-section groups routes by physical layer. Select an arrow
  or open a row for the exact routes, including solvent. Additional
  reservoirs and routes can extend the drawing. Dot sizes compare the
  same compound across habitat reference waters. Local reactions remain
  in the list even when no material crosses a layer.
* Reference rates are configured budgets before allocation, feedback
  and inventory limits. Net fluxes, actual concentrations, populations
  and time series require a run.

### Biology callbacks

The default process declaration is

```json
{"sites":["@biomes"],"rate":{"type":"biology","call":"population"}}
```

Each habitat needs one binding. You can split the sites across several
rules as long as their sets are disjoint and cover all habitats. A call
selects a named JavaScript factory from [biology.js](../js/biology.js).
The game invokes the factory once per habitat with `(planet, id)` and
uses its returned operation for subsequent solver trials. The graph
retains the call name without predicting what the cells will exchange.

When embedding the engine, pass your own factory table as the second
argument to `new Planet(world, calls)`. A custom implementation can
extend `Life`. It must bind to the requested water pool, support trial
flow and refinement, record accepted changes, account for atoms in
`balance`, and support worker snapshots and commit. Register the same
factories in the main thread and worker. An unknown call fails on
installation. JSON cannot load JavaScript or supply a function body.

The built-in population callback records a [cell budget](../js/flux.js)
as a list of measured reactions. Each entry names a registered equation
and gives its extent, ATP and light use. Cyclic light use has no material
equation. When a worker receives a copy, it rebuilds the ingredients from
the equation and checks every coefficient, including solvent water.
For example, two half-glucose inputs would still balance atoms, but each
would address the same glucose constraint. The worker rejects that list.
A change in water can limit an entire reaction without changing its recipe.

The population returns the net material from metabolism and changes in
body composition. For cell-time $T$, a per-cell metabolic rate vector
$v$, old and new body compositions $b_0$ and $b_1$, a count $R$ of
retired parents and population change $\Delta N$, the return is

$$
T v + R (b_0 - b_1) - \Delta N\, b_1.
$$

At steady abundance with an unchanged body, metabolism still contributes
$T v$. This form avoids subtracting two large, almost equal birth and
death totals. The swimming game samples positive outward transfers
separately. Each sample is bounded by production and measured efflux
over the recorded cell-time.

## Selection and reproducibility

Names use letters, digits, underscores and hyphens. Objects merge recursively,
arrays replace whole lists and `null` removes a key. To disable the iron source
use `{"processes":{"hydrothermalIron":null}}`. To change one nested process without
keeping its old optional fields, delete its ID and add one under a new ID.
There is no remote URL loading or JavaScript in mods.

You can combine mods with commas, for example
`?geology=gradual-emergence,wider-vents` or
`GEOLOGY_MOD=gradual-emergence,wider-vents node js/geology.js`. The patches
apply from left to right, so the last edit to a field wins. Use each name once.
The [gradual emergence scenario](../mods/gradual-emergence.json) replaces
the rapid increase in subaerial volcanism around 2.4 Ga with a uniform rise.

The default game keeps its browser save slot. Each ordered list of mods has
a separate slot keyed by the whole list. Editing a mod changes the rules used when resuming its save.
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

## Shared model rules

A patch can change one relationship wherever it is used. For example,
this makes hydrogen supply limit vent synthesis smoothly and removes
methane warming while keeping methane chemistry.

```json
{
  "kinetics": {"ventHydrogen": "h2 / (h2 + hydrogenThreshold)"},
  "climate": {"greenhouse": {"methane": null}}
}
```

* **Kinetics** names reusable terms for `firstOrder` and `extent` rates and
  `yield` factors. They use the local chemical inputs listed under
  [expressions](#expressions). Terms may refer to each other in any order.
  Cycles and names that shadow inputs are rejected. The solver follows
  dependencies through the names, including changes to the trial atmosphere.
  The defaults share `gasOxidation` across three gases. Apatite burial
  uses `oxygenAccess` for the local effect of dissolved oxygen.
* **Photochemistry** sets the reference ozone column `modernDU` and the
  expressions for `uv` and `oxygenAvailability`. Both read `incidentUV`,
  `ozone` in modern columns, `freeOxygen` and `freeToday` in units of the
  modern total oxygen inventory, and named constants. The engine solves
  the conserving O₂–O₃ partition before evaluating the two laws. The
  optional `reach` reads only `sunlight` and gives the share of the UV
  that gets into a habitat's water, between 0 and 1. It defaults to
  `"sunlight"`. The default geology uses `"sunlight ^ 3"`.
* **Climate** adds the `greenhouse` terms in W/m². A term can read any
  gas in the air by its molecule id, such as `co2`, `ch4`, `n2o`, `nh3`,
  `h2` or `n2`, as its share of the air in bar equivalents, and
  `referenceCO2`. Air `o2` includes ozone. Both `cooling` (W/m²) and
  `deep` (K) read `temperature` in K. By default the game searches for the
  CO₂ pressure that gives `startK`, with every other gas at its starting
  amount. `methane` sets each era's starting methane. Set
  `"initialCO2": {"hadean": 0.12}` inside `climate` to start that era at a
  specified pressure instead. Both are shares of the air. Gases set in the
  [`air` reservoir](#reservoirs) take precedence over both.
  These options only set initial conditions. All starts use the same
  [reference climate for weathering and habitats](../tools/physical-rates.md#climate-and-environmental-feedbacks).
  For each habitat choose a `latitude` in degrees or `"deep": true`.
  The fractions `heat` and `pH` set how much of each change reaches the
  habitat. Use `underIce` for habitats whose base light already includes ice.
  `acidityShift` gives the pH change as a function of `ratio`, the local
  dissolved inorganic carbon relative to its reference level. The global
  fallback uses the square root of relative CO₂ pressure.
* **Ecology** sets the swimming-to-planet conversion. `squareM3` gives
  the local sample volume per square and `bodyUnitMol` gives the amount of
  substance per unit in a cell. `biologyMultiplier` scales how many such
  patches a habitat represents. For example, at 0.1 the same local census
  represents a tenth as many cells globally as at 1. Body inventories
  and total metabolism change together. Local encounter rates, the amount
  of water and the clocks are independent of this setting.
  `swimSecondsPerMyr` sets the pace of the planet during active play.
  At 1.5, 135 seconds of swimming advances the planet 90 Myr. The planet
  keeps going at that rate even if copying stalls. A complete legacy
  configuration without the setting retains its old rate of 1.
  The offline ensemble still advances by 90 Myr per evolutionary turn.
  A full-speed copy takes `copySeconds` of cell time and `doublingHours` of
  biological time. Turnover, plankton collisions and phage transport use
  that conversion. The list `plankton` selects suspended populations.
  `sunlitFounders` sets the number of initial candidates in lit habitats
  for each era. In each habitat the game tries `producers` producers
  and `others` general candidates. For a suspended community the
  `plankton` count replaces `producers`. Each count is a nonnegative
  integer. Dark habitats and later arrivals use their ordinary rules.
  `maintenance` and `maintenancePerMass` set ATP costs. `substrateHalf`
  and `reserveFraction` are fractions of cell storage. `phageLoss` is a
  positive multiplier on the decay rate from `phageHalfLife` in cell seconds.
  It reads local `fit`, `light`, `silt` and `uvReach`, the share of the UV
  above that gets into the water there, and the shared `uv` with the
  constant `modernUV`, so `uv / modernUV` is the UV relative to today.
  `antennaGain` compares the light caught by one antenna unit with the
  light caught by a bare reaction centre per unit of rate. All centres
  share the same light. `photoATPPerPair` is the ATP made per net electron
  pair transferred by a light-driven reaction. The collected energy pays
  for the reaction and the ATP. An idle centre can use its spare capacity
  for cyclic flow, making ATP without releasing products. `cyclicGain`
  sets its yield relative to active centres (1 if omitted). The ATP
  cannot cost more than the light originally available to both chemistry
  and ATP production. These efficiencies are model assumptions. Set `photoATPPerPair` to zero to uncouple
  light harvesting from ATP production.

## Molecule catalogue

[molecules.json](molecules.json) defines each substance once. Both cells
and geology use the same IDs, formulas and atom counts. A mod can patch
the `molecules` table alongside `processes`. The game derives the displayed
formula and element counts from the same `formula` string.

* `name` is the label players see. A label may describe a group. For
  example, **Amino acids** uses alanine for the formula and energy. The
  optional `as` field names the representative in the Guide and tooltips.
  When set, equations in the game and geology map show the class name
  in place of the representative's formula.
  This applies to both cell and geological compounds. The model uses
  iron(III) hydroxide (Fe(OH)₃) for **Rust** and glycolaldehyde (C₂H₄O₂)
  for **Kerogen**.
* Entries with a `slot` participate in cell chemistry. Slot numbers preserve
  the ordering of saved cell stores and seeded reaction webs. Water occupies
  the last slot and has `"unlimited": true` because cells draw it from the solvent. Keep slot numbers fixed.
* Entries without a slot need only `name` and `formula`. They can participate
  in geological reactions without entering the metabolic search. The
  [hematite example](#adding-an-abiotic-reaction) adds one in a mod.

### Cell properties

| Field | Meaning |
|---|---|
| `E` | Atomization energy in MJ/mol at 25 °C. |
| `w` | Width in Å for passage through a membrane channel. |
| `rank`, `root` | Order of compounds in enzyme reactions and optional word used in generated enzyme names. |
| `gas`, `sol` | Gas flag and a pair giving the Ostwald coefficient at 25 °C and temperature dependence in K (Sander 2015). |
| `pKa` | Ionization pKa and direction. A value of 1 means gaining a proton, −1 means losing one. |
| `solid`, `rad` | Flags for a solid or a radical. |
| `quick`, `rich` | Multipliers for mobility and the number of molecules per concentration unit. |
| `look`, `col` | The reference colour is a hex sRGB value. The game colour accepts a D50 CIELAB triple `[L*, a*, b*]` or a hex sRGB override. The solver writes triples. Run `node tools/palette.mjs --write` from the repository root to update the palette. |

### Chemistry assumptions

The lipid pool (`fa`) uses palmitic acid (C₁₆H₃₂O₂) for mass and energy
calculations. It represents both bacterial and archaeal membrane lipids.

The widths use kinetic diameters for small molecules and approximate
volumes for larger ones. A fatty acid can thread its chain through a channel.
Hydrogen crosses membranes quickly and can reach high concentrations in
vent water, so it has both a mobility and a concentration multiplier.

The energy model counts three N–H bonds for ammonia. Palmitic acid adds
fourteen CH₂ links to acetate, each with one C–C bond (0.347 MJ/mol) and
two C–H bonds (0.4125 MJ/mol each). Phosphoric acid contributes one P=O
bond (0.544), three P–O (0.335 each) and three O–H (0.46 each). The AMP
estimate combines phosphate after losing one O–H, ribose and adenine
(15.58 MJ/mol in total) with 0.21 MJ/mol for the two aromatic rings.

Iron uses neutral hydroxide formulas so that reactions can balance with
water, just as sulfate and nitrate use their acids. The ferrous hydroxide
and nitrous oxide energies come from their formation from atoms. The rust
energy models reduction by hydrogen at 0.34 V at pH 7 with millimolar
ferrous iron. Only the amount a cell can dissolve is available for uptake.

## Hydrology

The `hydrology` table in [geology.json](geology.json) sets habitat areas
and circulation independently of the swimming map. The
[physical rate notes](../tools/physical-rates.md#habitat-areas-and-water-exchange)
explain the default estimates.

Try [wider-vents](../mods/wider-vents.json) with `?geology=wider-vents`
or `GEOLOGY_MOD=wider-vents`. The entire patch is

```json
{
  "hydrology": {
    "variables": {
      "vents": "km2(100)"
    }
  }
}
```

This doubles the combined vent area from 50 to 100 km². Both vent
habitats keep half of that area. Open water shrinks by 50 km². With the
same volume of seawater entrained each year, the exchange rate in each
vent habitat drops from 720 to 360 pool volumes per year.

### Habitat settings

The ordered `habitats` table in [geology.json](geology.json) defines each
biome once. It supplies the name, reference temperature `T` in °C, pH,
light, silt, local water and scenery. `rocks` gives the count per square, the
minimum and maximum sizes, and the list of rock types to sample. A
`vent` entry specifies chimney type, probability and local shifts in
temperature and pH. Its optional `enrichment` gives the local plume
increments by compound. It only affects the swimming sample. Global
sources still need a process with a material route.

Use `"rockPlumes": ["ch4", "h2s"]` to show both gases entering a cold
seep. Every entry must be a distinct dissolved compound. The first tints
the sediment around the crack. Each gets its own wisp when geology delivers
it, including products of `flux` reactions such as serpentinization.
Moving the camera never triggers delivery. `outletHeat` adds a local
temperature rise in °C. The spring has a 22 °C rise, the acid pool 40 °C.
The outlets can be swum over and remain visible with the water overlay off.

Two other features redistribute the habitat's water in the swimming game.
Neither sets a minimum resource concentration.

* `"strata": {"above":["o2","no3","no2"],"below":["h2s"]}` separates
  oxidants and sulfide into alternating bands. A compound can appear on
  only one side. Each band's surplus comes from its neighbour's deficit.
* `"brine": 0.6` shifts up to 60% of the nongaseous solutes into narrow
  channels at full local ice cover. Branches share the same inventory.
  At zero ice cover the channels disappear.

An optional `climate.habitats.<id>.liquid` expression gives the fraction
of a basin occupied by liquid. It reads `ice` (local fractional cover) and
`celsius` (local water temperature). The result must be greater than zero
and at most one. For example, `"1 - 0.04 * ice"` freezes up to 2 m of a
50 m layer. Ice and vapour stay in the solvent budget. The remaining water
holds the same solutes in less volume. Changes take effect between accepted
steps. Saved concentrations include the corresponding liquid fraction.

The swimming map derives each biome’s preferences from its reference
conditions after applying mods. Heat runs from 0 at the lowest `T` to 1
at the highest. Acidity runs from 0 at the highest `pH` to 1 at the lowest.
If all habitats share a temperature or pH, that axis is 0.5 for every
habitat. The map uses `sqrt(light)` to distinguish dim waters.

Remove the old `like` field from mods. Changing the reference conditions
or habitat order can change the map for a given seed. Climate changes
during play leave the map in place.

Missing water concentrations fall back to `habitatDefaults.water` and
then zero. Explicit zero overrides a default. Early water uses `early`
where supplied, otherwise the reference amount times `earlyScale` for
that compound (default one). Only the oxic reference then splits the
`nitriteFraction` of nitrate into nitrite. The marine initialization
rules below still apply. `ocean.referenceOxygen` fixes the unit of
dissolved oxygen independently of edits to any habitat.

Give each habitat a matching row in `climate.habitats` and exactly one
entry in either `hydrology.habitats` or `hydrology.column`.
The first table allocates one mixed layer's worth of marine water among
surface and seafloor patches. Inland volumes are additional.

| Field | Meaning |
|---|---|
| `area` | Positive fraction of the ocean surface. Marine areas must sum to one. Inland areas add to the solvent inventory. |
| `marine` | Includes this habitat in `@marine` and in the ocean area budget. |
| `exchangesPerYear` | Annual pool volumes exchanged with the neighbouring ocean layer. Inland waters use zero. The rate input `mixing` converts this to pool volumes per simulation second. |
| `sky` | Includes this habitat in `@exposed`. The default rain and direct gas exchange processes use exposed habitats. |
| `exposure` | Multiplier on direct gas transfer before ice cover. A covered vent exchanges dissolved carbon with bottom water. |

`hydrology.column` lists the remaining ocean habitats by increasing
`bottomMetres`. The first starts at `ocean.mixedMetres`. Each continues
where its predecessor ends, and the final layer (`sea`) ends at
`m3 / oceanArea`. A gap, overlap or volume mismatch fails validation.
For each layer add a matching `reservoirs` pool with `"depth":"column"`.
The same water backs its solver pool, swimming habitat and population.
Add suspended communities to `ecology.plankton`. The map shows depth
bounds. Changing a boundary changes the physical inventory and renewal
time of both adjacent layers.

The default transport path is exposed marine patches ↔ `lower` ↔
`twilight` ↔ `sea` ↔ vent and seep water. Each link is an ordinary
`exchange` process. When adding or removing a layer, edit the connections
too. Each column site's `mixing` uses the upwelling speed divided by that
layer's thickness. Circulation transports gases, dissolved carbon,
nutrients and food. Only `@exposed` waters exchange gases with air.

The numeric fields and `renewalYears` accept numbers or [expressions](#expressions).
They can use any field in `ocean`, `oceanArea` (the ocean's area in m²),
`pi`, and named quantities in `hydrology.variables`. Use `km2(x)` to convert
square kilometres to a fraction of the ocean surface and `sin(x)` with
radians. Variables can refer to one another in any order. Cycles and
unknown names fail at load time.

Change `entrainment` to vary the volume of seawater mixed per volume of
vent fluid, or edit `plumeMixing` to replace the formula. The default
`renewalYears` is the reciprocal of `marineMixing`. It supplies the
`renewal` input to exchange expressions.

## Reservoirs

Define storage in `reservoirs`. Each route names a pool, a boundary or a
specific stock such as `crust.pyrite`. The default model starts with four
kinds of reservoir.

| Type | Contents and units |
|---|---|
| `biomes` | The `site` entry sets one mixed layer as the unit of `depth` (1). `capacity` multiplies the amount held per concentration unit for the listed `clumps`. |
| `pool` | A pool of dissolved or atmospheric compounds. Give a positive `depth`, `column` or `airDepth`. Column depth comes from hydrology. Optional `pH` defaults to the habitat's value or 7. A per-compound `capacity` multiplies the amount held at a given concentration. |
| `inventory` | A set of named, finite `stocks` in moles. Only named stocks can be used as endpoints. |
| `boundary` | An external source or sink. A boundary may also have finite stocks. For example, `crust` supplies unlimited silicate, while `crust.ferrous` supplies finite iron. Set `escape` to true for a one-way loss to space. |

Additional pools start empty. Set concentrations in `initial`, then override
individual compounds with `archean` or `oxic` for a later start. In the required `air`
and `sea` pools these fields override the existing climate and gas equilibrium
initialization. A gas set in `air` also sets the starting climate, and the
waters start in equilibrium with it. Other column layers inherit the resulting `sea` profile
before applying their own overrides, unless they set `initialFrom`.

The stock `water.h2o` tracks water. Its default `initialMol` of
`waterMoles` includes the ocean and inland waters. Use `oceanMoles` for the ocean alone. Saved solvent
totals take precedence. Changing the stock does not resize the water layers.

Water pools can use `initialFrom` to copy a habitat's starting composition
once, before gas equilibration and pool overrides. The default deep sea
uses `open`. The copy is an initial condition and creates no ongoing flow.
At a new start, deep and surface waters use the same scenario phosphate.
Marine habitats with direct air exchange start with dissolved gases in
equilibrium with the initial atmosphere at each site's temperature and pH.
Covered marine habitats start with the deep dissolved inorganic carbon
concentration. Local pH follows the resulting
concentration before the other gases equilibrate. Marine surface fixed N initially
equilibrates with atmospheric ammonia.
At an oxic start the local biome's nitrogen proportions divide this budget
among ammonia, nitrate and nitrite. The deep sea has its own overrides.
Marine food in `habitats` describes the finite organic
stock in a swimming patch, measured in cell units. The same conversion as
living biomass (10 amol per unit in 1 nL per square) gives the starting
bulk concentrations. Founders draw their bodies from this stock. Later
chemistry and ecology determine what's left.

To supply a dark habitat with edible snow, give it an incoming
[`particles` transfer](#expressions) from a habitat with clumped organics.
For example, the default open ocean feeds the lower sunlit layer, then
twilight, then midnight. A cell can intercept a particle in any of these
layers. Wild scavengers can also power digestion with dissolved substrates
and use particles to build the next cell. The receiving patch samples
the delivered mass as drifting flakes, even when it has no residents.
Deleting a transfer removes that source of snow. Local deaths still leave
debris.

`ocean.ferrousStart` sets Hadean deep-water Fe²⁺. Later starts override
it in `reservoirs.sea.archean.fe2` and `reservoirs.sea.oxic.fe2`.
`ocean.sulfateStart` sets initial deep-water sulfate for oxic starts. Both
can be zero. Neither changes mineral solubility. Siderite and vivianite
use `constants.sideritePK` and `constants.vivianitePK` (−log₁₀ Ksp for molar
activities). Iron sulfide uses the dissolution constant and sulfide speciation.
Changing `reservoirs.crust.stocks.gypsum` controls the supply of sulfate
from existing evaporites.

The default [vent H₂ reaction](../tools/physical-rates.md#hydrogen-from-serpentinization)
draws on `crust.ferrous` and `water.h2o` and credits `crust.ferric`.
Set the era's ferrous mineral stock to change the initial supply.
Remove `history.crustOxygenMol` and `history.crustFraction` from older mods.
Replace uses of the former `crust` factor with an explicit stock input
where the supply depends on a mineral inventory.
The submarine fraction of volcanism is always relative to its value at
4.2 Ga. See [the later starts](../tools/goe.md#later-starts) for sources.

A stock can hold one `molecule` or count an `element` across compounds.
With both fields it counts the element in just that molecule. Use
`initialMol` for a common default, or supply `earlyMol` and `modernMol`
for early and oxic defaults. Optional `archeanMol` and `oxicMol` override
the corresponding starting stock. Weathering still uses `modernMol` as
its reference. An optional `capacityMol` limits storage. A stock's
composition must match every compound routed to or from it. For example,
vivianite deposits three Fe per molecule in `crust.ferrous`.

### How material is accounted for

A transfer moves the same quantity between two endpoints, allowing for
different areas and depths. A reaction has one rate for the entire balanced
equation. If one input runs out or a finite stock fills, every term shares
the limit. Include solvent water in the equation. Its default destination
is `water.h2o`.

Use a named boundary for exchanges with the outside world. For example,
hydrogen escape transfers H₂ to `space`. An element-only stock keeps just
the named atoms. When siderite (FeCO₃) goes to `crust.ferrous`, the stock
keeps the Fe and the C and O pass into untracked rock. To retain the
entire mineral for later weathering, give it a stock with
`"molecule": "siderite"`.

The [bulk solver](../js/bulk.js) proposes concentrations for rate laws.
After accepting a substep it carries forward the opening amount plus the
signed transfers. This distinction matters when a pulse flows back out.
An error small relative to the peak can exceed the entire remaining stock.

Before advancing the clock, the planet checks both the total atoms across
pools, cells, finite stocks and boundaries, and the change of **each
compound in each finite pool** against the receipts for that pool. A
credit to the wrong water can pass the atom check but fail the second
check. Both synchronous and worker proposals go through this
[verification](../js/processes.js). A discrepancy beyond numerical
tolerance rolls back the interval, including any earlier subdivisions.

Population records use **cell-minutes** for the time lived by all cells
together. Dividing by elapsed biological minutes gives the mean number
of cells. This must include the surviving original cells and cannot
exceed either habitat capacity or the initial population plus births.
These bounds also apply to a worker's result.

Balanced transfers and a valid mean population can still hide turnover.
A full patch can replace many residents before its food supply falls
to maintenance. The solver subdivides when the birth rate changes
substantially, even if the final growth rate is zero. The
[integration tests](../tests/integration.test.mjs) include a colony with
one resident at both endpoints and five births in between.

When another nutrient limits division, a cell can keep dividing at its
maximum rate while its energy supply falls. The power **above upkeep**
sets how long this can last. While the interval can still contribute
appreciable births, the solver checks changes relative to this surplus.
Near steady upkeep it checks total respiration and the cost of one copy
over the step. It never divides by a vanishing surplus.

For audits, use `pool.amount(i)` for stored quantity per patch and
`pool.holds(i)` for its local slope. At CO₂ pressure $p$, the atmosphere
holds $N_A p$ moles. The equilibrium dissolved concentration used in
gas exchange is

$$c_{\rm eq}(p) = \frac{C_{\rm ref}}{V_{\rm deep}} \sqrt{p/p_{\rm ref}}.$$

The parameters are `climate.airMol`, `climate.carbonateMol` and
`climate.referenceCO2`. The reference volume is the whole column below
the mixed layer. Actual dissolved carbon is the sum of the individual
water inventories. Mixing takes time, so they can depart from equilibrium.
Each reaction reads its local `dic`. Older saves distribute the former
dissolved atmospheric buffer over the column once on load.

This patch adds a water pool and redirects organic subduction to a finite slab.
The slab counts moles of carbon. Each mole of glycolaldehyde transferred
adds two moles of carbon to the slab.

```json
{
  "reservoirs": {
    "basin": {"type": "pool", "depth": 4, "pH": 8, "initial": {"h2": 0.3}},
    "slab": {"type": "inventory", "stocks": {
      "kerogen": {"molecule": "organic", "element": "C", "initialMol": 0, "capacityMol": 1e20}
    }}
  },
  "processes": {
    "organicSubduction": {
      "from": "crust.organic", "to": "slab.kerogen", "compound": "organic",
      "rate": {"type": "flux", "molYear": 5e11}
    }
  }
}
```

All claims on a stock share its opening inventory or free space. Known
maximum rates share a shortage proportionally. Concentration-dependent
claims reserve equal shares of the remaining budget. A reaction stops at
its tightest limit. Only accepted amounts are booked, including across
chemistry substeps. Material deposited in stocks becomes available at the
next planetary step. Solute concentrations change together in the implicit
solve. Cellular water use is still accounted for after that solve.

For older patches, move top-level `stocks` under `reservoirs.crust.stocks`.
Replace a process's `stock` field with the qualified `from`, `to` or
`route` endpoint. Existing game saves retain their crust and water balances.

## Process definitions

Define flows and reactions in the `processes` table. The keys
identify entries for patching. For example, the complete hydrogen escape
entry in the [default model](geology.json) is

```json
{
  "processes": {
    "hydrogenEscape": {
      "from": "air", "to": "space", "compound": "h2",
      "name": "hydrogen escaping",
      "rate": {"type": "firstOrder", "lifetimeYears": 27000}
    }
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
  "reservoirs": {"crust": {"stocks": {
    "reserve": {"element": "Fe", "modernMol": 1e18, "earlyMol": 5e17}
  }}},
  "processes": {
    "hydrogenEscape": null,
    "extraIron": {
      "from": "crust.reserve", "to": "site",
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

* A `site` endpoint expands over `sites`. Use biome IDs from `habitats`,
  groups such as `@vents`, or `@biomes` for every biome. Use `@marine` for
  all ocean habitats, `@exposed` for those open to the sky (including
  inland water), `@surface` for exposed marine water and `@benthic` for
  seafloor patches. `@aboveBottom` selects every habitat except the final
  column layer. Reactions can also run in any global concentration pool.
  Each site may occur once.
* Use `compound` for one chemical. Exchange and first-order transfers also
  accept `compounds` with a list or `all`, `gases`, `nonGases`, and an optional
  `exclude` list. A shared `batch` groups disjoint channels on the same route
  into one solver transfer. Names and batch labels can include `{site}`.
* Use a transfer when a compound moves intact. Use a `reaction` when
  compounds change identity. The solver evaluates kinetic laws at trial
  concentrations. Set `massAction` to true if the law already stops when
  a reactant runs out. Set `report` to `rust` to include it in rust diagnostics.
* A transfer from a stock with positive `modernMol` scales with remaining
  moles divided by that reference. Use `initialMol` for a fixed flux up
  to depletion. Reaction fluxes can name stock inputs explicitly.

Dead cells return their full composition to biome water. Other organisms
can consume the released compounds. In the deep sea, `organicBurial`
credits carbon to the organic stock. Both crust and mantle retain the
separate carbon fractions declared in `components`. Each key names a
representative molecule. Its aliases must have the same atoms per unit
of the stock element. The stock's `molecule` sets the composition of
inherited material. A transfer of this molecule between two component
stocks moves each fraction at the same rate per stock unit. Weathering
uses `componentReactions` to balance the other fractions separately,
sharing one reference rate. A mod that only reacts the reference
molecule can draw on that fraction alone.

In the default model, only the [population callback](#biology-callbacks)
respires dissolved food. A sulfate reducer releases sulfide into its
habitat, where `pyrite`, `rust`, `aqueousSulfide` and other cells can
use it. Each deep layer can sustain a population if the cells can pay
for maintenance and growth. Bottom water buries unconsumed food.
To disable that burial, use
`{"processes":{"organicBurial":null}}`.

### Adding an abiotic reaction

Use compound IDs from [molecules.json](molecules.json). List each species once, including water where needed.
The game finds the smallest whole-number coefficients that balance every
element. It rejects missing species, wrong directions and ambiguous balances.
The same coefficients determine the changes in each pool, the solvent budget
and the amount credited to or withdrawn from rock.

For example, `pyriteWeathering` runs in air with
`"reaction": "h2o+o2+pyrite>fe3+so4"`. The Guide shows the balanced reaction as

**14 H₂O + 15 O₂ + 4 FeS₂ → 4 Rust + 8 H₂SO₄**

The routes send both products to `sea`, take pyrite from `crust.pyrite`
and draw solvent from `water.h2o`. An omitted solute route uses the reaction
site, and omitted water uses the shared solvent. Every abiotic-only species
requires an explicit route. For siderite, `{"co2":"carbon"}` draws CO₂ from
the local water in every biome, including the deep sea.
A local reaction routed to a global pool contributes its area-weighted flux.

Try [metamorphic degassing](../mods/metamorphism.json) with
`?geology=metamorphism`. The Guide shows `organic>ch4+co2` as
**Kerogen → CH₄ + CO₂**. Each mole of glycolaldehyde releases one mole
of each gas into the atmosphere. The mod scales its reference rate of
5 × 10¹¹ mol/yr with submarine activity and the remaining kerogen.
It is disabled by default.

This example mod adds a new mineral and a reaction that turns two units
of rust into one hematite and three waters. It credits two Fe to the
ferric stock. The rate is in units of the product selected by `basis`.

```json
{
  "molecules": {"hematite": {"name": "Hematite", "formula": "Fe2O3"}},
  "processes": {
    "dehydrate": {
      "sites": ["mud"], "name": "hematite formation",
      "reaction": "fe3>h2o+hematite", "basis": "hematite", "route": {"hematite": "crust.ferric"},
      "rate": {"type": "extent", "perStep": "0.001 * fe3"}
    }
  }
}
```

Formulas use element symbols, integer subscripts, single-level groups such
as `(PO4)2`, and optional hydration such as `·8H2O`. Open **Guide → Geological
reactions** to see the resulting equations. Point to a formula to see the
molecule's name. A new mineral such as hematite has no cell store, enzyme
or local concentration field.
Route a mineral to a bare boundary for an external source or destination.
Atom balance alone does not establish whether a reaction runs in nature.
The mod supplies its rate law.

### Rate types

`perStep` uses the solver's simulation second as its time unit. The solver
applies the actual step duration. All rates must be finite and nonnegative.

| Type | Calculation |
|---|---|
| `flux` | Transfer `molYear` moles of a compound or run that many moles of balanced reactions per year. For a reaction, optional `basis` expresses the rate in moles of that species. Distribute over the selected area and multiply by the optional `factor`. |
| `firstOrder` | Multiply the transfer source or the reaction's dissolved or finite-stock `basis` reactant by `perStep`, or use the inverse of `lifetimeYears` times an optional `factor`. |
| `exchange` | Relax toward `equal`, gas `solubility` or CO₂ `carbonate` equilibrium at `perStep`. Compound-specific `overrides` replace both fields. |
| `stockPower` | Scale `molYear` by stock availability and the `driver` concentration relative to `reference`, capped at one and raised to `order`. Extrapolate linearly below `floor`. The `basis` is the mineral consumed. The budget is in moles of the stock element per year. |
| `stockRetention` | The expression `fraction` receives `x`, atmospheric `o2` divided by `reference`. It must give zero when oxygen is absent. Its output is clamped to [0, 1]. The total `molYear` scales with the weatherable stock. A single `flux` from that stock to sites may specify `"unretained": "ferrousWeathering"` in place of its rate parameters to distribute the unoxidised balance. |
| `stockMonod` | Uses the same stock, driver, reference and budget units as `stockPower`. Set `halfSaturation` to a positive fraction or multiple of the reference concentration. For relative concentration x and half-saturation K the rate factor is (1 + K)x/(x + K), reaching one at the reference and tending to 1 + K at high concentrations. |
| `extent` | Use `perStep` in Fe²⁺ concentration units per simulation second for a reaction or mineral. The optional `basis` counts units of one species. Otherwise the rate counts whole balanced reactions. |
| `yield` | Multiply fluid throughput `kgYear` by `molKg` of the selected `product` and a local `factor`. Use a number or `"ventFlow"` to share `ocean.ventKgYear` with plume entrainment. Distribute over the sites' total area. |
| `climateFlux` | Evaluate the CO₂ `molYear` expression for a transfer or a weathering reaction consuming atmospheric CO₂. The bulk solver uses trial CO₂ pressure and the temperature and ice cover at the start of the step. |
| `biology` | Bind a [JavaScript callback](#biology-callbacks) by name using `call`. Each habitat has one population ledger. |

For all three stock laws with `o2` as driver, the modern budget scales
with `constants.erosionPgYear / constants.modernErosionPgYear`. Set these
equal for modern erosion. The shared iron budget applies this factor once,
before oxidation and export.

The optional mineral field `"predict": "vivianite"` helps the solver
choose a trial point near the iron–phosphate saturation boundary. The
`perStep` expression still determines the actual rate. Remove the hint with
`"predict": null` when changing that boundary.

For several first-order reactions with the same rate law and routing, use
`reactions` in place of `reaction` and `basis`. Each key names a dissolved
reactant to use as the basis for its equation. The solver balances and
limits each equation separately. For example, this mod gives H₂ and
CH₄ the same reference lifetime in air. It removes their original rules
so each gas is charged once.

```json
{
  "processes": {
    "hydrogenOxidation": null,
    "methaneOxidation": null,
    "oxidation": {
      "sites": ["air"],
      "massAction": true,
      "reactions": {"h2": "h2+o2>h2o", "ch4": "ch4+o2>co2+h2o"},
      "rate": {"type": "firstOrder", "perStep": "yearsRate(10) * gasOxidation"}
    }
  }
}
```

### Expressions

Use numbers, parentheses, `+ - * / ^`, unary minus, `exp`, `log` (natural),
`log10`, `sqrt`, `tanh`, and two-argument `min` and `max`. Expressions are limited to 1024
characters. The parser permits only the variables and functions for that
context. Numeric entries in `constants` are available to chemistry, exchange
and climate rates.

* History uses `ageMa` in millions of years before present. The default
  `land` curve has a 2400 Ma midpoint and 20 Myr smoothing time.
  `luminosity` is the Sun's brightness relative to today. It warms the
  climate and also scales the light that reaches life. The habitat `light`
  values are the light at 1.7 Ga, so habitats get `luminosity(ageMa) /
  luminosity(1700)` of them.
  `incidentUV` is a nonnegative expression for incoming ultraviolet light
  relative to today. It defaults to `"1"` independently of total luminosity.
* A `flux` may specify positive `weights` by habitat ID beside `sites`.
  Each site's fraction is its area times its weight divided by the sum of
  those products. Unlisted sites weigh one. The `factor` then applies
  at each destination. This lets several outlets share one source.
* A `flux` can bind opening stock balances to variables in its `factor`
  with `"inputs": {"kerogen": "crust.organic"}`. Values are in stock moles.
* Supply factors read `ageMa`, `temperature` (K), `ice`, atmospheric `o2`
  and `co2`, volume-weighted `sulfate` below the mixed layer, submarine
  fraction relative to the Hadean start `sea`, and `ventActivity` (that ratio
  at a vent and one elsewhere).
* Supply factors and local reaction and transfer rates can use `exposedLand`,
  the subaerial share relative to the present times the ice-free fraction.
  `receivingVolume` in a kinetic expression gives the volume in m³ covered
  by the process at the local layer depth.
  `bottomVolume` gives the volume of the final layer and `oceanVolume`
  gives the whole ocean. Lifetime expressions can also use `deepVolume`
  for the entire column below the mixed layer. A first-order reaction
  based on a finite stock with a modern reference can use `modernMol`
  in its lifetime. This reads the reference in the stock's own units.
  The engine multiplies the resulting rate coefficient by the current
  amount of the reactant. See `basaltOxidation` for an oxygen-dependent
  example and `sulfate` for weathering at a constant fractional rate.
* A `firstOrder` transfer from `site` to a named habitat can select
  `"phase": "dissolved"` for runoff or `"phase": "particles"` for
  settling. Use `"compounds": "clumps"` to follow the site's storage list.
  For capacity $C$ the two shares are $1/C$ and $1-1/C$. Only clumping
  compounds can settle. Omitting `phase` moves the entire inventory at the
  given rate. Water-to-water `exchange` also accepts `"phase":"dissolved"`.
  The swimming view samples incoming particles from the accepted ledger.
* The rate expression can read `liquid`, the current liquid fraction,
  and `thaw`, the fractional expansion since the previous solve divided
  by the upcoming step duration. `targetArea` is the receiving habitat's
  share of ocean area for a first-order transfer. `footprint` is the
  fraction covered by the sites of a local process. See `hotSedimentation`
  and `sedimentHeating` for examples.
* Exchange reads the site's deep-water exchange rate `mixing` per simulation
  second and its sky visibility `sky` (0 or 1). Other inputs are the open
  ocean renewal time `renewal`, `gasVelocity`, `exposure`, `iceExposure`
  and the gas ionization multiplier `dissolved`. The default rain transfer
  divides its rate by `rainArea`, the exposed area relative to the ocean.
* Climate fluxes read `temperature`, `deep` (both K), `pressure` (CO₂ in bar),
  `ice` and `exposedLand`. The reference inputs `temperature0`, `deep0`,
  `pressure0` and ice-free share `free0` come from one climate calculation
  at full solar luminosity, `climate.referenceCO2` and zero CH₄ and N₂O.
  A fully frozen reference uses one for `free0`. Change `constants.referenceCarbon`
  for volcanic supply and `constants.weatheringMolYear` for the independent
  silicate weathering rate at reference conditions.
* Atmospheric `o2` stores the combined O₂ and O₃ inventory in O₂ equivalents.
  The [oxygen–ozone balance](../tools/physical-rates.md#oxygen-ozone-and-shared-uv)
  gives all habitats the same `uv` below the ozone layer. Multiply by
  `uvReach` for the share that gets into a habitat's water, which is
  `photochemistry.reach` of its `sunlight`. Both cover depth and ice but
  not the Sun's brightness, since incident UV is set apart from luminosity.
  Use `incidentUV` above the layer.
  For oxygen-dependent gas oxidation, `uv / modernUV * oxygenAvailability`
  gives the rate relative to modern air at the same gas concentration.
  The default `oxygenAvailability` is `freeOxygen / freeToday`, so doubling
  free O₂ at fixed UV doubles the rate. The solver recalculates both
  factors from the atmospheric oxygen in each trial, even in water reactions.
* Kinetic expressions read compound IDs in local simulation units, `pH`,
  `depth`, `sunlight`, `uvReach`, `airOxygen`, `dic`, `sulfideIons`, `carbonateFraction`,
  `phosphateFraction` and `oxygenEquilibrium`. See the default expressions
  for saturation constants, conversion factors and thresholds. Use
  `yearsRate(years)` for an inverse lifetime, `ironRate` or `nitrogenRate`
  for mol/year conversions and `clamp01` for fractions. Legacy helpers
  `shade(o2)` and `oxidation(o2)` evaluate the new balance at unit incident
  UV for an explicit atmospheric inventory.

The [molecule schema](molecules.schema.json) and [geology schema](geology.schema.json)
describe the two default files. Run
`GEOLOGY_MOD=your-name node js/geology.js` to check a merged model.
The [process compiler](../js/processes.js) binds the formulas to the solver.
New cell stores, equilibrium functions and rate types require code.
Check custom transfers for elemental and redox balance and test numerical
stability. The [physical rate notes](../tools/physical-rates.md) document
the assumptions behind the defaults.
