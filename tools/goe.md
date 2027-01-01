# Planetary transport and biological calibration

## Gameplay time

Every 0.5 Myr update, including the opening, has a 7,500 ms benchmark
limit. The game still advances 0.5 Myr in 750 ms of swimming at the
default speed. Each history records wall time in
`stepMs`, including every retry, chemistry subdivision, assay refresh
and any evolution due at the end of that interval.
`openingMs` and `worstPlayMs` report the first and slowest subsequent
intervals separately. `setupMs` measures world construction and settlement
before the first update. Setup, snapshots and file output fall outside
the limit. Headless timing excludes rendering and browser worker messages.

One overrun fails the run. The ensemble's `passes` requires the chemistry
targets and every step of every world on time. `runtime` lists slow and
unmeasured histories. The analyser rechecks saved times against the
current limit. Histories without timings still give chemistry statistics
but cannot pass the benchmark. The `realtime` field indicates compliance
with the benchmark. Timing never changes simulation rates.

## Phosphate retention on settling iron

This historical run used 14 biomes and the strict endpoint detector.

**All three starts pass the [median checks](#timing-and-atmospheric-oxygen).**
The run at [`b63c2a8`](https://github.com/TetraspaceW/prokaryote-stage/commit/b63c2a8)
used 21 seeds per start. All 63 histories reached 1.7 Ga with no skipped
chemistry. Every world entered the 1–20% PAL range at some point. PAL is
the present atmospheric inventory of oxygen.

The two older starts target a rise at 2.33 ± 0.10 Ga and sulfate below
25 µM at 2.5 Ga. For persistence, the target is at least 90% of the time
at 1–20% PAL from 2.22 Ga to 1.7 Ga, or from 2.2 Ga for the youngest
start. Typical O₂ is the median after the rise window ends, or across
the whole history for the youngest start.

| Start | Median GOE | Deep sulfate at 2.5 Ga | Typical O₂ | Late time in range | O₂ at 1.7 Ga | Passed all checks |
|---|---:|---:|---:|---:|---:|---:|
| Hadean, 4.2 Ga | 2.3575 Ga | 0.593 µM | 8.67% PAL | 98.27% | 7.51% PAL | 12/21 |
| Neoarchean, 2.8 Ga | 2.3565 Ga | 0.441 µM | 6.29% PAL | 100% | 9.06% PAL | 15/21 |
| Paleoproterozoic, 2.2 Ga | — | — | 2.84% PAL | 94.70% | 4.69% PAL | 17/21 |

Each measurement has its own median. For persistence, rank the fraction
of the late interval each world spent in range. The middle Hadean world
by duration was seed 04, with 511 of 520 Myr in range. The middle world
by GOE date was seed 02. It spent 100 Myr above the upper limit.

| Start | Earliest to latest GOE (Ga) | Middle half (Ga) | Early / in window / late | In range ≥90% of the time | Ended in range |
|---|---:|---:|---:|---:|---:|
| Hadean | 2.441–1.9075 | 2.393–2.2645 | 1 / 17 / 3 | 17/21 | 18/21 |
| Neoarchean | 2.4525–2.1985 | 2.385–2.335 | 2 / 16 / 3 | 19/21 | 21/21 |
| Paleoproterozoic | — | — | — | 17/21 | 21/21 |

Dropping seeds 01–03 used in the pilots still gives passing medians
in all three starts. The two median dates move to 2.3635 and 2.355 Ga.
Time in range becomes 98.80%, 100% and 94.20%, respectively. Each group
also passes after omitting any one seed. These checks measure sensitivity
to the sampled worlds. They do not measure geological uncertainty.

### What the medians miss

- **Oxygen before the rise.** Median O₂ was 4.26 × 10⁻⁹ PAL over
  3.5–2.7 Ga for Hadean starts and 8.84 × 10⁻⁹ PAL over 2.8–2.7 Ga for
  Neoarchean starts. In the 90 Myr immediately before the selected rise
  windows, the medians were 1.96 × 10⁻⁸ and 2.70 × 10⁻⁸ PAL. Three and
  five worlds respectively exceeded 10⁻⁶ PAL in that second comparison.
  The detector can pick a later rise. Hadean seed 18 first entered the
  target range at 2.3675 Ga but its selected rise dates to 1.9075 Ga.
- **Late losses.** Hadean seeds 07 and 19 ended below 10⁻⁶ PAL. Seed 19
  still spent 92% of the late interval in range. The endpoint check
  catches this failure.
- **Youngest start.** All 21 worlds began at 10% PAL and fell below
  1% PAL within 3.5 Myr. The median time below 1% was 26.5 Myr. All
  recovered by the end, but only nine stayed in range throughout the
  final 410 Myr.
- **Nitrogen.** Median final deep nitrate was 32.7, 33.8 and 17.2 mM
  in table order. These concentrations remain very high compared with
  [modern bottom water](https://repository.library.noaa.gov/view/noaa/60602/noaa_60602_DS1.pdf#page=68)
  [@Garcia2024, Fig. 3.6]. The nitrogen cycle needs separate validation.

### From the baseline to the new feedback

Rerunning the merged model (`664890b`, Node 26.15.0) reproduced the
[baseline medians](#oxygen-across-63-worlds) for all three starts.
In the Hadean start most histories spent too little time at 1–20% of
modern oxygen. Seed 19 never entered that range. Seed 03 reached
38.9% PAL, yet no 90 Myr gain larger than 10⁻⁶ PAL held its endpoint for
the following 90 Myr. The same was true of seeds 12, 19 and 20. The
[date detector](#timing-and-atmospheric-oxygen) counts even those tiny
gains. The diagnostic cutoff plays no role in scoring.

The first repairs changed how cells spend resources when water gets
poorer than in their assay. They pay upkeep and make daughters before
trying to match the measured waste stream. The solver also handles
oscillations at the boundary between two feeding regimes. With just
these repairs, seeds 01–03 spent a median 47.7%, 69.2% and 82.4% of
the late interval in range across the three starts, respectively.

The new feedback uses **local dissolved oxygen**. More oxygen lets
settling rust retain more of its phosphate. That leaves less for growth
and can slow further oxygen production. In low oxygen, more phosphate
stays available. This uses the same [retention fraction](physical-rates.md#iron-and-phosphate-burial)
as apatite formation and sedimentary nucleotide breakdown. No organism
or geological process reads the target oxygen level or date.

### Choosing the settings

All three starts share the same [geology](../data/geology.json). In
the following trials, exposed land supplies 20 Gmol of reactive P per
year at reference exposure, down from 28. The whole-ocean reference
time for burial of uneaten food falls from 4,125 to 2,000 years.
Both are [scenarios based on modern budgets](physical-rates.md#iron-and-phosphate-burial).
The biological multiplier changes how many cells a patch represents
globally. One copy still takes at least 12 biological hours.

The pilots used seeds 01–03 in each era. The last row shows the same
three seeds from the full run. Each percentage in the last three
columns is the median fraction of the late interval spent in range.

| Biology multiplier | P retained at zero O₂ | Hadean | Neoarchean | Paleoproterozoic |
|---:|---:|---:|---:|---:|
| 0.15 | 25% | 96.8% | 98.9% | 89.1% |
| 0.20 | 10% | 85.1% | 98.7% | 98.4% |
| 0.15 | 10% | 80.8% | 100% | 96.8% |

The first pilot missed the youngest start's persistence target. The
second missed the oldest start's timing and persistence targets. The
full run therefore pairs **0.15 with 10%** (`anoxicPReleaseRatio = 9`).
On seeds 01–03 that comparison changes only the retention ratio relative
to the first pilot and only the biological multiplier relative to the second.
Expanding from three to 21 Hadean worlds moved the median time in range
from 80.8% to 98.27%.

### Reproducing the calibration

Run [the batch tool](compute.md) on the model at `b63c2a8` with
`--era all --count 21`, no geology mod and the default shallows home.
Each generation spans 90 Myr, with a shorter final generation to end
exactly at 1.7 Ga. Chemistry and oxygen samples are spaced 0.5 Myr apart.
The two pilots and the full run used Node 26.7.0. Nine completed
histories were reused after a pause. The input snapshot and all nine
histories were checked byte for byte. Runtime differences can change
individual trajectories. Compare ensembles using the same seeds.

## What the simpler population model keeps

One cell calculation now supplies a diet for each local lineage at the
start of a [chemistry step](physical-rates.md). All the lineages sharing
the water compete for the same finite supply. As the water changes, the
solver adjusts how many cells can feed. The next step can change their diet.

The following baseline experiments used the original simplified geology
and the shallows as home. The short [integration checks](../tests/integration.test.mjs)
exercise competition, starvation and oxygen transfer through the
atmosphere. See [running planetary batches](compute.md) for timing and
commands.

### Oxygen across 63 worlds

The simplified model (`67864d3`, Node 24.22.3) finished all 63 histories
without skipping chemistry. Every history showed habitats losing and
regaining life in the regular snapshots. In 53 worlds atmospheric oxygen
fell below 1% of today's inventory after reaching that level. Of those,
52 recovered. Only six worlds passed every applicable calibration check.

| Start | Median rise | Dates in range | Sulfate at 2.5 Ga | Typical O₂ | Late time in range | O₂ at 1.7 Ga | Individual passes |
|---|---:|---:|---:|---:|---:|---:|---:|
| Hadean, 4.2 Ga | 2.1765 Ga | 5/21 | 0.039 µM | 11.31% | 31.7% | 22.91% | 0/21 |
| Neoarchean, 2.8 Ga | 2.296 Ga | 12/21 | 0.363 µM | 14.21% | 59.2% | 19.90% | 5/21 |
| Paleoproterozoic, 2.2 Ga | — | — | — | 4.23% | 81.8% | 9.13% | 1/21 |

Each measurement column reports a separate median. The two older starts
target a [sustained rise](#timing-and-atmospheric-oxygen) at 2.33 ± 0.10 Ga
and deep sulfate below 25 µM at 2.5 Ga. Typical oxygen is the median
from the endpoint of the selected rise, or over the full youngest
history. Typical and final oxygen should each be 1–20% of today's
atmospheric inventory. The youngest start also checks initial oxygen.

The target for time in that range is at least 90% of 2.22–1.70 Ga,
or 2.20–1.70 Ga in the youngest start. The scorer takes the median
among worlds that entered the range. Only Hadean seed 19 never entered.
All 21 youngest worlds finished in range, but the median longest dip
below it lasted 91 Myr. None of the three groups met every median target.
The final snapshot in just two of the youngest worlds still showed
lineages with the oxygen-consuming reactions counted by `aer`. All
21 had them earlier. The atmospheric level alone says little about
which metabolisms are present.

### From a gene to a change in the air

In 16 of 21 Hadean worlds, the first populations seen carrying the
water-splitting photosystem had acquired it through mutation in a
resident lineage. In the other five it appeared in a new branch of
the family tree. The game records carriers every 30 Myr. A short-lived
carrier can disappear between snapshots.

In Hadean seed 04, descendants of a soda lake population gained a
water-splitting photosystem at 90 Myr. The old cells were still using
sulfide. At 219.5 Myr the population finished replacing them and the lake
began releasing oxygen. No other local population could produce it then.
Atmospheric oxygen first reached 1% of the present inventory at
1,985.5 Myr. The initial release, the later crossing and the date assigned
by the rise detector measure different events. Many populations had
changed by the time the atmosphere crossed that threshold.

In 19 worlds this photosystem also supplied the first net release of
oxygen by living populations. Two worlds found other routes first.
In seed 01 a soda lake population converted nitrate to nitrite and
oxygen. In seed 18 a population in the shallows released oxygen while
reducing iron. These are hypothetical pathways generated by the game.

### A planet with and without life

In Hadean seed 01 oxygen first reached 1% of today's inventory at
2.2145 Ga. Life was already affecting the climate at 2.43 Ga.
With settlement enabled, the model had a mean surface temperature
of 14.52°C and ice covered 0.2% of the surface. With settlement
disabled, the same planet was
at 13.30°C with 0.9% ice. The inhabited world had more atmospheric
CO₂ at this point. By 1.7 Ga, its deep water contained less than
0.001 µM ferrous iron, compared with 136 µM without life.
This comparison changes the whole biosphere at once.

### Why keep several lineages per habitat?

Seeds 01–03 in each era ran under five conditions. Each had a
normal control, one run without virus encounters, one without
colonisation of occupied habitats, one without splitting, and one
without splitting or resident mutations. Empty habitats could be
recolonised in all five.

* Blocking colonisation of occupied habitats lowered the mean count
  of local populations in all nine pairs. The median loss was 74.
  Mean occupancy changed by less than one habitat in every pair.
* Suppressing virus encounters reduced the share of occupied habitats
  with multiple lineages in all nine pairs. The median drop across
  histories was 12.5 percentage points.
* Without splits, all nine worlds supported fewer local populations.
  Disabling mutations in resident lineages as well reduced time in
  the late oxygen range in eight of those nine worlds. One tied.

These comparisons include all the later changes in who survives and
which random choices are made. The effect on final oxygen could go
in either direction for each intervention.

### Sensitivity to step length

In Hadean seed 03, both the usual 0.5 Myr chemistry step and the shorter
0.25 Myr step first showed a water-splitting photosystem in the snapshot
at 300 Myr. In the usual run the atmosphere later reached 38.9% of
today's oxygen. The shorter-step run stayed below one millionth of
today's oxygen throughout. It ended with 59 local populations carrying
the photosystem. Final deep nitrate differed too, at 157 mM and 36.5 µM
respectively. The time step can affect whether oxygen ever accumulates.

### Running the simplified model

For a single populated opening, run
`node tools/planet.mjs --era oxic --seeds hadean-01 --seconds 15`.
To score all three eras, use
`python3 tools/batch.py --local --era all --out results/simplified`
with a fresh directory. Full histories can take hours.

The following calibration used an earlier version of the model.

## Three starting eras under one calibration

In the earlier model, all three groups of 21 worlds met their median targets in
[`9282ba9`](https://github.com/TetraspaceW/prokaryote-stage/commit/9282ba9301bea259477b878025e899a609059053).
The two older groups reach very similar oxygen levels by 1.7 Ga. Starting
directly at 2.2 Ga gives a different trajectory, with a large early drop
in oxygen and a lower final level.

| Start | Median GOE | Sulfate at 2.5 Ga | Typical O₂ | Time in range | O₂ at 1.7 Ga | Individual passes |
|---|---:|---:|---:|---:|---:|---:|
| Hadean, 4.2 Ga | 2.379 Ga | 13.65 µM | 12.79% | 100% | 14.24% | 21/21 |
| Neoarchean, 2.8 Ga | 2.366 Ga | 0.331 µM | 12.09% | 100% | 14.61% | 21/21 |
| Paleoproterozoic, 2.2 Ga | — | — | 3.00% | 92.3% | 4.98% | 16/21 |

Oxygen percentages refer to today's atmospheric oxygen inventory (PAL).
Each column reports a separate median except the last, which counts
worlds meeting every applicable check together. The youngest start
postdates the GOE and sulfate checkpoints.

* **Typical oxygen** is each world's median after the endpoint of the
  selected rise, then the median across worlds. The youngest start uses
  its full history.
* **Time in range** ranks worlds by the fraction of the late interval
  spent at 1–20% PAL. All 63 worlds entered the band at least once.
  All 42 older worlds stayed in range throughout 2.22–1.70 Ga.
  In the youngest group, seed 09 is the middle world at 461.5 of
  500 Myr. The pointwise median curve spends 94.1% in range, since
  different worlds supply the median at different times.

### How much of the date comes from geology?

All 42 dates fall inside the 2.43–2.23 Ga target. The Hadean group spans
2.3845–2.354 Ga, with the middle half at 2.3805–2.378 Ga. The Neoarchean
group spans 2.371–2.356 Ga, with the middle half at 2.368–2.365 Ga.
Using the largest held rise anywhere in the run changes the first median
by 0.5 Myr and leaves the second unchanged.

The data prescribe a rise in the subaerial fraction of volcanism from
0.2 to 0.7 around 2.4 Ga. The [model](../js/planet.js) also uses that
fraction as a proxy for exposed land. As it rises, vents supply less H₂
and rivers can supply more phosphorus. Both can favour oxygen accumulation.
The date of that change is a [scenario assumption](physical-rates.md#climate-and-environmental-feedbacks).

Changing only the midpoint of `history.land` from 2400 to 2300 Ma delayed
the GOE by **94.5, 101 and 104 Myr** in Neoarchean seeds 01, 02 and 03.
Those dates closely follow the input. This small paired experiment
cannot separate the effects of the different processes that use it.

### What the medians leave out

* **Pre-GOE oxygen.** Median oxygen was 1.76 × 10⁻⁷ PAL over 3.5–2.7 Ga
  in Hadean histories and 1.11 × 10⁻⁸ PAL over 2.8–2.7 Ga in Neoarchean
  histories. In the 90 Myr immediately before the selected rise windows,
  the medians were 6.34 × 10⁻⁶ and 3.66 × 10⁻⁸ PAL. Individual medians
  exceeded the 10⁻⁶ PAL reference in that later interval in 18/21 and
  0/21 worlds, respectively. These measures are separate from dating.
* **Paleoproterozoic drawdown.** All 21 worlds started at 10% PAL and
  fell below 1% PAL within 4.5 Myr. In the first 90 Myr the median
  time below the limit was 38.5 Myr, and the median of individual
  minima was 4.36 × 10⁻⁷ PAL. During the remaining 410 Myr, 17/21 worlds
  stayed in range the whole time. Both intervals count in the score.
* **Opening oxygen budget.** In replays of the first 5 Myr of all 21
  Paleoproterozoic seeds, median net cell production was 1.12 Tmol O₂/yr.
  Net chemical consumption was 1.84 Tmol O₂/yr. Oxidation of ferrous
  minerals, dissolved iron, H₂ and pyrite together accounted for
  83–85% of that demand in each seed. These rates use accepted reaction
  extents and cell fluxes summed across air and water. Each replay
  reproduced all 11 oxygen samples in its original 5 Myr interval.
* **Nitrogen.** Final deep nitrate reached medians of 69.5, 61.2 and
  22.0 mM in table order. For scale, modern bottom water averages about
  [30 µmol/kg](https://repository.library.noaa.gov/view/noaa/60602/noaa_60602_DS1.pdf#page=68)
  [@Garcia2024, Fig. 3.6]. Integrating the lightning laws on saved
  concentrations gives roughly as much fixed nitrogen as the net nitrate
  increase. This estimate cannot distinguish gross production from
  recycling. The nitrogen cycle needs separate validation.

### Settings and reproduction

We varied three [settings](../data/README.md#calibration-controls) shared
by every start. Each swimming cell represents 0.1× the reference number
of planetary cells. Rock exposure at reference stock is 12 Pg/yr and
volcanic H₂S delivery to water at reference activity is 10 Gmol/yr.
The anoxic phosphorus feedback returns three phosphates for each one
retained from buried nucleotides. The 12-hour minimum doubling time and
the geological clock stay fixed.

Initial communities differ by era. In sunlit plankton habitats,
`ecology.sunlitFounders` offers eight producer lineages and six general
candidates at 2.2 Ga, and one producer and seven general candidates in
each older start. Local water, competition and infection determine which
lineages establish. Later colonisation uses the same rules in every era.

The runs used Node 26.15.0, the unmodified geology, home `shallows`,
seeds `hadean-01` through `hadean-21` and 0.5 Myr chemistry steps.
All reached 1.7 Ga without skipping chemistry. The totals include the
three pilot seeds per start. Restricting the comparison to seeds 04–21
alone still passes in every era, as does leaving out any single seed.
These are sensitivity checks on the same sample.

To run a pilot and then expand it, use two new output directories.

```sh
python3 tools/batch.py --local --era all --count 3 --jobs 8 --out results/pilot
python3 tools/batch.py --local --era all --jobs 8 --reuse results/pilot --out results/ensemble
```

To repeat the separate timing experiment, use this temporary
[geology mod](../data/README.md) as `mods/later-land.json`.

```json
{"history":{"land":"0.2 + 0.5 / (1 + exp((ageMa - 2300) / 20))"}}
```

```sh
GEOLOGY_MOD=later-land python3 tools/batch.py --local --era archean --count 3 --jobs 3 --out results/later-land
```

## Timing and atmospheric oxygen

The sulfate and oxygen calibration uses `hadean-01` through `hadean-21`
for each of the three starting eras. Historical comparisons below also
include seeds 106–126 and separate validation seeds for later starts.
The clock advances one Myr per simulated second from 4.2 to 1.7 Gya.
After 27 generations of 90 seconds, the final interval lasts 70 seconds.

[Event selection](goe.mjs) dates the first substantial, sustained rise in
each history. A brief dip used to disqualify even a very large rise. That
could leave a tiny fluctuation as the only qualifying event. We now
measure how much of each increase the surrounding record supports.

1. Consider each 90 Myr rise from sample **A** to sample **B**. Require
   another 90 Myr of observations after B. For the baseline, take the
   higher of A and the level at or below which 90% of the preceding samples
   lie. For the new level, take the lower of B and the level at or above
   which 90% of the following samples lie. Subtract the baseline from the
   new level and keep positive differences.
2. Find the first such difference at least one tenth as large as the
   largest in that history. This excludes small precursors.
3. Starting with that window, take the largest qualifying gain whose window
   starts by the end of the first window. This allows a step or ramp to
   finish without following a chain of overlapping windows to a later rise.
   Date the midpoint of the selected window. The earliest wins a tie.

At 0.5 Myr spacing the baseline uses the 180 samples ending at A, or
all available samples through A if the record is shorter. The follow-up
uses the 180 samples strictly after B. Trim at most one tenth of the
observations on the relevant side, rounding down. For a full window use
the 19th highest value before and the 19th lowest after. If O₂ rises
from zero to 10, then fluctuates between 8 and 9 with a few brief dips,
the supported rise can be 8. A single spike that returns to zero earns
no gain. A short drop in an already oxygenated atmosphere cannot by
itself create a new rise.

Both 90% support and one order of magnitude are modelling choices.
A later sustained gain more
than ten times larger can still displace an earlier one. No fixed oxygen
concentration, geological age or other world's history enters selection.
The target of 2.33 ± 0.10 Gya applies only after dating. Even trace gains
can qualify in an anoxic history, so the [ensemble report](ensemble.mjs)
separately quantifies abundance.

The CSV reports the supported gain in `supportedRisePAL` and the raw B − A
change in `risePAL`. The ratio `persistentShare` compares the supported gain
with the largest raw gain that had a complete follow-up. The endpoint,
first drop, post-event median and late persistence still use unmodified
samples. The coarse 30 Myr series has its own `snapshotMa`.

The former strict test required every sample for 90 Myr to stay at or
above B. Its first substantial rise is available as `strictMidpointMa`
and `strictRisePAL`, and its largest as `largestHeldMidpointMa` and
`largestHeldRisePAL`. The separate `toEndMidpointMa` diagnostic requires
the exact endpoint to hold through the last observation.

One present atmospheric level (PAL) is today's atmospheric oxygen.
The scenario target of **1–20% PAL** corresponds to about 0.21–4.2%
of a one-bar atmosphere. [Liu et al. (2021)](https://doi.org/10.1038/s41467-020-20484-7)
estimated about 1.6% PAL for much of the Proterozoic.
[Holland (2006)](https://doi.org/10.1098/rstb.2006.1838) estimated a rise
to 0.02–0.04 atm (roughly 10–19% PAL) during 2.45–1.85 Ga. The abundance
during the event itself [remains uncertain](https://doi.org/10.1038/s43247-026-03518-8).
The inclusive range is a modelling choice. Earlier runs reported below
used the previous upper limit of 10% PAL unless otherwise stated.

The Paleoproterozoic start at 2.20 Ga uses **10% PAL** as its initial
atmospheric inventory. The exposed ocean equilibrates with this air.
Deep water starts anoxic and iron-rich. Oxygen can rise or fall immediately.
The two older starts still begin with no atmospheric oxygen, and saved games
keep their own inventories.

For each world, measure the median O₂ from the end of its selected rise
through 1.7 Gya, including both endpoints. The ensemble passes the
abundance check if the median of these values and the median at 1.7 Gya
are both in the band. A world without a qualifying event has no post-event
median. Its final O₂ still counts. The report also lists the actual worlds
at the middle date ranks and counts how many individual histories meet the
timing and both O₂ abundance criteria.

For persistence, include a world if **any recorded sample** in its full
history was in the 1–20% PAL band, including the starting sample. A trace
rise alone does not count. A jump from below to above the band with no
sample inside it does not count either. This filter applies only to
persistence. GOE dating, abundance, final oxygen and sulfate keep their
original populations.

For each eligible world, measure its fraction of time in the band from
2.22 to 1.7 Gya (2.20 to 1.7 Gya for the Paleoproterozoic start). A world
that oxygenated earlier and then collapsed can therefore score zero.
Rank these fractions and require their **median to be at least 90%**.
For an even count, average the two middle durations before dividing by
the interval length. The check fails if no world qualifies. The median
at **1.7 Gya must still be in the band** across all worlds. The 90%
tolerance allows up to 52 Myr out of range, or 50 Myr for the younger
start.

Samples represent half a Myr each except for the first and last in the
window, which represent a quarter Myr each. The CSV records each world's
`everInBand`, `timeInBandMyr`, fraction and longest excursions. In the JSON
report, `abundance.persistenceRanking` lists the eligible seeds in ascending
order. The report also lists exclusions in `neverInBand`, the median
duration in `medianTimeInBandMyr` and the score in `medianFractionInBand`.
`worldsPersistentAtEnd` counts worlds meeting both the time and endpoint
criteria individually.

The median O₂ curve can switch worlds between samples. Its time in range
(`medianCurveFractionInBand`), longest dip and overshoot, and continuous
coverage (`medianAlwaysInBand`) remain diagnostics. Older reports below
used the curve for persistence unless otherwise stated.

### Archean sulfate

For each Hadean and Neoarchean ensemble, median **deep-ocean sulfate
at 2.5 Gya must be below 25 µM**. Exactly 25 µM fails. This is
a modelling tolerance of ten times the upper bound inferred by
[Crowe et al. (2014)](https://doi.org/10.1126/science.1258966).
Use the exact checkpoint after 1,700 Myr of Hadean simulation or
300 Myr of Neoarchean simulation. The 2.8 Gya measurement remains a
diagnostic. The Paleoproterozoic start postdates this test.

The ensemble report gives the measured median and count below the limit
in `archeanSulfate`. The CSV records each prediction in `archeanSulfateUM`.
`abundance.oxygenTargetsMet` reports the oxygen checks separately.
`abundance.medianTargetsMet` requires oxygen and all applicable reservoir
checks. Hadean and Neoarchean archives missing the 2.5 Gya measurement
cannot pass. Sulfate does not enter GOE dating or individual oxygen counts.

## Earlier calibrations

The following experiments used different model versions. Each section
records the assumptions and targets in use at the time.

### Calibration with sedimentary sulfate reduction

This historical fit used **178× biological throughput** and a background
reaction that converted dissolved food, sulfate and buried ferric iron
directly into pyrite and other products. It predates the current
[biological clock](#standing-biomass-and-geological-turnover) and
[population-dependent sulfate reduction](physical-rates.md#sedimentary-sulfate-reduction).
The table cannot be used to judge the current model.

The following calibration predates the iron and phosphate changes in
`b1369af` and the adaptive planetary steps. At 178× all three ensembles
met their applicable median targets in that earlier model.
Each uses 21 histories, home `shallows`, the normal 0.5 Myr step and a
final sample at 1.7 Ga. There were no skipped chemistry steps. The sulfate
column gives the median at 2.5 Ga and the count below 25 µM. All O₂ columns
are percentages of present atmospheric oxygen. The last column gives the
range of the cross-world median from 2.22 Ga through the end. For the
Paleoproterozoic start, both the post-event and persistence columns cover
the full 2.2–1.7 Ga history.

| Start | Median GOE (Ga) | Early / in window / late | Sulfate (µM) | Post-event O₂ | Final O₂ | Late O₂ range |
|---|---:|---:|---:|---:|---:|---:|
| Hadean | 2.421 | 8 / 11 / 2 | 0.130 (19/21) | 2.27 | 2.07 | 1.542–3.374 |
| Neoarchean | 2.4235 | 10 / 9 / 2 | 0.976 (14/21) | 6.00 | 7.49 | 4.566–9.070 |
| Paleoproterozoic | — | — | — | 2.74 | 4.47 | 1.417–4.467 |

The middle half of dates spans 2.3765–2.711 Ga for Hadean starts and
2.3825–2.4845 Ga for Neoarchean starts. Seven Hadean and three
Neoarchean worlds met the timing and both O₂ abundance targets together.
Hadean seed 19 has the median date but ends at 0.663% PAL. Neoarchean
seed 15 has the median date and ends at 5.93% PAL. Ten Paleoproterozoic
worlds stay in band throughout.

**Sensitivity to seeds.** Recompute the complete score 21 times, each
time removing one history. Both Hadean and Paleoproterozoic starts pass
all 21 checks. The Neoarchean start passes 10. Its median date ranges
from 2.419 to 2.453 Ga. Oxygen persistence and sulfate pass every such
check. These overlapping subsets illustrate sensitivity within the sample.

**Other diagnostics.** The Hadean median of per-world median O₂ over
3.5–2.7 Ga is 9.40 × 10⁻¹² PAL. In the 90 Myr before each selected
rise the corresponding medians are 1.91 × 10⁻¹¹ PAL for Hadean starts
and 8.69 × 10⁻⁴ PAL for Neoarchean starts. The latter is high relative
to the [Archean estimate of less than 10⁻⁶ PAL](https://pmc.ncbi.nlm.nih.gov/articles/PMC7043912/).
At 2.2 Ga the Hadean and Neoarchean starts reach just 1.10 and 0.93 mM
median sulfate, respectively, below the 2.5 mM Lomagundi comparison.
Deep Fe²⁺ is still scarce (0.63 µM at 2.5 Ga in the Hadean runs),
and nitrate is abundant (7.87 mM). The current criteria do not test these
reservoirs. The sediment community is implicit and omits competition for
organic matter by nitrate reducers.

#### Throughput comparison

These are the full Hadean ensembles for the final chemistry. We used the
same seeds to choose the multiplier and to assess the fit. Only 178×
met all Hadean checks in this comparison. The nearby results show why
a change of a few percent cannot be relied on to improve the fit.

| Throughput | Median GOE (Ga) | Early / in window / late | Sulfate (µM) | Post-event O₂ | Final O₂ | Late O₂ range |
|---|---:|---:|---:|---:|---:|---:|
| 150× | 2.3905 | 9 / 9 / 3 | 0.116 (21/21) | 1.38 | 1.09 | 0.228–1.850 |
| 160× | 2.39 | 5 / 13 / 3 | 0.158 (21/21) | 1.26 | 0.59 | 0.227–2.190 |
| 165× | 2.4325 | 11 / 7 / 3 | 0.129 (19/21) | 0.86 | 0.62 | 0.386–1.433 |
| 170× | 2.4045 | 10 / 7 / 4 | 0.110 (18/21) | 1.40 | 1.76 | 0.520–2.082 |
| 175× | 2.419 | 10 / 10 / 1 | 0.122 (18/21) | 0.94 | 1.55 | 0.602–2.208 |
| 178× | 2.421 | 8 / 11 / 2 | 0.130 (19/21) | 2.27 | 2.07 | 1.542–3.374 |
| 180× | 2.708 | 11 / 8 / 2 | 0.127 (18/21) | 1.32 | 1.87 | 1.051–2.445 |
| 182× | 2.4445 | 13 / 7 / 1 | 0.099 (19/21) | 2.02 | 2.34 | 0.971–3.237 |
| 185× | 2.3945 | 7 / 11 / 3 | 0.118 (19/21) | 1.05 | 1.68 | 0.696–2.892 |
| 190× | 2.711 | 16 / 5 / 0 | 0.180 (18/21) | 2.60 | 2.75 | 1.673–3.559 |

At 175× the Neoarchean median was 2.482 Ga with 0.291 µM sulfate and
1.618–5.399% PAL late oxygen. The Paleoproterozoic median ranged from
1.370 to 5.095% PAL.

Earlier trials also applied a water-column oxygen inhibition term to
sediment. We removed it because the reference microbial reduction flux
already includes sediment below oxygenated waters. With that earlier
term, all six Hadean ensembles at 140×, 150×, 155×, 160×, 165× and
170× met sulfate but missed at least one oxygen criterion, both with
ideal Fe²⁺ activities and with the seawater correction. A separate
150× control retaining the original open-water FeS threshold reached
0.123 µM sulfate but gave a median GOE of 2.714 Ga. The sediment pathway
can remove sulfate even with the old water-column kinetics.

### Later starts

Use independent geological estimates to initialize the planet in
[geology.json](../data/geology.json). They are also checkpoints for
continuous Hadean histories. The simulation never overwrites an advancing
world with a later starting state. A concentration supplied at the start
can only test subsequent persistence. Use the same biological multiplier
for all starts.

| Reservoir | 2.8 Ga | 2.2 Ga | Interpretation |
|---|---:|---:|---|
| Atmospheric O₂ (% PAL) | 0 | 1.6 | Anoxic limit and a [Proterozoic scenario](https://doi.org/10.1038/s41467-020-20484-7). The [absolute value at the GOE is uncertain](https://doi.org/10.1038/s43247-026-03518-8). |
| Deep Fe²⁺ (µM) | 80 | 80 | Midpoint of the [40–120 µM Archean estimate](https://doi.org/10.1126/sciadv.aax1420). Extrapolate ferruginous, anoxic deep water to 2.2 Ga. |
| Deep sulfate (µM) | 1 | 3,000 | Scenarios inside the [Archean upper bound of 2.5 µM](https://doi.org/10.1126/science.1258966) and above the [Lomagundi lower bound of about 2.5 mM](https://doi.org/10.1073/pnas.1120387109). |
| Deep phosphate (µM) | 0.063 | 0.063 | [Low-P reconstruction](https://doi.org/10.1093/pnasnexus/pgad025), also extrapolated to 2.2 Ga. |
| Organic carbon (mol C) | 3 × 10²⁰ | 6 × 10²⁰ | [Hayes and Waldbauer](https://doi.org/10.1098/rstb.2006.1840), fig. 9. Approximate retained carbon by net organic production. Interpolate between 460 Emol at 2.45 Ga and 820 at 1.8 Ga. |
| Pyrite (mol FeS₂) | 1.44 × 10¹⁹ | 3.71 × 10¹⁹ | Use [sedimentary S and organic C](https://doi.org/10.1038/ngeo1585), supplement table S3, as a global proxy. |
| Gypsum (mol) | 0 | 0 | Lower bound on inherited evaporites. The 2.2 Ga case omits known sulfate deposits of uncertain total mass. |
| Fe in ferrous minerals (mol) | 1.236 × 10²² | 1.363 × 10²² | Scale total reduced Fe by continental volume, then subtract pyrite Fe. |
| Ferric Fe (mol) | 4.78 × 10²¹ | 5.28 × 10²¹ | Same volume scaling of the modern ferric reference. |

The sediment estimates are especially uncertain. Apply the ratios of
mean S to mean organic C by mass from successive age bins to the carbon
added in each bin. Use 300, 137 and 163 Emol C with ratios 0.12/0.47,
0.49/1.52 and 0.98/2.07. Multiply by 12/(2 × 32) and sum through the
starting date. This assigns all sedimentary sulfur to pyrite and assumes
the sampled sediments represent the whole crust. One Emol is 10¹⁸ mol.

For iron, interpolate linearly from 65% of current continental volume
at 3 Ga to 100% today, following the lower end of a [crustal growth
reconstruction](https://doi.org/10.1016/j.sedgeo.2017.06.001). Keep the
modern bulk Fe composition. This interpolation is an initial condition.
After each start only simulated fluxes change the stocks. Geological
hydrogen production [oxidizes ferrous minerals](physical-rates.md#hydrogen-from-serpentinization).
Older runs used a separate reducing capacity of 38% or 20% at the two
later starts. The current model ignores that scalar in old saves.

Surface habitats retain their local food and mineral patches. For the
two later starts the deep layers start without preloaded labile food or
fixed nitrogen, a lower-bound assumption. Hadean deep ammonia starts in
equilibrium with the opening air. One concentration unit for these inorganic solutes
is about 2.245 mmol/L at the default geometry. The model retains its
existing era-specific climate initialization. The 2.8 and 2.2 Ga
communities can include oxygenic producers immediately. In the original
42 Hadean histories, open water typically had one water-splitting lineage
at 2.8 Ga and two at 2.2 Ga. The number of established lineages differed
from the number of candidates it took to establish them.

The two older starts offer one producer per lit habitat. At 2.2 Ga,
offer eight producers in each sunlit plankton habitat and two in other
lit habitats, plus six general candidates in either case.
All compete for substrates, pay for biomass and face local viruses.
There is no guarantee that a candidate survives or produces oxygen.
The initial diversity is a scenario for an established biosphere.
It contributes to oxygen persistence in the youngest start, so that
start tests the geochemistry only in combination with the opening ecology.
Colonisation and evolution use the same rules across starts.

If life is present and the atmosphere has at least a trace of oxygen
or a plankton habitat is populated, the first biological update comes
within one deep-ocean exchange time (about 915 years). This lets cells
respond to the opening food pulse while weathering consumes oxygen.
Rapid oxygen changes can shorten steps even during the first interval.
Holding founder competition fixed for that entire interval gave a median
of 0.588% PAL at the first sample in the original 21 oxic seeds. When the
player starts outside open water, its founders are also established
before the first oxic solve.

Run the same seed names in separate directories. The 2.8 Ga run has
12 full generations and 20 seconds left over. The 2.2 Ga run has five
and 50 seconds left over. For this last start the GOE predates the
record. Report the median over the entire history, final oxygen and
persistence. A subsequent rise cannot count as the GOE.

```sh
node tools/ensemble.mjs --era hadean --out /tmp/goe-hadean --jobs 10 > /tmp/goe-hadean.log 2>&1
node tools/ensemble.mjs --era archean --out /tmp/goe-archean --jobs 10 > /tmp/goe-archean.log 2>&1
node tools/ensemble.mjs --era oxic --out /tmp/goe-oxic --jobs 10 > /tmp/goe-oxic.log 2>&1
```

The default home is `shallows` for paired comparisons. Use `--home mud`,
`--home open` or `--home mat` to vary it. These are offscreen planetary
histories. Player actions and local swimming are outside this assay.
The `checkpoints` in each history and summary use exact ages, including
2.8, 2.5, 2.2 and 1.7 Ga where covered. Deep concentrations in µM are
volume-weighted means across all layers below 50 m. The ordinary rows
also report each layer separately in game units. Cell counts are
densities per window, including fractions below one. The historical
results below used earlier models with a single deep reservoir.

#### Historical validation before sedimentary sulfate reduction

The following results describe the 150× model at `bf6b3e8`.

For the fresh set, use `seeds=$(printf 'validation-%02d\n' {1..21} | paste -sd,)`
in Bash and add `--seeds "$seeds"` to both commands, using fresh output
directories. Follow the corresponding log with `tail -F`. The original
seeds are `hadean-01` through `hadean-21`. Each row covers 21 worlds
with no skipped chemistry. The late range gives the lowest and highest
cross-world median at any sample from 2.22 Ga (2.2 Ga for oxic starts)
to 1.7 Ga. Post-event O₂ uses the whole record for oxic starts.

| Start and seeds | Median GOE (Gya) | Early / in window / late | Median post-event O₂ (% PAL) | Final median (% PAL) | Late range (% PAL) |
|---|---:|---:|---:|---:|---:|
| Hadean, original | 2.404 | 8 / 12 / 1 | 2.07 | 2.11 | 1.67–2.40 |
| Neoarchean, original | 2.399 | 7 / 13 / 1 | 3.75 | 3.99 | 3.77–5.21 |
| Neoarchean, fresh | 2.3945 | 4 / 17 / 0 | 3.33 | 5.53 | 2.65–5.60 |
| Paleoproterozoic, original | — | — | 1.97 | 3.40 | 1.011–3.40 |
| Paleoproterozoic, fresh | — | — | 1.50 | 2.42 | 1.001–2.42 |

Reanalysing the same oxygen traces moved 10 Hadean, 10 original
Neoarchean and 14 fresh Neoarchean dates earlier. The previous medians
were 2.378, 2.368 and 2.2975 Ga. The middle half of the new dates spans
2.3615–2.4485, 2.368–2.482 and 2.3815–2.413 Ga respectively. Changing
the relative cutoff from 10% to either 5% or 20% kept all three medians
within the target window.

Nine Hadean, seven original Neoarchean and six fresh Neoarchean worlds
met timing and both abundance criteria together. The median-date world
did so in each original set. None of the four worlds tied at the fresh
Neoarchean median met both abundance criteria. The Paleoproterozoic
median came close to the lower edge at 2.175 Ga in the fresh set.
Only four worlds in each Paleoproterozoic set stayed within the band
for the entire record. These outcomes depend on uncertain starting
stocks. In an exploratory run with the modern pyrite to organic C
molar ratio (0.08), the original Neoarchean median fell at 2.1965 Gya.

The continuous Hadean runs reproduced the original oxygen histories
exactly. Their median deep-water composition differs substantially from
the geological estimates above, even when the atmospheric target passes.

| Age (Ga) | O₂ (% PAL) | Deep Fe²⁺ (µM) | Deep sulfate (µM) | Deep phosphate (µM) | Organic C (mol) | Pyrite (mol) |
|---|---:|---:|---:|---:|---:|---:|
| 2.8 | 1.42 × 10⁻⁹ | 0.666 | 5,213 | 2.66 | 5.43 × 10²⁰ | 5.66 × 10¹⁸ |
| 2.2 | 1.83 | 1.16 × 10⁻⁷ | 8,239 | 2.20 | 6.05 × 10²⁰ | 2.54 × 10¹⁸ |

All three ensembles covering 2.5 Ga pass the oxygen checks but fail the
sulfate criterion. The results use the Hadean sulfate traces at exactly
2.5 Ga and replays of the first 300 Myr of both Neoarchean ensembles.

| Start and seeds | Median sulfate at 2.5 Ga (µM) | Range (µM) | Worlds below 25 µM |
|---|---:|---:|---:|
| Hadean, original | 6,166 | 1,108–7,594 | 0 / 21 |
| Neoarchean, original | 983 | 611–3,490 | 0 / 21 |
| Neoarchean, fresh | 924 | 609–3,454 | 0 / 21 |

At 2.8 Ga, dissolved ferrous iron is below 40 µM in 20 Hadean worlds,
with a median about 1/60 of that value. At 2.2 Ga, the Lomagundi
sulfate constraint is a lower bound, so exceeding the chosen
3 mM cannot on its own reject a history. The later starts test how the
model evolves from plausible reservoirs. They do not establish that
the model builds those reservoirs correctly.

### Physical assumptions

The default activity follows the 12-hour minimum copy time. Saves from
the earlier fit retain paid biomass and resume on this physical clock. Increasing throughput alone did not reliably
maintain late oxygen at the desired level in the pilot histories. These
runs use [finite sedimentary inventories](physical-rates.md#finite-crustal-inventories),
organic carbon subduction and [oxygen-dependent weathering](physical-rates.md#oxidative-weathering).
The earlier runs fitted only the biological multiplier. The weathering
curves, reference fluxes and stock sizes come from modern budgets and
published models. Applying them to early Earth is an assumption.

The simulation still prescribes a shift in the geography of volcanism
around 2.4 Gya. That shift helps set the date by lowering the supply of
reduced material. After initialization,
no oxygen level or event is prescribed.

### Historical results using the largest held rise

The experiments from here on used the original dating rule unless
otherwise specified. Their GOE dates describe the largest qualifying
90 Myr gain anywhere in the history. Use the [calibration table](#calibration-with-sedimentary-sulfate-reduction)
for the current first-rise analysis.

The baseline at `4661330` already met the timing criterion but ended
at only 0.142% PAL. On seeds 02, 05, 09, 12, 16 and 19, increasing
biological throughput to 200×, 250× or 300× moved the median date to
2.80, 3.03 or 2.92 Gya respectively. All three ended below 0.5% PAL.
At 900× the median date was 3.80 Gya and median oxygen over 3.5–2.7 Gya
was already 17% PAL. These exploratory runs used the baseline geology.

The following comparison keeps throughput at 150×. The intermediate
model used subduction and the new weathering curves but retained the
unlimited sulfate source. The revised model at `59b83ec` also recycles
gypsum. Changing the chemistry can change which lineages evolve.

| Model and seeds | Median date (Gya) | Early / in window / late | Median post-event O₂ (% PAL) | Median final O₂ (% PAL) | Lowest late median (% PAL) | Worlds meeting timing and both O₂ abundance targets |
|---|---:|---:|---:|---:|---:|---:|
| Baseline, all 42 | 2.388 | 12 / 25 / 5 | 0.314 | 0.142 | 0.135 | 3 |
| Intermediate, all 42 | 2.355 | 7 / 21 / 14 | 2.04 | 1.11 | 1.04 | 11 |
| Revised, 01–21 | 2.378 | 4 / 12 / 5 | 2.06 | 2.11 | 1.67 | 8 |
| Revised, 106–126 | 2.373 | 4 / 13 / 4 | 2.67 | 1.59 | 1.36 | 10 |
| **Revised, all 42** | **2.3755** | **8 / 25 / 9** | **2.16** | **1.73** | **1.53** | **18** |

Every revised history reached 1.7 Gya with no skipped chemistry.
An independent scan of all 5,001 samples per world reproduced all 42
dates. The middle half of dates spanned 2.277–2.403 Gya, with a full
range of 1.976–3.9745 Gya. Seeds 08, 09 and 19 qualified on gains
smaller than 10⁻⁶ PAL. They keep their dates under the stated rule.
The median of the individual 3.5–2.7 Gya medians was 1.15 × 10⁻¹¹ PAL.
Only one world had a median above 10⁻⁶ PAL over that early interval.

From 2.22 to 1.7 Gya the cross-world median stayed between 1.53% and
2.37% PAL at all 1,041 samples. Only 25 individual worlds stayed above
10⁻⁶ PAL throughout that interval. The 25 worlds with an event in the
timing window had a post-event median of 2.06% PAL and a final median
of 1.65% PAL. Of those 25 worlds, 18 met both abundance checks.

The two histories bracketing the pooled median date illustrate why
the joint count matters. Seed 09 (2.378 Gya) peaked below 3 × 10⁻¹¹ PAL.
Seed 124 (2.373 Gya) had a post-event median of 1.49% PAL and finished
at 0.896% PAL. Neither met all three criteria. The multiplier was left
unchanged to avoid fitting the outcome of individual seeds.

### Reproducing the ensemble

Run from the repository root in Bash. Follow progress with
`tail -F /tmp/goe.log`. Use a fresh directory for each simulation.

```bash
seeds=$(printf 'hadean-%02d\n' {1..21} {106..126} | paste -sd,)
env -u GEOLOGY_MOD node tools/ensemble.mjs --out /tmp/goe --seeds "$seeds" --jobs 10 > /tmp/goe.log 2>&1
```

The JSON summary stores atmospheric oxygen as fractions of PAL, deep
sulfate in µM and dates in Ma. The CSV has one row per seed. Use the same arguments with
`--analyse` to repeat the measurements without rerunning the simulation.

## Explicit membrane synthesis

This earlier experiment established the 150× multiplier. Its results
predate the sedimentary and weathering changes above.

These results use the shared development checkout at `9b75634` including
the concurrent cell changes. In particular, the cells in these runs have
no automatic membrane synthesis, can collect fatty acids from debris and
pay the revised costs of copying proteins. These runs require those
additional edits to reproduce the simulation at that commit.

### Why change the producers?

In six baseline histories (01, 05, 06, 08, 13 and 15) the dominant
open-ocean population lacked an acetate-to-fatty-acid enzyme at all 498
checks, spaced 30 Myr apart. Fatty acids gave the smallest material
budget for a copy in 390 checks. This compares the supply of each
building block per required unit. Energy, competition and infection can
limit reproduction independently.

In seeds 05 and 08, net biological fatty acid output across habitats
averaged about 1.7 and 3.3 billion mol/yr respectively. Vent production
averaged about 100,000 and 88,000 mol/yr. Almost all net output went
into seafloor burial. These global averages hide long intervals when
cells depending on local uptake could barely reproduce. Most membrane
material going into new cells at capacity also returned through deaths.

The [founding assay](physical-rates.md#wild-evolution) now selects a
producer that can make its own membrane material with a normal enzyme.
In a 650× pilot on four matching seeds (01, 05, 06 and 08), fatty
acids gave the tightest material budget in 7 of 332 checks, down from
265. Earlier oxygenation became common. We also removed a second
random draw that made donor substitutions less probable with each
additional gene. Both changes affect evolution. Only the bulk biology
multiplier was fitted numerically. The final comparison combines these
changes and cannot isolate any one of them.

We also tested colonisation. Previously one surviving population could
keep a mostly empty habitat closed to new arrivals. Connected marine
habitats now have a chance to receive an existing species when feeding
space opens up. Colonists, their biomass and associated phages leave
the donor habitat. The new rule never introduces a fresh genome into
occupied water. See [wild evolution](physical-rates.md#wild-evolution).

In the final 21 development worlds the most abundant open-ocean species
had a fatty acid synthesis enzyme at all 1,743 checks. Fatty acids were
the tightest material constraint in 23. The playable photosynthesizer
has a separate, removable enzyme that converts glucose to fatty acids,
CO₂ and water. Its starting genome does not participate in the planetary
ensemble.

For a separate gameplay check we ran the photosynthesizer for 60 seconds
without steering, stepping the world 30 times per second. With seeds
`play8`, `play617`, `play25` and `play77`, it copied 10.4%, 60.3%,
13.6% and 19.5% of its membrane before the change. With the extra
enzyme it completed the membrane in all four starts. No cell finished
every component in the first minute. The extra enzyme has the same
nominal rate, preferred conditions and size as the starter's amino
acid synthesis enzyme. These four trials only test one starting genome.

### Timing and persistence

The date is the midpoint of the largest 90 Myr increase whose endpoint
held for 90 Myr. An arbitrarily small rise can qualify. Separately, the
two persistence counts require every half-Myr sample through 1.7 Gya
to exceed 10⁻⁶ of the present atmospheric oxygen level (PAL). One
starts at 2.22 Gya and the other starts at the end of each world's
selected rise, accommodating late transitions. The second diagnostic
was added after examining the development runs. Neither changes dates
or excludes worlds. The median at each time can come from a different
world.

| Measure | Baseline | Producers | With dispersal | Check without dispersal | Check with dispersal |
|---|---:|---:|---:|---:|---:|
| Seeds | 01–21 | 01–21 | 01–21 | 106–126 | 106–126 |
| Bulk biology | 650× | 150× | 150× | 150× | 150× |
| Median event, Gya | 2.3475 | 2.3535 | **2.3545** | 2.354 | **2.354** |
| Middle half, Gya | 2.175–3.063 | 2.264–2.385 | 2.3455–2.388 | 2.170–2.412 | 2.1745–2.3945 |
| Early / in window / late | 8 / 6 / 7 | 4 / 13 / 4 | 1 / 17 / 3 | 5 / 10 / 6 | 1 / 14 / 6 |
| Rise above 10⁻⁶ PAL | 10 | 16 | 20 | 16 | 18 |
| Sustained since own endpoint | 5 | 11 | 12 | 8 | 10 |
| Sustained since 2.22 Gya | 4 | 9 | 10 | 7 | 9 |
| Median share of late samples above 10⁻⁶ PAL | 17.39% | 97.98% | 99.90% | 97.98% | 98.08% |
| Above 10⁻⁶ PAL at 1.7 Gya | 9 | 13 | 19 | 15 | 17 |
| Lowest late median, PAL | 1.66e−11 | 5.08e−5 | 1.50e−3 | 2.41e−4 | 7.12e−4 |
| Final median, PAL | 3.06e−11 | 5.08e−5 | 1.62e−3 | 7.21e−4 | 1.90e−3 |
| Median of world medians at 3.5–2.7 Gya, PAL | 2.77e−18 | 4.96e−12 | 9.16e−12 | 2.12e−12 | 6.04e−12 |

Both final ensembles met the date target and the median atmosphere
stayed oxygenated throughout 2.22–1.7 Gya. The typical individual
trajectory still had interruptions. Of 1,041 late samples the median
number at or below 10⁻⁶ PAL was one in the development set and 20 in
the check set. A minority in each set cleared the entire fixed interval.
The share of late samples was added as a descriptive statistic after
seeing the interruptions. It gives brief dips less weight than long
collapses. Neither this reference level nor the very low early simulated
oxygen concentrations are estimates of Earth's oxygen abundance.

The world at the median development date, seed 08, dipped below the
reference for 42 samples from 1.855 to 1.8345 Gya and recovered to
3.17e−4 PAL. Two check worlds tied at 2.354 Gya. Seed 118 stayed above
3.81e−4 PAL from its endpoint and seed 111 stayed below 10⁻⁶ PAL
throughout the late interval. A threshold-free date can still represent
a trace increase. The complete date ranges were 1.8805–3.7015 Gya and
1.9015–2.445 Gya. With the final code, replaying seeds 08 and 118
reproduced all 5,001 oxygen samples exactly.

The baseline used the same concurrent cell rules with the prior producer
assay and donor proposals. The producers column includes both revisions
and the multiplier fit. The last two columns use a second set of seeds
with the multiplier fixed. We inspected that set before the dispersal
experiment, so the comparison measures repeatability across two seed
sets. Migration can alter which mutations are drawn and selected.

### Repeating the calculation

Run these commands in Bash with the cell rules above. Use fresh output
directories and follow progress with `tail -F /tmp/goe-development.log`
or `tail -F /tmp/goe-check.log` in another terminal.

```bash
env -u GEOLOGY_MOD node tools/ensemble.mjs --out /tmp/goe-development --jobs 10 > /tmp/goe-development.log 2>&1
seeds=$(printf 'hadean-%02d\n' {106..126} | paste -sd,)
env -u GEOLOGY_MOD node tools/ensemble.mjs --out /tmp/goe-check --jobs 10 --seeds "$seeds" > /tmp/goe-check.log 2>&1
```

Each run spans 4.2–1.7 Gya at one Myr per simulated second with
27 generations of 90 seconds and a final 70 seconds. All histories
completed with no skipped chemistry. An independent exhaustive scan
of the half-Myr samples reproduced every final event date.

## Numerical integration check

The [local chemistry update](physical-rates.md#rapid-food-depletion-during-settlement)
changes how a transient in one inland habitat affects the duration of
the other habitats' chemistry steps. For a paired comparison at
`a481d5a`, we kept the post-migration geology, 650× biological throughput
and seeds `hadean-01` through `hadean-21`. These runs precede changes
to the cost of copying protein complexes.

The median date shifted from 2.6245 to **2.394 Gya**. Eight events were
early, six in the target window and seven late. The middle half ranged
from 2.084 to 3.0745 Gya. All 21 histories reached 1.7 Gya without
skipping chemistry. An independent scan of the half-Myr samples
confirmed all dates.

Only eight histories stayed above 10⁻⁶ PAL throughout 2.22–1.7 Gya.
The lowest median across worlds over that period was 1.33 × 10⁻⁹ PAL.
The median at 1.7 Gya recovered to 4.62 × 10⁻⁴ PAL. The world at the
middle date, seed 04, gained just 1.13 × 10⁻¹¹ PAL. This is a timing
match with an anoxic middle world.

## Higher hydrothermal iron supply experiment

[Thompson et al. (2019), p. 4](https://reinhard.gatech.edu/uploads/5/4/1/0/54106417/thompsonetal2019.pdf#page=4)
estimate an on-axis hydrothermal Fe²⁺ flux of 8 ± 3 Tmol/yr at 2.5 Ga.
This estimate excludes off-axis delivery. We tried the central value
as the early supply in the existing submarine volcanism history.
The experiment also allowed viable marine migrants to compete in
occupied habitats once per generation. It used 2,000× biology and
an intermediate version of the local chemistry solver.

Across development seeds 01–21 the median date was 2.5645 Gya. Twelve
events were early, four in the window and five late. The median final
abundance reached 0.00820 PAL but only six worlds stayed above 10⁻⁶ PAL
throughout 2.22–1.7 Gya. The middle event by date (seed 20) was just
6.36 × 10⁻¹⁸ PAL. We rejected this combination. Several inputs differed
from the baseline, so this experiment cannot isolate the effect of iron.

## Default geology after the data migration

The [new default at 3dce17a](https://github.com/TetraspaceW/prokaryote-stage/commit/3dce17a)
gave a **median event date of 2.6245 Gya**, 194.5 Myr earlier than the
early edge of the 2.33 ± 0.10 Gya target. We reran the same 21 development
seeds as [the previous hydrology study](#independent-habitat-areas) with
650× biological throughput, no mod and no fitting.

| Measure | Previous (524b489) | New (3dce17a) |
|---|---:|---:|
| Median event, Gya | 2.4005 | 2.6245 |
| Middle half, Gya | 2.1745–3.232 | 2.1745–3.3005 |
| Full range, Gya | 1.842–3.8845 | 1.9025–3.7945 |
| Early / in target / late | 9 / 6 / 6 | 12 / 1 / 8 |
| Median first low-iron snapshot, Gya | 3.48 | 3.63 |
| Median deep Fe²⁺ at 4.17 Gya, µM | 105.8 | 105.9 |
| Median of individual O₂ medians from 3.5 to 2.7 Gya, PAL | 3.43 × 10⁻¹³ | 4.51 × 10⁻¹³ |
| Median O₂ at 2.22 Gya, PAL | 1.74 × 10⁻⁴ | 5.24 × 10⁻¹¹ |
| Median O₂ at 1.7 Gya, PAL | 2.47 × 10⁻³ | 1.68 × 10⁻³ |
| Worlds continuously above 10⁻⁶ PAL from 2.22 to 1.7 Gya | 8 | 7 |

Nine seeds shifted earlier, nine later and three kept their dates. The
median absolute change was 360 Myr, with a maximum of 1,557 Myr for
seed 18. The difference between ensemble medians was 224 Myr even though
the median signed change in paired histories was zero.

The [event rule](goe.mjs) uses only the 90 Myr rise and 90 Myr retention
windows. PAL denotes the present atmospheric level of oxygen. The 10⁻⁶ PAL
comparison is a separate abundance diagnostic. In each ensemble eight
selected gains were below 10⁻⁶ PAL. In the new run the world at the median
date (09) gained only 1.18 × 10⁻¹⁰ PAL. The only world in the target
window (19) gained 8.91 × 10⁻¹² PAL at 2.3735 Gya. The lowest ensemble
median after 2.22 Gya was 8.64 × 10⁻¹² PAL at 1.92 Gya.

The pull changed [geological reactions and reservoir accounting](physical-rates.md#mineral-and-solvent-accounting)
and removed direct burial of 10% of organic matter at death. As a check,
we used `--buried 0` with `tools/planet.mjs` at `524b489` for three seeds.
Seed 01 moved from 2.160 to 2.337 Gya with that change alone and to
2.679 Gya on the new default. Seed 09 gave 2.9845, 2.353 and 2.6245 Gya
respectively. Seed 02 gave 3.770 Gya in all three runs. The burial change
alone cannot reproduce every new trajectory. These three checks do not
isolate a particular reaction or establish the effect on the full ensemble.

All 21 histories ran from 4.2 to 1.7 Gya at 1 Myr/s, with 27 generations
of 90 seconds and a final 70 seconds. No chemistry steps were skipped.
A separate scan of all 5,001 half-Myr samples per world reproduced every
event date. Run at `3dce17a` with a fresh output directory and follow
progress with `tail -F /tmp/goe-geology.log`.

```sh
env -u GEOLOGY_MOD node tools/ensemble.mjs --out /tmp/goe-geology --jobs 11 --scale 650 --chemistry-step 0.5 > /tmp/goe-geology.log 2>&1
```

## Independent habitat areas

The following 21-seed study used the [hydrology branch at 524b489](https://github.com/TetraspaceW/prokaryote-stage/commit/524b4898958a4b68f533da0b3d5f41dcf887515c).
It still included 10% burial at death. The current model combines that
hydrology with [seafloor burial alone](#organic-sedimentation). The
statistics below describe the earlier run.

That version used **650× biological throughput**. Recorded multipliers in
saves are preserved. The model uses a 2.4 Gya geological transition for
submarine inputs. The [hydrology table](physical-rates.md#habitat-areas-and-water-exchange)
sets water volumes and exchange independently of swimming distances and
how often habitats appear on the map. We carried over the earlier fit
without changing the multiplier, iron supply or reaction rates.

For seeds `hadean-01` through `hadean-21`, the **median date was
2.4005 Gya**, within the [target](#calibration-procedure) of 2.33 ± 0.10
Gya. The range was **1.842–3.8845 Gya** and the middle half spanned
2.1745–3.232 Gya. Nine events were early, six inside the target window
and six late. The same 21 development seeds previously gave 2.304 Gya.
This comparison includes the solver corrections and changes to the game
since the earlier study. Reusing development seeds limits what this
comparison can tell us about new worlds.

**Oxygen did not persist reliably.** The [event rule](goe.mjs) dates
the largest positive gain in 90 Myr whose endpoint holds for the next
90 Myr. It imposes no minimum gain. Eight qualifying rises were smaller
than 10⁻¹⁰ of the present atmospheric level (PAL), up from two in the
archived runs for these seeds. Six of those eight worlds also reached
peaks above 0.1 PAL. Nineteen of 21 histories later dipped below their
selected endpoint.

| Oxygen statistic | PAL |
|---|---:|
| Median of individual medians from 3.5 to 2.7 Gya | 3.43 × 10⁻¹³ |
| Median at 2.33 Gya | 1.23 × 10⁻¹¹ |
| Median at 2.22 Gya | 1.74 × 10⁻⁴ |
| Lowest ensemble median from 2.22 to 1.7 Gya, at 2.1925 Gya | 2.13 × 10⁻¹¹ |
| Median at 1.7 Gya | 2.47 × 10⁻³ |

At 4.17 Gya, the first 30 Myr snapshot, deep-water Fe²⁺ ranged from
99 to 180 µM with a median of 106 µM. None had fallen below the game's
low-iron notice at about 45 µM. The median first low-iron snapshot
moved from 4.17 to 3.48 Gya. All 84 archived histories below were
already low at 4.17 Gya. Iron scarcity does not enter the oxygenation
calculation.

Each world ran from 4.2 to 1.7 Gya at 1 Myr per second, with 27 full
90-second generations and a final 70 seconds. All 5,001 half-Myr oxygen
samples were available in every history, with no skipped chemistry.
To reproduce that run, use commit `524b489` in a fresh directory and follow progress with
`tail -F /tmp/goe-hydrology.log`.

```sh
node tools/ensemble.mjs --out /tmp/goe-hydrology --jobs 10 > /tmp/goe-hydrology.log 2>&1
```

## Previous calibration with map-based areas

### Organic sedimentation

Dead cells now return all biomass to biome water. Unconsumed organics can
reach the deep sea and enter the crust through `organicBurial`. We reran
the same 21 development seeds with the [previous rule](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/goe-continental.csv)
and with [seafloor burial alone](https://github.com/TetraspaceW/prokaryote-stage/blob/47e8b03af6840598af52fd4573d188ee0c84f00f/tools/goe-sedimentation.csv). Both runs used
650× throughput, a 4,125-year sedimentation lifetime and 0.5 Myr chemistry
steps. All 42 histories finished without skipped chemistry.

| Rule | Median event date | Within 2.33 ± 0.10 Gya | Median final O₂ (PAL) |
|---|---:|---:|---:|
| 10% at death plus seafloor burial | 2.304 Gya | 13/21 | 4.48 × 10⁻⁴ |
| Seafloor burial alone | 2.354 Gya | 10/21 | 4.34 × 10⁻⁵ |

Both median dates fall inside the target window. Individual event dates
moved by up to 774 Myr. The final column compares the median atmospheric
oxygen level at 1.7 Gya across worlds, in units of today's level.

To reproduce the comparison, run `node tools/ensemble.mjs --out DIRECTORY`
on commits `b73cc24` and `47e8b03` (seafloor only), using a fresh directory
for each. The default seeds are `hadean-01` through `hadean-21`.

## Calibration with direct burial at death

The development and validation results below used the earlier 10% rule.
The median date was **2.3655 Gya in 42 development worlds** and
**2.42825 Gya in 42 [validation worlds](#validation-on-fresh-seeds)**.
Both meet the target of 2.33 ± 0.10 Gya. The validation median is close
to the early edge. Oxygen persisted in the median atmosphere, with
substantial declines in individual worlds.

### Development histories

[Per-world data](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/goe-continental.csv) include both groups used to compare
the geological assumptions. All integrations finished with no skipped
chemistry. Ages are in Gya and PAL is the present atmospheric level of
oxygen. Each early value is a world's median from 3.5 to 2.7 Gya, then
the median across worlds.

| Seeds | Median date | Middle half | Early / in target / late | Early PAL | Final PAL |
|---|---:|---:|---:|---:|---:|
| 01–21 | 2.304 | 2.1645–2.3845 | 2 / 13 / 6 | 1.37 × 10⁻¹¹ | 4.48 × 10⁻⁴ |
| 43–63 | 2.409 | 2.352–2.805 | 10 / 8 / 3 | 1.31 × 10⁻¹¹ | 1.24 × 10⁻⁴ |
| Combined | 2.3655 | 2.2629–2.4444 | 12 / 21 / 9 | 1.34 × 10⁻¹¹ | 1.64 × 10⁻⁴ |

All three medians meet the target of 2.33 ± 0.10 Gya. The two groups
were used in model development. The combined row includes the same
42 worlds, each counted once.

The [event rule](goe.mjs) selects the largest increase over 90 Myr whose
endpoint holds for another 90 Myr and dates it at the midpoint. We use
all 5,001 samples at 0.5 Myr spacing. Every history starts at 4.2 Gya
and stops at 1.7 Gya, after 27 generations of 90 seconds and a final
70 seconds, at 1 Myr per second. Dates describe individual histories.
No oxygen threshold selects events, excludes a world or determines the
median. Four of the 42 qualifying increases were smaller than 10⁻⁶ PAL.
The median increase was 0.00251 PAL.

### Persistence in the 42 development histories

At 2.33 Gya, the median atmosphere held 0.00100 PAL. At every sample
from 2.22 through 1.7 Gya, the median was at least 0.000164 PAL. The
world supplying that median can change between samples. Measured within
each world, the median of the final 300 Myr minima was 0.0000290 PAL.
Thirty-five worlds stayed above their own early median for those last
300 Myr. Twenty-five remained above 10⁻⁶ PAL for that entire interval.

Over the longer interval from 2.22 through 1.7 Gya, 34 of 42 remained
above their own early median. The median of the individual minima
(`minPAL2220to1700`) was 6.95 × 10⁻⁶ PAL. Dividing each world's final
level by its event endpoint and then taking the median
(`finalOverEndpoint`) gives 11%. This measures how far oxygen fell
even in an ensemble that stayed well above its early level.

All 42 later dipped below the selected endpoint, and 26 stayed above
the start of the selected interval. The median of the 90 Myr immediately
before the rise was 1.07 × 10⁻¹⁰ PAL. Twenty-six had exceeded 10⁻⁶ PAL
at least once during 3.5–2.7 Gya. Some histories have early pulses or
substantial relapses. Values near zero depend on numerical precision.

Seed 10 supplied the initial ensemble's median date. Its oxygen rose to
0.0138 PAL, dropped below that endpoint at 2.0515 Gya, reached a later
minimum of 0.000343 PAL and ended at 0.00141 PAL. Its early median was
2.34 × 10⁻¹² PAL.

### Validation on fresh seeds

We froze the model at 650× with the 2.4 Gya volcanic transition.
The first 21 [validation histories](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/goe-continental-validation.csv)
missed the window by 4 Myr on the early side. After seeing this result,
we added 21 more to match the development sample size. Neither the model
nor the event rule changed. All 84 histories reached 1.7 Gya with zero
skipped chemistry steps. The pooled result includes the development
histories that informed the choice of volcanic history.

| Seeds | Median date (Gya) | Middle half (Gya) | Early / in target / late | Early PAL | Final PAL |
|---|---:|---:|---:|---:|---:|
| 64–84 | 2.434 | 2.347–2.764 | 12 / 5 / 4 | 9.03 × 10⁻¹² | 4.18 × 10⁻⁴ |
| 85–105 | 2.414 | 2.3155–2.7995 | 9 / 8 / 4 | 8.23 × 10⁻¹² | 2.24 × 10⁻⁴ |
| Validation, 42 worlds | 2.42825 | 2.3234–2.7906 | 21 / 13 / 8 | 8.52 × 10⁻¹² | 3.23 × 10⁻⁴ |
| All 84 worlds | 2.40425 | 2.2639–2.7133 | 33 / 34 / 17 | 1.02 × 10⁻¹¹ | 2.47 × 10⁻⁴ |

The two middle validation dates were 2.4225 and 2.434 Gya. Their
average lies only 1.75 Myr inside the target. The quarter-Myr digit
comes from averaging two dates on the half-Myr grid. The spread across
seeds is much larger than the sampling interval.

### How persistent was the oxygenation?

At each sample from 2.22 to 1.7 Gya, the median oxygen level across
validation worlds was at least 3.23 × 10⁻⁴ PAL. Yet 41 of 42 eventually
fell below their event endpoint. A different world can supply the
median at each sample, so we also followed each individual history.

| Measure | Development (42) | Validation (42) | All (84) |
|---|---:|---:|---:|
| Lowest median PAL across worlds, 2.22–1.7 Gya | 1.64 × 10⁻⁴ | 3.23 × 10⁻⁴ | 2.47 × 10⁻⁴ |
| Median of individual minimum PAL, 2.22–1.7 Gya | 6.95 × 10⁻⁶ | 3.49 × 10⁻¹⁰ | 2.68 × 10⁻⁹ |
| Worlds always above their own early median, 2.22–1.7 Gya | 34 | 29 | 63 |
| Median of individual minimum PAL from each event endpoint to 1.7 Gya | 4.38 × 10⁻⁵ | 1.65 × 10⁻⁷ | 2.13 × 10⁻⁵ |
| Worlds always above 10⁻⁶ PAL from their event endpoint to 1.7 Gya | 24 | 20 | 44 |
| Median of final oxygen divided by each world's event endpoint | 11.0% | 8.1% | 10.1% |

The fixed calendar interval can include time before a late oxygenation.
For persistence after each event, take the lower of `endpointPAL` and
`minPALAfterRetention`. The intervening 90 Myr are at least as high as
the endpoint by definition. The 10⁻⁶ PAL comparison is an abundance
diagnostic only. All 84 rises count towards timing, including nine
smaller than 10⁻⁶ PAL. The median rise was 0.00286 PAL.

Across all 84, the median atmosphere held 0.00124 PAL at 2.33 Gya.
At 1.7 Gya it still held 0.000247 PAL. The timing result coexists with
large declines, intermittent returns to near-anoxia and early pulses
in individual worlds. The absolute oxygen levels remain uncalibrated.

### Running the ensembles

For the map-based results use revision `275b76f`, Node 26 and fresh
output directories. Run from the repository root.
Follow progress with `tail -F /tmp/goe-continental.log` or
`tail -F /tmp/goe-validation.log`. Omitting `--seeds` runs only seeds 01–21.

```bash
node tools/ensemble.mjs --out /tmp/goe-continental --jobs 12 \
  --seeds "$(printf 'hadean-%02d\n' {1..21} {43..63} | paste -sd,)" \
  > /tmp/goe-continental.log 2>&1

node tools/ensemble.mjs --out /tmp/goe-validation --jobs 12 \
  --seeds "$(printf 'hadean-%02d\n' {64..105} | paste -sd,)" \
  > /tmp/goe-validation.log 2>&1
```

Combine the saved histories without repeating any simulations.

```bash
mkdir /tmp/goe-combined
ln -s /tmp/goe-{continental,validation}/hadean-*.json /tmp/goe-combined/
node tools/ensemble.mjs --out /tmp/goe-combined --analyse \
  --seeds "$(printf 'hadean-%02d\n' {1..21} {43..105} | paste -sd,)"
```

### Why compare volcanic histories?

The 650× fit below met the timing target on the initial 21 histories.
It missed on the next independent group. Several events clustered near
the existing 2.5 Gya change in submarine volcanism. Lowering biological
throughput reduced late oxygen and still missed the pooled timing target.
This motivated a check of the geological assumption.

[Kump & Barley (2007)](https://doi.org/10.1038/nature06058) associate the
rise of subaerial volcanism with a decrease in the volcanic oxygen sink
around 2.5 Gya. [Liebmann et al. (2022)](https://doi.org/10.1111/ter.12594)
reassessed the continental record. Eruptions above sea level around
2.5 Gya were local, while six cratons record widespread activity in the
2.4–2.2 Gya interval. The model represents the onset of that interval
by centring the existing transition at 2.4 Gya. We chose this alternative
after inspecting the first validation miss and before running the paired
comparison.

Only the geological date changed between the two 650× calculations.
Both retain the original 20 Myr logistic time parameter and the original
0.20 and 0.70 asymptotes for the subaerial fraction. The submarine share
controls hydrothermal iron and reduced inputs from vents. The same curve
applies at every oxygen level. The timing of the simulated GOE therefore
depends in part on an imposed geological history.

The fraction of classified continental eruptions above sea level is an
imperfect proxy for the global partition of volcanic fluxes. The later
record is sparse and variable. Neither paper gives the precise sigmoid
used here. We kept the original amplitude because continental events alone
cannot measure global submarine activity. All reservoir sizes, weathering
laws and atmospheric reactions stayed fixed.

Changing the geological date shifted the combined median from
2.49325 to 2.3655 Gya. The individual dates moved later for 21 seeds,
earlier for 13 and did not change for eight. One should not subtract
100 Myr from an existing trajectory. Changing the supply of reduced
material also changes the selection environment.

## Comparison with the 2.5 Gya volcanic history

Use revision `d0a4636` to reproduce this section. It has the same
[population rules](physical-rates.md#competition-and-infection) as
the map-based calibration above.

The [original 650× data](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/goe-persistence.csv)
cover all 21 seeds from `hadean-01` through `hadean-21`, with no skipped
chemistry. Simulate them in a fresh directory with Node 26 and follow the
progress with `tail -f /tmp/goe-fit.log`.

```sh
node tools/ensemble.mjs --out /tmp/goe-fit --jobs 12 > /tmp/goe-fit.log 2>&1
```

The half-Myr traces cover 4.2–1.7 Gya at 1 Myr per simulated second, with
27 generations of 90 seconds and a final 70 seconds. [The event rule](goe.mjs)
takes the greatest 90 Myr increase whose endpoint is maintained for at
least another 90 Myr. The reported date is the midpoint. The target
applies to the median of the 21 dates. No abundance cutoff selects events
or removes histories. PAL denotes the present atmospheric level of oxygen.

The median date was **2.3545 Gya**, 24.5 Myr earlier than the centre of the
2.33 ± 0.10 Gya target. The middle half of the dates was 2.1725–2.529 Gya,
with a full range of 1.9035–2.8805. Ten were early, four within the
target and seven late. The median qualifying increase was 0.001889 PAL.
Five increases were smaller than 10⁻⁶ PAL. These dates include rises
that would be unconvincing as oxygenation events in isolation.

### Persistence and early oxygen

For each world, the median over 3.5–2.7 Gya measures early oxygen. The
median of these values was 1.37 × 10⁻¹¹ PAL. Twelve worlds exceeded 10⁻⁶
PAL at least once during that interval. For the 90 Myr immediately before
the selected rise the corresponding median was 1.12 × 10⁻⁹ PAL. The
absolute values near zero are sensitive to numerical precision.

Two different summaries distinguish a sustained rise across the ensemble
from persistence in a particular history.

- Taking the median across the worlds at each sample, oxygen was
  2.9 × 10⁻⁴ PAL at 2.33 Gya and never fell below 2.06 × 10⁻⁴ PAL from
  2.22 Gya through 1.7 Gya. The median at 1.7 Gya was 6.02 × 10⁻⁴ PAL.
  Different worlds can supply that median at different times. The
  ensemble report calls this minimum `minMedianPAL2220to1700`.
- Taking the minimum in each world over the last 300 Myr first, the
  median was 6.07 × 10⁻⁵ PAL. Eleven worlds remained above 10⁻⁶ PAL
  throughout this period, compared with zero in the previous 25,000×
  biological-clock ensemble. Some worlds still returned to near-anoxia.

Twenty worlds eventually fell below the qualifying endpoint. Eight
stayed above the start of the selected interval. The signed
`retainedGainPAL` subtracts the starting level from the lowest oxygen
level from the endpoint through 1.7 Gya. Separately, the strongest rise
that never undercut its endpoint (`toEndMidpointMa`) had a median date
of 2.5345 Gya and median gain of only 4.87 × 10⁻¹⁰ PAL. It can select a
different interval and does not determine the fit.

Seed 17 supplied the median date. Its event raised oxygen to 0.0223 PAL.
It fell below that endpoint at 2.129 Gya, reached a subsequent minimum
of 0.00267 PAL and finished at 0.0122 PAL.

### Model choices

The [population model](physical-rates.md#competition-and-infection)
now limits viral proliferation by host resources and the number of
susceptible cells. Reproducing populations compete for space even in a
full habitat. A mutant competing to replace a self-sufficient producer
has to support growth on the same inorganic resources. Wild lineages can
change the electron donor of an existing photosystem. The earlier
precursor experiment is included as part of this combination.

The mechanism choices were informed by pilot histories. The biological
multiplier is the only fitted continuous parameter. Neither weathering,
iron inventories, transport, nor the pre-existing shift in submarine
volcanism around 2.5 Gya was changed in this fit. The latter influences
the timing of the fall in reducing inputs. The simulated dates are
conditional on these geological assumptions.

### First independent check

With 650× fixed, [seeds 43–63](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/goe-persistence-validation.csv)
gave a median of **2.510 Gya**. This misses the early side of the target
by 80 Myr. The middle half was 2.3545–2.804 Gya. Fifteen dates were
early, two within target and four late. The 42 histories together gave
a median of 2.49325 Gya. None skipped a chemistry step. Replaying the
three instrumented calibration seeds (01, 03 and 06) with the default
runner produced byte-identical files.

Early oxygen had a median of 1.31 × 10⁻¹¹ PAL across the independent
worlds. At 1.7 Gya it was 1.23 × 10⁻⁴ PAL. The median trajectory
stayed at or above 4.93 × 10⁻⁵ PAL from 2.22 Gya, though only nine
individual worlds remained above 10⁻⁶ PAL throughout the final 300 Myr.
This supports a sustained change in the median atmosphere. The timing
match from the original seeds did not replicate.

To reproduce this check, use a fresh directory and pass
`--seeds "$(printf 'hadean-%s\n' {43..63} | paste -sd,)"` in Bash.
These seeds were subsequently used for model comparisons and are no
longer independent of those decisions.

### Sensitivity to the multiplier

A [750× comparison](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/goe-persistence-750.csv) on the same 21 seeds
gave an earlier median event at 2.513 Gya and a wider middle half of
2.350–3.2545 Gya. Thirteen were early, three within target and five
late. The median increase was 0.00676 PAL. The final median fell to
0.000138 PAL. Increasing throughput changes the competition for substrates,
the subsequent lineages and the history of oxygen sinks, so the final
abundance need not increase in proportion. Use `--scale 750` and a new
output directory for this comparison.

A [550× comparison](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/goe-persistence-550.csv) followed the independent
timing miss. On the initial and independent groups respectively the
medians were 2.4925 and 2.4385 Gya. The combined median of 2.44375 Gya
was 13.75 Myr early. On these same 42 seeds the median final oxygen
dropped from 2.41 × 10⁻⁴ PAL at 650× to 4.07 × 10⁻⁵ PAL at 550×.
Only 16 stayed above 10⁻⁶ PAL throughout the final 300 Myr at 550×.
Lowering biological throughput alone did not reproduce both outcomes.

## Previous biological clock ensemble

[Per-world measurements](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/goe-biological-clock.csv) cover seeds
`hadean-01` through `hadean-21`. These are historical results. Use the code at
`49118a5` with Node 26 to repeat this older model. Follow its progress with
`tail -f /tmp/goe.log`.

```sh
node tools/ensemble.mjs --out /tmp/goe-clock --scale 25000 --jobs 12 > /tmp/goe.log 2>&1
```

Histories start at 4.2 Gya and end at 1.7 Gya after 27 full 90 Myr
generations plus 70 Myr. The [event calculation](goe.mjs) checks all
5,001 half-Myr samples. It uses the midpoint of the greatest positive
90 Myr change whose final level is maintained throughout the next 90 Myr.
The rule is independent of absolute oxygen. A later reversal is reported
separately. PAL denotes the present atmospheric level of oxygen.

The previous gameplay and command-line default was **25,000×**. Each row below summarises a complete
ensemble with no skipped chemistry. The [CSV](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/goe-biological-clock.csv)
keeps one row per seed and multiplier. These comparisons use the same
biological population model, with no experimental restriction on which
photosystems can evolve.

| Multiplier | Median date (Gya) | Middle half (Gya) | Earlier / within / later | Median gain (PAL) | Median peak (PAL) | Later reversals |
| --- | --- | --- | --- | --- | --- | --- |
| 20,000× | 2.349 | 1.9935–2.802 | 9 / 4 / 8 | 1.37 × 10⁻¹¹ | 0.139 | 19 / 21 |
| 25,000× | 2.414 | 2.0835–3.4335 | 10 / 3 / 8 | 0.0380 | 0.509 | 21 / 21 |
| 30,000× | 2.943 | 2.3385–3.297 | 15 / 1 / 5 | 0.208 | 1.34 | 21 / 21 |

The 20,000× and 25,000× dates meet the target of 2.33 ± 0.10 Gya. At 20,000× eleven
qualifying rises are at most 1.38 × 10⁻¹¹ PAL. The 25,000× setting
gives a much larger median rise, at the cost of more variable dates and
higher peaks. This comparison uses no minimum oxygen concentration.

**The timing fit does not establish permanent oxygenation.** At 25,000×
dates span 1.902–4.0455 Gya. The median-date world, seed 06, gained
3.33 PAL, peaked at 7.51 PAL and fell below its qualifying endpoint at
2.278 Gya. All 21 eventually did so, although some retained appreciable
oxygen. Median final oxygen is 1.24 × 10⁻¹¹ PAL. The `persistentShare`
column divides the qualifying gain by the largest 90 Myr gain with the
same follow-up available, including spikes. Its median is 0.173 at
25,000× and 0.00233 at 20,000×.

Across 3.5–2.7 Gya the median of world medians is 2.17 × 10⁻¹³ PAL
at 25,000×. Sixteen worlds rise above 10⁻⁶ PAL at least once in that
interval. For the 90 Myr immediately preceding each event window the
median is 1.62 × 10⁻¹² PAL. The respective medians at 20,000× are
6.86 × 10⁻¹⁵ and 4.05 × 10⁻¹³ PAL. These abundance diagnostics never
select a date. Tiny simulated concentrations depend on numerical
precision and do not justify geological inferences.

The 30,000× trial includes a replay of seed 16 after the solver fix
in `22a4258`. Near-zero inputs had produced unstable numerical
derivatives. At the subdivision limit the solver now retries with a
perturbation based on its existing absolute tolerance. It still has to
pass the same acceptance checks. Previously completed histories never
used this recovery path. Individual trajectories can be very sensitive
to solver changes, especially after mutation and population turnover.

### Independent check

The [next 21 worlds](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/goe-biological-validation.csv) use the chosen
25,000× without further fitting. To repeat this check, pass
`--seeds "$(printf 'hadean-%s\n' {22..42} | paste -sd,)"` in Bash
with a new output directory. **The timing match did not generalise.**
The median was 2.8865 Gya with a middle half of 2.2365–3.5215 Gya.
Fourteen dates were early, two within target and five late. Median
gain was 0.0191 PAL and 20 worlds later reversed. The corresponding
fixed-interval and pre-event oxygen medians were 7.30 × 10⁻¹³ and
1.98 × 10⁻¹² PAL. All histories passed the integration checks.

Across the combined 42 worlds the median was 2.63925 Gya. Only five
dates were in the target window. Treat the selected scale as a
provisional fit to the original ensemble. A new model needs fresh
validation if these observations guide its development.

### Separate reaction-centre experiment

Thirteen of 21 calibration worlds and 15 of 21 independent worlds
already had a wild species carrying oxygenic carbon fixation at the
initial census. To test that starting bias, a [separate trial](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/goe-centre-experiment.csv)
on seeds 01–21 kept 25,000× and assigned zero proposal weight in
`species.js` to reactions consuming water and producing O₂ unless the
genome already had a light reaction centre. This was a hypothetical
evolutionary prerequisite. It did not change reaction stoichiometry.

None began with oxygenic carbon fixation. Nineteen later had a carrier
at a recorded census. The median date was 2.8745 Gya, with 14 early,
four on target and three late. Median gain was 0.0403 PAL and 20 worlds
later reversed. This trial did not resolve either the timing or the
frequent reversals, so the proposal restriction was left out of that
version of the game. A genome carrying a pathway does not establish its actual flux.

## What can be fitted?

Fit the fraction of global activity represented by a swimming patch with
`ecology.biologyMultiplier`. The same setting applies to every habitat
and every starting era. It rescales the global number of cells, their
biomass and their metabolic fluxes together. A cell still takes the same
time to divide, and local populations still compete at the same density.
Resource depletion can change later population sizes and birth rates.

Other uncertain quantities have different observational checks.

| Quantity | Independent constraint |
| --- | --- |
| Organic preservation and recycling | Carbon burial flux and sedimentary organic carbon inventory |
| Effective phage encounter rate | Host density, phage density and fraction of mortality from infection |
| Biologically active area and turnover | Standing biomass and primary production together |
| Reducing gas and ferrous iron supply | Outgassing, hydrothermal fluxes and iron deposition |
| Acquisition and spread of new metabolic capabilities | Timing and diversity of early metabolisms |

The event date alone cannot distinguish higher oxygen production from
weaker sinks. Keep the ocean and atmospheric inventories, reaction laws,
transport velocities and geological clock fixed. For scientific sources
see the [bibliography](../REFERENCES.md).

## Standing biomass and geological turnover

One simulated second advances the planet by one million years. A
representative window samples one nanolitre per grid square, or 10.752 µL
per window. One cell per square then corresponds to 10⁶ cells/mL, near
the upper end of typical modern surface counts
([Orcutt et al. 2011](https://doi.org/10.1128/MMBR.00039-10)). This
sampling convention is independent of the depth of the physical ocean
and the number of organisms drawn on screen.

We assign 10 attomoles to one compound unit in a cell. The starting
phototroph contains 3.48 nucleotide units, or 1.08 fg P. For comparison,
[Bertilsson et al. 2003](https://doi.org/10.4319/lo.2003.48.5.1721)
measured about 1 fg P in nutrient-replete MED4 and 0.3 fg under
phosphorus limitation. Both the sample volume and the amount per unit
are modelling assumptions. Other organisms pay for their own compositions.
These choices do not establish the carbon content of real Archean cells.

Write A for the number of grid squares and U for the mol/m³ represented
by one bulk compound unit. At patch multiplier M, the stock coefficient
B is `M × (10⁻¹⁷ mol / 10⁻¹² m³) / U`. Founding, recruitment, replacement
and death all use B/A. Set M before founding so a cell always returns
the inventory that paid for its body.

At full speed, one 45-second copy takes 12 physical hours. One million
years therefore represents T = 32,872,500,000 assay seconds. The CLI
accepts the equivalent flux conversion S = B × T as `--scale`
(`LIFE.scale`). With these reference units, M = 1 gives S ≈ 585,729,
and M = 0.1 gives S ≈ 58,573. Halving S halves the number of cells
represented. In builds that held B fixed, a value of 178 instead implied
one full-speed copy every 4.5 years. The planet output records the scale,
multiplier and turnover so the two conventions can be distinguished.
Substrate supply, ATP and maintenance determine the realised birth rate.
The swimming game and the 90-second evolution interval are unchanged.

For a geological substep h the [planet](../js/planet.js) integrates
representative cell counts over h × T seconds. While there is room,
population grows exponentially at the per-cell birth rate less starvation
and infection. Depletion slows copying through the reaction and uptake budgets.
At a surface or phage limit, additional births replace residents. If I is the integral of population over cell time,
gross births are b × I and deaths are gross births minus the change
in population. Multiply each per-cell metabolic flux by I and apply the
stock conversion once. This avoids applying T twice. The oldest cohort
dies first and returns its full composition to the water. The
[solver](../js/bulk.js) commits these transfers only on accepted steps.

The founding assay tests primary producers without preformed organics.
Glucose-producing founders have a removable nitrogen fixation enzyme.
Dark habitats can also test consumers on organics arriving from elsewhere.
The population assay uses the bulk inventory per volume, including food in
clumps, from the reservoir that will actually pay for the resulting flux.

Reaction centres spend captured photons on active chemistry or cyclic
ATP synthesis. The cyclic yield per unused turnover is the active ATP
yield times `ecology.cyclicGain`, capped by the energy available for both
chemistry and ATP. This applies to swimming, selection and bulk metabolism.
Doubling the gain and halving the bare core's collecting area keeps its
idle power approximately unchanged while making an antenna useful. A vacant habitat samples established wild populations in
proportion to area-weighted abundance among those predicted to grow
there. Migrants bring their existing biomass and the same proportion of any
matching phage population. Fractional virion densities persist across
generations and saves because one window represents a whole biome. The model assumes
well-mixed dispersal at this resolution. If no source qualifies, the
original local recruitment rule still requires a funded founder.

Selection observes births, deaths and cell-minutes. Replacement at a
phage equilibrium counts as lysis in the mortality regression. A death due to
displacement still recycles a body but does not count towards the
estimated intrinsic mortality of a rare mutant. Training on total deaths
at capacity would teach the regression that every extra birth predicts
an extra death even when maintenance is covered and infection absent.

After mutation or branching, the [planetary assay](../js/planet.js)
continues using the parent's reactions. The proposed phenotype supplies
its daughter composition and copying cost to the [reaction balance](../js/cell.js).
Each incoming body must also cover the parent's structural requirements
for each building block and iron while that machinery is in use. The
model freezes this incoming composition until the old cohort is gone.
Selection credits the active genome. Within a lineage, subsequent wild
mutation attempts wait for replacement to finish. A branch can still
form. Player edits take effect locally as before, while planetary fluxes
wait for replacement. Saves preserve pending transitions.

Founder counts are limited by the scarcest required solute. Replenishing
the player's background lineage uses the same resource check. Saves
keep their own stock conversion across changes to the default. A legacy
clock override becomes a stock-preserving conversion at today's copy rate.
When an older save only supplies a throughput and turnover, recover its
stock from their ratio, return the recorded bodies to water once and fund
them again at the current conversion if it differs. This can reduce counts.

### Whole-cell biomass budget

The [pond assay](../js/cell.js) measures two things independently. It
records how far each reaction actually runs and sums signed transfers
across the membrane, including passive diffusion and overflow. The
positive part of the second sum is the most of that solute the population
can export per cell-second. A growing store, an unfinished copy and the
half of a store carried away by a sister never cross that boundary.

The first sample spans seconds 30–70. If the cell divides by then, start
a new sample at division and follow it until the next division or second
120. Sometimes storage synthesis initially fills the ATP pool and
suppresses respiration. If the projected cell would starve yet its live
ATP is above its starting charge and it can throttle respiration,
repeat the sample once after two ATP stores' worth of maintenance.
The extra warm-up is limited to 4,096 ticks to bound work in mods.
This is a finite assay. It can miss behaviours that appear later.

The [allocation](../js/flux.js) uses the same four structural materials
as the swimming cell and lysis. Let $B_i$ be the amount of glucose,
amino acids, membrane lipids or nucleotides needed per daughter. For
reaction extents $x_j$, stoichiometry $S_{ij}$ and birth rate $b$,
the net exchange with water is

$$
J_i = \sum_j S_{ij} x_j - b B_i, \qquad
-U_i \leq J_i \leq E_i.
$$

$U_i$ is the shared uptake capacity at the available concentration.
$E_i$ is the measured net efflux. Every extent is between zero and its
assayed maximum. Both sides of a reaction, including water, move
together. An internal product can feed another reaction or become
biomass. If it has no destination the producing reaction slows too.

Within those bounds match the observed releases, pay maintenance and
then maximise complete copies, in that order. Unused photons can power
cyclic ATP. Only cells with funded upkeep can copy, subject to the
minimum division time. If building biomass itself earns ATP, a fraction
of the population may grow while the rest starves. The ATP shortfall
after paying for those copies determines the starvation rate.
The planetary solver charges the reaction flux and the change in living
stock separately. Founding uses the net exchange directly. Only accepted
steps train selection or supply the swimming window with fresh debris.

For a given assay, changing the surrounding water changes the import
bounds but leaves the reaction coefficients fixed. The [allocator](../js/flux.js)
can replay the last sequence of pivots on the new bounds. It checks
the limiting row, including the tie break, at every pivot. A change
restarts the full solve. The shortcut preserves the original arithmetic
and permits switches between metabolic pathways.

## Historical experiments before biological population dynamics

#### Four-seed verification

[Four Hadean histories](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/biomass-budget.csv) ran at 350,000× from 4.2 to
1.7 Gya with 90 Myr generations, 0.25 Myr chemistry steps and PTC. No
chemistry steps were skipped. At 87 samples per history every lineage
covered all four organic structural requirements and iron to relative
tolerance 10⁻⁹. The largest absolute full-run redox residual was
1.86 × 10⁻¹⁵ Tmol O₂ equivalents/yr. The material balance test at the time
counted burial as export from the living and dissolved pools. The crust
still tracks buried organic carbon rather than every sedimentary element.

| Seed | Final biomass (Gt C) | Final lineages with funded production | Final O₂ (PAL) |
|---|---:|---:|---:|
| 01 | 0.000149 | 0/206 | 6.37 × 10⁻¹⁹ |
| 05 | 0.000235 | 3/202 | 2.63 × 10⁻¹³ |
| 08 | 0.000328 | 10/208 | 2.53 × 10⁻¹² |
| 15 | 0.000372 | 13/201 | 1.16 × 10⁻¹¹ |

These runs remain anoxic. The formal median midpoint of 2.498 Gya
describes trace fluctuations. Starvation still removes representative
cells on the population clock, so a lineage can persist for a long
time without funding any production. The fraction of the final
population awaiting a phenotype switch ranges from 86% to 100%.

### Earlier trace substrates and apparent growth (0a8bde8)

The [bulk calculation](../js/planet.js) compares each input with its
actual assayed concentration. The old minimum of 10⁻¹² could suppress
activity even when the bulk concentration exceeded the measured one.
A zero external supply blocks a pathway requiring that input. Reactions
using material already produced internally do not need that external
supply.

Removing the minimum alone caused the implicit solve to fail in seed
01 at 568 Myr elapsed. A short assay can draw on stores and report a
demand that local water could never deliver continuously. For each
external input, we now bound the fraction of assayed demand that can
run by local concentration times [drawRate](../js/cell.js) divided by
total assayed demand for that input. This shares the existing transport
capacity proportionally across consuming pathways. It introduces no
fitted concentration scale. The ordinary multi-input gathering penalty
still applies whenever it is more restrictive.

#### Assay check on the four original histories at 53452d7

All four control simulations reproduced their output byte for byte.
At 1.7 Gya we replayed the active phenotype of every surviving lineage
at its cached assay conditions, following one daughter after division.
We extended observation to 1,000 gameplay seconds or death. A second
trial started with all solute stores empty and unchanged starting ATP.
The counts below are lineages, without population weighting.

| Seed | Tested | Positive assay rate | Unfinished component stalled | Died before dividing |
|---|---:|---:|---:|---:|
| 01 | 203 | 189 | 168 | 152 |
| 05 | 201 | 176 | 148 | 122 |
| 08 | 208 | 176 | 146 | 94 |
| 15 | 204 | 182 | 162 | 141 |

The last two columns refer to positive-rate lineages. None divided in
1,000 seconds, though only four reported at least one copy per 1,000
seconds. Of 723 positive rates, 711 still showed some progress with
empty stores. Removing the starting material cut progress by at least
99% in 123 cases. Initial stores explain only part of the discrepancy.

For example, seed 01 lineage 81 advanced from 27.29% to 29.91% of a
copy in seconds 30–70 by finishing its membrane. Its glucose store fell
from 0.892 to 0.040 units, genome replication reached only 2.65 × 10⁻¹⁴
of a copy and it died at 672.5 seconds. Its inferred rate fell from
6.54 × 10⁻⁴ to 1.94 × 10⁻¹¹ copies/s without starting material.

At that revision the cell assay estimated growth from total
material laid down during seconds 30–70 when a division cycle is
unavailable. It can therefore infer a positive rate even if an essential
component makes no progress. The uptake bound limits the planetary
flux that can result. A sustainable division estimate would also have
to account for the slowest required component and continuing ATP supply.

#### Replays with the transport limit

[Updated histories](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/trace-substrates.csv) use the same 350,000×, 90 Myr
generations, 0.25 Myr chemistry steps and PTC as the control. At 1.7 Gya,
702 of 803 surviving lineages had positive raw assay rates. Of those,
575 had at least one unfinished component stall over the 40-second
window and 463 died in the extended test. None divided. These are
observations at the final environment, not a count of divisions over
the history.

| Seed | Final population awaiting switch | Final O₂ (PAL) |
|---|---:|---:|
| 01 | 100% | 5.12 × 10⁻¹⁹ |
| 05 | 23.0% | 4.01 × 10⁻¹¹ |
| 08 | 16.3% | 3.08 × 10⁻¹¹ |
| 15 | 98.4% | 3.66 × 10⁻¹³ |

The pending fraction weights lineages by their representative counts.
Seed 08 peaked at 0.102 PAL at 3.988 Gya before losing most of its
atmospheric oxygen. None sustained high oxygen through 1.7 Gya.
All four histories reproduced byte for byte without skipped chemistry
steps. The largest absolute full-run redox residual was 3.26 × 10⁻¹⁵
Tmol O₂ equivalents/yr.

### Earlier production-driven turnover at 350,000× (53452d7)

[Four Hadean histories](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/production-turnover.csv) ran from 4.2 to 1.7 Gya
with 90 Myr generations, 0.25 Myr chemistry steps and PTC. No steps
were skipped. The median qualifying midpoint was 2.502 Gya. Even the
highest peak across these histories stayed below 10⁻¹⁰ PAL, so the
timing statistic here describes tiny variations in an anoxic atmosphere.

| Seed | Final Gt C | Active genome items | Selected genome items | Population awaiting switch | Final O₂ (PAL) |
|---|---:|---:|---:|---:|---:|
| 01 | 0.000243 | 2.04 | 4.42 | 99.5% | 4.90 × 10⁻¹⁹ |
| 05 | 0.001097 | 6.00 | 6.60 | 80.7% | 3.39 × 10⁻¹¹ |
| 08 | 0.002580 | 11.71 | 11.90 | 12.1% | 6.94 × 10⁻¹¹ |
| 15 | 0.000611 | 2.71 | 4.74 | 96.3% | 1.93 × 10⁻¹² |

Genome means and pending shares use representative counts summed across
habitats. A pending lineage counts in full until activation. Carbon is
area weighted. All sampled lineages covered active structural requirements
for the four organic blocks and iron at 87 snapshots per seed (relative
tolerance 10⁻⁹). The largest absolute full-run [redox residual](#net-redox-budget)
was 5.12 × 10⁻⁸ Tmol O₂ equivalents/yr in seed 15, concentrated around
168–170 Myr elapsed. The full-cohort switch can stall evolution for
slow producers. These four seeds do not establish ensemble calibration.

### Earlier direct payment experiment (edcb50d)

In this superseded version, `Planet.remodel` charged the standing population the
structural costs from [BUILD](../js/cell.js) and iron cofactors. Stores
above the old structural minimum are available first. Local water supplies
the balance directly as building blocks, with ferrous iron used before
ferric iron. Dismantling returns components to water, preserving iron
oxidation states. Increasing capacity never fills reserves. This is an
instantaneous material transfer with no separate ATP charge or synthesis
from precursors.

An unaffordable wild mutation leaves the genome unchanged. A new branch
inherits the parent genome if it cannot pay for its changes. For player
edits and older saved inventories we retain the genome and reduce the
planetary population to the fraction that can be built, releasing excess
material. This accounting applies to planetary inventories.

Four 350,000× Hadean replays used the settings below. At all 87 sampled
times per seed, every lineage covered each of the four organic structural
requirements to within rounding. The full assay also includes stores and
partial copies, so it can exceed the material needed for structure.

| Seed | Final recorded Gt C | Recorded / full assay | Mean genome items | Lineages |
|---|---:|---:|---:|---:|
| 01 | 0.000306 | 81.6% | 3.72 | 185 |
| 05 | 0.000388 | 83.3% | 3.34 | 188 |
| 08 | 0.000908 | 80.9% | 5.37 | 197 |
| 15 | 0.000790 | 80.9% | 5.44 | 213 |

### Four-seed check at 350,000× before phenotype costs

[Cell and water inventories after separating turnover](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/turnover-stocks.csv)
use the same units and four selected seeds as the earlier
[biomass audit](#material-stored-in-living-populations). Each founder
population paid for its entire initial mass. Subsequent mutations and
changes in water composition alter the assayed daughter composition.
Surviving cells retain their booked mass until death, so `fullGtC`
can diverge from `organicGtC` after settlement.

| Seed | Final biomass (Gt C) | Final atmospheric O₂ (PAL) |
|---|---:|---:|
| 01 | 0.000495 | 1.45 × 10⁻¹⁰ |
| 05 | 0.000667 | 8.98 × 10⁻⁴ |
| 08 | 0.000814 | 9.12 × 10⁻¹⁰ |
| 15 | 0.000694 | 3.32 × 10⁻¹⁰ |

The four 4.2–1.7 Gya runs used 90 seconds per generation, PTC and
0.25 Myr chemistry steps. All four ran without skipped steps and
repeated byte for byte. Applying the [redox budget](#net-redox-budget)
with both direct and short-lived burial, the largest absolute full-run
residual was 2.69 × 10⁻¹² Tmol O₂ equivalents/yr. Standing stocks are
now far below the modern marine comparison of 6 Gt C. The conversion
and biomass have not been calibrated against the Archean. The historical
ensembles below predate this change.

### Why the biomass estimates diverge

We replayed the four runs at `9dd6d3b` with passive tracers. The table
compares recorded organic carbon at 1.7 Gya with two estimates for
the same population. The full assay includes stores and material
already invested in copying. The structural estimate counts only
`ph.cost` for the four [building blocks](../js/cell.js), divided by
each block's `per` and converted to carbon. Even the structural check
allows excess carbon in one compound to offset deficits in another.

| Seed | Recorded / full | Recorded / structural | Founder share | Mean genome items | Lineages below structural |
|---|---:|---:|---:|---:|---:|
| 01 | 17.4% | 21.5% | >99.999% | 14.8 | 186/187 |
| 05 | 21.1% | 26.1% | 95.407% | 12.7 | 192/195 |
| 08 | 21.9% | 26.9% | 96.439% | 14.8 | 202/202 |
| 15 | 18.7% | 23.1% | 99.141% | 16.1 | 193/194 |

Founder share tracks representative counts from settlement, splitting
the tracer with each lineage and removing the same fraction as mortality.
New recruits and births add zero to the tracer. The share and mean genome
size use counts per window summed across habitats. Carbon totals use
habitat area. All founders began with two genome items. This tracer
measures how slowly the bookkeeping replaces initial cohorts. It says
nothing about the lifespan of individual microbes.

[World.catchUp](../js/world.js) offers mutations on the evolutionary
clock even when almost no representative births occur. [Planet.freshen](../js/planet.js)
updates the assay for the entire lineage. Existing cells keep their
old inventory, and a new branch inherits a fraction of that inventory.
For population N, assayed carbon per cell B and recorded carbon M,
the gap is `D = N × B − M`. Each birth adds B to both estimates, so
[Life.commit](../js/planet.js) leaves `D' = (1 − lost) × D` at fixed B.
The rapidly recycled copies never replace any of the standing stock.

We tracked each change N × ΔB through splits and mortality. Assay
refreshes with a changed genome accounted for 96–99% of the final gap,
including any simultaneous environmental changes. First assays after
branching added 8–12% and refreshes with unchanged genomes offset 7–8%.
All four output files matched the original simulations byte for byte.
The structural shortfall alone accounts for 75.5–76.8% of the full gap.
Amino acids account for 46–52% of that structural shortfall.

## Learning from planetary populations

Each offscreen biome trains its [selection model](../js/selection.js)
once per generation with the births and deaths committed by
[planetary chemistry](../js/planet.js). For each species, sum fractional
births and deaths separately. Divide by cell-minutes of exposure, using
the population at the start of each step times the accepted duration in
seconds divided by 60. Bulk populations have no wait for division, so
growth and mortality use the same exposure. The population represents a
single window. Biome area and the biology multiplier scale chemical fluxes
but do not multiply the statistical weight of observations.

The update happens before extinct species are removed and before the next
mutations are scored. Visible biomes continue to use the individual cells
observed by [World](../js/world.js). The mutation proposal weights, trait
definitions, minimum observation time and regression priors are unchanged.

### Digestion in the selection forecast

The [forecast](../js/species.js) compares swimming past debris with
[foraging for it](../js/digestion.js). A lineage in the window sees each
nearby flake once, provided a hungry cell can pay for the shot. Outside
the window the forecast sets aside the flake share of the same bulk
inventory before calculating dissolved uptake. Self-sufficiency tests
still require the producer to make its own food.

Encounters depend on the area searched per second and the time spent
feeding. The forecast charges ATP and amino acids per shot and estimates
uptake near the centre of the resulting patch. A tether delivers a share
directly. This is an estimate for comparing genomes. Scoring never
consumes debris, releases nutrients or adds a flux to the planet. In
the window, cells actually have to hit the flake and compete for the spill.

## Enzyme proposals using intracellular products

All 21 planets evolved light-driven carbon fixation together with
aerobic glucose respiration. On 17 planets, 44 lineages combined these
with pigment antennae, reproduced, took up CO₂ and released O₂ while
lacking glucose methanogenesis. Of these, 42 had births exceed losses
in at least one such generation. None also carried the phototroph
starter's amino acid synthesis enzyme. At 1.7 Gya, 38 active lineages
remained across those 17 planets.

At each planet's oxygen peak, 736 of 901 oxygen emitters carrying the
oxygenic photosystem still carried glucose methanogenesis. Restricting
the comparison to seeds 01, 02, 08, 11, 13, 17, 18 and 21 gives
244 of 290 here and 364 of 433 previously. These are counts of species,
not shares of gas production.

The median qualifying midpoint was 2.499 Gya (inclusive quartiles
2.4345 and 3.790 Gya). Sixteen were earlier than the target window,
four within it and one later. The median rise was 2.29 × 10⁻¹⁰ PAL.
Nineteen planets subsequently dropped below their qualifying endpoints.
Seed 15 ended at 7.19 × 10⁻⁴ PAL. The other 20 ended below 4 × 10⁻¹⁰ PAL.
All 21 completed without skipped chemistry steps.

The [per-seed results](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/goe-internal-substrates.csv) use the same seeds,
clock, chemistry settings and 350,000× multiplier as the run at
`40fcb55` below. The new run used `c98bf2d`. A temporary observer in
`Life.record` summed births, losses and net exchanges for each species ID
over accepted chemistry substeps, using the population before each
update. The first 810 Myr of seed 01 reproduced all 1,621 atmospheric
oxygen samples with the observer removed.

Count each species ID once per category per seed. A lineage can change
categories as it evolves. `light` requires light-driven
`co2+h2o>glc+o2`, and `paired` also requires `glc+o2>co2+h2o`.
`mixed` and `nonMethane` distinguish presence and absence of the
`glc>ch4+co2` enzyme among paired species. `starter` also requires
an antenna and `glc+nh3>aa+h2o` in a nonMethane genome.

For `active`, a nonMethane lineage must have positive births, net CO₂
uptake and net O₂ release in the same generation. Births are fractional.
These are whole-cell exchanges. They cannot establish how much flux
passed through each individual enzyme. Of these active lineages,
`antenna` carries pigment antennae, `fullActive` meets the starter
criterion, `netGrowth` has births exceeding losses and `noMethaneRelease`
has nonpositive net methane exchange in a qualifying interval.
`firstGenMa` dates the start of the first qualifying generation.
`longestMyr` and `name` describe the longest consecutive active span
for one ID, including the final 70 Myr where applicable. `fullIntervals`
counts qualifying species-generations lasting 90 Myr.

At each planet's first atmospheric oxygen maximum, `peakOxy` counts
net O₂ emitters carrying `co2+h2o>glc+o2` with either energy source.
`peakMethane`, `peakPaired` and `peakNonMethane` count those with the
methanogenesis enzyme, the paired enzymes and the nonMethane combination,
respectively. The three `final` species counts use the last 0.5 Myr of
the run. Oxygen levels are in present atmospheric levels (PAL).

### Oxygen budgets and geological hydrogen

The [oxygen budgets](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/oxygen-budgets.csv) use the same 21 seeds.
Replays at `1cda2d6` matched all 5,000 post-step O₂ samples in each
original. Eight peaks were below 3 × 10⁻⁹ PAL and thirteen exceeded
10⁻⁴ PAL. For these diagnostics only, use 10⁻⁸ PAL in the gap between
groups. Twelve planets fell below this level after their maximum.

Compare the last 20 Myr of every history (`last`). For the twelve
declines also compare the 20 Myr ending at peak oxygen (`pre`) with
the 20 Myr following the first subsequent crossing below 10⁻⁸ PAL
(`post`). Times are in Ma before present. Fluxes through `net` are
Tmol O₂/yr, averaged over accepted substeps with biome area weights.
Add net biological O₂ and N₂O photolysis, then subtract H₂, methane,
sulfide and ferrous iron oxidation, organic weathering, other oxidative
weathering and lightning. The balance is the rate of change of total
atmosphere and ocean O₂. `bur` counts dissolved organic carbon buried
on the sea floor in Tmol C/yr, excluding direct burial at death.
`nitrateN` is net biological nitrate uptake in Tmol N/yr.

Across the 20 anoxic endpoints, median H₂ and methane oxidation together
consumed 88.5% of net biological O₂ in the final 20 Myr. This includes
gases from all sources. Across the 12 declines, sea-floor organic carbon
burial decreased in 11 and net biological O₂ decreased in seven.
Comparisons across these windows do not isolate individual causes.

In these historical runs the geological H₂ input started at 3 Tmol/yr. [Claire et al. (2014),
p. 369](https://research-repository.st-andrews.ac.uk/bitstream/handle/10023/5098/Claire2014GCA_SMIFmodel.pdf?sequence=2#page=5)
used this flux for a late Archean atmospheric scenario. Applying it to
water at 4.2 Gya and subsequently reducing it with hydrogen escape and
the shift in volcanism were modelling choices. At 1.77 Gya, the model
supplied 1.38, 0.91, 0.72 and 1.68 Tmol H₂/yr on seeds 02, 03, 05
and 13 respectively. A diagnostic replay matched each original through
that date, then zeroed only the H₂ entries in `Planet.rock` for the
final 70 Myr. All four accumulated oxygen (`noRockH2FinalPAL` compared
with the original `endPAL`). This extreme test measures sensitivity.
It does not estimate the geologically appropriate rate.

### Net redox budget

The [21-seed ledger](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/redox-budgets.csv) tracks the atmosphere, ocean
(including all biome waters) and living cells together. Rock, mantle
and space are outside this boundary. Geological supply counts on entry,
even if the compound has yet to react. The calculation measures changes
in the oxidising power of the surface system. It does not infer the
redox state of the mantle or track a closed solid Earth.

All rates are in **Tmol O₂ equivalents per year**, positive for oxidation
of the surface system. Each seed has four rows. `all` covers 4.2–1.7 Gya,
`afterFirstMyr` omits just the first Myr as a sensitivity check,
`target` covers 2.375–2.285 Gya, and `last` covers 1.72–1.70 Gya.
Each window uses the inventory at the start and end and the transfers
between them. The full history includes initial equilibration.

For each molecule, use the historical `RED` formula
to calculate oxygen demand relative to CO₂, water, sulfate, ferric iron,
phosphate and N₂. With element symbols denoting atom counts, the demand is
`(4C + H − 2O + 6S + 3Fe + 5P) / 4`. O₂ itself has demand −1.
An import contributes minus its demand. An export contributes its demand.
Internal reactions and transfers cancel. For example, H₂ escape adds
0.5 per molecule and the old external geological H₂ supply subtracted 0.5.
For a budget including the current mineral inventories, H₂ production
is internal. Two Fe(II) lose the reducing power gained by one H₂.

Sum accepted transfer amounts by compound, weighted by biome area,
including all mineral reactants and products. Thus pyrite burial credits
3.75 per FeS₂ after accounting for H₂ released. `ferrousBurial` includes
siderite and vivianite. `dissolvedOrganic` includes glucose, amino acids,
acetate, lipids and nucleotides buried at the sea floor. `dead`
counts direct burial of those compounds at death and extinction.
`iron` includes both hydrothermal and riverine Fe²⁺ inputs. The three
weathering columns use actual O₂ uptake. The signed sum of `sources`
and `sinks` gives `net`.

For an independent check, compute minus the change in oxygen demand of
all finite pools and cell contents per year. `O2change` includes both
atmospheric and dissolved O₂. `gasChange` groups methane, ammonia,
sulfide, hydrogen and nitrous oxide in air and water. `cellChange`
includes biomass and intracellular stores. `residual` is the inventory
change rate minus net external flux. A negative cell contribution means
that cells accumulated reducing power. It can coexist with an increase
in free oxygen.

Replaying at `c0103b6` with a temporary transfer and inventory observer
reproduced all 21 original planetary JSON files byte for byte. Across
the 84 windows the largest absolute residual was 7.02 × 10⁻⁸ Tmol O₂
equivalents/yr. The balance checks the simulated surface inventory.
It does not validate the prescribed geological fluxes.

| Window | Mean sources | Mean sinks | Mean net | Median net | Positive seeds |
|---|---:|---:|---:|---:|---:|
| 4.2–1.7 Gya | 1.175799 | −1.176638 | −0.0008385 | +0.001275 | 12 |
| 4.199–1.7 Gya | 1.174392 | −1.176390 | −0.001998 | +0.0001233 | 12 |
| 2.375–2.285 Gya | 0.686306 | −0.700513 | −0.014207 | −0.0008821 | 5 |
| 1.72–1.70 Gya | 0.625048 | −0.621412 | +0.003636 | −0.00001295 | 8 |

The median falls by about 90% when the first Myr is excluded. Across
the full histories, initial depletion of dissolved organics contributes
about +0.00103 on the inventory side. Changes in reducing power held
by living cells drive much of the variation between seeds. Seed 15
gained free oxygen while its cells accumulated 3.45 × 10¹⁹ mol O₂
equivalents of reducing power. In the target window, nitrate inventory
changes alone averaged −0.01199, including −0.3765 on seed 05.

### Material stored in living populations

The [cell and environmental inventories](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/biomass-stocks.csv) compare
seed 01 with three high cellular inventories from the redox audit.
These four selected replays at `1b42165` matched the original full JSON
outputs byte for byte. Ages are Ma before present. Sampled after initial
settlement and at 2.33 and 1.7 Gya, the stocks exclude rock and space.

* `organicGtC` is carbon in cellular glucose, amino acids, acetate,
  lipids and nucleotides, including intracellular stores. Use the
  actual species mass arrays weighted by biome area, divided by
  `squaresPerPopulation` and converted to mol, then 12 g C/mol.
* `fullGtC` applies the same calculation to population times current
  assayed daughter composition. This hypothetical requirement is
  separate from the booked mass. `pop` sums population counts across
  representative windows before area weighting.
* Remaining columns give mol of each element (capitalised symbol)
  or compound (lowercase ID) in cells and outside cells. Outside
  includes air and all water, weighted by area and capacity. Include
  the climate model's dissolved inorganic carbon inventory of
  `3.2e18 * sqrt(pCO2 / 0.00028)` mol alongside atmospheric CO₂.
  The solver's incremental buffer capacity is its derivative.

At 1.7 Gya the four stocks ranged from 528 to 367,025 Gt C. For scale,
[Bar-On et al. (2018)](https://doi.org/10.1073/pnas.1711842115)
estimate about 6 Gt C in modern marine life and 550 Gt C in all modern
life. These are comparisons, not Archean targets. The 350,000× factor
multiplies both standing biomass and exchange rates. At settlement
`Planet.found` limits the material withdrawn from water but leaves the
population count unchanged. Metabolic activity then uses this count
while death releases the mass actually accumulated. Conservation of
the recorded stock therefore does not ensure a realistic biomass or
consistency between mass and metabolising population.

### Seed 15 and hydrogen consumption

Only seed 15 retained more than 10⁻⁹ PAL at 1.7 Gya. A temporary
observer recorded accepted fluxes as in the oxygen budget below.
The complete JSON output matched the ensemble run byte for byte.
Two separate replays matched every O₂ sample up to the intervention.
Each comparison spans one generation.

* At 2.040 Gya (2160 Myr elapsed), the ice population of *Cyanococcus
  agilis* (ID 47) gained the Wood–Ljungdahl complex, which converts
  CO₂ and H₂ into acetate and water. Its net H₂ release fell from 0.431
  to 0.164 Tmol/yr over 5 Myr. Its O₂ output also fell, from 0.216 to
  0.162 Tmol/yr. At two H₂ per O₂, the reduction in potential oxygen
  demand exceeded the lost production by about 0.080 Tmol O₂/yr.
  Restoring only this species' previous genome after evolution and
  before refreshing assays gave 9.74 × 10⁻¹⁰ PAL after 5 Myr, compared
  with 3.64 × 10⁻⁴ PAL in the original. After 90 Myr the values were
  6.14 × 10⁻¹⁰ and 2.11 × 10⁻⁴ PAL.
* At 1.950 Gya (2250 Myr elapsed), skipping the entire planetary
  evolution update left 2.07 × 10⁻⁴ PAL after 2.5 Myr. The original
  peaked at 2.08 × 10⁻³ PAL then. Compared with the preceding 10 Myr,
  mean biological O₂ output rose from 4.77 to 4.92 Tmol/yr and methane
  oxidation demand fell from 1.13 to 0.96 Tmol O₂/yr. This test does
  not isolate a specific mutation at the second jump.

By 1.7 Gya, oxygen was declining again. Hydrogen and methane oxidation
together consumed about 86% of net biological oxygen output over the
last 20 Myr. The simulation ends before the long-term outcome is known.

## 350,000× ensemble after removing growth floors

The [21 histories](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/goe-350000.csv) at commit `40fcb55` used posterior
mean selection and seeds `hadean-01` through `hadean-21`. Run each seed
in a separate process, substituting its name in the command below.

```sh
node tools/planet.mjs hadean-01.json --seeds hadean-01 --era hadean --scale 350000 --ptc --chemistry-step 0.25 --seconds 2500 --gen-s 90 --trace-o2
```

All runs span 4.2–1.7 Gya with 5,001 samples at 0.5 Myr intervals and
zero skipped chemistry steps. The final 70 Myr follow 27 full generations.
The CSV contains the output of `tools/goe.mjs` plus oxygen at 2.33 Gya
(`pal2330`) and the first date of peak oxygen (`peakMa`).
PAL denotes the model's present atmospheric oxygen level.

The largest 90 Myr rise whose endpoint held for another 90 Myr had
a median midpoint of **2.870 Gya**, 540 Myr earlier than the target
centre. All 21 were earlier than the 2.23–2.43 Gya window. Ten fell
between 2.4415 and 2.535 Gya, one at 2.870 Gya and ten between 3.430
and 4.058 Gya. The inclusive quartiles were 2.4915 and 3.8755 Gya.

The median qualifying rise was only 3.63 × 10⁻¹⁰ PAL. Thirteen rises
were smaller than 10⁻⁸ PAL. All eight larger rises subsequently fell
below their endpoints, as did ten of the smaller ones. These magnitude
comparisons do not filter the timing metric. Median peak oxygen was
0.0185 PAL, but every planet ended below 1.35 × 10⁻⁹ PAL.

Across seeds, the median of each history's median oxygen from 3.5 to
2.7 Gya was 1.30 × 10⁻¹⁰ PAL. At 2.33 Gya median oxygen was
3.75 × 10⁻¹⁰ PAL. Seed 21 reached 4.68 × 10⁻⁴ PAL then and declined
to 5.50 × 10⁻¹⁰ PAL by 1.7 Gya.

### Why oxygen fell after the peak

The [oxygen budgets](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/oxygen-decline.csv) cover eight selected histories
from the ensemble above, spanning rapid and gradual losses. Replaying
the model at `40fcb55` reproduced every atmospheric oxygen sample through
each audited interval. For this diagnostic, compare the 20 Myr ending at
each history's global peak with the interval from there to the first
sample below 10⁻⁸ PAL. This cutoff marks the end of the decline for
accounting only. It does not enter the GOE metric. The decline can include
secondary peaks, especially in seed 18.

Sum each process's accepted flux over the atmosphere, sea and biome
waters, weighting local fluxes by area and cancelling internal transfers.
Divide by the elapsed years. Columns from `bio` through `net` are signed
Tmol O₂/yr. They include net biological exchange, oxidation of methane,
hydrogen, sulfide, dissolved iron, organic carbon, ferrous minerals and
pyrite, nitrous oxide photolysis, lightning, and the resulting balance.
At 1 PAL = 3.717 × 10¹⁹ mol atmospheric O₂, each half-Myr balance
matched the inventory change within 5 × 10⁻⁹ Tmol O₂/yr.

During the declines, methane and hydrogen oxidation together consumed
79–95% of net biological oxygen output (`gasShare`). The remaining
sinks, including sulfide oxidation and weathering, took more than the
remaining supply. Dissolved iron oxidation stayed level or slowed.
The extra columns `bioch4` and `bioh2` give the oxygen needed to oxidize
net biological methane and hydrogen emissions, in Tmol O₂/yr. They
are diagnostics already represented in the gas budget. The columns
`methanogens` and `splitters` give the corresponding contributions from
species carrying glucose-to-methane and water-splitting reactions.
These are species totals, so they cannot isolate individual enzymes.

Two isolated perturbations tested the causes. Each matched the original
oxygen trace up to the intervention. Subsequent evolution could diverge.

- **Nitrate.** Double dissolved nitrate once in the deep sea and every
  biome at 2.465 Gya in seed 08 and 2.700 Gya in seed 13. At the
  original collapse dates (2.459 and 2.671 Gya), oxygen reached 0.0574
  and 0.1083 PAL respectively, versus 7.96 × 10⁻¹¹ and 1.42 × 10⁻¹⁰
  PAL originally. Seed 08 crossed below 10⁻⁸ PAL 5 Myr later. Seed 13
  remained at 0.1083 PAL when the check ended at 2.670 Gya. Species
  carrying nitrate-consuming reactions accounted for most of the
  production loss in both original crashes. The reaction catalogue
  allows oxygen release during nitrate reduction, including conversion
  to ammonia and nitrous oxide. The pulse tests sensitivity to the
  nitrate inventory. The geological plausibility of those pathways remains untested.
- **Geological hydrogen.** Reduce hydrogen supplied by rock by 25% from
  the peak onward in seeds 02 and 11. After 20 Myr, oxygen rose to
  0.182 and 0.188 PAL, versus 0.114 and 0.124 in the originals.
  At 3.480 Gya seed 02 was still anoxic (9.93 × 10⁻¹¹ PAL). Seed 11
  retained 0.0090 PAL at 3.270 Gya, versus 7.55 × 10⁻⁷ originally.

The histories below predate learning from offscreen populations.

## Substrate limitation by pathway

The [cell](../js/cell.js) records how far each reaction ran, its ATP
payment or yield, and the material and ATP required for new cells. To
identify internal transfers, match production with consumption in compound
catalogue order, then match ATP. Only the matched fractions run together.
For example, if a cell makes seven sulfides but uses five to reduce nitrate,
the other two can still be produced without nitrate. This is a fixed
allocation based on the measured exchange. Where several reactions compete
for the same intermediate, the first measured gets priority. The model
does not reallocate enzyme capacity or simulate intracellular stores
during a bulk step.

For each resulting pathway, [Life](../js/planet.js) computes the
demand-weighted harmonic mean of its external input concentrations
relative to the measurement, capping each ratio at one. An absent input
stops that pathway. A pathway requiring no external solutes retains its
measured rate. The same factor scales its solutes, solvent water, births
and net ATP yield. Population growth follows the biomass flux.

### Starvation from the ATP budget

For each chemistry substep, sum ATP earned by the limited pathways
less ATP spent on uphill reactions and copying. Charge maintenance and
swimming once per cell per second, even if growth stops. The initial
ATP reserve in the short cell assay cannot pay this recurring cost.

The bulk model expresses a sustained shortfall as a loss rate per cell
by dividing the missing ATP per second by the ATP cost of a daughter.
Losses first offset any growth that the measured reactions cannot sustain.
For example, a cell splitting water at full capacity earns no ATP from
that reaction and still loses population. A cell covering upkeep exactly
can persist without reproducing. This approximates population turnover
without tracking the ATP reserves and health of individual cells.

If the measured cell dies during the assay, use its observed inverse
lifetime instead. Viral lysis is separate. The combined losses cannot
exceed the starting population over a population step. Only accepted
chemistry substeps contribute to mortality, recycling and burial.

The cell assay samples a division cycle when possible. If measurement
has yet to begin at 30 s, it samples the next 40 s. The planetary solver
reuses this exchange and recomputes the limited ATP balance at each
substep. In `Planet.freshen`, a new genome or a shift in any substrate
or building block of at least `1e-12 + 0.2 × previous concentration`
triggers a new assay. The historical runs below used an absolute term
of 0.01, large enough to miss the return of a depleted trace nutrient.
Temperature, pH and illumination alone do not invalidate the sample.

With ATP-based starvation, the 350,000× `hadean-01` runs at 0.5 and
0.25 Myr chemistry steps reached 1.7 Gya using `--ptc`. At 2.33 Gya,
O₂ reached 1.09 × 10⁻¹⁰ and 2.58 × 10⁻¹⁰ PAL respectively. During
2.34–2.31 Gya, water-splitting-only populations supplied no hydrogen
in either run. Total biological H₂ release was still 4.80 and 3.82
Tmol/yr as other populations evolved. The finer run had four samples
above 10⁻⁶ PAL, peaked at 0.00140 PAL and ended at 2.52 × 10⁻¹⁰ PAL.
These are single-seed integration
checks. The controlled starvation tests hold the metabolism fixed.

### Earlier pathway checks before ATP-based starvation

Both 350,000× `hadean-01` checks with `--ptc --seconds 810` reached 3.39 Gya
without skipped chemistry. The 0.5 and 0.25 Myr steps yielded 3.43 × 10¹⁹
and 4.36 × 10¹⁹ mol of sedimentary organic carbon respectively. These
short runs test integration. The evolving populations changed, so the
[controlled tests](../tests/metabolism.test.mjs) isolate the effect of
individual shortages. All results below used the earlier whole-cell
limiter or predate it.

## Biology multiplier with finite crustal inventories

This [single-seed comparison](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/crust-pilot.csv) uses
[physical rates and finite crustal inventories](physical-rates.md). All
histories use `hadean-01`, run from 4.2 to 1.7 Gya and record O₂ every 0.5 Myr.
The 0.25 Myr chemistry step subdivides each interval in two. No chemistry
was skipped in the completed histories.

The two lower multipliers used revision `1784377`. At 350,000×, the original
0.5 Myr run exhausted its subdivision budget at 4.099 Gya. Subsequent
attempts with the step growth fix (`c2587a9`) alone were stopped after
prolonged slowdowns. The completed 350,000× pilot used the additional
pseudo-transient continuation fallback available as `--ptc` in `d2d918d`.
It damps Newton corrections during retries and checks convergence against
the original implicit equation. The physical parameters are identical
apart from biology. The numerical method can affect which evolutionary
path a seed follows, so the comparison does not isolate biology exactly.

| Biology | Chemistry step (Myr) | Midpoint (Gya) | O₂ at 2.33 Gya (PAL) | Peak O₂ (PAL) | Final organic carbon (mol C) |
|---|---:|---:|---:|---:|---:|
| 65,000× | 0.5 | 2.2445 | 2.88 × 10⁻¹⁴ | 2.32 × 10⁻¹³ | 4.57 × 10¹⁸ |
| 150,000× | 0.5 | 2.4855 | 1.05 × 10⁻¹² | 1.93 × 10⁻¹² | 1.90 × 10¹⁹ |
| 350,000× | 0.5 | 2.4635 | 1.80 × 10⁻¹¹ | 2.49 × 10⁻¹¹ | 2.56 × 10¹⁹ |
| 65,000× | 0.25 | 2.2245 | 3.51 × 10⁻¹⁶ | 3.70 × 10⁻¹³ | 5.65 × 10¹⁸ |
| 150,000× | 0.25 | 2.3865 | 4.09 × 10⁻¹² | 7.19 × 10⁻¹² | 1.16 × 10¹⁹ |
| 350,000× | 0.25 | 2.4445 | 1.79 × 10⁻¹¹ | 2.51 × 10⁻¹¹ | 1.66 × 10²⁰ |

Peak oxygen rose with the multiplier at both timesteps but remained at
trace levels. At 350,000× the two midpoints were 19 Myr apart and both
preceded the 2.23–2.43 Gya target window. Both histories subsequently
dropped below the selected endpoint. The finer run ended with 6.5 times
as much buried organic carbon even though peak oxygen agreed within 1%.
These histories cannot establish an ensemble median or a fitted multiplier.

In the CSV, `rustMolO2Yr2340` and `finalRustMolO2Yr` count uncatalysed
Fe²⁺ oxidation in surface biomes only. Convert the runner's rounded `rust`
using `NA * MIX(IX.o2) / AIR / 1e6`. The Fe²⁺ concentrations in µM refer
to deep water. The suffixes 2330 and 2340 give ages in Ma.

For the 350,000× pilot, use the following command and substitute the desired
chemistry step. For the earlier histories, use their revision without `--ptc`.

```sh
node tools/planet.mjs /tmp/pilot.json --trace-o2 --era hadean --seeds hadean-01 --seconds 2500 --scale 350000 --chemistry-step 0.5 --ptc
node tools/goe.mjs /tmp/pilot.json
```

### Why the two 350,000× histories bury different amounts of carbon

The [burial audit](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/burial-audit.csv) tracks the same two histories. The
largest sustained divergence occurs 630–810 Myr after startup (3.57–3.39
Gya). Quantities below are in 10¹⁸ mol C over those 180 Myr.

| Flux | 0.5 Myr | 0.25 Myr |
|---|---:|---:|
| Organic carbon released by net producers | 16.47 | 55.95 |
| Organic carbon taken up by net consumers | 14.97 | 13.50 |
| Net biological release | 1.50 | 42.45 |
| Glucose buried from deep water | 0.96 | 28.40 |
| Amino acids buried from deep water | 0.56 | 14.08 |
| Direct burial of dead cells | 0.0027 | 0.0041 |
| Increase in sedimentary organic carbon | 1.53 | 42.49 |

The extra carbon comes mainly from increased CO₂ fixation. Net microbial
CO₂ uptake rises from 9.05 to 49.29, while net methane release falls from
7.49 to 6.79. In the finer run, *Alkalisphaera antiquus* in soda lakes and
*Chlorococcus agilis* in the shallows release 16.95 and 13.46 respectively.
Together they release less than 0.002 in the coarser run. Consumers take up
a similar amount overall, leaving much more organic matter for burial.

The first evolutionary split occurs earlier. Immediately before evolution
at 180 Myr (4.02 Gya), all 111 genomes match by species ID, biome and name.
The previous 90 Myr already show slightly different uptake (19.44 versus
19.36) despite nearly identical release (20.36 in both). After evolution
there are 128 versus 125 species, with 108 matching genomes among 124
shared identities. Evolution uses the local environment and population
shares when mutating and splitting species.

For example, *A. antiquus* starts that boundary with a population of 7.86
in both runs. In the coarse run it splits and gains a sulfide oxidation
reaction using nitrate. Its mean population over the next generation is
3.79, but its mean population weighted by the metabolic activity factor
in `Life.going()` is only 0.0006. The finer run retains 7.86 for both.
The model applies one substrate limitation factor to the whole exchange,
so a shortage affecting one reaction can suppress carbon fixation too.
The two histories alone cannot isolate the effect of that mutation.

#### Audit method

The CSV uses elapsed Myr and mol C. For each accepted chemistry substep,
sum each species' exchange of glucose, amino acids, lipids, acetate
and nucleotides weighted by carbon count, active population, duration,
biome area and the model's conversion to moles. Separate positive and
negative net exchanges by species over each 30 Myr reporting period
(10 Myr at the end), then aggregate. These fluxes exclude dead cells.
The two named species columns are signed contributions to those totals.
Burial also draws on existing dissolved organics and recycled biomass.

To check timestep sensitivity, start from each run's own pre-chemistry
state and solve the same 0.5 Myr interval with the other timestep. Restore
the water concentrations before continuing the original run. Probe
intervals end at elapsed Myr 89, 179, 210, 480, 660, 690, 750, 810, 1050,
1350, 1830, 2220 and 2490. The CSV reports the largest absolute fractional
change in seafloor burial relative to the original step in each group.
Blank entries have no probes. Across the eight probes at 660–810 Myr the
largest change was 0.0133%. These checks measure immediate differences.
Small changes can still accumulate and alter later evolution, so this
single seed cannot establish which timestep is more accurate.

Both instrumented histories reproduce every original snapshot and O₂
sample exactly. At each reporting interval the change in crustal organic
carbon equals seafloor deposits plus direct burial from deaths and
extinctions less oxidative weathering to within 2 × 10⁻¹⁴ of the closing
stock before CSV rounding. This checks the sedimentary ledger only.

All ensemble results below predate the [physical rate update](physical-rates.md).

## Corrected metabolism and fixed physical chemistry

The [completed histories](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/recalibration.csv) use the same clock, event rule and seeds as the baseline. The biology multiplier alone varied. Fitting stopped without changing the gameplay default. The 200,000× trial was cancelled.

| Biology | Median Gya | Middle half Gya | Earlier / within / later | Median gain PAL | Fell below endpoint later |
|---|---:|---:|---:|---:|---:|
| 65,000× | 3.345 | 2.4685–3.705 | 16 / 4 / 1 | 2.39 × 10⁻⁷ | 21 / 21 |
| 150,000× | 2.444 | 2.3155–3.1545 | 11 / 5 / 5 | 0.0715 | 17 / 21 |
| 350,000× | 2.4875 | 2.357–3.615 | 12 / 6 / 3 | 0.0914 | 12 / 21 |

Each row includes 21 seeds. The median of planet medians over 3.5–2.7 Gya was 1.43 × 10⁻⁷, 6.13 × 10⁻⁷ and 4.21 × 10⁻⁷ PAL respectively. The gain and timing medians can come from different histories. The 150,000× median date belongs to seed 07 with a gain of only 2.07 × 10⁻⁸ PAL. The first subsequent fall below the selected endpoint is recorded in `firstDropMa`. A blank means no fall observed through 1.7 Gya.

All samples remain 0.5 Myr apart. Seeds 06 and 07 at 65,000× and 06, 10, 19 and 21 at 150,000× used `--chemistry-step 0.25` after stalls or integration failures. Step size can affect evolution. In a separate check seed 20 at 350,000× peaked at 0.056 PAL with half steps versus 2.7 × 10⁻⁷ PAL with the standard step used in the table. The CSV also includes smaller pilots at 100,000×, 225,000× and 500,000×. Seed 02 did not complete at 225,000×.

## Metabolic correction

The historical ensembles and plots below predate the metabolic correction. The current code limits each substrate's contribution to the rate measured under the sampled light, temperature and chemistry. An increase in acetate can relieve a shortage. It cannot multiply the light available to split water.

The cell now sums the balanced reactions it actually runs, including solvent water. It subtracts the full contents of a daughter from the exchange for each birth. The exchange and body are frozen together. Water chemistry and biomass use the same accepted substeps, including mortality. Every reaction in the catalog is tested for elemental balance with water and biomass included.

| Hadean seed at 65,000× | Earlier peak O₂ (PAL) | Corrected peak O₂ (PAL) | Net water consumed (% of initial ocean) |
|---|---:|---:|---:|
| 02 | 32.26 | 1.29 × 10⁻⁶ | 0.520 |
| 16 | 8.58 | 1.68 × 10⁻⁶ | 0.655 |

These are regression checks on the two outliers. No oxygen ceiling was imposed. The solvent inventory starts at 1.335 × 10¹⁸ m³ of water at 1,000 kg/m³. It tracks cellular and bulk reaction water, excluding geological transfers and mineral hydration. The geometry, atmospheric reference inventory and buffer assumptions remain fixed. The model stops on solvent overdraw and cannot simulate a dry planet.

## Historical results with physical reservoirs, transport and iron oxidation

**Neither 21-planet trial meets the 2.33 ± 0.10 Gya timing target.** The 10× model produces only trace oxygen. The 65,000× model sometimes produces large gains but also produces implausible oxygen inventories. The old model's apparent timing match did not survive the changes. The gameplay default remains 1× until a multiplier passes validation. No iron supply, sink or starting concentration was fitted.

| Model and scale | Median (Gya) | Middle half (Gya) | Range (Gya) | Earlier / within / later |
|---|---:|---:|---:|---:|
| Historical baseline | 2.3185 | 2.193–2.4105 | 1.835–2.4685 | 5 / 9 / 7 |
| Physical model, 10× | 3.5485 | 3.1245–3.975 | 1.905–4.1365 | 19 / 0 / 2 |
| Physical model, 65,000× | 3.163 | 2.423–3.5345 | 2.123–4.125 | 14 / 4 / 3 |


Both physical ensembles use the same 21 seeds as the historical baseline. All 42 histories have a qualifying gain, with no skipped chemistry or consecutive identical oxygen readings.

### 10× biology

The 30 Myr snapshot median is 3.555 Gya. The full-resolution median gain is 4.93 × 10⁻¹⁰ present atmospheric levels (PAL). Even the largest peak anywhere is only 4.68 × 10⁻⁹ PAL. No snapshot reaches the low-iron marker. Median final deep Fe²⁺ is 0.912 model units, about 2.05 mM.

Over 3.5–2.7 Gya, the median of the planet medians is 7.31 × 10⁻¹⁰ PAL. This fixed interval often follows the selected gain in the physical model. For the 20 planets with a full 90 Myr preceding the start of their rise, the corresponding median is 4.18 × 10⁻¹⁰ PAL. The timing calculation includes even tiny gains, which should be interpreted cautiously near the solver's absolute tolerance.

### 65,000× biology

The [21 histories](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/physical-65000.csv) have a median gain of 5.28 × 10⁻⁷ PAL, spanning 5.70 × 10⁻¹¹ to 11.78 PAL. In 11 histories deep iron drops below the in-game marker at least once. Ten never do. Many large gains reverse. Seed 08, for example, gains 0.098 PAL around 2.3795 Gya and ends at only 6.03 × 10⁻¹⁰ PAL.

The median of the planet medians is 3.33 × 10⁻⁷ PAL at 3.5–2.7 Gya, yet 14 planets exceed 10⁻⁶ PAL at some point in that interval. Only 18 planets have a complete 90 Myr before their selected rise. Their median pre-rise level is 9.40 × 10⁻⁸ PAL.

**Inventory failure.** Seeds 02 and 16 peak at 32.26 and 8.58 PAL. Both exceed the entire fixed atmosphere in O₂ alone (one bar corresponds to about 4.76 PAL). These are physically invalid outputs. They are included to avoid selecting the sample by outcome. Excluding both gives the same 3.163 Gya median. The model needs a mass-balance and atmospheric pressure audit before a large multiplier could be adopted.

**Numerical sensitivity.** The 30 Myr snapshot median is 2.655 Gya. The full-resolution result also depends on the solver. With repeated subdivision in place of adaptive step reuse, seed 07 returned 2.4445 Gya instead of 3.885 Gya. Both gains are below 5 × 10⁻⁷ PAL. Substituting the earlier solve changes the ensemble median to 2.6455 Gya, still outside the target. The most difficult steps still need thousands of substeps and can take minutes to process. Full-resolution timings should not be read as precise geological dates.

### Single-factor search

I varied only the multiplier on seeds 14 and 19. The initial trials were 0.1×, 10× and 1,000×. I tested the closest match on all 21 seeds, including the two pilot seeds. I also expanded the search to higher multipliers, then checked 65,000× and 80,000× between the weak gains at 50,000× and the substantial early gains at 100,000×. The second candidate, 65,000×, also qualified for a 21-seed check.

| Multiplier | Seed 14 (Gya) | Seed 19 (Gya) | Pilot median (Gya) |
|---:|---:|---:|---:|
| 0.1 | 3.241 | 4.021 | 3.631 |
| 10 | 2.625 | 1.905 | 2.265 |
| 1,000 | 2.441 | 4.065 | 3.253 |
| 10,000 | 3.255 | 3.5745 | 3.41475 |
| 50,000 | 3.795 | 3.3065 | 3.55075 |
| 65,000 | 2.123 | 2.423 | 2.273 |
| 80,000 | 2.2295 | 3.776 | 3.00275 |
| 100,000 | 3.4275 | 3.2855 | 3.3565 |

The [pilot results](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/pilots.csv) show that a larger multiplier need not give an earlier event. The simulated populations evolve in response to their changed water chemistry. The two 65,000× histories gain 0.075 and 0.069 PAL. Both return to roughly 10⁻⁷ PAL by 1.7 Gya.

At 100,000×, seed 14 rises by 0.082 PAL at 3.4275 Gya. At 3.39 Gya, deep Fe²⁺ is 1.43 model units. By 3.36 Gya, it has fallen below 10⁻¹⁰ units and atmospheric O₂ is 0.14 PAL. By the end, iron has recovered to 0.664 and oxygen has fallen to 1.22 × 10⁻⁷ PAL. The 90 Myr persistence rule allows a later reversal. The pilot is too small to infer a population median at the higher multipliers.

These results give no reliable fitted scale. The next diagnostic is to separate net biological O₂ export and reduced inputs across generations, especially when oxygen falls again after iron depletion. The pilot does not establish that every possible multiplier fails.

## Physical inventories and transport

The one-bar atmosphere holds 1.77 × 10²⁰ mol as in the carbon cycle. Marine water pools partition [NOAA's ocean volume](https://oceanservice.noaa.gov/facts/oceanwater.html) of 1.335 × 10¹⁸ m³. They share a 50 m layer over [3.6 × 10¹⁴ m²](https://oceanexplorer.noaa.gov/ocean-fact/explored/). The remaining 1.317 × 10¹⁸ m³ is the deep ocean. Historical runs weighted every habitat by map coverage. The [current model](physical-rates.md#habitat-areas-and-water-exchange) assigns separate areas to inland waters and separate exchange rates to vent plumes. These modern Earth dimensions are approximations for early Earth.

At 25 °C, the O₂ Ostwald coefficient (0.0318) converts 0.21 bar of atmospheric O₂ to 0.269 mol/m³ in equilibrium with air. That corresponds to 0.12 in open water. One concentration unit for O₂ or Fe²⁺ therefore represents 2.245 mol/m³. In mixed-layer inventory units, depth is 1 for the surface, 73.17 for deep water and 6132.43 for air. Neither the geological clock nor the iron setting changes these sizes. The default initial Fe²⁺ concentration of 0.4 corresponds to about 0.90 mM. The low-iron game announcement now checks the same 0.02 dissolved concentration as before.

| Process | Physical input | Implied timescale |
|---|---:|---:|
| Open-water gas exchange | 4.2 m/day | 11.9 days for 50 m of water |
| Ordinary marine layer renewal | 4 m/year | 12.5 years |
| Vent renewal | 1.8 × 10¹² m³/year over 50 km² | 12.2 hours |
| Deep-water turnover | Ordinary marine exchange plus vent entrainment | 913 years |

The transfer velocity follows the representative example in [Zeebe and Wolf-Gladrow (2001)](https://pangea.stanford.edu/ftp/dunbar/PICRC-2022-IAEA-Training/Background/Zeebe%20and%20Wolf-Gladrow%202001%20-%20CO2%20In%20Seawater%20Ch%201%20-%20CO2%20in%20seawater%20-%20equilibrium%2C%20kinetics%2C%20isotopes.pdf). The upwelling estimate comes from [François and Gérard (1986)](https://orbi.uliege.be/bitstream/2268/27385/1/Francois_et_al-1986-Paleoceanography.pdf). Gas exchange retains biome exposure, ice, solubility and ionization effects. Only surface water exchanges gas directly with air. CO₂ retains the carbon cycle's buffered ocean store. Local rock sources still use their historical reference rates so that faster transport does not multiply the inferred sources. The nominal hydrothermal iron input remains 7 × 10¹¹ mol/year before submarine volcanism declines.

The implicit solver spans many water turnovers per step. These coefficients constrain bulk balances, with no claim to resolve daily dynamics. Its usual convergence target is now 10⁻⁸ relative plus 10⁻¹⁴ absolute to allow for roundoff in fast, opposing transfers. The fallback acceptance limit remains 10⁻³ relative plus 10⁻⁹ absolute. A retry shortens a correction as a whole before one scarce reactant would go negative. The reservoir tests check conservation in an isolated air–water–sea system.

## Calibration procedure

The median target of 2.33 ± 0.10 Gya centres on the rapid rise reported by
[Luo2016](https://doi.org/10.1126/sciadv.1600134). Other proposed milestones
include onset around 2.43 Gya [Gumsley2017](https://doi.org/10.1073/pnas.1608824114)
and permanent oxygenation around 2.22 Gya [Poulton2021](https://doi.org/10.1038/s41586-021-03393-7).
The tolerance and the two 90 Myr windows are modelling choices. We assess
oxygen abundance separately given the uncertainty discussed in
[Crockford2026](https://doi.org/10.1038/s43247-026-03518-8).
See the [bibliography](../REFERENCES.md) for the underlying studies.

`LIFE.scale` is the only multiplier between a gameplay population and its bulk chemical contribution. In this historical run the same conversion applied to founder uptake, growth, secretion, mortality and extinction. The [turnover update](#standing-biomass-and-geological-turnover) separates standing stocks from chemical throughput. The on-screen cells, mutation clock and geological fluxes are independent of it.

Each simulation starts at 4.2 Gya and ends at 1.7 Gya after 27 full 90-second generations and 70 seconds of the next generation. The clock advances 1 Myr per second. The pilot varies only `--scale`. The option `--iron` now specifies a dissolved concentration rather than an atmospheric oxygen capacity.

### Uncatalysed oxidation

The existing reaction in each biome and the deep sea uses equations 4–5 of [François and Gérard (1986)](https://orbi.uliege.be/bitstream/2268/27385/1/Francois_et_al-1986-Paleoceanography.pdf). In molar units per minute,

    −d[Fe²⁺]/dt = 1.09 × 10¹⁵ [Fe²⁺] [O₂] [OH⁻]²
    −d[O₂]/dt   = −¼ d[Fe²⁺]/dt

The coefficient uses a 25 °C reference, approximating mol/kg by mol/L. Local pH sets [OH⁻] using pKw = 14. The pH dependence is held at 8 above the quadratic regime reported by [Millero et al. (1987)](https://www.sciencedirect.com/science/article/pii/0016703787900937). Very acidic waters extrapolate the law. Salinity, temperature and complexation are not separately modelled in the rate. At constant 100 µM Fe²⁺ and pH 7.5 the dissolved oxygen e-folding time is 6.12 hours. That is a local lifetime. Atmospheric oxygen must reach the water first, and oxidation slows as iron runs out.

The ordinary reaction machinery supplies stoichiometry and implicit integration. A mass-action law vanishes when either dissolved reactant runs out, so it bypasses the generic trace concentration taper. Biological oxidation, photochemistry and the other gameplay oxygen sinks retain their own kinetics.

If subdividing a step eight times still fails, the solver uses continuation. It increases the coefficient of the rate term from a tiny value to the requested timestep while keeping the original inventory fixed. Only the final solution advances time. If continuation fails, shorter substeps are allowed, with at most 512 rejected trials, a limit of 16,384 accepted substeps per original step and a depth limit of 40. After each failure the solver halves the largest substep it will try and doubles it again after eight substeps settle, and the next whole step starts from twice the substep the last one ended on. A failed branch stops further identical retries. The command-line simulator stops on skipped chemistry.

## Historical 10× and 65,000× commands

For the current model use the [650× command](#current-model-with-independent-habitat-areas).

Watch progress in another terminal with `tail -f /tmp/goe-physical.log`.

```bash
scale=65000  # use 10 for the other cohort
out=$(mktemp -d)
seq -w 1 21 | xargs -P 8 -I % node tools/planet.mjs "$out/%.json" --scale "$scale" --era hadean --seconds 2500 --trace-o2 --seeds hadean-% > /tmp/goe-physical.log 2>&1
node tools/goe.mjs "$out"/*.json > "$out/physical-$scale.csv"
node --test --test-isolation=none tests/*.test.mjs
```

## Reading the results

[Per-planet results for 10×](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/physical.csv) and [65,000×](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/physical-65000.csv) give ages in millions of years before present (Ma). Larger ages are earlier. The target applies to the median. For every possible start, subtract atmospheric O₂ at the start from O₂ 90 Myr later. Keep positive gains only when every sample for the next 90 Myr equals or exceeds the endpoint. Use the midpoint of the largest qualifying gain, breaking ties in favor of the earlier interval. Leave missing events blank. The latest observable midpoint is 1.835 Gya.

- `midpointMa` uses all 5,001 samples from the model's 0.5 Myr steps. `snapshotMa` repeats the analysis on the usual three-significant-digit 30 Myr snapshots, ending at 1.710 Gya. The last 10 Myr cannot count as a full 30 Myr.
- `firstLowIronMa` is the first snapshot with the ferrous reservoir below the game's 0.02 dissolved Fe²⁺ marker. It has no role in selecting the oxygenation date.
- Oxygen values use present atmospheric levels (PAL), dividing atmospheric concentration by 0.15 as in `Planet.oxygen()`. The fixed interval includes 3.5 Gya and stops just before 2.7 Gya. `fractionAbove1e_6` measures time above 10⁻⁶ PAL in that interval. The other pre-event statistic covers the 90 Myr immediately before the selected rise begins.

[Catling and Zahnle (2020)](https://pmc.ncbi.nlm.nih.gov/articles/PMC7043912/) infer less than 10⁻⁶ PAL at ground level from Archean sulfur isotope evidence. This comparison assumes the simulation's single well-mixed atmosphere represents surface air. [Crockford et al. (2026)](https://www.nature.com/articles/s43247-026-03518-8) discuss uncertainty in oxygen levels during the transition. Neither abundance estimate enters the timing metric.

## Historical baseline before changing reservoirs and kinetics

[Baseline CSV](https://github.com/TetraspaceW/prokaryote-stage/blob/275b76fafee5efe2eeed6b46f3769b2ac45b40eb/tools/goe.csv) records the earlier model. Running today’s code produces different chemistry.

The original seed list and partial histories were unavailable. This independent replication uses the default chemistry of `c095ffd` on `claude/clever-davinci-w7t3fv`, the numerical fix described below, Node 26.15.0 and 21 seeds from `hadean-01` through `hadean-21`. It excludes both the preliminary ten results and the experimental iron variant. Each seed runs in a separate process with the default shallows home, all biomes settled at time zero, 27 full 90 s generations and 70 s of the next. One second is 1 Myr. The final sample is at 1.700 Gya.

### Results

The median falls inside the 2.23–2.43 Gya target. The individual histories vary considerably.

| Sampling | Median (Gya) | Middle 50% (Gya) | Range (Gya) | Earlier / within / later |
|---|---:|---:|---:|---:|
| Every 0.5 Myr | 2.3185 | 2.193–2.4105 | 1.835–2.4685 | 5 / 9 / 7 |
| Every 30 Myr | 2.325 | 2.205–2.415 | 1.845–2.475 | 5 / 10 / 6 |


All 21 histories have a qualifying rise. Two (13 and 19) reach their maximum at the last testable midpoint. Their later evolution is unknown. Removing both as a sensitivity check gives 2.326 Gya. Five histories have more than 300 Myr between the first low iron snapshot and the selected midpoint.

The median of each planet's median O₂ over 3.5–2.7 Gya is **0.00372 PAL** (0.372% of modern O₂). Even the lowest single sample across that interval is 0.000904 PAL. In the 90 Myr before each selected rise, the ensemble median of planet medians is 0.00623 PAL, ranging from 0.00361 to 0.389 PAL. A sustained maximum gain can therefore occur in an already oxygenated atmosphere.

### Solver diagnostics

With the original solver, seed 08 stalled just after 2.040 Gya. Newton corrections for glucose in the soda biome kept overshooting zero and bouncing back. Halving the timestep eight times still left the solver skipping chemistry while the clock advanced. Seed 20 took 401.5 seconds. The initial 08 run was stopped after 17 minutes. A separate diagnostic that reused identical failed subdivisions indicated a 48 Myr plateau in 08. That replay matched the original seed 20 output byte for byte. It gave a preliminary ensemble median of 2.2835 Gya when combined with the 20 original runs.

The corrected solver retries failed steps from the initial concentrations with a fresh Jacobian and progressively smaller corrections until the residual decreases. It preserves the original acceptance tolerance and subdivision fallback. All reported results above use fresh runs of this solver. All 21 completed with zero skipped substeps and no consecutive identical O₂ readings. Each history took 47.4–93.7 seconds with up to 12 concurrent workers. Seeds 08 and 20 took 80.3 and 47.8 seconds respectively. Solver changes can alter later evolution even in runs without skipped steps, since solving a full step and taking two half steps produce different numerical trajectories. Seed 07 moved from 1.8895 to 2.464 Gya. The CSV records skipped chemistry substeps and consecutive identical oxygen readings separately.
