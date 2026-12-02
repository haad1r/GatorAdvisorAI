import copy
import json
import math
import random
import shutil
import struct
import subprocess
import tempfile
import unittest
from pathlib import Path

import eval_data
import eval_runner
import model_artifact as ma

CASES = json.loads((eval_data.ML / "fixtures/canonical-json-cases.json").read_text(encoding="utf-8"))
EXAMPLE = json.loads((eval_data.ROOT / "docs/ml/examples/model-artifact-valid.json").read_text(encoding="utf-8"))


def example_args(**changes):
    args = dict(created_at=EXAMPLE["created_at"], snapshot_at=EXAMPLE["training_data_snapshot_at"],
                dataset=EXAMPLE["dataset"], compatible_inputs=EXAMPLE["compatible_inputs"],
                preprocessing=[f["preprocessing"] for f in EXAMPLE["model"]["features"]],
                coefficients=EXAMPLE["model"]["coefficients"], intercept=EXAMPLE["model"]["intercept"],
                min_contribution={r["feature"]: r["min_contribution"] for r in EXAMPLE["reasons"]},
                evaluation=EXAMPLE["evaluation"], approval_pr=EXAMPLE["approval"]["pr"])
    return {**args, **changes}


class CanonicalJsonTests(unittest.TestCase):
    def test_shared_cases_match_the_typescript_encoder(self):
        for case in CASES["valid"]:
            with self.subTest(case["name"]):
                text = ma.canonical_json(json.loads(case["json"]))
                self.assertEqual(text, case["canonical"])
                self.assertEqual(ma.hashlib.sha256(text.encode("utf-8")).hexdigest(), case["sha256"])
        for case in CASES["invalid"]:
            with self.subTest(case["name"]), self.assertRaises(ValueError):
                ma.canonical_json(json.loads(case["json"]))

    def test_random_doubles_match_ecmascript(self):
        rng = random.Random(8785)
        values = [struct.unpack("<d", rng.getrandbits(64).to_bytes(8, "little"))[0] for _ in range(5000)]
        values = [v for v in values if math.isfinite(v)] + [rng.uniform(-10, 10) for _ in range(2000)]
        node = shutil.which("node")
        if not node:
            self.skipTest("Node.js is not installed")
        script = "process.stdout.write('['+JSON.parse(require('fs').readFileSync(0,'utf8')).map(v=>JSON.stringify(v)).join(',')+']')"
        expected = subprocess.run([node, "-e", script], input=json.dumps(values), capture_output=True, text=True,
                                  check=True).stdout
        self.assertEqual(ma.canonical_json(values), expected)

    def test_python_only_values_are_rejected_not_guessed(self):
        for value in (float("nan"), float("inf"), 2 ** 53, {1: "a"}, {"a": {1, 2}}, b"bytes"):
            with self.subTest(repr(value)), self.assertRaises(ValueError):
                ma.canonical_json(value)
        self.assertEqual(ma.canonical_json((1, True, None)), "[1,true,null]")


class ArtifactTests(unittest.TestCase):
    def test_writer_reproduces_the_documented_example(self):
        self.assertEqual(ma.build_artifact(**example_args()), EXAMPLE)
        self.assertEqual(ma.artifact_digest(EXAMPLE), EXAMPLE["artifact_sha256"])

    def test_identity_changes_with_any_edit(self):
        edited = ma.build_artifact(**example_args(intercept=-1.1))
        self.assertNotEqual(edited["artifact_sha256"], EXAMPLE["artifact_sha256"])
        self.assertEqual(edited["model_version"], f"model_logistic_20270301_{edited['artifact_sha256'][:12]}")

    def test_expiry_is_thirty_days_after_the_snapshot(self):
        self.assertEqual(EXAMPLE["expires_at"], "2027-03-31T12:00:00Z")

    def test_writer_refuses_what_the_server_would_reject(self):
        old_export = {**EXAMPLE["dataset"], "export_schema_version": "events_export_v1"}
        for changes in ({"snapshot_at": "2027-03-02T00:00:00Z"}, {"dataset": old_export},
                        {"preprocessing": [{"type": "standardize", "mean": 0, "std": 0}] * 3},
                        {"min_contribution": {"interest_overlap": 0}}, {"intercept": float("nan")},
                        {"compatible_inputs": {**EXAMPLE["compatible_inputs"], "feature_version": "features_v9"}},
                        {"created_at": "2027-03-01 15:04"}):
            with self.subTest(changes), self.assertRaises(ValueError):
                ma.build_artifact(**example_args(**changes))


class ReportToArtifactTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.directory = tempfile.TemporaryDirectory()
        cls.out = Path(cls.directory.name)
        eval_runner.main(["--synthetic", "--out", str(cls.out / "eval")])
        cls.report_path = cls.out / "eval/report.json"
        cls.report = json.loads(cls.report_path.read_text(encoding="utf-8"))
        cls.inputs = {**EXAMPLE["compatible_inputs"], "tag_version": "tags_v0"}

    @classmethod
    def tearDownClass(cls):
        cls.directory.cleanup()

    def test_artifact_scores_exactly_what_was_evaluated(self):
        artifact = ma.artifact_from_report(self.report, "0" * 64, self.inputs, snapshot_at="2026-01-30T00:00:00Z",
                                           created_at="2026-01-30T01:00:00Z")
        params = self.report["evaluation"]["candidate"]["parameters"]
        self.assertEqual(artifact["model"]["coefficients"], params["coefficients"])
        self.assertEqual([f["preprocessing"]["std"] for f in artifact["model"]["features"]], params["std"])
        self.assertEqual(artifact["dataset"]["sha256"], self.report["inputs_sha256"]["events"])
        self.assertEqual(artifact["evaluation"]["runner_version"], eval_runner.RUNNER_VERSION)
        self.assertNotIn("approval", artifact)

    def test_artifact_must_claim_the_versions_the_report_evaluated(self):
        for name, value in (("tag_version", "tags_v2"), ("scoring_version", "scoring_v12"),
                            ("vector_version", "vectors_v2.x.384.0123456789ab")):
            with self.subTest(name), self.assertRaises(ValueError):
                ma.artifact_from_report(self.report, "0" * 64, {**self.inputs, name: value},
                                        snapshot_at="2026-01-30T00:00:00Z", created_at="2026-01-30T01:00:00Z")

    def test_promotion_writer_rejects_historical_replay_or_unverified_training(self):
        for key, value in (("fallback", "whole_list"), ("exposures", "baseline_including_unverified")):
            report = copy.deepcopy(self.report)
            if key == "fallback":
                report["configuration"]["reasons"][key] = value
            else:
                report["configuration"][key] = value
            with self.assertRaises(ValueError):
                ma.artifact_from_report(report, "0" * 64, self.inputs,
                                        snapshot_at="2026-01-30T00:00:00Z", created_at="2026-01-30T01:00:00Z")

    def test_command_line_refuses_synthetic_reports_and_the_promotion_folder(self):
        inputs = self.out / "inputs.json"
        inputs.write_text(json.dumps(self.inputs), encoding="utf-8")
        base = ["--report", str(self.report_path), "--compatible-inputs", str(inputs),
                "--snapshot-at", "2026-01-30T00:00:00Z"]
        with self.assertRaises(SystemExit):
            ma.main([*base, "--out", str(self.out / "a.json")])
        with self.assertRaises(SystemExit):
            ma.main([*base, "--allow-synthetic", "--out", str(ma.PROMOTED / "x.json")])
        self.assertEqual(ma.main([*base, "--allow-synthetic", "--out", str(self.out / "a.json")]), 0)
        written = json.loads((self.out / "a.json").read_text(encoding="utf-8"))
        self.assertEqual(written["evaluation"]["report_sha256"],
                         ma.hashlib.sha256(self.report_path.read_bytes()).hexdigest())

    def test_a_report_short_of_promotion_writes_nothing(self):
        report = copy.deepcopy(self.report)
        report.update(data="real", real_data_evaluation="COMPARED")
        report["evaluation"]["promotion_check"] = {"applies": True, "all_met": False}
        path = self.out / "real.json"
        path.write_text(json.dumps(report), encoding="utf-8")
        inputs = self.out / "inputs.json"
        inputs.write_text(json.dumps(self.inputs), encoding="utf-8")
        with self.assertRaises(SystemExit):
            ma.main(["--report", str(path), "--compatible-inputs", str(inputs), "--snapshot-at",
                     "2026-01-30T00:00:00Z", "--out", str(self.out / "b.json")])
        self.assertFalse((self.out / "b.json").exists())


if __name__ == "__main__":
    unittest.main()
