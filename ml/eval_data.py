"""Inputs for the experiment runner: export rows, scorer inputs and the data gate.

Reads local files only. See docs/ml/experiment-runner.md for the provisional
choices made here and the questions still open for the ML lead.
"""
import hashlib
import json
import shutil
import subprocess
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from synthetic_dataset import prepare, split_user, validate_features

ML = Path(__file__).resolve().parent
ROOT = ML.parent
INPUTS_SCHEMA = "eval_inputs_provisional_v0"
EXPORT_SCHEMA_VERSION = "events_export_v2"
SURVEY_VERSION = "survey_v1"
INTEREST_LIST_VERSION = "interests_v1"
EVENTS = ("shown", "liked", "disliked", "not_interested", "added_to_plan")
ELIGIBILITY = ("eligible", "eligible_pending", "ineligible", "unknown")
CANDIDATE_ELIGIBILITY = ("eligible", "eligible_pending")
# Which served lists may train or be replayed (docs/ml/model-serving.md). By default only
# lists the server verified as served by the baseline; learned-model lists never.
EXPOSURE_POLICIES = {"verified_baseline": {"verified_baseline"},
                     "baseline_including_unverified": {"verified_baseline", "unverified"}}
COHORTS = (None, "model", "holdback", "unrecognized")
SURVEY_KEYS = {"interests", "lower_interest_topics", "major_scope", "course_level",
               "requirement_progress", "exploration_mode"}


def run_node(script: str, payload):
    node = shutil.which("node")
    if not node:
        raise RuntimeError("Node.js 22.18 or newer is required")
    process = subprocess.run([node, str(ML / script)], input=json.dumps(payload), capture_output=True,
                             text=True, encoding="utf-8", timeout=300, cwd=ROOT)
    if process.returncode:
        raise RuntimeError(f"{script} failed: {process.stderr.strip()[-2000:]}")
    return json.loads(process.stdout)


def export_fields() -> list[str]:
    """Field names produced by the real export script, asked of the script itself."""
    return list(run_node("export_rows.mjs", [{
        "user_id": "synthetic", "course_code": "SYN1000", "event": "shown", "scoring_version": "scoring_v11",
        "survey_version": None, "interest_list_version": None, "record_version": 0, "request_id": None,
        "position": None, "created_at": "2026-01-01T00:00:00Z"}])[0])


def parse_time(value: str) -> datetime:
    timestamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if timestamp.tzinfo is None or timestamp.utcoffset() is None:
        raise ValueError("timestamps must be timezone-aware")
    return timestamp


def read_events(text: str, fields: list[str]) -> list[dict]:
    """Parse the JSONL export strictly: a changed format must stop the run."""
    rows = []
    for number, line in enumerate(text.splitlines(), 1):
        if not line.strip():
            continue
        row = json.loads(line)
        if not isinstance(row, dict) or set(row) != set(fields):
            raise ValueError(f"export line {number} does not match the export script's fields")
        if row["export_schema_version"] != EXPORT_SCHEMA_VERSION:
            raise ValueError(f"export line {number}: the export schema is not {EXPORT_SCHEMA_VERSION}")
        for name in ("student", "course_code", "event", "scoring_version", "created_at"):
            if not isinstance(row[name], str) or not row[name]:
                raise ValueError(f"export line {number}: {name} must be a nonempty string")
        if row["list_id"] is not None and not isinstance(row["list_id"], str):
            raise ValueError(f"export line {number}: list_id must be a string or null")
        if row["snapshot"] is not None and not isinstance(row["snapshot"], dict):
            raise ValueError(f"export line {number}: snapshot must be an object or null")
        if row["event"] not in EVENTS:
            raise ValueError(f"export line {number}: unknown event")
        for name in ("model_version", "model_fallback", "experiment_id"):
            if row[name] is not None and not isinstance(row[name], str):
                raise ValueError(f"export line {number}: {name} must be a string or null")
        if row["cohort"] not in COHORTS or (row["cohort"] is None) != (row["experiment_id"] is None):
            raise ValueError(f"export line {number}: cohort must pair with experiment_id")
        if not isinstance(row["provenance_verified"], bool):
            raise ValueError(f"export line {number}: provenance_verified must be true or false")
        parse_time(row["created_at"])
        rows.append(row)
    return rows


def exposure(row: dict) -> str:
    """What served a row's list, as far as the server could prove it.

    A null model on an unverified row is NOT evidence of the baseline: legacy rows
    were written before provenance existed.
    """
    if "unrecognized" in (row["model_version"], row["model_fallback"], row["experiment_id"], row["cohort"]):
        return "unrecognized"
    if row["model_version"] is not None:
        return "learned_model"
    return "verified_baseline" if row["provenance_verified"] else "unverified"


PROVENANCE = ("model_version", "model_fallback", "experiment_id", "cohort", "provenance_verified")


def list_exposures(events: list[dict]) -> dict[tuple, str]:
    """(student, list id) -> exposure of its impressions, "mixed" when they disagree."""
    seen: dict[tuple, set] = {}
    for row in events:
        if row["event"] == "shown" and row["request_id"] is not None:
            seen.setdefault((row["student"], row["request_id"]), set()).add(exposure(row))
    return {key: next(iter(values)) if len(values) == 1 else "mixed" for key, values in seen.items()}


def provenance_summary(events: list[dict], lists: dict[tuple, str]) -> dict:
    """Counts by serving status and by assigned cohort, for every report."""
    by_status: dict[str, dict] = {}
    cohorts: dict[str, dict] = {}
    fallbacks: dict[str, int] = {}
    counted = set()
    for row in events:
        if row["event"] != "shown" or row["request_id"] is None:
            continue
        key = (row["student"], row["request_id"])
        status = by_status.setdefault(lists[key], {"impressions": 0, "lists": set()})
        status["impressions"] += 1
        status["lists"].add(key)
        if row["experiment_id"] is not None and row["provenance_verified"]:
            cohort = cohorts.setdefault(f"{row['experiment_id']}/{row['cohort']}",
                                        {"impressions": 0, "lists": set(), "students": set()})
            cohort["impressions"] += 1
            cohort["lists"].add(key)
            cohort["students"].add(row["student"])
        if row["model_fallback"] is not None and key not in counted:
            counted.add(key)
            fallbacks[row["model_fallback"]] = fallbacks.get(row["model_fallback"], 0) + 1
    return {
        "impressions_by_exposure": {k: {"impressions": v["impressions"], "lists": len(v["lists"])}
                                    for k, v in sorted(by_status.items())},
        "verified_cohorts": {k: {"impressions": v["impressions"], "lists": len(v["lists"]),
                                 "students": len(v["students"])} for k, v in sorted(cohorts.items())},
        "lists_by_fallback_reason": dict(sorted(fallbacks.items())),
    }


def usable_events(events: list[dict], config: dict) -> list[dict]:
    """Rows of lists the exposure policy allows: their impressions and the feedback on them."""
    allowed = EXPOSURE_POLICIES[config["exposures"]]
    lists = list_exposures(events)
    keep = []
    for row in events:
        key = (row["student"], row["request_id"] if row["event"] == "shown" else row["list_id"] or row["request_id"])
        if lists.get(key) in allowed:
            keep.append(row)
    return keep


def inputs_from_events(events: list[dict]) -> dict | None:
    """Scorer inputs from the snapshots captured with each impression.

    The candidate pool is then only the courses the student was shown. A request
    whose rows disagree about the survey or versions gets no inputs, so it is
    counted as excluded. None when the export holds no snapshot at all.
    """
    grouped: dict[tuple, dict] = {}
    for row in events:
        if row["event"] == "shown" and row["request_id"] is not None and row["snapshot"] is not None:
            grouped.setdefault((row["student"], row["request_id"]), {}).setdefault(row["course_code"], row["snapshot"])
    flags = {"yes": True, "no": False, "unknown": None}
    requests, tag_versions = [], set()
    for (student, request_id), courses in sorted(grouped.items()):
        names = ("version", "feature_version", "tag_version", "vector_version", "survey")
        shared = {json.dumps([s.get(n) for n in names], sort_keys=True) for s in courses.values()}
        if len(shared) != 1:
            continue
        first = next(iter(courses.values()))
        tag_versions.add(first["tag_version"])
        requests.append({"student": student, "request_id": request_id, "survey": first["survey"],
                         "feature_version": first["feature_version"], "vector_version": first.get("vector_version"),
                         "courses": [
            {"course_code": code, "level": s["level"], "tags": s["tags"],
             "fills_requirement": flags[s["fills_requirement"]], "fills_major_slot": flags[s["fills_major_slot"]],
             "eligibility": s["eligibility"], "features": s["features"],
             **({"similarity": s["similarity"]} if s.get("similarity") else {})}
            for code, s in sorted(courses.items())]})
    if not requests:
        return None
    synthetic = all(row["course_code"].startswith("SYN") for row in events)
    return {"schema": INPUTS_SCHEMA, "data": "synthetic" if synthetic else "real",
            "tag_version": ",".join(sorted(tag_versions)), "requests": requests}


def read_inputs(text: str) -> dict:
    """Parse the provisional per-request scorer inputs the export does not carry."""
    value = json.loads(text)
    if value.get("schema") != INPUTS_SCHEMA or value.get("data") not in ("real", "synthetic"):
        raise ValueError(f"inputs need schema {INPUTS_SCHEMA} and data real or synthetic")
    if not isinstance(value.get("tag_version"), str) or not isinstance(value.get("requests"), list):
        raise ValueError("inputs need tag_version and a requests array")
    return value


def valid_snapshot(request: dict) -> bool:
    try:
        survey, courses = request["survey"], request["courses"]
        if not isinstance(survey, dict) or set(survey) - SURVEY_KEYS:
            return False
        if set(survey.get("interests", [])) & set(survey.get("lower_interest_topics", [])):
            return False
        codes = [course["course_code"] for course in courses]
        if not codes or len(codes) != len(set(codes)):
            return False
        for course in courses:
            if course["level"] not in ("intro", "advanced") or course["eligibility"] not in ELIGIBILITY:
                return False
            if any(course[name] not in (True, False, None) for name in ("fills_major_slot", "fills_requirement")):
                return False
            similarity = course.get("similarity")
            if similarity is not None and not (
                    set(similarity) == {"interest", "value"} and isinstance(similarity["interest"], str)
                    and type(similarity["value"]) in (int, float) and 0 <= similarity["value"] <= 1):
                return False
            interests = [tag["interest"] for tag in course["tags"]]
            if len(interests) != len(set(interests)):
                return False
            if any(tag["source"] not in ("subject_default", "description_reviewed") for tag in course["tags"]):
                return False
            validate_features(course["features"])
    except (KeyError, TypeError, ValueError):
        return False
    return True


def synthetic_status(events: list[dict], inputs: dict | None) -> tuple[bool, bool]:
    """(wholly synthetic, any synthetic marker).

    Only wholly synthetic data may be scored as a mechanics check. A mix, or a
    "synthetic" label on real course codes, is treated as real data that fails
    the gate, so relabeling an input cannot unlock real-data metrics.
    """
    declared = bool(inputs and inputs["data"] == "synthetic")
    marked = [row["course_code"].startswith("SYN") for row in events]
    return declared and bool(marked) and all(marked), declared or any(marked)


def parse_gate_decision(text: str) -> dict:
    """The decision block from docs/ml/data-sufficiency.md."""
    names = {"gate decision": "decision", "date": "date", "export schema version": "export_schema_version",
             "dataset version": "dataset_version", "cutoff": "cutoff", "events sha-256": "events_sha256",
             "inputs sha-256": "inputs_sha256", "ryan": "ryan", "notes": "notes"}
    result = {}
    for line in text.splitlines():
        key, separator, value = line.partition(":")
        name = names.get(key.strip().lower())
        if separator and name:
            if name in result:
                raise ValueError("gate decision file must hold exactly one decision")
            result[name] = value.strip()
    return result


def measure(events: list[dict], config: dict) -> dict:
    """Gate volumes count only lists the exposure policy allows; all lists are summarized."""
    summary = provenance_summary(events, list_exposures(events))
    events = usable_events(events, config)
    labeled = set(config["labels"]["positive"]) | set(config["labels"]["negative"])
    shown = [row for row in events if row["event"] == "shown"]
    times = [parse_time(row["created_at"]) for row in shown]
    keys = [(row["student"], row["request_id"], row["course_code"], row["event"])
            for row in events if row["request_id"] is not None]
    versions: dict[str, int] = {}
    for row in shown:
        versions[row["scoring_version"]] = versions.get(row["scoring_version"], 0) + 1
    return {
        "exposure_policy": config["exposures"],
        "provenance": summary,
        "event_rows": len(events),
        "span_days": (max(times) - min(times)).total_seconds() / 86400 if times else 0.0,
        "users_with_impression": len({row["student"] for row in shown}),
        "users_with_feedback": len({row["student"] for row in events if row["event"] in labeled}),
        "impressions_per_scoring_version": dict(sorted(versions.items())),
        "duplicate_event_rows": len(keys) - len(set(keys)),
        "impressions_without_position": sum(row["position"] is None for row in shown),
        "impressions_without_snapshot": sum(row["snapshot"] is None for row in shown),
        "impressions_without_survey_version": sum(row["survey_version"] is None for row in shown),
        "impressions_without_interest_list_version": sum(row["interest_list_version"] is None for row in shown),
    }


def evaluate_gate(measured: dict | None, inputs: dict | None, decision: dict | None,
                  dataset_version: str | None, config: dict, any_synthetic: bool, *, cutoff: str | None,
                  events_sha256: str | None, inputs_file_sha256: str | None) -> dict:
    """PASS needs a recorded gate decision AND the measurable criteria.

    Meeting the numbers never passes the gate by itself, and a recorded PASS
    does not override numbers that are visibly short.
    """
    access, shortfalls = [], []
    if any_synthetic:
        shortfalls.append("data is synthetic or contains synthetic markers; it does not satisfy the gate")
    if measured is None:
        access.append("no event export supplied")
    if inputs is None:
        access.append("no scorer inputs: the export holds no captured snapshots and no inputs file was supplied")
    if not dataset_version:
        access.append("no pinned dataset version")
    if decision is None:
        access.append("no gate decision supplied")
    else:
        status = decision.get("decision", "")
        if status != "PASS":
            (access if status.startswith("BLOCKED") else shortfalls).append(
                f"recorded gate decision is {status or 'missing'}")
        required = ["date", "export_schema_version", "dataset_version", "cutoff", "events_sha256", "ryan"]
        if inputs_file_sha256:
            required.append("inputs_sha256")
        for name in required:
            if not decision.get(name):
                access.append(f"gate decision is missing {name}")
        # The decision is for these exact files and this cutoff, so none can be swapped afterwards.
        for name, actual, what in (("export_schema_version", EXPORT_SCHEMA_VERSION, "export schema version"),
                                   ("dataset_version", dataset_version, "dataset version"),
                                   ("events_sha256", events_sha256, "events file"),
                                   ("inputs_sha256", inputs_file_sha256, "inputs file")):
            if decision.get(name) and decision[name] != actual:
                access.append(f"gate decision is for a different {what}")
        if decision.get("cutoff") and (not cutoff or parse_time(decision["cutoff"]) != parse_time(cutoff)):
            access.append("gate decision is for a different cutoff")
    if measured is not None:
        thresholds = config["gate_thresholds"]
        for measured_name, threshold_name in (("span_days", "min_span_days"),
                                              ("users_with_impression", "min_users_with_impression"),
                                              ("users_with_feedback", "min_users_with_feedback")):
            if measured[measured_name] < thresholds[threshold_name]:
                shortfalls.append(f"{measured_name} {measured[measured_name]:.4g} is below {thresholds[threshold_name]}")
        if measured["duplicate_event_rows"]:
            shortfalls.append("export contains duplicate event rows (idempotency check)")
    status = "BLOCKED (access)" if access else "FAIL" if shortfalls else "PASS"
    return {"status": status, "reasons": access + shortfalls, "measured": measured, "decision": decision,
            "thresholds": config["gate_thresholds"]}


def build_dataset(events: list[dict], inputs: dict, config: dict, cutoff: datetime) -> dict:
    """Join the export to its scorer inputs, label, filter and split.

    Everything dropped is counted in `excluded`.
    """
    excluded: dict[str, int] = {}

    def drop(reason: str, count: int = 1):
        excluded[reason] = excluded.get(reason, 0) + count

    positive, negative = set(config["labels"]["positive"]), set(config["labels"]["negative"])
    unique: dict[tuple, dict] = {}
    for row in events:
        if row["request_id"] is None:
            drop("event_without_request_id")
            continue
        key = (row["student"], row["request_id"], row["course_code"], row["event"])
        if key in unique:
            drop("duplicate_event_row")
            continue
        unique[key] = row

    shown: dict[tuple, dict] = {}
    for (student, request_id, course, event), row in unique.items():
        if event == "shown":
            shown.setdefault((student, request_id), {})[course] = row
    # Only lists the exposure policy allows; learned-model lists are never used.
    allowed, lists = EXPOSURE_POLICIES[config["exposures"]], list_exposures(events)
    excluded_lists = set()
    for key in list(shown):
        if lists[key] not in allowed:
            drop(f"list_{lists[key]}")
            excluded_lists.add(key)
            del shown[key]

    labels: dict[tuple, list[dict]] = {}
    for (student, request_id, course, event), row in unique.items():
        if event not in positive | negative:
            continue
        # The app sends feedback under a new request_id and names the list it was about.
        listed = row["list_id"] or request_id
        impression = shown.get((student, listed), {}).get(course)
        if (student, listed) in excluded_lists:
            drop("feedback_on_excluded_list")
        elif impression is None:
            drop("feedback_without_matching_impression")
        elif any(row[name] != impression[name] for name in PROVENANCE):
            # Feedback carries its list's original versions and cohort (the signed receipt).
            drop("feedback_provenance_differs_from_its_list")
        elif parse_time(row["created_at"]) < parse_time(impression["created_at"]):
            drop("feedback_predates_impression")
        else:
            labels.setdefault((student, listed, course), []).append(row)

    snapshots = {}
    for request in inputs["requests"]:
        key = (request.get("student"), request.get("request_id"))
        if key in snapshots:
            raise ValueError("inputs repeat a request")
        snapshots[key] = request

    history: dict[str, list[tuple]] = {}
    for row in events:
        history.setdefault(row["student"], []).append(
            (parse_time(row["created_at"]), row["request_id"], row["course_code"], row["event"]))
    for entries in history.values():
        entries.sort(key=lambda entry: (entry[0], entry[1] or "", entry[2], entry[3]))

    requests, prepared = [], []
    for (student, request_id), impressions in sorted(shown.items()):
        snapshot = snapshots.get((student, request_id))
        if snapshot is None:
            drop("request_without_scorer_inputs")
            continue
        if not valid_snapshot(snapshot):
            drop("request_with_invalid_scorer_inputs")
            continue
        pool = {course["course_code"]: course for course in snapshot["courses"]}
        if set(impressions) - set(pool):
            drop("request_with_shown_course_missing_from_inputs")
            continue
        first = next(iter(impressions.values()))
        names = ("scoring_version", "survey_version", "interest_list_version")
        if any(len({row[name] for row in impressions.values()}) != 1 for name in names):
            drop("request_with_mixed_versions")
            continue
        if first["survey_version"] not in (None, SURVEY_VERSION) or \
                first["interest_list_version"] not in (None, INTEREST_LIST_VERSION) or \
                (snapshot["survey"] and first["survey_version"] is None):
            drop("request_with_unsupported_or_missing_versions")
            continue
        at = min(parse_time(row["created_at"]) for row in impressions.values())

        # Mirrors dismissedCourses(): only "not interested" suppresses (a dislike does not),
        # and the latest word before this request wins.
        latest, has_history = {}, False
        for when, other_request, course, event in history[student]:
            if when < at and other_request != request_id:
                has_history = True
                if event in ("not_interested", "liked", "added_to_plan"):
                    latest[course] = event
        dismissed = {course for course, event in latest.items() if event == "not_interested"}

        candidates = [course for code, course in sorted(pool.items())
                      if course["eligibility"] in CANDIDATE_ELIGIBILITY and code not in dismissed]
        drop("pool_course_not_eligible", sum(c["eligibility"] not in CANDIDATE_ELIGIBILITY for c in pool.values()))
        drop("pool_course_dismissed", len(dismissed & set(pool)))
        if not candidates:
            drop("request_with_no_candidates")
            continue
        kept = {course["course_code"] for course in candidates}

        item_labels, label_events = {}, {}
        for course in sorted(impressions):
            feedback = sorted(labels.get((student, request_id, course), []),
                              key=lambda row: (parse_time(row["created_at"]), row["event"]))
            # The student's latest word is the label; opposite words at one instant have none.
            latest_values = {int(row["event"] in positive) for row in feedback
                             if parse_time(row["created_at"]) == parse_time(feedback[-1]["created_at"])}
            if len(latest_values) > 1:
                drop("conflicting_labels")
            elif latest_values and course not in kept:
                drop("label_on_filtered_course")
            elif latest_values:
                value = latest_values.pop()
                item_labels[course] = value
                # Dated from when the final answer was first given, so a later change of
                # mind can't reach back across the cutoff.
                start = len(feedback)
                while start and int(feedback[start - 1]["event"] in positive) == value:
                    start -= 1
                chosen = feedback[start]
                drop("label_superseded_by_later_feedback", start)
                label_events[course] = feedback[-1]["event"]
                impression_id = json.dumps([student, request_id, course])
                prepared.append({"event_id": impression_id, "kind": "impression", "user_id": student,
                                 "course_id": course, "request_id": json.dumps([student, request_id]),
                                 "at": impressions[course]["created_at"],
                                 "position": impressions[course]["position"],
                                 "scoring_version": impressions[course]["scoring_version"],
                                 "features": pool[course]["features"]})
                prepared.append({"event_id": impression_id + "#label", "impression_id": impression_id,
                                 "kind": "like" if value else "dislike", "user_id": student,
                                 "course_id": course, "at": chosen["created_at"]})

        survey = snapshot["survey"]
        requests.append({
            "request_key": json.dumps([student, request_id]),
            "public_id": hashlib.sha256(json.dumps([student, request_id]).encode()).hexdigest()[:12],
            "student": student, "at": at, "partition": split_user(student), "survey": survey,
            "candidates": candidates, "labels": item_labels, "label_events": label_events,
            # The feature versions differ only in what interest_overlap means, so only picks
            # matter. Captured inputs name the version; others are read from the similarity.
            "interest_feature_version": None if not survey.get("interests") else
                snapshot.get("feature_version")
                or ("features_v3" if any(c.get("similarity") for c in pool.values()) else "features_v1"),
            "vector_version": snapshot.get("vector_version"),
            "served": [{"course_code": code, "position": row["position"],
                        "eligibility": pool[code]["eligibility"], "dismissed": code in dismissed}
                       for code, row in sorted(impressions.items())],
            "no_survey": not survey, "no_history": not has_history,
            "scoring_version": first["scoring_version"], "survey_version": first["survey_version"],
            "interest_list_version": first["interest_list_version"],
        })

    # prepare() owns the leakage rules: train users before T, held-out users after T.
    rows = prepare(prepared, cutoff)
    return {
        "train_rows": [row for row in rows if row["partition"] == "train"],
        "test_rows": [row for row in rows if row["partition"] == "test"],
        "test_requests": [r for r in requests if r["partition"] == "test" and r["at"] >= cutoff],
        "interest_feature_versions": sorted({r["interest_feature_version"] for r in requests} - {None}),
        "vector_versions": sorted({r["vector_version"] for r in requests} - {None}),
        "excluded": dict(sorted((key, value) for key, value in excluded.items() if value)),
    }
