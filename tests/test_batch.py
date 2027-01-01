"""Fast checks for expanding a pilot. No worlds or cloud workers are started."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import batch


class SchedulingTests(unittest.TestCase):
    def test_local_plan_rotates_eras_and_respects_the_cpu_budget(self):
        def plan(command, **_):
            if "-p" in command:
                return "24.22.3 2\n"
            era = command[command.index("--era") + 1]
            return json.dumps([dict(era=era, seed=s) for s in ("one", "two")])

        expected = [(era, s) for s in ("one", "two") for era in batch.ERAS]
        with tempfile.TemporaryDirectory() as tmp, patch.dict(batch.os.environ, GEOLOGY_MOD=""), \
                patch.object(batch.subprocess, "check_output", plan), patch("builtins.print"):
            for flags, workers in [([], 2), (["--jobs", "4"], 4)]:
                out = Path(tmp, str(workers))
                args = ["batch.py", "--local", "--era", "all", "--out", str(out), *flags]
                with patch.object(sys, "argv", args), patch.object(batch, "local_results", return_value=[]) as run:
                    with self.assertRaisesRegex(SystemExit, "Missing 6 histories"):
                        batch.main()
                tasks, _, _, jobs = run.call_args.args
                self.assertEqual(jobs, workers)
                self.assertEqual([(t["era"], t["seed"]) for t in tasks], expected)


class ReuseTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.current = Path(work.name, "model")
        self.saved = Path(work.name, "pilot")
        for folder in (self.current, self.saved / "model"):
            folder.mkdir(parents=True)
            (folder / "chem.js").write_text("original")
        self.tasks = [dict(era="archean", seed=name, args=["--seeds", name, "--scale", "3"])
                      for name in ("one", "two", "three")]
        manifest = dict(tasks=self.tasks, node="26", geology="")
        (self.saved / "plan.json").write_text(json.dumps(manifest))
        (self.saved / "archean").mkdir()
        for name in ("one", "two"):
            (self.saved / "archean" / (name + ".json")).write_bytes(name.encode())

    def read(self, mod=""):
        return batch.reusable(self.saved, self.current, mod, self.tasks, ["--scale", "3"])

    def test_only_completed_matches_are_rescored_before_reuse(self):
        self.tasks[1]["args"][-1] = "4"

        def check(command, **options):
            self.assertTrue(options["check"])
            self.assertEqual(options["cwd"], self.current)
            self.assertEqual(command[-4:], ["--seeds", "one", "--scale", "3"])
            output = command[command.index("--out") + 1]
            self.assertNotEqual(output, self.saved / "archean")
            self.assertEqual((output / "one.json").read_bytes(), b"one")
            self.assertFalse((output / "two.json").exists())

        with patch.object(batch.subprocess, "run", side_effect=check) as run:
            self.assertEqual(self.read(), {("archean", "one"): (b"one", "26")})
            run.assert_called_once()
        self.assertTrue((self.saved / "archean/two.json").is_file())

    def test_expanding_a_pilot_keeps_each_original_node_version(self):
        manifest = self.saved / "plan.json"
        plan = json.loads(manifest.read_text())
        plan["reused"] = [dict(era="archean", seed="one", node="24"),
                          dict(era="archean", seed="two")]  # Older plan format.
        manifest.write_text(json.dumps(plan))
        out = self.saved.parent / "expanded"
        args = ["batch.py", "--local", "--era", "archean", "--reuse", str(self.saved), "--out", str(out)]
        batch.snapshot(self.saved / "model", "")
        with (
            patch.object(sys, "argv", args),
            patch.dict(batch.os.environ, GEOLOGY_MOD=""),
            patch.object(batch.subprocess, "check_output", side_effect=["27 1", json.dumps(self.tasks)]),
            patch.object(batch.subprocess, "run"), patch("builtins.print"),
            patch.object(batch, "local_results", return_value=[("archean", "three", b"three")]) as run,
        ):
            batch.main()
        self.assertEqual(run.call_args.args[0], self.tasks[2:])
        expanded = json.loads((out / "plan.json").read_text())
        self.assertEqual(expanded["node"], "27")
        self.assertEqual(expanded["reused"], [dict(era="archean", seed="one", node="24"),
                                             dict(era="archean", seed="two", node="26")])
        for seed in ("one", "two", "three"):
            self.assertEqual((out / "archean" / (seed + ".json")).read_bytes(), seed.encode())

    def test_different_model_or_mod_cannot_be_mixed_in(self):
        with self.assertRaisesRegex(SystemExit, "geology mod"):
            self.read("other")
        (self.current / "chem.js").write_text("changed")
        with self.assertRaisesRegex(SystemExit, "chem.js"):
            self.read()

    def test_rescore_under_new_criteria_without_reusing_changed_simulations(self):
        for root in (self.current, self.saved / "model"):
            (root / "tools").mkdir()
            for name in ("ensemble", "goe", "planet"):
                (root / "tools" / (name + ".mjs")).write_text("original")
        (self.current / "tools/ensemble.mjs").write_text("new analysis")
        with patch.object(batch.subprocess, "run") as run:
            self.assertEqual(len(self.read()), 2)
            run.assert_called_once()
            self.assertEqual(run.call_args.kwargs["cwd"], self.current)
        for source in ("goe.mjs", "planet.mjs"):
            path = self.current / "tools" / source
            path.write_text("new simulation")
            with self.assertRaisesRegex(SystemExit, source):
                self.read()
            path.write_text("original")

    def test_scorer_errors_abort_reuse(self):
        error = batch.subprocess.CalledProcessError(1, "analyse")
        with patch.object(batch.subprocess, "run", side_effect=error):
            with self.assertRaises(batch.subprocess.CalledProcessError):
                self.read()


if __name__ == "__main__":
    unittest.main()
