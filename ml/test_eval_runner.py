import json
import math
import tempfile
import unittest
from pathlib import Path

import eval_data
import eval_runner
from eval_synthetic import SYNTHETIC_CUTOFF, SYNTHETIC_DATASET_VERSION, generate

CONFIG = json.loads((eval_data.ML / "eval_config.json").read_text(encoding="utf-8"))
def pass_block(events, inputs=None, cutoff=SYNTHETIC_CUTOFF):
    pins = f"Events SHA-256: {eval_runner.sha256(events)}\n"
    if inputs is not None:
        pins += f"Inputs SHA-256: {eval_runner.sha256(inputs)}\n"
    return f"""Gate decision: PASS
Date: 2026-01-30
Export schema version: {eval_data.EXPORT_SCHEMA_VERSION}
Dataset version: unit_test_v1
Cutoff: {cutoff}
{pins}Ryan: test fixture, not a real decision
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
    return {"export_schema_version": eval_data.EXPORT_SCHEMA_VERSION, "student": student, "course_code": course, "event": kind, "scoring_version": "scoring_v11",
            "survey_version": None, "interest_list_version": None, "record_version": 1,
            "request_id": request_id, "position": position, "created_at": at, "list_id": None, "snapshot": None,
            "model_version": None, "model_fallback": None, "experiment_id": None, "cohort": None,
            "provenance_verified": True}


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
        self.assertEqual(result["replayed_scoring_version"], "scoring_v11")
        for block in result["metrics"].values():
            baseline, candidate = block["ranking"]["baseline"], block["ranking"]["candidate"]
            for key in ("request_count", "evaluated_count", "no_positive_count"):
                self.assertEqual(baseline[key], candidate[key])
        self.assertGreater(result["safety"]["explanation_alignment"]["baseline"]["reasons"], 0)
        self.assertEqual(result["safety"]["explanation_alignment"]["baseline"]["unaligned"], 0)
        self.assertEqual(result["safety"]["ranker_hard_constraint_violations"], {"baseline": 0, "candidate": 0})
        for name in ("no_survey", "no_history", "no_survey_and_no_history"):
            self.assertGreater(result["cold_start"][name]["requests"], 0)
        self.assertTrue(result["_working_failure_examples"]["baseline"]["examples"])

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
        report = run(short, inputs, pass_block(short, inputs))
        self.assertEqual(report["gate"]["status"], "FAIL")
        self.assert_no_quality_output(report)

    def test_other_decisions_and_dataset_versions_stay_blocked(self):
        events, inputs = as_real(self.events, self.inputs)
        good = pass_block(events, inputs)
        for decision, version in ((good.replace("PASS", "FAIL"), "unit_test_v1"),
                                  (good.replace("PASS", "PASS | FAIL | BLOCKED (access)"), "unit_test_v1"),
                                  (good, "another_dataset"),
                                  (good.replace("Ryan: test fixture, not a real decision", "Ryan:"),
                                   "unit_test_v1")):
            self.assert_no_quality_output(run(events, inputs, decision, version))
        self.assert_no_quality_output(run(events, inputs, good, cutoff=None))
        self.assert_no_quality_output(run(None, None, good))

    def test_decision_pins_the_export_format_files_and_cutoff(self):
        events, inputs = as_real(self.events, self.inputs)
        good = pass_block(events, inputs)
        for changed, reason in (
                (good.replace(eval_data.EXPORT_SCHEMA_VERSION, "events_export_v0"), "export schema version"),
                (pass_block(events + "\n", inputs).replace(eval_runner.sha256(events + "\n"), "0" * 64), "events file"),
                (pass_block(events, inputs + " "), "inputs file"),
                (pass_block(events), "missing inputs_sha256"),
                (pass_block(events, inputs, "2026-01-16T00:00:00Z"), "different cutoff")):
            report = run(events, inputs, changed)
            self.assert_no_quality_output(report)
            self.assertTrue(any(reason in text for text in report["gate"]["reasons"]), reason)
        row = json.loads(events.splitlines()[0])
        with self.assertRaises(ValueError):
            eval_data.read_events(json.dumps({**row, "export_schema_version": "events_export_v0"}),
                                  eval_data.export_fields())

    def test_relabeling_cannot_bypass_the_gate(self):
        events, inputs = as_real(self.events, self.inputs)
        relabeled = json.dumps({**json.loads(inputs), "data": "synthetic"})
        self.assert_no_quality_output(run(events, relabeled, pass_block(events, relabeled)))
        real = self.inputs.replace('"data": "synthetic"', '"data": "real"')
        self.assert_no_quality_output(run(self.events, real, pass_block(self.events, real)))

    def test_passed_gate_compares_without_deciding_deployment(self):
        events, inputs = as_real(self.events, self.inputs)
        report = run(events, inputs, pass_block(events, inputs))
        self.assertEqual(report["gate"]["status"], "PASS")
        self.assertEqual(report["real_data_evaluation"], "COMPARED")
        self.assertIn("No deploy decision", report["claim"])
        check = report["evaluation"]["promotion_check"]
        self.assertIn(check["criteria"]["candidate_reasons_match_inputs"], (True, False))
        self.assertIn("Primary metric", eval_runner.render(report))
        # Synthetic numbers are never checked against the promotion criteria.
        self.assertEqual(self.report["evaluation"]["promotion_check"], {"applies": False, "reason": "synthetic data"})

    def test_primary_metric_counts_only_requests_that_can_differ_and_weights_students_equally(self):
        settings = {"k": 5, "confidence": 0.95, "bootstrap_samples": 200}
        requests = [{"student": "a", "labels": {"X": 1, "Y": 0}}, {"student": "a", "labels": {"X": 1, "Y": 0}},
                    {"student": "b", "labels": {"X": 1, "Y": 0}}, {"student": "c", "labels": {"X": 1}}]
        orders = {"baseline": [["Y", "X"], ["Y", "X"], ["X", "Y"], ["X"]],
                  "candidate": [["X", "Y"], ["X", "Y"], ["X", "Y"], ["X"]]}
        result = eval_runner.primary_metric(requests, orders, settings, 1)
        second = 1 / math.log2(3)
        self.assertEqual((result["requests"], result["users"]), (3, 2))
        self.assertAlmostEqual(result["baseline"], (second + 1) / 2)
        self.assertAlmostEqual(result["candidate"], 1.0)
        self.assertEqual(result["interval"][0], 0)
        self.assertAlmostEqual(result["interval"][1], 1 - second)
        empty = eval_runner.primary_metric(requests[3:], {n: o[3:] for n, o in orders.items()}, settings, 1)
        self.assertEqual((empty["users"], empty["lift"], empty["interval"]), (0, None, None))

    def test_filters_labels_and_history(self):
        events = [
            event("SYN1000", "not_interested", "r0", "2026-01-01T00:00:00Z"),
            *[event(f"SYN100{i}", "shown", "r1", "2026-01-20T00:00:00Z", position=i + 1) for i in range(4)],
            event("SYN1001", "liked", "r1", "2026-01-20T00:01:00Z"),
            event("SYN1001", "disliked", "r1", "2026-01-20T00:02:00Z"),
            event("SYN1002", "added_to_plan", "r1", "2026-01-20T00:01:00Z"),
            event("SYN1000", "liked", "r1", "2026-01-20T00:01:00Z"),
            event("SYN1003", "liked", "other-request", "2026-01-20T00:01:00Z"),
            event("SYN1003", "shown", None, "2026-01-20T00:01:00Z"),
        ]
        inputs = {"schema": eval_data.INPUTS_SCHEMA, "data": "synthetic", "tag_version": "t", "requests": [
            {"student": "s", "request_id": "r1", "survey": {}, "courses": [
                course("SYN1000"), course("SYN1001"), course("SYN1002"), course("SYN1003"),
                course("SYN1004", "unknown"), course("SYN1005", "ineligible")]}]}
        data = eval_data.build_dataset(events, inputs, CONFIG, eval_data.parse_time("2030-01-01T00:00:00Z"))
        self.assertEqual(data["excluded"], {
            "event_without_request_id": 1, "feedback_without_matching_impression": 2, "label_on_filtered_course": 1,
            "label_superseded_by_later_feedback": 1, "pool_course_dismissed": 1, "pool_course_not_eligible": 2})
        # Place the cutoff so the request is held out whichever side the user hashes to.
        eval_data_split, eval_data.split_user = eval_data.split_user, lambda _: "test"
        try:
            data = eval_data.build_dataset(events, inputs, CONFIG, eval_data.parse_time(SYNTHETIC_CUTOFF))
        finally:
            eval_data.split_user = eval_data_split
        request = data["test_requests"][0]
        self.assertEqual([c["course_code"] for c in request["candidates"]], ["SYN1001", "SYN1002", "SYN1003"])
        # The later word wins, and adding to the plan counts as liking.
        self.assertEqual(request["labels"], {"SYN1001": 0, "SYN1002": 1})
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

    def test_opposite_feedback_at_one_instant_gives_no_label(self):
        at = "2026-01-20T00:01:00Z"
        rows = [event("SYN1000", "shown", "r1", "2026-01-20T00:00:00Z"),
                event("SYN1000", "liked", "r1", at), event("SYN1000", "disliked", "r1", at)]
        inputs = {"schema": eval_data.INPUTS_SCHEMA, "data": "synthetic", "tag_version": "t", "requests": [
            {"student": "s", "request_id": "r1", "survey": {}, "courses": [course("SYN1000")]}]}
        data = eval_data.build_dataset(rows, inputs, CONFIG, eval_data.parse_time(SYNTHETIC_CUTOFF))
        self.assertEqual(data["excluded"], {"conflicting_labels": 1})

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

    def test_arranged_courses_are_replayed_after_regular_ones_as_served(self):
        # CIS 4905 (individual study) would win on course code; the server lists it last.
        request = {"survey": {}, "candidates": [course("CIS4905"), {**course("ZZZ1000"), "fills_requirement": False}]}
        version, rankings = eval_runner.baseline_rankings([request])
        self.assertEqual(version, "scoring_v11")
        self.assertEqual([row["code"] for row in rankings[0]], ["ZZZ1000", "CIS4905"])

    def test_model_similarity_is_replayed_versioned_and_never_mixed(self):
        item = {**course("SYN1000"), "similarity": {"interest": "ai_data", "value": 0.5}}
        reason = "Small boost from a model-based match (not reviewed) to your interest in ai_data"
        self.assertTrue(eval_runner.reason_is_aligned(reason, {"interests": ["ai_data"]}, item, {}))
        self.assertFalse(eval_runner.reason_is_aligned(reason, {"interests": ["ai_data"]}, course("SYN1000"), {}))
        request = {"survey": {"interests": ["ai_data"]}, "candidates": [
            item, {**course("SYN1001"), "similarity": {"interest": "ai_data", "value": 0}}]}
        version, rankings = eval_runner.baseline_rankings([request])
        self.assertEqual(version, "scoring_v12")
        # Switch on, a student with no picks is still ranked from tags.
        both, _ = eval_runner.baseline_rankings([request, {"survey": {}, "candidates": [course("SYN1000")]}])
        self.assertEqual(both, "scoring_v11,scoring_v12")
        self.assertEqual(rankings[0][0]["code"], "SYN1000")
        self.assertIn(reason, rankings[0][0]["reasons"])
        data = {"test_requests": [], "train_rows": [{"label": 0}, {"label": 1}],
                "interest_feature_versions": ["features_v1", "features_v3"]}
        data["test_requests"] = [{"labels": {"SYN1000": 1}}]
        self.assertIn("features_v1 and features_v3", eval_runner.evaluate(data, CONFIG)["not_evaluable"])

    def test_switch_on_and_off_data_are_each_comparable_but_not_together(self):
        """Captured snapshots, as the export writes them, with the similarity switch off, on and changed midway."""
        def similar(rows, which, version="features_v3"):
            for row in rows:
                snapshot = row["snapshot"]
                if snapshot and snapshot["survey"].get("interests") and which(row):
                    snapshot |= {"feature_version": version,
                                 "vector_version": "vectors_v2.bge-small-en-v1.5.384.0123456789ab",
                                 "similarity": {"interest": snapshot["survey"]["interests"][0], "value": 0.5}}
                    row["scoring_version"] = "scoring_v12"
            return "".join(json.dumps(row) + "\n" for row in rows).replace("SYN", "ZZZ")

        def compare(which):
            events = similar([json.loads(line) for line in self.events.splitlines()], which)
            return run(events, None, pass_block(events))

        for which, features, replayed in (
                (lambda row: False, ["features_v1"], "scoring_v11"),
                (lambda row: True, ["features_v3"], "scoring_v11,scoring_v12")):
            report = compare(which)
            self.assertEqual(report["real_data_evaluation"], "COMPARED")
            self.assertEqual(report["versions"]["interest_feature_versions"], features)
            self.assertEqual(report["evaluation"]["replayed_scoring_version"], replayed)
            self.assertEqual(report["evaluation"]["safety"]["explanation_alignment"]["baseline"]["unaligned"], 0)
            self.assertFalse(any("another scorer" in text for text in report["limitations"]))
        mixed = compare(lambda row: row["created_at"] >= "2026-01-15")
        self.assertEqual(mixed["real_data_evaluation"], "BLOCKED")
        self.assertIn("features_v1 and features_v3", mixed["claim"])

        # The earlier similarity-only rows name their own version and are not mixed in either.
        events = similar([json.loads(line) for line in self.events.splitlines()], lambda row: True, "features_v2")
        newer = lambda row: row["created_at"] >= "2026-01-15" and row["snapshot"] is not None
        events = similar([json.loads(line) for line in events.splitlines()], newer)
        self.assertIn("features_v2 and features_v3", run(events, None, pass_block(events))["claim"])

        # Lists served by an earlier scorer are replayed by today's scorer, and the report says so.
        old = self.events.replace("scoring_v11", "scoring_v2").replace("SYN", "ZZZ")
        report = run(old, None, pass_block(old))
        self.assertTrue(any("another scorer" in text for text in report["limitations"]))

    def held_out(self, rows, courses, config=CONFIG):
        inputs = {"schema": eval_data.INPUTS_SCHEMA, "data": "synthetic", "tag_version": "t", "requests": [
            {"student": "s", "request_id": request_id, "survey": {}, "courses": [course(c) for c in codes]}
            for request_id, codes in courses.items()]}
        split, eval_data.split_user = eval_data.split_user, lambda _: "test"
        try:
            return eval_data.build_dataset(rows, inputs, config, eval_data.parse_time(SYNTHETIC_CUTOFF))
        finally:
            eval_data.split_user = split

    def test_only_verified_baseline_lists_train_by_default(self):
        at = "2026-01-20T00:00:00Z"
        legacy = {"provenance_verified": False}
        learned = {"model_version": "model_logistic_20270301_e95d7e59be88", "experiment_id": "e1", "cohort": "model"}
        fallback = {"model_fallback": "expired", "experiment_id": "e1", "cohort": "model"}
        rows = [event("SYN1000", "shown", "verified", at),
                {**event("SYN1000", "shown", "legacy", at), **legacy},
                {**event("SYN1000", "shown", "learned", at), **learned},
                {**event("SYN1000", "shown", "fallback", at), **fallback},
                {**event("SYN1000", "liked", "f1", at), "list_id": "learned", **learned},
                {**event("SYN1000", "liked", "f2", at), "list_id": "legacy", **legacy}]
        lists = {name: ["SYN1000"] for name in ("verified", "legacy", "learned", "fallback")}
        data = self.held_out(rows, lists)
        self.assertEqual(sorted(r["request_key"] for r in data["test_requests"]),
                         [json.dumps(["s", "fallback"]), json.dumps(["s", "verified"])])
        self.assertEqual(data["excluded"], {"feedback_on_excluded_list": 2, "list_learned_model": 1,
                                            "list_unverified": 1})
        # Legacy data can be opted in and stays labeled; learned-model lists never can.
        data = self.held_out(rows, lists, {**CONFIG, "exposures": "baseline_including_unverified"})
        self.assertEqual(data["excluded"], {"feedback_on_excluded_list": 1, "list_learned_model": 1})
        measured = eval_data.measure(rows, CONFIG)
        self.assertEqual(measured["users_with_feedback"], 0)
        self.assertEqual(measured["provenance"], {
            "impressions_by_exposure": {"learned_model": {"impressions": 1, "lists": 1},
                                        "unverified": {"impressions": 1, "lists": 1},
                                        "verified_baseline": {"impressions": 2, "lists": 2}},
            "lists_by_fallback_reason": {"expired": 1},
            "verified_cohorts": {"e1/model": {"impressions": 2, "lists": 2, "students": 1}}})

    def test_feedback_must_carry_its_lists_original_provenance(self):
        at = "2026-01-20T00:00:00Z"
        rows = [{**event("SYN1000", "shown", "list-1", at), "experiment_id": "e1", "cohort": "holdback"},
                {**event("SYN1000", "liked", "click-1", at), "list_id": "list-1", "experiment_id": "e1",
                 "cohort": "model"}]
        data = self.held_out(rows, {"list-1": ["SYN1000"]})
        self.assertEqual(data["excluded"], {"feedback_provenance_differs_from_its_list": 1})

    def test_export_provenance_fields_are_checked(self):
        row = json.loads(self.events.splitlines()[0])
        fields = eval_data.export_fields()
        for name in ("model_version", "model_fallback", "experiment_id", "cohort", "provenance_verified"):
            self.assertIn(name, fields)
        for changed in ({**row, "cohort": "model"}, {**row, "experiment_id": "e1"},
                        {**row, "provenance_verified": "yes"}, {**row, "cohort": "other", "experiment_id": "e"}):
            with self.assertRaises(ValueError):
                eval_data.read_events(json.dumps(changed), fields)

    def test_candidate_reasons_need_a_true_fact_and_a_large_enough_contribution(self):
        minimum = CONFIG["reasons"]["min_contribution"]
        item = {**course("SYN1000"), "tags": [{"interest": "ai_data", "source": "subject_default"}],
                "fills_requirement": None}
        survey = {"interests": ["ai_data"], "course_level": "intro"}
        big = {"interest_overlap": 1, "fills_requirement": 1, "level_match": 1}
        # The requirement flag is unknown, so no requirement reason however large its contribution.
        self.assertEqual(eval_runner.candidate_reasons(item, survey, big, minimum),
                         ["matches_interest", "matches_level"])
        self.assertEqual(eval_runner.candidate_reasons(item, survey, {**big, "interest_overlap": 0.05}, minimum),
                         ["matches_level"])
        self.assertEqual(eval_runner.candidate_reasons(item, {"course_level": "no_preference"}, big, minimum), [])

    def test_candidate_order_puts_arranged_courses_last(self):
        self.assertEqual(eval_runner.arranged_last(["CIS4905", "COP3530", "CIS 4940", "MAC2313"]),
                         ["COP3530", "MAC2313", "CIS4905", "CIS 4940"])

    def test_kept_failure_examples_are_per_course_from_enough_students(self):
        requests = [{"public_id": f"r{i}", "student": f"s{i % 6}"} for i in range(12)]
        example = lambda i, high: {"request": f"r{i}", "too_high": {"course_code": high}, "too_low": {"course_code": "B"}}
        working = {"baseline": {"requests_with_misordering": 12,
                                "all": [example(i, "A" if i < 10 else "C") for i in range(12)]}}
        kept = eval_runner.kept_failure_examples(working, requests, 5)
        self.assertEqual(kept["baseline"]["courses"], [
            {"course_code": "B", "ranked": "too low", "requests": 12, "students": 6},
            {"course_code": "A", "ranked": "too high", "requests": 10, "students": 6}])
        self.assertNotIn("r1", json.dumps(kept))
        self.assertNotIn("s1", json.dumps(kept))

    def test_kept_report_has_no_per_request_examples(self):
        with tempfile.TemporaryDirectory() as directory:
            out = Path(directory)
            eval_runner.main(["--synthetic", "--out", str(out)])
            kept = (out / "report.json").read_text(encoding="utf-8")
            self.assertNotIn("_working", kept)
            self.assertNotIn('"request":', kept)
            self.assertIn('"request":', (out / "working-examples.json").read_text(encoding="utf-8"))

    def test_promotion_metrics_use_the_served_order_including_fallbacks(self):
        config = {**CONFIG, "reasons": {**CONFIG["reasons"], "fallback": "whole_list"}}
        result = eval_runner.run(config=config, events_text=self.events, inputs_text=self.inputs, decision_text=None,
                                 dataset_version=SYNTHETIC_DATASET_VERSION, cutoff=SYNTHETIC_CUTOFF)["evaluation"]
        served = result["candidate_as_served"]
        self.assertEqual(served["reason_fallback"], "whole_list")
        self.assertEqual(served["lists_served_in_baseline_order_after_fallback"],
                         result["safety"]["explanation_alignment"]["candidate"]["lists_that_would_fall_back"])
        self.assertEqual(served["lists_served_in_model_order"] + served["lists_served_in_baseline_order_after_fallback"],
                         served["lists"])
        # Every synthetic list falls back, so as served the candidate IS the baseline...
        self.assertEqual(served["lists_served_in_model_order"], 0)
        self.assertEqual(result["primary"]["lift"], 0)
        # ...while the model's own order is reported apart, and differs.
        self.assertIn("Not used for promotion", result["model_only"]["note"])
        self.assertNotEqual(result["model_only"]["primary"]["candidate"], result["primary"]["candidate"])
        text = eval_runner.render({**self.report, "evaluation": result})
        self.assertIn("candidate as served, fallbacks included", text)
        self.assertIn("Model only", text)

    def test_per_course_reason_fallback_keeps_the_model_order(self):
        config = {**CONFIG, "reasons": {**CONFIG["reasons"], "fallback": "per_course"}}
        report = eval_runner.run(config=config, events_text=self.events, inputs_text=self.inputs, decision_text=None,
                                 dataset_version=SYNTHETIC_DATASET_VERSION, cutoff=SYNTHETIC_CUTOFF)
        result = report["evaluation"]
        self.assertEqual(result["candidate_as_served"]["lists_served_in_baseline_order_after_fallback"], 0)
        self.assertEqual(result["primary"]["candidate"], result["model_only"]["primary"]["candidate"])

    def test_default_per_course_fallback_labels_checked_facts_and_counts_them(self):
        result = self.report["evaluation"]
        self.assertEqual(CONFIG["reasons"]["fallback"], "per_course")
        self.assertGreater(result["candidate_as_served"]["courses_shown_with_course_facts"], 0)
        self.assertEqual(result["candidate_as_served"]["lists_served_in_baseline_order_after_fallback"], 0)
        self.assertEqual(result["safety"]["explanation_alignment"]["candidate"]["lists_that_would_fall_back"], 0)
        for status in ("eligible", "eligible_pending"):
            for requirement in (True, False, None):
                facts = eval_runner.course_facts({**course("SYN1000", status), "fills_requirement": requirement})
                self.assertEqual("Counts toward a requirement" in facts, requirement is True)
                self.assertEqual("depends on" in facts[0], status == "eligible_pending")
        with self.assertRaises(ValueError):
            eval_runner.course_facts(course("SYN1000", "unknown"))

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
