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
    parser.add_argument("--era", choices=(*ERAS, "all"), default="hadean")
    parser.add_argument("--jobs", type=int, help="maximum simultaneous worlds (default 8 local, 63 cloud)")
    for key in SETTINGS:
        parser.add_argument("--" + key, dest=key)
    args = parser.parse_args()
    if args.jobs is not None and args.jobs < 1:
        parser.error("--jobs must be positive")
    if (args.local or args.modal) and (not args.out or args.out.exists()):
        parser.error("Supply a fresh --out DIRECTORY")

    mod = os.environ.get("GEOLOGY_MOD", "")
    node = subprocess.check_output(["node", "-p", "process.versions.node"], text=True).strip()
    eras = ERAS if args.era == "all" else (args.era,)
    flags = []
    for key in SETTINGS:
        value = vars(args)[key]
        if value is not None:
            flags.extend(["--" + key, value])
    with TemporaryDirectory() as scratch:
        model = Path(scratch, "model")
        snapshot(model, mod)
        tasks = []
        for era in eras:
            command = [*ENSEMBLE, "--plan", "--era", era, *flags]
            tasks.extend(json.loads(subprocess.check_output(command, cwd=model)))
        jobs = min(len(tasks), args.jobs or (8 if args.local else 63))
        backend = "local" if args.local else "Modal"
        print(f"Node {node}, geology {mod or 'default'}, {', '.join(eras)}, "
              f"{len(tasks)} worlds, up to {jobs} {backend} workers", flush=True)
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
        (out / "plan.json").write_text(json.dumps(manifest, indent=2) + "\n")
        started = time.monotonic()
        results = (modal_results(tasks, mod, model, jobs, node) if args.modal else
                   local_results(tasks, mod, model, jobs))
        pending = {(task["era"], task["seed"]) for task in tasks}
        for done, (era, seed, data) in enumerate(results, 1):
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
