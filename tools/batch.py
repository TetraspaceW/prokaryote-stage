# /// script
# requires-python = ">=3.11"
# dependencies = ["modal==1.7.1"]
# ///
"""Preview a planetary ensemble, or run it on one machine or Modal."""

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import time


ROOT = Path(__file__).resolve().parents[1]
ERAS = ("hadean", "archean", "oxic")
ENSEMBLE = ["node", "tools/ensemble.mjs"]
SETTINGS = ("seeds", "count", "scale", "home", "chemistry-step")


def snapshot(model, mod):
    # Include uncommitted model edits, but never send the whole checkout.
    files = [Path("data/geology.json"), Path("data/molecules.json")]
    files.extend(p.relative_to(ROOT) for p in (ROOT / "js").glob("*.js"))
    files.extend(Path("tools", name + ".mjs") for name in ("geology", "planet", "goe", "ensemble"))
    names = mod.split(",") if mod else []
    if len(set(names)) != len(names) or any(not re.fullmatch(r"[a-zA-Z0-9_-]+", name) for name in names):
        raise SystemExit("Invalid GEOLOGY_MOD")
    files.extend(Path("mods", name + ".json") for name in names)
    for path in files:
        source = ROOT / path
        if source.resolve() != source:
            raise SystemExit(f"Refusing to package a symlink: {path}")
        (model / path.parent).mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, model / path)


def reusable(previous, model, mod, tasks, flags):
    """Check a saved pilot against this plan before starting any workers."""
    if not previous:
        return {}
    try:
        plan = json.loads((previous / "plan.json").read_text())
        if plan["geology"] != mod:
            raise SystemExit("Cannot reuse a batch with a different geology mod")
        # A pilot can itself include histories from an earlier machine.
        # Older plans required identical versions and only recorded one.
        node = plan["node"]
        versions = {(r["era"], r["seed"]): r.get("node", node) for r in plan.get("reused", [])}
        old = previous / "model"
        for source in model.rglob("*"):
            # planet.mjs never loads the planner/scorer. We compare its
            # generated arguments below and rerun its analysis on every hit.
            # Keep checking goe.mjs, which also defines a sampling age.
            if source.is_file() and source.relative_to(model) != Path("tools/ensemble.mjs"):
                saved = old / source.relative_to(model)
                if saved.read_bytes() != source.read_bytes():
                    raise SystemExit(f"Cannot reuse a batch with different model inputs ({saved})")
        planned = {(t["era"], t["seed"]): t["args"] for t in plan["tasks"]}
    except (KeyError, ValueError, OSError) as error:
        raise SystemExit(f"Cannot read previous batch {previous} ({error})") from error

    # Validate just the requested, completed histories through the ordinary
    # scorer. Keep both the old results and the upload directory untouched.
    found = {}
    with TemporaryDirectory() as scratch:
        for task in tasks:
            era, seed = key = task["era"], task["seed"]
            path = previous / era / (seed + ".json")
            if planned.get(key) != task["args"] or not path.is_file():
                continue
            target = Path(scratch, era, path.name)
            target.parent.mkdir(exist_ok=True)
            data = path.read_bytes()
            found[key] = data, versions.get(key, node)
            target.write_bytes(data)
        for era in ERAS:
            names = [seed for e, seed in found if e == era]
            if names:
                subprocess.run([*ENSEMBLE, "--analyse", "--era", era, "--out", Path(scratch, era),
                                "--seeds", ",".join(names), *flags], cwd=model, check=True,
                               stdout=subprocess.DEVNULL)
    return found


def simulate(job, mod, model="/model"):
    with TemporaryDirectory() as work:
        history = Path(work, "history.json")
        subprocess.run(["node", "tools/planet.mjs", history, *job["args"]], cwd=model,
                       env={**os.environ, "GEOLOGY_MOD": mod}, check=True)
        return job["era"], job["seed"], history.read_bytes()


def local_results(tasks, mod, model, jobs):
    with ThreadPoolExecutor(max_workers=jobs) as pool:
        futures = [pool.submit(simulate, task, mod, model) for task in tasks]
        try:
            for future in as_completed(futures):
                yield future.result()
        finally:
            for future in futures:
                future.cancel()


def modal_results(tasks, mod, model, jobs, node):
    import modal

    python = f"{sys.version_info.major}.{sys.version_info.minor}"
    image = (modal.Image.from_registry(f"node:{node}-bookworm-slim", add_python=python)
             .entrypoint([]).add_local_dir(model, "/model"))
    app = modal.App("planetary-ensemble")
    worker = app.function(image=image, serialized=True, include_source=False, block_network=True,
                          cpu=1, memory=512, max_containers=jobs, scaledown_window=2,
                          timeout=900)(simulate)
    with modal.enable_output(), app.run():
        yield from worker.map(tasks, kwargs={"mod": mod}, order_outputs=False)


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--local", action="store_true", help="use local CPU processes")
    mode.add_argument("--modal", action="store_true", help="upload the model and submit paid cloud work")
    parser.add_argument("--out", type=Path, help="fresh output directory (required to run)")
    parser.add_argument("--reuse", type=Path, help="reuse matching histories from an earlier batch directory")
    parser.add_argument("--era", choices=(*ERAS, "all"), default="hadean")
    parser.add_argument("--jobs", type=int, help="maximum simultaneous worlds (default available CPUs up to 8 local, 63 cloud)")
    for key in SETTINGS:
        parser.add_argument("--" + key, dest=key)
    args = parser.parse_args()
    if args.jobs is not None and args.jobs < 1:
        parser.error("--jobs must be positive")
    if (args.local or args.modal) and (not args.out or args.out.exists()):
        parser.error("Supply a fresh --out DIRECTORY")

    mod = os.environ.get("GEOLOGY_MOD", "")
    node, cpus = subprocess.check_output(
        ["node", "-p", "process.versions.node + ' ' + require('node:os').availableParallelism()"],
        text=True).split()
    eras = ERAS if args.era == "all" else (args.era,)
    flags = []
    settings = []
    for key in SETTINGS:
        value = vars(args)[key]
        if value is not None:
            flags.extend(["--" + key, value])
            if key not in ("count", "seeds"):
                settings.extend(["--" + key, value])
    with TemporaryDirectory() as scratch:
        model = Path(scratch, "model")
        snapshot(model, mod)
        plans = []
        for era in eras:
            command = [*ENSEMBLE, "--plan", "--era", era, *flags]
            plans.append(json.loads(subprocess.check_output(command, cwd=model)))
        # A pilot or an interrupted run should cover each starting era
        # before queuing the next seed. Keep seed order within each era.
        tasks = [task for group in zip(*plans, strict=True) for task in group]
        cached = reusable(args.reuse, model, mod, tasks, settings)
        todo = [t for t in tasks if (t["era"], t["seed"]) not in cached]
        jobs = min(len(todo), args.jobs or (63 if args.modal else min(8, int(cpus))))
        backend = "Modal" if args.modal else "local"
        print(f"Node {node}, geology {mod or 'default'}, {', '.join(eras)}, "
              f"{len(tasks)} worlds, {len(cached)} reused, {len(todo)} to run, up to {jobs} {backend} workers", flush=True)
        if not (args.local or args.modal):
            print("Preview only. Use --local or --modal with --out to run.")
            return

        out = args.out.resolve()
        out.mkdir(parents=True)
        for era in eras:
            (out / era).mkdir()
        shutil.copytree(model, out / "model")
        # The saved launcher can replay these inputs after the checkout changes.
        shutil.copyfile(__file__, out / "model/tools/batch.py")
        manifest = dict(node=node, geology=mod, backend=backend, jobs=jobs, tasks=tasks)
        if cached:
            manifest["reused"] = [dict(era=era, seed=seed, node=version)
                                  for (era, seed), (_, version) in cached.items()]
        (out / "plan.json").write_text(json.dumps(manifest, indent=2) + "\n")
        started = time.monotonic()
        for (era, seed), (data, _) in cached.items():
            (out / era / (seed + ".json")).write_bytes(data)
        results = ()
        if todo:
            results = (modal_results(todo, mod, model, jobs, node) if args.modal else
                       local_results(todo, mod, model, jobs))
        pending = {(task["era"], task["seed"]) for task in todo}
        for done, (era, seed, data) in enumerate(results, len(cached) + 1):
            pending.remove((era, seed))
            with (out / era / (seed + ".json")).open("xb") as f:
                f.write(data)
            width = 20 * done // len(tasks)
            print(f"[{'#' * width:-<20}] {done}/{len(tasks)} {era} {seed} "
                  f"after {time.monotonic() - started:.1f}s", flush=True)
        if pending:
            raise SystemExit(f"Missing {len(pending)} histories")
        # Always merge in the requested seed order, never by completion time.
        for era in eras:
            subprocess.run([*ENSEMBLE, "--analyse", "--era", era, "--out", out / era, *flags],
                           cwd=model, check=True)


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as error:
        raise SystemExit(str(error)) from error
