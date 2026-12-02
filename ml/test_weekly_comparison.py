import json
import unittest
from datetime import datetime, timezone

import weekly_comparison as wc

CONFIG = json.loads((wc.eval_data.ML / "eval_config.json").read_text(encoding="utf-8"))
START = datetime(2027, 3, 8, tzinfo=timezone.utc)


def rows(cohort: str, students: int, dismiss_every: int, fallback_every: int = 0, day: int = 9) -> list[dict]:
    """Each student sees one list of 10 courses; some dismiss one course."""
    out = []
    for s in range(students):
        list_id = f"{cohort}-{s}"
        base = {"student": f"{cohort}{s}", "experiment_id": "exp1", "cohort": cohort, "provenance_verified": True,
                "model_version": None, "model_fallback": None, "created_at": f"2027-03-{day:02d}T12:00:00Z"}
        if cohort == "model" and not (fallback_every and s % fallback_every == 0):
            base["model_version"] = "model_logistic_20270301_e95d7e59be88"
        elif cohort == "model":
            base["model_fallback"] = "timeout"
        for c in range(10):
            out.append({**base, "event": "shown", "request_id": list_id, "list_id": list_id, "course_code": f"C{c}"})
        # Students with no feedback stay in the denominator.
        if dismiss_every and s % dismiss_every == 0:
            out.append({**base, "event": "not_interested", "request_id": f"f-{list_id}", "list_id": list_id,
                        "course_code": "C0"})
    return out


class WeeklyComparisonTests(unittest.TestCase):
    def test_too_few_students_pools_then_stops_without_a_decision(self):
        events = rows("model", 10, 2) + rows("holdback", 10, 2)
        report = wc.compare(events, "exp1", START, 1, CONFIG)
        self.assertEqual((report["decision"], report["next_step"]), ("insufficient_data", "pool with the next week (--weeks 2)"))
        self.assertEqual(wc.compare(events, "exp1", START, 4, CONFIG)["next_step"],
                         "no decision: the model stays on its 30-day expiry")
        with self.assertRaises(ValueError):
            wc.compare(events, "exp1", START, 5, CONFIG)

    def test_more_dismissals_in_the_model_cohort_switch_it_off(self):
        events = rows("model", 40, 1) + rows("holdback", 40, 0)
        report = wc.compare(events, "exp1", START, 1, CONFIG)
        self.assertEqual(report["decision"], "switch_off")
        self.assertAlmostEqual(report["rates_per_list_shown"]["not_interested"]["difference"], 1.0)

    def test_assigned_cohorts_keep_fallbacks_and_students_without_feedback(self):
        events = rows("model", 40, 4, fallback_every=10) + rows("holdback", 40, 4)
        report = wc.compare(events, "exp1", START, 1, CONFIG)
        self.assertEqual(report["decision"], "keep")
        self.assertEqual(report["cohorts"]["model"]["students"], 40)
        self.assertEqual(report["cohorts"]["model"]["fallback_lists_by_reason"], {"timeout": 4})
        self.assertAlmostEqual(report["cohorts"]["model"]["fallback_rate"], 0.1)
        self.assertTrue(report["investigate_fallbacks"])
        self.assertAlmostEqual(report["rates_per_list_shown"]["not_interested"]["model"], 0.25)

    def test_unverified_rows_and_other_weeks_are_left_out(self):
        events = rows("model", 40, 0) + rows("holdback", 40, 0) + rows("model", 5, 1, day=20)
        events += [{**row, "provenance_verified": False} for row in rows("holdback", 3, 1)]
        report = wc.compare(events, "exp1", START, 1, CONFIG)
        self.assertEqual(report["cohorts"]["model"]["students"], 40)
        self.assertEqual(report["unverified_rows_ignored"], 33)
        self.assertNotIn("model0", json.dumps(report))


if __name__ == "__main__":
    unittest.main()
