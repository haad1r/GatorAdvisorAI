"""Baseline vs one candidate on the same held-out examples (issue #11 step 13).

Spec: docs/ml/evaluation-design.md and docs/ml/data-sufficiency.md.
Usage and open questions: docs/ml/experiment-runner.md.

  python -B ml/eval_runner.py --synthetic --out <dir>
  python -B ml/eval_runner.py --events events.jsonl [--inputs inputs.json]
      --gate-decision gate.txt --dataset-version <v> --cutoff <T> --out <dir>
  (--inputs is optional: without it the export's captured snapshots are used.)

Reads local files only: no network, database or environment secrets.
Exit status: 0 report written, 2 real-data evaluation blocked.
"""
import argparse
import hashlib
import json
import math
import random
import sys
from pathlib import Path

import sklearn

sys.path.insert(0, str(Path(__file__).resolve().parent))
import eval_data
from eval_synthetic import SYNTHETIC_CUTOFF, SYNTHETIC_DATASET_VERSION, generate
from synthetic_metrics import compare_synthetic_rankings, ranking_metrics
from synthetic_training import FEATURES, build_model

RUNNER_VERSION = "eval_runner_v5"
CANDIDATE_VERSION = "candidate_logistic_v1"
RANKERS = ("baseline", "candidate")
NO_REASONS = "baseline emitted no reason"
# Looked up by code, as the server and ml/baseline_rank.ts do.
ARRANGED = set(json.loads((eval_data.ROOT / "data/recommendations/arranged-courses-v1.json")
                          .read_text(encoding="utf-8"))["courses"])
REASON_FOR_FEATURE = {"interest_overlap": "matches_interest", "fills_requirement": "counts_toward_requirement",
                      "level_match": "matches_level"}


def is_arranged(code: str) -> bool:
    return "".join(code.split()).lower() in ARRANGED


def arranged_last(order: list[str]) -> list[str]:
    """The serving rule: arranged courses after regular ones, order otherwise kept."""
    return [c for c in order if not is_arranged(c)] + [c for c in order if is_arranged(c)]


def candidate_reasons(course: dict, survey: dict, contributions: dict, minimum: dict) -> list[str]:
    """Reason ids the server would show: a true fact AND a contribution of at least the minimum.

    Mirrors scoreArtifactCourse in lib/ai/recommendations/model-artifact.ts.
    """
    level = survey.get("course_level")
    facts = {"interest_overlap": any(t["interest"] in survey.get("interests", []) for t in course["tags"]),
             "fills_requirement": course["fills_requirement"] is True,
             "level_match": level in ("intro", "advanced") and level == course["level"]}
    return [REASON_FOR_FEATURE[name] for name in FEATURES
            if name in minimum and facts[name] and contributions[name] >= minimum[name]]


def course_facts(course: dict) -> list[str]:
    """Checked engine facts, labelled separately from explanations of model rank.

    Mirrors the per-course fallback in lib/server/recommendation-model.ts.
    Unknown eligibility fails closed; an unknown requirement flag never becomes yes.
    """
    status = course["eligibility"]
    if status not in eval_data.CANDIDATE_ELIGIBILITY:
        raise ValueError("invalid candidate eligibility")
    facts = ["Prerequisite check passed" if status == "eligible" else
             "Prerequisite check depends on passing your current courses"]
    if course["fills_requirement"] is True:
        facts.append("Counts toward a requirement")
    return facts


def sha256(text: str) -> str:
    return hashlib.sha256(text.replace("\r\n", "\n").encode("utf-8")).hexdigest()


def mean(values: list) -> float | None:
    return sum(values) / len(values) if values else None


def baseline_rankings(requests: list[dict]) -> tuple[str, list[list[dict]]]:
    payload = [{"survey": r["survey"], "courses": [
        {"code": c["course_code"], "level": c["level"], "tags": c["tags"],
         "fillsMajorSlot": c["fills_major_slot"], "fillsRequirement": c["fills_requirement"],
         "similarity": c.get("similarity")}
        for c in r["candidates"]]} for r in requests]
    output = eval_data.run_node("baseline_rank.ts", payload)
    if len(output["rankings"]) != len(requests) or \
            any(len(ranked) != len(r["candidates"]) for r, ranked in zip(requests, output["rankings"])):
        raise ValueError("baseline ranking does not match the candidate pools")
    return output["scoring_version"], output["rankings"]


def reason_is_aligned(reason: str, survey: dict, course: dict, ranked: dict) -> bool:
    """Does this reason correspond to an input the scorer used for this course?

    Unrecognized wording counts as unaligned so a scorer change is noticed.
    """
    tags = {t["interest"]: t["source"] for t in course["tags"]}
    level = survey.get("course_level")
    if reason.startswith("Matches your interest in "):
        named = reason.removeprefix("Matches your interest in ").split(", ")
        return all(i in tags and i in survey.get("interests", []) for i in named)
    if reason.startswith("Small boost from a model-based match (not reviewed) to your interest in "):
        named = reason.removeprefix("Small boost from a model-based match (not reviewed) to your interest in ")
        similarity = course.get("similarity") or {}
        return (similarity.get("interest") == named and similarity.get("value", 0) > 0
                and named in survey.get("interests", []))
    if reason.startswith("Lowered: tagged "):
        interest = reason.removeprefix("Lowered: tagged ").split(" ")[0]
        return tags.get(interest) == "description_reviewed" and interest in survey.get("lower_interest_topics", [])
    if reason == "Counts toward a requirement":
        return course["fills_requirement"] is True
    if reason == "Counts toward your major":
        return survey.get("major_scope") == "inside_major" and course["fills_major_slot"] is True
    if reason == "Matches your preference for courses outside your major requirements":
        return survey.get("major_scope") == "outside_major" and course["fills_major_slot"] is False
    if reason.startswith("Matches your preferred "):
        return level == course["level"] and reason == f"Matches your preferred {level} course level"
    if reason.startswith("Diversity adjustment: "):
        return ranked["diversity_penalty"] > 0
    return False


def entropy(courses: list[dict]) -> float | None:
    counts: dict[str, int] = {}
    for course in courses:
        for tag in course["tags"]:
            counts[tag["interest"]] = counts.get(tag["interest"], 0) + 1
    total = sum(counts.values())
    return -sum(n / total * math.log2(n / total) for n in counts.values()) if total else None


def ranking_block(requests: list[dict], orders: dict, k: int) -> dict:
    """NDCG, hit rate and MRR over the labeled items of each request."""
    rows = {name: [] for name in RANKERS}
    all_positive = 0
    for index, request in enumerate(requests):
        if not request["labels"]:
            continue
        all_positive += set(request["labels"].values()) == {1}
        for name in RANKERS:
            for position, code in enumerate(orders[name][index]):
                if code in request["labels"]:
                    rows[name].append({"request_id": request["request_key"], "user_id": request["student"],
                                       "course_id": code, "label": request["labels"][code], "score": -position})
    if not rows["baseline"]:
        return {"all_positive_requests": 0, "baseline": None, "candidate": None}
    return {"all_positive_requests": all_positive,
            **compare_synthetic_rankings(rows["baseline"], rows["candidate"], k)}


def list_metrics(requests: list[dict], orders: dict, k: int) -> dict:
    """Metrics over the full top-k list, labeled or not."""
    pool = {c["course_code"] for r in requests for c in r["candidates"]}
    result = {}
    for name in RANKERS:
        shown, eligible, slots, lower_hits, spread, full = set(), 0, 0, 0, {}, []
        for request, order in zip(requests, orders[name]):
            by_code = {c["course_code"]: c for c in request["candidates"]}
            top = [by_code[code] for code in order[:k]]
            shown.update(c["course_code"] for c in top)
            eligible += sum(c["eligibility"] == "eligible" for c in top)
            slots += len(top)
            full.append(len(top) == min(k, len(by_code)))
            lower = set(request["survey"].get("lower_interest_topics", []))
            lower_hits += sum(any(t["source"] == "description_reviewed" and t["interest"] in lower for t in c["tags"])
                              for c in top)
            value = entropy(top)
            if value is not None:
                spread.setdefault(request["survey"].get("exploration_mode", "skipped"), []).append(value)
        result[name] = {
            "eligibility_precision": eligible / slots if slots else None,
            "q2_reviewed_lower_interest_share": lower_hits / slots if slots else None,
            "coverage_of_candidate_pool": len(shown) / len(pool) if pool else None,
            "full_length_lists": mean(full),
            "interest_entropy_bits": {mode: {"mean": mean(v), "requests": len(v)} for mode, v in sorted(spread.items())},
        }
    return result


def cold_start(requests: list[dict], orders: dict, ks: list[int]) -> dict:
    slices = {
        "no_survey": lambda r: r["no_survey"],
        "no_history": lambda r: r["no_history"],
        "no_survey_and_no_history": lambda r: r["no_survey"] and r["no_history"],
        "warm": lambda r: not r["no_survey"] and not r["no_history"],
    }
    result = {}
    for slice_name, keep in slices.items():
        indexes = [i for i, r in enumerate(requests) if keep(r)]
        subset = [requests[i] for i in indexes]
        sub = {name: [orders[name][i] for i in indexes] for name in RANKERS}
        entry: dict = {"requests": len(subset), "metrics": {}}
        for k in ks:
            lists = list_metrics(subset, sub, k)
            # Is a requirement-filling course in the top k whenever the pool has one?
            surfaced = {}
            for name in RANKERS:
                checks = []
                for request, order in zip(subset, sub[name]):
                    required = {c["course_code"] for c in request["candidates"] if c["fills_requirement"] is True}
                    if required:
                        checks.append(bool(required & set(order[:k])))
                surfaced[name] = mean(checks)
            entry["metrics"][f"@{k}"] = {
                "ranking": ranking_block(subset, sub, k), "requirement_course_in_top_k": surfaced,
                "full_length_lists": {name: lists[name]["full_length_lists"] for name in RANKERS}}
        result[slice_name] = entry
    return result


def kept_failure_examples(working: dict, requests: list[dict], min_students: int) -> dict:
    """Per-course failures for the kept report: no request ids or pseudonyms, and a
    course only when it comes from at least `min_students` students
    (docs/ml/model-lifecycle.md, training-data deletion point 2)."""
    students = {r["public_id"]: r["student"] for r in requests}
    result = {}
    for name, block in working.items():
        per_course: dict[tuple, dict] = {}
        for example in block["all"]:
            for side in ("too_high", "too_low"):
                entry = per_course.setdefault((example[side]["course_code"], side), {"requests": 0, "students": set()})
                entry["requests"] += 1
                entry["students"].add(students[example["request"]])
        listed = [{"course_code": code, "ranked": side.replace("_", " "), "requests": v["requests"],
                   "students": len(v["students"])}
                  for (code, side), v in per_course.items() if len(v["students"]) >= min_students]
        listed.sort(key=lambda item: (-item["students"], -item["requests"], item["course_code"], item["ranked"]))
        result[name] = {"requests_with_misordering": block["requests_with_misordering"],
                        "min_students_per_course": min_students, "courses": listed}
    return result


def failure_examples(requests: list[dict], orders: dict, details: dict, limit: int) -> dict:
    """A disliked course ranked above a liked one, with each ranker's inputs.

    Per-request: for the working report only, which is deleted with the export.
    """
    result = {}
    for name in RANKERS:
        found = []
        for index, request in enumerate(requests):
            order = orders[name][index]
            labeled = [code for code in order if code in request["labels"]]
            liked = [code for code in labeled if request["labels"][code]]
            disliked = [code for code in labeled if not request["labels"][code]]
            if not liked or not disliked or order.index(disliked[0]) > order.index(liked[-1]):
                continue
            high, low = disliked[0], liked[-1]
            found.append({
                "gap": order.index(low) - order.index(high), "request": request["public_id"],
                "cold_start": {"no_survey": request["no_survey"], "no_history": request["no_history"]},
                "too_high": {"course_code": high, "rank": order.index(high) + 1, "label": 0,
                             "why": details[name][index][high]},
                "too_low": {"course_code": low, "rank": order.index(low) + 1, "label": 1,
                            "why": details[name][index][low]},
            })
        found.sort(key=lambda item: (-item["gap"], item["request"]))
        result[name] = {"requests_with_misordering": len(found), "examples": found[:limit], "all": found}
    return result


def primary_metric(requests: list[dict], orders: dict, settings: dict, seed: int) -> dict:
    """The one go/no-go ranking number: NDCG@k on requests with both a positive and a
    negative label (no other request can tell two orders apart), averaged per student
    and then over students, with a bootstrap interval that resamples students.
    """
    k = settings["k"]
    per_user: dict[str, list[dict]] = {}
    for index, request in enumerate(requests):
        if set(request["labels"].values()) != {0, 1}:
            continue
        values = {}
        for name in RANKERS:
            rows = [{"course_id": code, "label": request["labels"][code], "score": -position}
                    for position, code in enumerate(orders[name][index]) if code in request["labels"]]
            values[name] = ranking_metrics(rows, k)["ndcg"]
        per_user.setdefault(request["student"], []).append(values)
    users = {name: [mean([v[name] for v in per_user[u]]) for u in sorted(per_user)] for name in RANKERS}
    lifts = [c - b for b, c in zip(users["baseline"], users["candidate"])]
    interval = None
    if lifts:
        rng, samples = random.Random(seed), settings["bootstrap_samples"]
        means = sorted(mean(rng.choices(lifts, k=len(lifts))) for _ in range(samples))
        tail = (1 - settings["confidence"]) / 2
        interval = [means[math.floor(tail * samples)], means[math.ceil((1 - tail) * samples) - 1]]
    return {"metric": f"mean per-student NDCG@{k} on requests with both labels",
            "requests": sum(len(v) for v in per_user.values()), "users": len(per_user),
            "baseline": mean(users["baseline"]), "candidate": mean(users["candidate"]),
            "lift": mean(lifts), "confidence": settings["confidence"], "interval": interval}


def promotion_check(primary: dict, violations: int, metrics: dict, cold: dict, settings: dict,
                    reasons_ok: bool) -> dict:
    """Which promotion criteria hold. It never decides deployment; a person does."""
    def not_lower(pairs: list[tuple]) -> bool:
        return all(base is not None and new is not None and new >= base for base, new in pairs)

    lists = [block["lists"] for block in metrics.values()]
    surfaced = [block["requirement_course_in_top_k"] for block in cold["no_survey_and_no_history"]["metrics"].values()]
    criteria = {
        "enough_held_out_users": primary["users"] >= settings["min_held_out_users"],
        "enough_requests": primary["requests"] >= settings["min_requests"],
        "lift_at_least_minimum": primary["lift"] is not None and primary["lift"] >= settings["min_lift"],
        "interval_above_zero": primary["interval"] is not None and primary["interval"][0] > 0,
        "no_hard_constraint_violations": violations == 0,
        "eligibility_precision_not_lower": not_lower(
            [(b["baseline"]["eligibility_precision"], b["candidate"]["eligibility_precision"]) for b in lists]),
        "cold_start_not_worse": not_lower([(s["baseline"], s["candidate"]) for s in surfaced]),
        # Lists in the model's order show only reasons with a true fact and a large enough
        # contribution; the others are served (and scored) in the baseline's order.
        "candidate_reasons_match_inputs": reasons_ok,
    }
    return {"applies": True, "criteria": criteria, "all_met": all(criteria.values())}


def evaluate(data: dict, config: dict) -> dict:
    requests, train = data["test_requests"], data["train_rows"]
    # One model can't learn a column that means two different things.
    if len(data.get("interest_feature_versions", [])) > 1:
        mixed = " and ".join(data["interest_feature_versions"])
        return {"not_evaluable": f"requests mix {mixed}: evaluate each feature version separately"}
    if {row["label"] for row in train} != {0, 1}:
        return {"not_evaluable": "the training partition lacks both labels"}
    if not any(1 in r["labels"].values() for r in requests):
        return {"not_evaluable": "no held-out request after the cutoff has a positive label"}
    names = list(FEATURES)
    model = build_model(config["seed"])
    model.fit([[row[n] for n in names] for row in train], [row["label"] for row in train])
    scaler, estimator = model.named_steps["standardscaler"], model.named_steps["logisticregression"]
    # Full precision: the artifact must score exactly what was evaluated.
    parameters = {"mean": [float(v) for v in scaler.mean_], "std": [float(v) for v in scaler.scale_],
                  "coefficients": [float(v) for v in estimator.coef_[0]], "intercept": float(estimator.intercept_[0])}
    mode = config["reasons"]["fallback"]
    if mode not in ("per_course", "whole_list"):
        raise ValueError("unsupported reason fallback mode")
    minimum, per_course = config["reasons"]["min_contribution"], mode == "per_course"
    reason_lists = reason_courses = courses_without = 0
    # "candidate" is what a student would actually see: the model's order, or the
    # baseline's when serving falls back. The model's own order is kept apart.
    model_orders = []

    scoring_version, rankings = baseline_rankings(requests)
    orders = {name: [] for name in RANKERS}
    details = {name: [] for name in RANKERS}
    reasons_total = unaligned = 0
    for request, ranked in zip(requests, rankings):
        by_code = {c["course_code"]: c for c in request["candidates"]}
        orders["baseline"].append([row["code"] for row in ranked])
        details["baseline"].append({row["code"]: row["reasons"] or [NO_REASONS] for row in ranked})
        for row in ranked:
            for reason in row["reasons"]:
                reasons_total += 1
                unaligned += not reason_is_aligned(reason, request["survey"], by_code[row["code"]], row)
        scores = model.predict_proba([[c["features"][n] for n in names] for c in request["candidates"]])[:, 1]
        scored = sorted(zip(request["candidates"], scores), key=lambda item: (-item[1], item[0]["course_code"]))
        model_order = arranged_last([c["course_code"] for c, _ in scored])
        why, missing = {}, False
        for c, s in scored:
            contributions = {n: parameters["coefficients"][i] * (c["features"][n] - parameters["mean"][i])
                             / parameters["std"][i] for i, n in enumerate(names)}
            ids = candidate_reasons(c, request["survey"], contributions, minimum)
            reason_courses += 1
            courses_without += not ids
            missing |= not ids
            explanation = (f"model reasons {','.join(ids)}" if ids else
                           "course facts (do not explain the model rank): " + "; ".join(course_facts(c)))
            why[c["course_code"]] = [f"score {s:.3f}", explanation] + \
                [f"{n}={c['features'][n]:.3g}" for n in names]
        reason_lists += missing
        model_orders.append(model_order)
        # per_course matches serving; whole_list is retained for historical comparisons.
        if missing and not per_course:
            orders["candidate"].append(orders["baseline"][-1])
            details["candidate"].append({code: ["served baseline order: the model fell back (a course had no "
                                                "supported reason)", *reasons]
                                         for code, reasons in details["baseline"][-1].items()})
        else:
            orders["candidate"].append(model_order)
            details["candidate"].append(why)

    served = [item for r in requests for item in r["served"]]
    served_precision = {}
    for k in config["k"]:
        top = [item for item in served if item["position"] is not None and item["position"] <= k]
        served_precision[f"@{k}"] = mean([item["eligibility"] == "eligible" for item in top])
    by_position: dict[int, list[int]] = {}
    for request in requests:
        for item in request["served"]:
            if item["position"] is not None and item["course_code"] in request["labels"]:
                by_position.setdefault(item["position"], []).append(request["labels"][item["course_code"]])

    by_event: dict[str, int] = {}
    for request in requests:
        for name in request["label_events"].values():
            by_event[name] = by_event.get(name, 0) + 1
    violations = {name: sum(len(set(order) - {c["course_code"] for c in r["candidates"]})
                            for r, order in zip(requests, orders[name])) for name in RANKERS}
    metrics = {f"@{k}": {"ranking": ranking_block(requests, orders, k),
                         "lists": list_metrics(requests, orders, k)} for k in config["k"]}
    cold = cold_start(requests, orders, config["k"])
    primary = primary_metric(requests, orders, config["promotion"], config["seed"])
    without_reasons = reason_lists / len(requests) if requests else None
    # Model reasons require both checks; course facts never claim to explain rank.
    model_only_orders = {"baseline": orders["baseline"], "candidate": model_orders}
    model_only = {
        "note": "The model's own order on every list, as if it never fell back. Not used for promotion.",
        "primary": primary_metric(requests, model_only_orders, config["promotion"], config["seed"]),
        "ranking": {f"@{k}": ranking_block(requests, model_only_orders, k) for k in config["k"]},
    }
    working = failure_examples(requests, orders, details, config["failure_examples_per_ranker"])

    return {
        "replayed_scoring_version": scoring_version,
        "candidate": {"model_version": CANDIDATE_VERSION, "features": names, "training_rows": len(train),
                      "coefficients_standardized": {n: round(float(v), 6) for n, v in zip(names, estimator.coef_[0])},
                      "intercept": round(float(estimator.intercept_[0]), 6), "parameters": parameters},
        "held_out": {"requests": len(requests), "users": len({r["student"] for r in requests}),
                     "labeled_requests": sum(bool(r["labels"]) for r in requests),
                     "labeled_rows": sum(len(r["labels"]) for r in requests)},
        "candidate_as_served": {
            "reason_fallback": config["reasons"]["fallback"],
            "lists": len(requests),
            "lists_served_in_model_order": len(requests) - (0 if per_course else reason_lists),
            "lists_served_in_baseline_order_after_fallback": 0 if per_course else reason_lists,
            "courses_shown_with_course_facts": courses_without if per_course else 0,
        },
        "primary": primary,
        "model_only": model_only,
        "promotion_check": promotion_check(primary, violations["candidate"], metrics, cold, config["promotion"],
                                           True),
        "safety": {
            "served_eligibility_precision": served_precision,
            "served_dismissed_course_impressions": sum(item["dismissed"] for item in served),
            "served_ineligible_or_unknown_impressions": sum(
                item["eligibility"] not in eval_data.CANDIDATE_ELIGIBILITY for item in served),
            "ranker_hard_constraint_violations": violations,
            "q2_mode": "penalty_only",
            "explanation_alignment": {"baseline": {"reasons": reasons_total, "unaligned": unaligned},
                                      "candidate": {
                                          "rule": "a reason needs a true server fact and a contribution of at "
                                                  "least min_contribution (aligned by construction)",
                                          "courses": reason_courses, "courses_without_reason": courses_without,
                                          "lists_without_model_reasons": reason_lists,
                                          "share_of_lists_without_model_reasons": without_reasons,
                                          "lists_that_would_fall_back": 0 if per_course else reason_lists,
                                          "share_of_lists_that_would_fall_back": 0.0 if per_course else without_reasons}},
        },
        "metrics": metrics,
        "cold_start": cold,
        "failure_examples": kept_failure_examples(working, requests, config["kept_failure_examples_min_students"]),
        "_working_failure_examples": {name: {k: v for k, v in block.items() if k != "all"}
                                      for name, block in working.items()},
        "appendix": {"positive_rate_by_served_position": {
            str(p): {"rate": mean(v), "labels": len(v)} for p, v in sorted(by_position.items())},
            "held_out_labels_by_final_event": dict(sorted(by_event.items()))},
    }


def run(*, config: dict, events_text: str | None, inputs_text: str | None, decision_text: str | None,
        dataset_version: str | None, cutoff: str | None) -> dict:
    fields = eval_data.export_fields()
    events = eval_data.read_events(events_text, fields) if events_text is not None else None
    if inputs_text is not None:
        inputs, source = eval_data.read_inputs(inputs_text), "inputs_file"
    else:
        inputs = eval_data.inputs_from_events(events) if events is not None else None
        source = None if inputs is None else "captured_impressions"
    synthetic, any_synthetic = eval_data.synthetic_status(events or [], inputs)
    measured = eval_data.measure(events, config) if events is not None else None
    decision = eval_data.parse_gate_decision(decision_text) if decision_text is not None else None
    gate = eval_data.evaluate_gate(
        measured, inputs, decision, dataset_version, config, any_synthetic, cutoff=cutoff,
        events_sha256=None if events_text is None else sha256(events_text),
        inputs_file_sha256=None if inputs_text is None else sha256(inputs_text))
    scorer = (eval_data.ROOT / "lib/engines/recommendations/scoring.ts").read_text(encoding="utf-8")
    report = {
        "runner_version": RUNNER_VERSION,
        "data": "synthetic" if synthetic else "real",
        "real_data_evaluation": "BLOCKED",
        "gate": gate,
        "configuration": {**config, "cutoff": cutoff, "candidate_model_version": CANDIDATE_VERSION},
        "versions": {"dataset_version": dataset_version, "export_schema_version": eval_data.EXPORT_SCHEMA_VERSION,
                     "export_fields": fields, "scorer_inputs_source": source,
                     "scikit_learn": sklearn.__version__, "scorer_sha256": sha256(scorer)},
        "inputs_sha256": {name: None if text is None else sha256(text) for name, text in
                          (("events", events_text), ("scorer_inputs", inputs_text), ("gate_decision", decision_text))},
    }

    def blocked(reason: str) -> dict:
        report["claim"] = f"Real-data evaluation is BLOCKED: {reason}. No quality claim is made about either ranker."
        return report

    # Below the gate, real data produces no model, ranking metric or comparison.
    if not synthetic and gate["status"] != "PASS":
        return blocked(f"data-sufficiency gate is {gate['status']}")
    if events is None or inputs is None:
        raise ValueError("events and scorer inputs are both required")
    if not cutoff:
        return blocked("no time cutoff T was given")

    data = eval_data.build_dataset(events, inputs, config, eval_data.parse_time(cutoff))
    report["versions"]["tag_version"] = inputs["tag_version"]
    for name in ("scoring_version", "survey_version", "interest_list_version"):
        report["versions"][f"served_{name}s"] = sorted({str(r[name]) for r in data["test_requests"]})
    report["versions"]["interest_feature_versions"] = data["interest_feature_versions"]
    report["versions"]["served_vector_versions"] = data["vector_versions"]
    report["split"] = {
        "definition": "user holdout (sha256(student pseudonym) mod 5 == 0 is test) and time cutoff T: "
                      "train users with feedback before T; held-out users with impressions at or after T",
        "cutoff": cutoff,
    }
    report["excluded"] = data["excluded"]
    report["evaluation"] = evaluate(data, config)
    report["limitations"] = [
        "No exposure-bias correction (no IPS); only shown courses can have labels.",
        "NDCG, hit rate and MRR use labeled items only; unlabeled impressions are not negatives.",
        "The candidate sees three features and ignores Q2, Q3, Q5 and Q6. In features_v3, interest_overlap blends "
        "subject tags with an unreviewed model similarity (in features_v2 it was that similarity alone).",
        "Q2 never filters, so it is tracked and never counted as a hard violation.",
        "Eligibility comes from the supplied inputs; the runner does not call the academic engine.",
        "Explanation alignment is an automated string check, not a human review.",
    ]
    if source == "captured_impressions":
        report["limitations"].append(
            "The candidate pool is only the courses shown, not everything that was ranked: coverage, entropy, "
            "eligibility precision and cold-start lists describe re-orderings of shown courses.")
    if len(data["vector_versions"]) > 1:
        report["limitations"].append(
            "Model-matched rows come from more than one vector artifact, so interest_overlap is not calibrated "
            "the same way in all of them.")
    problem = report["evaluation"].get("not_evaluable")
    if not problem:
        replayed = report["evaluation"]["replayed_scoring_version"]
        if set(report["versions"]["served_scoring_versions"]) - set(replayed.split(",")):
            report["limitations"].append(
                f"Some lists were served by another scorer than the replayed {replayed}: their positions and "
                "labels were produced under that order.")
    if synthetic:
        if not problem:
            report["evaluation"]["promotion_check"] = {"applies": False, "reason": "synthetic data"}
        report["claim"] = ("SYNTHETIC mechanics check only. These numbers are not evidence of recommendation quality. "
                           "Real-data evaluation is BLOCKED.")
        return report
    if problem:
        return blocked(problem)
    report["real_data_evaluation"] = "COMPARED"
    report["claim"] = ("Real-data comparison for the model review. No deploy decision is made here: the "
                       "promotion check lists which criteria hold, and a person decides.")
    return report


def show(value) -> str:
    return "n/a" if value is None else f"{value:.4f}" if isinstance(value, float) else str(value)


def block_of(value) -> list[str]:
    return ["```json", json.dumps(value, indent=2, sort_keys=True), "```"]


def render(report: dict) -> str:
    gate = report["gate"]
    lines = ["# Recommendation evaluation report", "", f"**{report['claim']}**", "",
             f"- Data: {report['data']}", f"- Real-data evaluation: {report['real_data_evaluation']}",
             f"- Data-sufficiency gate: {gate['status']}"]
    lines += [f"  - {reason}" for reason in gate["reasons"]]
    lines += ["", "## Configuration and versions", ""]
    lines += block_of({name: report[name] for name in
                       ("runner_version", "configuration", "versions", "inputs_sha256", "split") if name in report})
    if gate["measured"]:
        lines += ["", "## Gate measurements (data volume, not quality)", ""] + block_of(gate["measured"])
    if "excluded" in report:
        lines += ["", "## Excluded records", ""] + [f"- {k}: {v}" for k, v in report["excluded"].items()]
    result = report.get("evaluation")
    if result and "not_evaluable" in result:
        lines += ["", f"Not evaluable: {result['not_evaluable']}"]
    elif result:
        lines += ["", "## Held-out set and candidate", ""]
        lines += block_of({name: result[name] for name in ("replayed_scoring_version", "held_out", "candidate")})
        lines += ["", "## Safety (read before ranking metrics)", ""] + block_of(result["safety"])
        lines += ["", "## Primary metric and promotion check (candidate as served, fallbacks included)", ""]
        lines += block_of({name: result[name] for name in ("candidate_as_served", "primary", "promotion_check")})
        lines += ["", "## Model only (never falling back; not used for promotion)", ""] + block_of(result["model_only"])
        lines += ["", "## Metrics (same held-out requests)", "", "| Metric | Baseline | Candidate |", "|---|---|---|"]
        for k, block in result["metrics"].items():
            ranking, lists = block["ranking"], block["lists"]
            for label, key in (("NDCG", "mean_ndcg"), ("Hit rate", "mean_hit_rate"), ("MRR", "mean_reciprocal_rank")):
                lines.append(f"| {label}{k} | {show(ranking['baseline'][key])} | {show(ranking['candidate'][key])} |")
            for key in ("eligibility_precision", "coverage_of_candidate_pool", "q2_reviewed_lower_interest_share"):
                lines.append(f"| {key}{k} | {show(lists['baseline'][key])} | {show(lists['candidate'][key])} |")
            for mode in lists["baseline"]["interest_entropy_bits"]:
                values = [show(lists[n]["interest_entropy_bits"].get(mode, {}).get("mean")) for n in RANKERS]
                lines.append(f"| interest entropy, {mode}{k} | {values[0]} | {values[1]} |")
            counts = (f"{ranking['baseline']['evaluated_count']} / {ranking['baseline']['no_positive_count']} / "
                      f"{ranking['all_positive_requests']}")
            lines.append(f"| evaluated / no-positive / all-positive requests{k} | {counts} | {counts} |")
        lines += ["", "## Cold-start slices", "",
                  "| Slice | Requests | k | NDCG base / cand | Requirement course in top k base / cand "
                  "| Full lists base / cand |", "|---|---|---|---|---|---|"]
        for name, entry in result["cold_start"].items():
            for k, block in entry["metrics"].items():
                ranking = block["ranking"]
                ndcg = " / ".join(show(ranking[n]["mean_ndcg"] if ranking[n] else None) for n in RANKERS)
                required = " / ".join(show(block["requirement_course_in_top_k"][n]) for n in RANKERS)
                full = " / ".join(show(block["full_length_lists"][n]) for n in RANKERS)
                lines.append(f"| {name} | {entry['requests']} | {k} | {ndcg} | {required} | {full} |")
        lines += ["", "## Failure examples", "",
                  "Per course, listed only when at least the minimum number of students are involved. "
                  "Per-request examples are in working-examples.json, which is deleted with the export.", ""]
        for name, block in result["failure_examples"].items():
            lines += [f"### {name}: {block['requests_with_misordering']} requests with a disliked course "
                      "above a liked one", ""]
            for item in block["courses"]:
                lines.append(f"- {item['course_code']} ranked {item['ranked']} in {item['requests']} requests "
                             f"from {item['students']} students")
            if not block["courses"]:
                lines.append(f"- No course reaches {block['min_students_per_course']} students.")
            lines.append("")
        lines += ["## Appendix (exploratory, not go/no-go)", ""] + block_of(result["appendix"])
    if "limitations" in report:
        lines += ["", "## Limitations", ""] + [f"- {item}" for item in report["limitations"]]
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--synthetic", action="store_true", help="generate synthetic inputs (mechanics only)")
    parser.add_argument("--events", type=Path, help="JSONL from scripts/export-events.mjs")
    parser.add_argument("--inputs", type=Path,
                        help="per-request scorer inputs; default: the snapshots in the export")
    parser.add_argument("--gate-decision", type=Path, help="the gate decision block (data-sufficiency.md)")
    parser.add_argument("--dataset-version")
    parser.add_argument("--cutoff", help="time cutoff T, ISO 8601 with offset")
    parser.add_argument("--config", type=Path, default=eval_data.ML / "eval_config.json")
    parser.add_argument("--exposures", choices=sorted(eval_data.EXPOSURE_POLICIES),
                        help="which served lists to use (default from the config: verified_baseline)")
    parser.add_argument("--out", type=Path, required=True, help="directory for report.json and report.md")
    args = parser.parse_args(argv)
    if args.synthetic and (args.events or args.inputs or args.gate_decision or args.dataset_version):
        parser.error("--synthetic generates its own inputs and dataset version")
    for path in (args.events, args.inputs, args.gate_decision):
        if path and not path.is_file():
            parser.error(f"file not found: {path}")
    config = json.loads(args.config.read_text(encoding="utf-8"))
    if args.exposures:
        config["exposures"] = args.exposures

    def read(path: Path | None) -> str | None:
        return path.read_text(encoding="utf-8-sig") if path else None

    if args.synthetic:
        events_text, inputs_text = generate(config["seed"])
        decision_text, dataset_version = None, SYNTHETIC_DATASET_VERSION
        cutoff = args.cutoff or SYNTHETIC_CUTOFF
    else:
        events_text, inputs_text, decision_text = read(args.events), read(args.inputs), read(args.gate_decision)
        dataset_version, cutoff = args.dataset_version, args.cutoff
    report = run(config=config, events_text=events_text, inputs_text=inputs_text, decision_text=decision_text,
                 dataset_version=dataset_version, cutoff=cutoff)
    args.out.mkdir(parents=True, exist_ok=True)
    # Per-request examples never enter the kept report or its hash.
    working = report.get("evaluation", {}).pop("_working_failure_examples", None)
    if working is not None:
        (args.out / "working-examples.json").write_text(json.dumps(working, indent=2, sort_keys=True) + "\n",
                                                        encoding="utf-8", newline="\n")
    (args.out / "report.json").write_text(json.dumps(report, indent=2, sort_keys=True) + "\n",
                                          encoding="utf-8", newline="\n")
    (args.out / "report.md").write_text(render(report), encoding="utf-8", newline="\n")
    print(json.dumps({"data": report["data"], "gate": report["gate"]["status"],
                      "real_data_evaluation": report["real_data_evaluation"], "out": str(args.out)}))
    return 0 if args.synthetic or report["real_data_evaluation"] == "COMPARED" else 2


if __name__ == "__main__":
    sys.exit(main())
