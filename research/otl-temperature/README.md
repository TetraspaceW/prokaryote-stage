# Earth's surface temperature from the first cells to the first eukaryotes (OTL, 4.4–1.5 Ga)

Open `index.html` in a browser. It is one self-contained page: the chart, findings, the weighting table, every
estimate with its source, and the method. `chart.png` is the chart in its default view.

![chart](chart.png)

## What is on it

- **Claude's all-evidence estimate** of the global mean surface temperature: the narrowest ranges holding 50% and
  90% of the probability, and a black line for the median inside each 50% band (two in the Hadean, where it splits).
  It is a judgment, made explicit and reproducible. Carbon-cycle model histories are the prior. Every proxy,
  glaciation and other piece of rock evidence then reweights them, robustly. Every weight and the reason for it
  is in `synthesis.json`.
- The published evidence it weighs:
  - Krissansen-Totton et al. 2018, rerun from the authors' code (CO₂-only and with Archean methane).
  - Kadoya et al. 2020 (Hadean impact weathering), read from the paper's vector paths.
  - Twelve point estimates: isotope proxies, resurrected proteins and a 3-D climate model.
  - Four glacial intervals.
  - The dated biological events from LUCA to LECA.

| Age | Median | Narrowest 90% range | Note |
|---|---|---|---|
| 4.3 Ga | −17 and 16 °C | −30 to 41 °C | Two humps: cold if impact debris drew CO₂ down, temperate if not. The narrowest 50% range is two pieces, −21 to −13 and 3 to 28 °C; 38% chance below freezing |
| 4.2 Ga (LUCA) | 15 °C | −24 to 39 °C | The cold hump has left the 50% range, but there is still a 33% chance of a sub-freezing mean |
| 3.5 Ga | 18 °C | 2 to 32 °C | The models alone give −1 to 40 °C; proxies cut the cold end, glacial and mineral evidence the warm end |
| 2.9 Ga (Pongola ice) | 13 °C | −2 to 24 °C | Ice reaching the sea near 45° holds the mean to about 15 °C: 6 °C below the models alone |
| 2.3 Ga (Huronian ice) | 5 °C | −10 to 20 °C | Three Huronian glaciations, maybe a separate Makganyene (37% after the evidence), and Makganyene ice near the equator, which needs a mean below about 0 °C. 41% of the weight still sits on histories too warm for that, mostly on the chance the tropical reading is wrong |
| 1.75 Ga (LECA) | 10 °C | −1 to 21 °C | Today: 14 °C |

A hot Archean ocean (global mean above 50 °C at 3.4 Ga) comes out at about 0.2%. Outside the Hadean, no single
judgment in the sensitivity table moves the median by more than about 3 °C. `synthesis_bands.csv` has the chart's
bands and medians every 5 Myr, and `synthesis.csv` the plain percentiles.

Each model history carries a smooth structural offset over about 0.4 Gyr and a rough wobble of the size real climate
shows: about 0.9 °C between moments 1 Myr apart, 2 °C at 10 Myr and 5 °C at 100 Myr, stretched on the cold side
(ice feeds a cooling), half as big again across the Great Oxidation and smaller after 2.1 Ga. Glaciations are scored
on the coldest 10 Myr inside their dated windows, since deposits show ice at some time in the window, not throughout
it, against a ceiling set by how near the equator the ice reached the sea: about 20 °C for polar ice, 15 °C near 45°
(the Pongola), 0 °C in the tropics (the Makganyene, and with a 30% chance the Gowganda), mixed where the latitude is
uncertain. The Huronian needs one stretch per glaciation, in order and at least 20 Myr apart; the Makganyene is
either the same event as the Ramsay Lake (which then reached the tropics) or, with probability 0.4, a separate
glaciation before or after.

## Files

| File | What |
|---|---|
| `estimates.json` | Point estimates, glaciations, events, eras, with sources |
| `synthesis.json` | The judgment parameters of the estimate, each with its reason |
| `synthesis_bands.csv` | The chart's estimate: narrowest 50% and 90% ranges (`lo..hi`, with `\|` between pieces where a range splits) and the median inside each 50% band |
| `synthesis.csv`, `synthesis_variants.csv`, `synthesis_summary.json` | Plain percentiles of the estimate, its sensitivity variants, and the leave-one-out effects of each line of evidence |
| `kt2018_nominal.csv`, `kt2018_methane.csv` | Percentiles of the Krissansen-Totton et al. 2018 ensembles (10,000 and 6,000 members) |
| `kt2018_trajectories.npz` | 4,000 whole histories from each ensemble (0.1 K steps), the prior of the estimate |
| `kadoya2020_fig3b.csv` | Kadoya et al. 2020 Fig. 3b median and 95% band |
| `template.html`, `method.html`, `build.mjs` | The page and its build |
| `scripts/` | Everything needed to regenerate the data (below) |

## Rebuilding

```sh
# 1. the carbon-cycle model (Python 3 with numpy and scipy; about 10 minutes on 4 cores)
scripts/get_kt2018.sh /tmp/kt
KT_METHANE=0 python scripts/run_kt2018.py /tmp/kt 10000 kt2018_nominal.csv   # also writes kt2018_nominal_trajectories.npz
KT_METHANE=1 python scripts/run_kt2018.py /tmp/kt 6000 kt2018_methane.csv
#    kt2018_trajectories.npz holds 4,000 random histories from each run (keys T_nominal_dK, T_methane_dK)

# 2. Kadoya et al. 2020 from the paper's PDF (needs pymupdf)
python scripts/extract_kadoya2020.py Kadoya2020.pdf > kadoya2020_fig3b.csv

# 3. the estimate (seconds)
python scripts/synthesize.py

# 4. the page and the picture (Node; the screenshot needs Playwright)
node build.mjs
node scripts/screenshot.mjs chart.png 1280 light      # add --view=estimate or --view=evidence for the other views
```
