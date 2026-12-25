# Earth's surface temperature from the first cells to the first eukaryotes (OTL, 4.4–1.5 Ga)

Open `index.html` in a browser. It is one self-contained page: the chart, findings, the weighting table, every
estimate with its source, and the method. `chart.png` is the chart in its default view.

![chart](chart.png)

## What is on it

- **Claude's all-evidence estimate** of the global mean surface temperature (black line, 50% and 90% ranges).
  It is a judgment, made explicit and reproducible. Carbon-cycle model histories are the prior. Every proxy,
  glaciation and other piece of rock evidence then reweights them, robustly. Every weight and the reason for it
  is in `synthesis.json`.
- The published evidence it weighs:
  - Krissansen-Totton et al. 2018, rerun from the authors' code (CO₂-only and with Archean methane).
  - Kadoya et al. 2020 (Hadean impact weathering), read from the paper's vector paths.
  - Twelve point estimates: isotope proxies, resurrected proteins and a 3-D climate model.
  - Four glacial intervals.
  - The dated biological events from LUCA to LECA.

| Age | Median | 90% range | Note |
|---|---|---|---|
| 4.3 Ga | 10 °C | −26 to 44 °C | Two regimes: about −11 °C if impact debris drew CO₂ down, about 19 °C if not; 37% chance below freezing |
| 4.2 Ga (LUCA) | 12 °C | −21 to 40 °C |  |
| 3.5 Ga | 19 °C | 5 to 32 °C | The models alone give 1 to 40 °C; proxies cut the cold end, glacial and mineral evidence the warm end |
| 2.9 Ga (Pongola ice) | 15 °C | 4 to 25 °C | about 4 °C below the models alone; 17% chance the glacial-interval mean was above 20 °C |
| 2.3 Ga (Huronian ice) | 10 °C | −1 to 20 °C |  |
| 1.75 Ga (LECA) | 11 °C | 2 to 22 °C | Today: 14 °C |

A hot Archean ocean (global mean above 50 °C at 3.4 Ga) comes out at about 0.1%. Outside the Hadean, no single
judgment in the sensitivity table moves the median by more than about 3 °C. `synthesis.csv` has the curve every
20 Myr.

## Files

| File | What |
|---|---|
| `estimates.json` | Point estimates, glaciations, events, eras, with sources |
| `synthesis.json` | The judgment parameters of the estimate, each with its reason |
| `synthesis.csv`, `synthesis_variants.csv`, `synthesis_summary.json` | The estimate, its sensitivity variants, and the leave-one-out effects of each line of evidence |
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
