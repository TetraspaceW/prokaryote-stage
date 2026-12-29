"""Fast checks for expanding a pilot. No worlds or cloud workers are started."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import batch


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

    def read(self):
        return batch.reusable(self.saved, self.current, "26", "", self.tasks, ["--scale", "3"])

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
            self.assertEqual(self.read(), {("archean", "one"): b"one"})
            run.assert_called_once()
        self.assertTrue((self.saved / "archean/two.json").is_file())

    def test_different_model_version_or_mod_cannot_be_mixed_in(self):
        for node, mod in [("27", ""), ("26", "other")]:
            with self.assertRaises(SystemExit):
                batch.reusable(self.saved, self.current, node, mod, self.tasks, [])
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
