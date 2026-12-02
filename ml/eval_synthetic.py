"""Generated fixtures for runner mechanics. Never evidence of recommendation quality."""
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from eval_data import INPUTS_SCHEMA, run_node

SYNTHETIC_DATASET_VERSION = "eval_synthetic_v1"
SYNTHETIC_CUTOFF = "2026-01-15T00:00:00Z"
INTERESTS = ("ai_data", "life_sciences", "politics_law", "performing_arts_music", "finance_accounting",
             "psychology_behavior")


def generate(seed: int, students: int = 200) -> tuple[str, str]:
    """Return (events JSONL in the real export format, scorer inputs JSON)."""
    rng = random.Random(seed)
    catalog = []
    for index in range(24):
        level = rng.choice(("intro", "advanced"))
        tags = [{"interest": interest, "source": rng.choice(("subject_default", "description_reviewed"))}
                for interest in rng.sample(INTERESTS, rng.choice((0, 1, 1, 2)))]
        catalog.append({"course_code": f"SYN{(1000 if level == 'intro' else 3000) + index}", "level": level,
                        "tags": tags})
    rows, requests = [], []
    for student in range(students):
        user_id = f"synthetic-student-{student}"
        survey = {}
        if student % 5:  # every fifth student skips the whole survey
            picked = rng.sample(INTERESTS, 3)
            survey = {"interests": picked[:2], "lower_interest_topics": picked[2:],
                      "course_level": rng.choice(("intro", "advanced", "no_preference")),
                      "exploration_mode": rng.choice(("exploring", "settled"))}
        # Some students only appear after the cutoff, so full cold start exists.
        days = (20, 27) if student % 4 == 0 else (2, 20)
        dismissed = None
        for number, day in enumerate(days):
            request_id = f"{student:08d}-0000-4000-8000-{number:012d}"
            at = f"2026-01-{day:02d}T12:00:00+00:00"
            courses = []
            for course in rng.sample(catalog, 14):
                tags = course["tags"]
                requirement = rng.choice((True, False, False))
                hits = [t for t in tags if t["interest"] in survey.get("interests", [])]
                courses.append({
                    **course, "fills_requirement": requirement, "fills_major_slot": rng.choice((True, False, None)),
                    "eligibility": rng.choices(("eligible", "eligible_pending", "ineligible", "unknown"),
                                               (80, 10, 5, 5))[0],
                    "features": {"interest_overlap": len(hits) / len(tags) if tags else 0,
                                 "fills_requirement": int(requirement),
                                 "level_match": int(survey.get("course_level") == course["level"])}})
            if dismissed and not any(c["course_code"] == dismissed["course_code"] for c in courses):
                courses[0] = {**dismissed, "eligibility": "eligible"}
            visible = [c for c in courses if c["eligibility"].startswith("eligible")
                       and (not dismissed or c["course_code"] != dismissed["course_code"])]
            rng.shuffle(visible)
            flag = {True: "yes", False: "no", None: "unknown"}

            def row(course, event, position, clock=at):
                # As in the app: feedback gets its own request_id and names the list.
                sent = request_id if event == "shown" else f"{student:08d}-0000-4000-9000-{number * 100 + position:012d}"
                context = {"listId": request_id}
                if event == "shown":
                    context |= {"tagVersion": "tags_v0",
                                "eligibility": "eligible" if course["eligibility"] == "eligible" else "conditional",
                                "snapshot": {
                                    "v": "snapshot_v1", "survey": survey, "candidates": len(visible),
                                    "featureVersion": "features_v1", "level": course["level"],
                                    "tags": [[t["interest"], t["source"]] for t in course["tags"]],
                                    "fillsRequirement": flag[course["fills_requirement"]],
                                    "fillsMajorSlot": flag[course["fills_major_slot"]],
                                    "features": course["features"]}}
                return {"context": context, "user_id": user_id, "course_code": course["course_code"], "event": event,
                        "scoring_version": "scoring_v11", "survey_version": "survey_v1" if survey else None,
                        "interest_list_version": "interests_v1" if survey else None, "record_version": 1,
                        "request_id": sent, "position": position, "created_at": clock,
                        # Baseline-served and verified, as lists are once provenance signing is on.
                        "list_id": request_id, "provenance_verified": True, "model_version": None,
                        "model_fallback": None, "experiment_id": None, "cohort": None}

            for position, course in enumerate(visible[:12], 1):
                rows.append(row(course, "shown", position))
                if rng.random() < 0.55:
                    features = course["features"]
                    liked = (features["interest_overlap"] + 0.5 * features["fills_requirement"]
                             + 0.3 * features["level_match"] + rng.uniform(-0.5, 0.5)) > 0.7
                    event = "liked" if liked else rng.choice(("disliked", "disliked", "not_interested"))
                    rows.append(row(course, event, position, at.replace("12:00", "12:05")))
                    if event == "not_interested":
                        dismissed = course
            requests.append({"user_id": user_id, "request_id": request_id, "survey": survey, "courses": courses})

    exported = run_node("export_rows.mjs", rows)
    pseudonyms = {row["user_id"]: out["student"] for row, out in zip(rows, exported, strict=True)}
    snapshots = [{"student": pseudonyms[request.pop("user_id")], **request} for request in requests]
    inputs = {"schema": INPUTS_SCHEMA, "data": "synthetic", "tag_version": "tags_v0", "requests": snapshots}
    return "".join(json.dumps(row, sort_keys=True) + "\n" for row in exported), json.dumps(inputs, sort_keys=True)
