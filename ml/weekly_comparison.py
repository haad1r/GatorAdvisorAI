"""Weekly model vs holdback comparison (docs/ml/model-lifecycle.md, switching a model off).

Compares the ASSIGNED cohorts of one experiment, not what was served: the model
cohort keeps its students' fallback lists. Every assigned student shown a list is
in the denominator, with or without feedback. Fallbacks are reported by reason and
never dropped. Only rows whose signed list receipt the server verified are used.

  python -B ml/weekly_comparison.py --events events.jsonl --experiment <id>
      --start 2027-03-08 [--weeks 1..4] --out <dir>

Reads local files only. The report holds counts and rates, no pseudonyms or ids.
Exit status: 0 decision made, 2 not enough data for a decision.
"""
import argparse
import json
import random
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import eval_data

COMPARISON_VERSION = "weekly_comparison_v1"
COHORTS = ("model", "holdback")
RATES = ("not_interested", "added_to_plan")


def cohort_rates(events: list[dict], experiment: str, start: datetime, end: datetime) -> dict:
    """Per cohort: each student's events per list shown, plus volume and fallbacks."""
    lists: dict[tuple, dict] = {}
    unverified = 0
    for row in events:
        if row["experiment_id"] != experiment:
            continue
        if not row["provenance_verified"]:
            unverified += 1
            continue
        at = eval_data.parse_time(row["created_at"])
        if row["event"] == "shown" and row["request_id"] is not None and start <= at < end:
            entry = lists.setdefault((row["student"], row["request_id"]), {
                "student": row["student"], "cohort": row["cohort"], "impressions": 0,
                "fallback": row["model_fallback"], "events": {name: 0 for name in RATES}})
            entry["impressions"] += 1
    for row in events:
        if row["event"] in RATES and row["experiment_id"] == experiment and row["provenance_verified"]:
            entry = lists.get((row["student"], row["list_id"] or row["request_id"]))
            if entry and entry["cohort"] == row["cohort"] and eval_data.parse_time(row["created_at"]) < end:
                entry["events"][row["event"]] += 1
    result = {}
    for cohort in COHORTS:
        mine = [entry for entry in lists.values() if entry["cohort"] == cohort]
        students: dict[str, list[dict]] = {}
        for entry in mine:
            students.setdefault(entry["student"], []).append(entry)
        per_student = {name: [sum(e["events"][name] for e in shown) / len(shown) for _, shown in sorted(students.items())]
                       for name in RATES}
        fallbacks: dict[str, int] = {}
        for entry in mine:
            if entry["fallback"] is not None:
                fallbacks[entry["fallback"]] = fallbacks.get(entry["fallback"], 0) + 1
        result[cohort] = {"students": len(students), "lists": len(mine),
                          "impressions": sum(e["impressions"] for e in mine), "per_student": per_student,
                          "fallback_lists_by_reason": dict(sorted(fallbacks.items())),
                          "fallback_rate": sum(fallbacks.values()) / len(mine) if mine else None}
    return {"cohorts": result, "unverified_rows_ignored": unverified}


def mean(values: list[float]) -> float | None:
    return sum(values) / len(values) if values else None


def difference(model: list[float], holdback: list[float], settings: dict, seed: int) -> dict:
    """model minus holdback, with a student-level bootstrap interval (each cohort resampled)."""
    rng, samples = random.Random(seed), settings["bootstrap_samples"]
    draws = sorted(mean(rng.choices(model, k=len(model))) - mean(rng.choices(holdback, k=len(holdback)))
                   for _ in range(samples))
    tail = (1 - settings["confidence"]) / 2
    return {"model": mean(model), "holdback": mean(holdback), "difference": mean(model) - mean(holdback),
            "interval": [draws[int(tail * samples)], draws[-int(tail * samples) - 1]]}


def compare(events: list[dict], experiment: str, start: datetime, weeks: int, config: dict) -> dict:
    settings = config["weekly"]
    if not 1 <= weeks <= settings["max_weeks_pooled"]:
        raise ValueError(f"pool between 1 and {settings['max_weeks_pooled']} weeks")
    end = start + timedelta(days=7 * weeks)
    measured = cohort_rates(events, experiment, start, end)
    cohorts = measured["cohorts"]
    report = {"comparison_version": COMPARISON_VERSION, "export_schema_version": eval_data.EXPORT_SCHEMA_VERSION,
              "experiment_id": experiment, "window": {"start": start.isoformat(), "end": end.isoformat(),
                                                      "weeks_pooled": weeks},
              "thresholds": settings, "unverified_rows_ignored": measured["unverified_rows_ignored"],
              "cohorts": {name: {k: v for k, v in c.items() if k != "per_student"} for name, c in cohorts.items()}}
    fallback = cohorts["model"]["fallback_rate"]
    report["investigate_fallbacks"] = fallback is not None and fallback > settings["investigate_fallback_rate_above"]
    short = [name for name in COHORTS if cohorts[name]["students"] < settings["min_students_per_cohort"]
             or cohorts[name]["impressions"] < settings["min_impressions_per_cohort"]]
    if short:
        report["decision"] = "insufficient_data"
        report["next_step"] = (f"pool with the next week (--weeks {weeks + 1})" if weeks < settings["max_weeks_pooled"]
                               else "no decision: the model stays on its 30-day expiry")
        report["short_cohorts"] = short
        return report
    rates = {name: difference(cohorts["model"]["per_student"][name], cohorts["holdback"]["per_student"][name],
                              settings, config["seed"]) for name in RATES}
    report["rates_per_list_shown"] = rates
    worse_dismissals = rates["not_interested"]["interval"][0] > 0
    fewer_adds = rates["added_to_plan"]["interval"][1] < 0
    report["decision"] = "switch_off" if worse_dismissals or fewer_adds else "keep"
    report["why"] = [text for flag, text in (
        (worse_dismissals, "model cohort's 'not interested' rate is higher, interval excludes zero"),
        (fewer_adds, "model cohort's 'added to plan' rate is lower, interval excludes zero")) if flag]
    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--events", type=Path, required=True)
    parser.add_argument("--experiment", required=True)
    parser.add_argument("--start", required=True, help="first day of the window, YYYY-MM-DD (UTC)")
    parser.add_argument("--weeks", type=int, default=1)
    parser.add_argument("--config", type=Path, default=eval_data.ML / "eval_config.json")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(argv)
    config = json.loads(args.config.read_text(encoding="utf-8"))
    events = eval_data.read_events(args.events.read_text(encoding="utf-8-sig"), eval_data.export_fields())
    start = datetime.strptime(args.start, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    report = compare(events, args.experiment, start, args.weeks, config)
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "weekly.json").write_text(json.dumps(report, indent=2, sort_keys=True) + "\n", encoding="utf-8",
                                          newline="\n")
    print(json.dumps({"decision": report["decision"], "investigate_fallbacks": report["investigate_fallbacks"]}))
    return 2 if report["decision"] == "insufficient_data" else 0


if __name__ == "__main__":
    sys.exit(main())
