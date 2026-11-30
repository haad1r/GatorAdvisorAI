import json
import tempfile
import unittest
from pathlib import Path

import eval_data
import eval_runner
from eval_synthetic import SYNTHETIC_CUTOFF, SYNTHETIC_DATASET_VERSION, generate

CONFIG = json.loads((eval_data.ML / "eval_config.json").read_text(encoding="utf-8"))
PASS_BLOCK = """Gate decision: PASS
Date: 2026-01-30
Export schema version: test
Dataset version: unit_test_v1
Ryan: test fixture, not a real decision
Notes: none
"""


def run(events, inputs, decision=None, dataset_version="unit_test_v1", cutoff=SYNTHETIC_CUTOFF):
    return eval_runner.run(config=CONFIG, events_text=events, inputs_text=inputs, decision_text=decision,
                           dataset_version=dataset_version, cutoff=cutoff)


def as_real(events, inputs):
    """Fixtures dressed as real data, only to exercise the gate's two sides."""
    value = json.loads(inputs.replace("SYN", "ZZZ"))
    value["data"] = "real"
    return events.replace("SYN", "ZZZ"), json.dumps(value)


def event(course, kind, request_id, at, student="s", position=1):
    return {"student": student, "course_code": course, "event": kind, "scoring_version": "scoring_v2",
            "survey_version": None, "interest_list_version": None, "record_version": 1,
            "request_id": request_id, "position": position, "created_at": at, "list_id": None, "snapshot": None}


def course(code, eligibility="eligible"):
    return {"course_code": code, "level": "intro", "tags": [], "fills_requirement": True, "fills_major_slot": None,
            "eligibility": eligibility,
            "features": {"interest_overlap": 0, "fills_requirement": 1, "level_match": 0}}


class EvalRunnerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.events, cls.inputs = generate(CONFIG["seed"])
        cls.report = run(cls.events, cls.inputs, dataset_version=SYNTHETIC_DATASET_VERSION)

    def test_export_format_comes_from_the_export_script(self):
        fields = eval_data.export_fields()
        self.assertIn("student", fields)
        self.assertNotIn("user_id", fields)
        self.assertEqual(set(json.loads(self.events.splitlines()[0])), set(fields))
        row = json.loads(self.events.splitlines()[0])
        for changed in ({**row, "email": "x"}, {k: v for k, v in row.items() if k != "position"},
                        {**row, "event": "clicked"}, {**row, "created_at": "2026-01-01T00:00:00"}):
            with self.assertRaises(ValueError):
                eval_data.read_events(json.dumps(changed), fields)

    def test_synthetic_run_is_reproducible_and_never_a_quality_claim(self):
        self.assertEqual(self.report, run(*generate(CONFIG["seed"]), dataset_version=SYNTHETIC_DATASET_VERSION))
        self.assertEqual(self.report["data"], "synthetic")
        self.assertEqual(self.report["real_data_evaluation"], "BLOCKED")
        self.assertNotEqual(self.report["gate"]["status"], "PASS")
        self.assertIn("not evidence of recommendation quality", self.report["claim"])
        text = eval_runner.render(self.report)
        for section in ("Configuration and versions", "Cold-start slices", "Failure examples", "NDCG@10"):
            self.assertIn(section, text)

    def test_both_rankers_use_the_same_held_out_examples_and_the_real_scorer(self):
        result = self.report["evaluation"]
        self.assertEqual(result["replayed_scoring_version"], "scoring_v2")
        for block in result["metrics"].values():
            baseline, candidate = block["ranking"]["baseline"], block["ranking"]["candidate"]
            for key in ("request_count", "evaluated_count", "no_positive_count"):
                self.assertEqual(baseline[key], candidate[key])
        self.assertGreater(result["safety"]["explanation_alignment"]["baseline"]["reasons"], 0)
        self.assertEqual(result["safety"]["explanation_alignment"]["baseline"]["unaligned"], 0)
        self.assertEqual(result["safety"]["ranker_hard_constraint_violations"], {"baseline": 0, "candidate": 0})
        for name in ("no_survey", "no_history", "no_survey_and_no_history"):
            self.assertGreater(result["cold_start"][name]["requests"], 0)
        self.assertTrue(result["failure_examples"]["baseline"]["examples"])

    def assert_no_quality_output(self, report):
        self.assertEqual(report["real_data_evaluation"], "BLOCKED")
        self.assertIn("No quality claim", report["claim"])
        self.assertNotIn("evaluation", report)
        text = eval_runner.render(report)
        for word in ("NDCG", "MRR", "Failure examples"):
            self.assertNotIn(word, text)

    def test_real_data_without_a_decision_is_blocked_even_with_enough_volume(self):
        report = run(*as_real(self.events, self.inputs))
        self.assertEqual(report["gate"]["status"], "BLOCKED (access)")
        self.assert_no_quality_output(report)

    def test_recorded_pass_does_not_override_short_data(self):
        events, inputs = as_real(self.events, self.inputs)
        short = "\n".join(events.splitlines()[:40])
        report = run(short, inputs, PASS_BLOCK)
        self.assertEqual(report["gate"]["status"], "FAIL")
        self.assert_no_quality_output(report)

    def test_other_decisions_and_dataset_versions_stay_blocked(self):
        events, inputs = as_real(self.events, self.inputs)
        for decision, version in ((PASS_BLOCK.replace("PASS", "FAIL"), "unit_test_v1"),
                                  (PASS_BLOCK.replace("PASS", "PASS | FAIL | BLOCKED (access)"), "unit_test_v1"),
                                  (PASS_BLOCK, "another_dataset"),
                                  (PASS_BLOCK.replace("Ryan: test fixture, not a real decision", "Ryan:"),
                                   "unit_test_v1")):
            self.assert_no_quality_output(run(events, inputs, decision, version))
        self.assert_no_quality_output(run(events, inputs, PASS_BLOCK, cutoff=None))
        self.assert_no_quality_output(run(None, None, PASS_BLOCK))

    def test_relabeling_cannot_bypass_the_gate(self):
        events, inputs = as_real(self.events, self.inputs)
        relabeled = json.dumps({**json.loads(inputs), "data": "synthetic"})
        self.assert_no_quality_output(run(events, relabeled, PASS_BLOCK))
        self.assert_no_quality_output(run(self.events, self.inputs.replace('"data": "synthetic"', '"data": "real"'),
                                          PASS_BLOCK))

    def test_passed_gate_compares_without_deciding_deployment(self):
        report = run(*as_real(self.events, self.inputs), PASS_BLOCK)
        self.assertEqual(report["gate"]["status"], "PASS")
        self.assertEqual(report["real_data_evaluation"], "COMPARED")
        self.assertIn("No deploy decision", report["claim"])

    def test_filters_labels_and_history(self):
        events = [
            event("SYN1000", "not_interested", "r0", "2026-01-01T00:00:00Z"),
            *[event(f"SYN100{i}", "shown", "r1", "2026-01-20T00:00:00Z", position=i + 1) for i in range(4)],
            event("SYN1001", "liked", "r1", "2026-01-20T00:01:00Z"),
            event("SYN1001", "disliked", "r1", "2026-01-20T00:02:00Z"),
            event("SYN1002", "added_to_plan", "r1", "2026-01-20T00:01:00Z"),
            event("SYN1003", "liked", "other-request", "2026-01-20T00:01:00Z"),
            event("SYN1003", "shown", None, "2026-01-20T00:01:00Z"),
        ]
        inputs = {"schema": eval_data.INPUTS_SCHEMA, "data": "synthetic", "tag_version": "t", "requests": [
            {"student": "s", "request_id": "r1", "survey": {}, "courses": [
                course("SYN1000"), course("SYN1001"), course("SYN1002"), course("SYN1003"),
                course("SYN1004", "unknown"), course("SYN1005", "ineligible")]}]}
        data = eval_data.build_dataset(events, inputs, CONFIG, eval_data.parse_time("2030-01-01T00:00:00Z"))
        self.assertEqual(data["excluded"], {
            "conflicting_labels": 1, "event_without_request_id": 1, "feedback_without_matching_impression": 2,
            "pool_course_dismissed": 1, "pool_course_not_eligible": 2})
        # Place the cutoff so the request is held out whichever side the user hashes to.
        eval_data_split, eval_data.split_user = eval_data.split_user, lambda _: "test"
        try:
            data = eval_data.build_dataset(events, inputs, CONFIG, eval_data.parse_time(SYNTHETIC_CUTOFF))
        finally:
            eval_data.split_user = eval_data_split
        request = data["test_requests"][0]
        self.assertEqual([c["course_code"] for c in request["candidates"]], ["SYN1001", "SYN1002", "SYN1003"])
        self.assertEqual(request["labels"], {})
        self.assertTrue(request["no_survey"])
        self.assertFalse(request["no_history"])
        self.assertTrue(next(i for i in request["served"] if i["course_code"] == "SYN1000")["dismissed"])

    def test_the_exports_own_snapshots_replace_the_inputs_file(self):
        report = run(self.events, None, dataset_version=SYNTHETIC_DATASET_VERSION)
        self.assertEqual(report["data"], "synthetic")
        self.assertEqual(report["versions"]["scorer_inputs_source"], "captured_impressions")
        self.assertEqual(report["versions"]["tag_version"], "tags_v0")
        self.assertEqual(report["gate"]["measured"]["impressions_without_snapshot"], 0)
        self.assertGreater(report["evaluation"]["held_out"]["labeled_rows"], 0)
        self.assertEqual(report["evaluation"]["safety"]["explanation_alignment"]["baseline"]["unaligned"], 0)
        self.assertIn("only the courses shown", report["limitations"][-1])
        # Captured snapshots are no way around the gate.
        events = self.events.replace("SYN", "ZZZ")
        self.assert_no_quality_output(run(events, None))
        self.assertEqual(run(events, None)["versions"]["scorer_inputs_source"], "captured_impressions")

    def test_feedback_is_joined_to_its_list_not_its_own_request(self):
        rows = [event("SYN1000", "shown", "list-1", "2026-01-20T00:00:00Z"),
                {**event("SYN1000", "liked", "click-1", "2026-01-20T00:01:00Z"), "list_id": "list-1"}]
        inputs = {"schema": eval_data.INPUTS_SCHEMA, "data": "synthetic", "tag_version": "t", "requests": [
            {"student": "s", "request_id": "list-1", "survey": {}, "courses": [course("SYN1000")]}]}
        split, eval_data.split_user = eval_data.split_user, lambda _: "test"
        try:
            data = eval_data.build_dataset(rows, inputs, CONFIG, eval_data.parse_time(SYNTHETIC_CUTOFF))
        finally:
            eval_data.split_user = split
        self.assertEqual(data["test_requests"][0]["labels"], {"SYN1000": 1})
        self.assertEqual(data["excluded"], {})

    def test_requests_whose_rows_disagree_get_no_inputs(self):
        rows = [json.loads(line) for line in self.events.splitlines()]
        shown = [r for r in rows if r["event"] == "shown" and r["request_id"] == rows[0]["request_id"]]
        shown[0]["snapshot"] = {**shown[0]["snapshot"], "survey": {"course_level": "intro"}}
        shown[1]["snapshot"] = {**shown[1]["snapshot"], "survey": {"course_level": "advanced"}}
        self.assertIsNone(eval_data.inputs_from_events(shown))
        self.assertIsNone(eval_data.inputs_from_events([{**shown[0], "snapshot": None}]))

    def test_unaligned_and_unknown_reasons_are_flagged(self):
        item = {**course("SYN1000"), "fills_requirement": False}
        for reason in ("Counts toward a requirement", "Matches your interest in ai_data", "Great professor"):
            self.assertFalse(eval_runner.reason_is_aligned(reason, {}, item, {"diversity_penalty": 0}))

    def test_model_similarity_is_replayed_versioned_and_never_mixed(self):
        item = {**course("SYN1000"), "similarity": {"interest": "ai_data", "value": 0.5}}
        reason = "Model-based match (not reviewed) to your interest in ai_data"
        self.assertTrue(eval_runner.reason_is_aligned(reason, {"interests": ["ai_data"]}, item, {}))
        self.assertFalse(eval_runner.reason_is_aligned(reason, {"interests": ["ai_data"]}, course("SYN1000"), {}))
        request = {"survey": {"interests": ["ai_data"]}, "candidates": [
            item, {**course("SYN1001"), "similarity": {"interest": "ai_data", "value": 0}}]}
        version, rankings = eval_runner.baseline_rankings([request])
        self.assertEqual(version, "scoring_v3")
        self.assertEqual(rankings[0][0]["code"], "SYN1000")
        self.assertIn(reason, rankings[0][0]["reasons"])
        data = {"test_requests": [], "train_rows": [{"label": 0}, {"label": 1}],
                "interest_feature_versions": ["features_v1", "features_v2"]}
        data["test_requests"] = [{"labels": {"SYN1000": 1}}]
        self.assertIn("features_v1 and features_v2", eval_runner.evaluate(data, CONFIG)["not_evaluable"])

    def test_command_line_writes_reports_and_signals_blocked(self):
        with tempfile.TemporaryDirectory() as directory:
            out = Path(directory)
            self.assertEqual(eval_runner.main(["--out", str(out)]), 2)
            blocked = json.loads((out / "report.json").read_text(encoding="utf-8"))
            self.assert_no_quality_output(blocked)
            self.assertEqual(eval_runner.main(["--synthetic", "--out", str(out)]), 0)
            self.assertTrue((out / "report.md").is_file())


if __name__ == "__main__":
    unittest.main()
