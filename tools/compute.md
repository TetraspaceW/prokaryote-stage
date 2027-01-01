# Running planetary batches

For routine edits, start with `node tests/integration.test.mjs`.
It exercises the population and chemistry rules in small systems.
To see them working together on a populated planet, run a short opening.

```sh
node tools/planet.mjs --era oxic --seeds hadean-01 --seconds 15
```

Here `--seconds` measures game time. Each second represents one million
years. This opening covers the early fall in oxygen. A full history is
needed to measure recovery or score the late atmosphere.

On a four-CPU Linux host with Node 24.22.3 and other simulations paused,
the integration checks took 1.15 seconds and this opening took 3.42 seconds
of wall time. Both are medians of three fresh processes including startup.
The opening includes the expensive initial oxygen pulse. The cost of later
steps depends on which populations survive and how fast the chemistry changes.

Each planet runs in a separate Node process. Different seeds and starting
eras can run concurrently. Within one history, each chemistry
step needs the previous state. More cores help with a sweep. A single slow
world still sets a lower bound on the time to finish.

The [63-world study](goe.md#oxygen-across-63-worlds) took 3 hours
54 minutes to collect the final history. The four local workers shared
four CPUs with other experiments and paused for timing checks. This
measures that workload under contention. To budget a dedicated run,
time a small pilot on the intended host.

Use [ensemble.mjs](ensemble.mjs) for a single local ensemble. Use
[batch.py](batch.py) for a shared queue across eras, a bigger machine or
an occasional burst of cloud CPUs. The batch runner uses the same
`ensemble.mjs --plan` commands and runs `--analyse` locally in seed order.
It needs Node and Python 3.11 or later. Only cloud runs need [uv](https://docs.astral.sh/uv/).

## Compare six worlds first

From the repository root, preview the full workload and time two seeds
from each era. Use a fresh output directory for each run. Follow the bars
with `tail -f results/compute-pilot.log` in another terminal.

```sh
mkdir -p results
python3 tools/batch.py --era all
python3 tools/batch.py --local --era all --seeds hadean-01,hadean-18 \
  --out results/compute-pilot > results/compute-pilot.log 2>&1
```

With neither `--local` nor `--modal`, the command previews a local run.
It defaults to the CPUs Node can use, up to eight workers. Use `--jobs`
to share that budget across concurrent batches. With `--era all`, the
runner queues one seed across all three eras before the next seed.
Use `--count 1` for just the first seed in each era.
Each output contains a runnable `model/` snapshot, a `plan.json` with the
Node version and commands, and a directory per era with the histories,
`summary.csv` and `summary.json`.

## Extend a pilot or recover an interrupted batch

Pass the saved batch directory to `--reuse` and a fresh directory to
`--out`. Preview first to see how many new simulations the plan needs.
For the six-world pilot above, the full ensemble needs 57 new histories.

```sh
python3 tools/batch.py --era all --reuse results/compute-pilot
python3 tools/batch.py --local --era all --reuse results/compute-pilot \
  --out results/compute-full > results/compute-full.log 2>&1
```

The runner checks mod selection, model files and exact simulation
arguments. A change to the planner and scorer in
`tools/ensemble.mjs` alone permits reuse if the planet commands still
match. The runner validates the histories with the current scorer before
submitting work. The simulation imports `tools/goe.mjs` for its sulfate
sampling age, so changes to that file still invalidate reuse. A missing
file or different job arguments will queue that world again. A changed
model or invalid history stops reuse. The original directory stays
untouched. Each new batch computes fresh summaries over all requested
worlds.

You can expand a pilot on a different Node version. The plan records
the original version for each reused world, even after several expansions.
Different runtimes can produce different trajectories from the same
seed. For an exact replay, keep the same runtime and host environment.

## Modal pilot

Check the workspace's remaining credits and set a [spend limit](https://modal.com/docs/guide/budgets)
before submitting. Use `uvx --from modal==1.7.1 modal setup` once to sign in.
The worker requests the `node:<version>-bookworm-slim` image matching the
launcher’s Node version (tested locally with 26.15.0).

**`--modal` uploads code and can incur charges.** The upload includes the
Python worker, the job arguments, `js/*.js`, the geology and molecule JSON
tables, the four Node tools for running and analysing planets, and the
selected `GEOLOGY_MOD` file, including uncommitted edits. Git history and
past outputs stay local. Keep the launcher running to collect results.

Run the saved pilot snapshot and follow `tail -f results/compute-cloud.log`.
Use the same `GEOLOGY_MOD` setting for both runs.

```sh
uv run results/compute-pilot/model/tools/batch.py --modal --jobs 6 \
  --era all --seeds hadean-01,hadean-18 --out results/compute-cloud \
  > results/compute-cloud.log 2>&1 &&
for era in hadean archean oxic; do
  diff -rq "results/compute-pilot/$era" "results/compute-cloud/$era" || break
done
```

Check for differences before mixing results from different hosts. Compare
elapsed times on the last progress bars and check the billed usage. For a
full run of the current checkout, follow `tail -f results/compute-full.log`.

```sh
uv run tools/batch.py --modal --era all --jobs 63 --out results/compute-full \
  > results/compute-full.log 2>&1
```

This requests up to 63 concurrent workers. Use `--count` or `--seeds` to
change the worlds per era, and `--home`, `--scale` and `--chemistry-step`
as for a single ensemble. On failure, completed histories remain on disk.
Only interpret summaries from a successful run.

## Historical cost estimate

Time a local pilot before budgeting a large run. The figures below use
an earlier version of the model. On the simplified branch, seed 01 used
371, 91 and 48 CPU seconds in planetary steps alone for the Hadean,
Neoarchean and oxic starts respectively. These exclude startup, founding
and evolution between steps. Other seeds can take substantially longer.

The [178× calibration](goe.md) logged 1,488.1 seconds across 21 Hadean
histories, 590.4 across 21 Archean histories and 349.1 across 21 oxic
histories. These are sums of local simulation times, excluding process
startup. The slowest Hadean world took 142.9 seconds.

Each Modal Function requests one physical core and 512 MiB, with a
15-minute timeout per world and a two-second idle window. At the published
[Functions rates](https://modal.com/pricing), matching those local times
would cost about **$0.035** for all 63 worlds before credits,
`2427.6 × ($0.0000131 + 0.5 × $0.00000222)`. Startup, idle time, retries,
changes in solver cost and different CPU speeds can change this estimate.
Modal [bills the higher of request and usage](https://modal.com/docs/guide/resources)
for CPU and memory. Use `--jobs` to limit concurrency and the workspace
spend limit to control charges.
