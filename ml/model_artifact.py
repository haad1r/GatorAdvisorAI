"""Writes `model_artifact_v1` files (docs/ml/model-artifact.md) from a comparison report.

Standard library only, so the web test suite can run it too. The identity digest
uses RFC 8785 (JSON Canonicalization Scheme), not `json.dumps`: Python's ordinary
JSON output writes some numbers differently (1e-07, 1.0, -0.0) and sorts keys by
code point instead of UTF-16 code unit. The TypeScript validator
(lib/ai/recommendations/model-artifact.ts) and this writer are checked against the
same cases in ml/fixtures/canonical-json-cases.json, from both languages.

  python -B ml/model_artifact.py --report <out>/report.json --compatible-inputs inputs.json
      --snapshot-at 2027-03-01T12:00:00Z --out artifact.json

Writing a file here never promotes a model. Promotion is a separate PR that copies
an approved artifact into data/recommendations/models/ and pins it in the
registry (docs/ml/model-serving.md); this script refuses to write there.
"""
import argparse
import hashlib
import json
import math
import sys
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

FORMAT = "model_artifact_v1"
EXPORT_SCHEMA_VERSION = "events_export_v2"
FEATURES = ("interest_overlap", "fills_requirement", "level_match")
# Each reason id can only be supported by its own feature (docs/ml/model-artifact.md#reasons).
REASON_FOR_FEATURE = {"interest_overlap": "matches_interest", "fills_requirement": "counts_toward_requirement",
                      "level_match": "matches_level"}
FEATURE_VERSIONS = ("features_v1", "features_v3")
EXPIRY = timedelta(days=30)
MAX_DEPTH = 30
MAX_SAFE_INTEGER = 2 ** 53 - 1
ROOT = Path(__file__).resolve().parent.parent
PROMOTED = ROOT / "data" / "recommendations" / "models"


# ---------------------------------------------------------------- RFC 8785

def _number(value) -> str:
    """ECMAScript Number::toString, which RFC 8785 section 3.2.2.3 requires."""
    if isinstance(value, int):
        if abs(value) > MAX_SAFE_INTEGER:
            raise ValueError("integer outside the I-JSON safe range")
        value = float(value)
    if not math.isfinite(value):
        raise ValueError("non-finite number")
    if value == 0:
        return "0"  # also -0
    # repr() is the shortest string that round-trips, as ECMAScript's digits are.
    sign, digits, exponent = Decimal(repr(value)).as_tuple()
    text = "".join(map(str, digits)).rstrip("0")
    exponent += len(digits) - len(text)
    k, n = len(text), len(text) + exponent  # value = 0.text × 10^n
    if k <= n <= 21:
        out = text + "0" * (n - k)
    elif 0 < n <= 21:
        out = f"{text[:n]}.{text[n:]}"
    elif -6 < n <= 0:
        out = f"0.{'0' * -n}{text}"
    else:
        e = n - 1
        out = f"{text[0]}{'.' + text[1:] if k > 1 else ''}e{'+' if e > 0 else '-'}{abs(e)}"
    return ("-" if sign else "") + out


def _string(value: str) -> str:
    if any(0xD800 <= ord(c) <= 0xDFFF for c in value):
        raise ValueError("lone surrogate: not valid Unicode")
    # With ensure_ascii off, json escapes exactly what ECMAScript JSON.stringify does
    # for valid Unicode: quote, backslash, \b \f \n \r \t, and other controls as \u00xx.
    return json.dumps(value, ensure_ascii=False)


def canonical_json(value, _depth: int = 0) -> str:
    """RFC 8785 text of a JSON value (dict, list, str, int, float, bool, None)."""
    if _depth > MAX_DEPTH:
        raise ValueError("JSON nesting limit")
    if value is None or isinstance(value, bool):
        return json.dumps(value)
    if isinstance(value, (int, float)):
        return _number(value)
    if isinstance(value, str):
        return _string(value)
    if isinstance(value, (list, tuple)):
        return "[" + ",".join(canonical_json(item, _depth + 1) for item in value) + "]"
    if isinstance(value, dict):
        if not all(isinstance(key, str) for key in value):
            raise ValueError("object keys must be strings")
        # UTF-16 code units: big-endian UTF-16 bytes compare in the same order.
        keys = sorted(value, key=lambda key: key.encode("utf-16-be", "surrogatepass"))
        return "{" + ",".join(f"{_string(key)}:{canonical_json(value[key], _depth + 1)}" for key in keys) + "}"
    raise ValueError(f"not a JSON value: {type(value).__name__}")


def artifact_digest(artifact: dict) -> str:
    payload = {key: value for key, value in artifact.items() if key not in ("model_version", "artifact_sha256")}
    return hashlib.sha256(canonical_json(payload).encode("utf-8")).hexdigest()


# ---------------------------------------------------------------- artifact

def _instant(value: str) -> datetime:
    parsed = datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    return parsed


def _format(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def build_artifact(*, created_at: str, snapshot_at: str, dataset: dict, compatible_inputs: dict,
                   preprocessing: list[dict], coefficients: list[float], intercept: float,
                   min_contribution: dict[str, float], evaluation: dict, approval_pr: int | None = None) -> dict:
    """A complete artifact with its derived `artifact_sha256` and `model_version`.

    Raises ValueError for anything the server's validator would reject, so a bad
    file is caught when it is written rather than when it is served.
    """
    created, snapshot = _instant(created_at), _instant(snapshot_at)
    if snapshot > created:
        raise ValueError("the training data snapshot is later than created_at")
    if dataset.get("export_schema_version") != EXPORT_SCHEMA_VERSION:
        raise ValueError(f"artifacts are trained on {EXPORT_SCHEMA_VERSION} exports only")
    if compatible_inputs.get("feature_version") not in FEATURE_VERSIONS:
        raise ValueError("unsupported feature_version")
    if len(preprocessing) != len(FEATURES) or len(coefficients) != len(FEATURES):
        raise ValueError("one preprocessing step and coefficient per feature")
    for step in preprocessing:
        if step.get("type") == "standardize" and not step["std"] > 0:
            raise ValueError("standardize needs std > 0")
    if not all(math.isfinite(v) for v in [*coefficients, intercept]):
        raise ValueError("coefficients and intercept must be finite")
    reasons = []
    for feature in FEATURES:
        if feature in min_contribution:
            if not min_contribution[feature] > 0:
                raise ValueError("min_contribution must be positive")
            reasons.append({"feature": feature, "reason_id": REASON_FOR_FEATURE[feature],
                            "min_contribution": min_contribution[feature]})
    artifact = {
        "format": FORMAT,
        "created_at": created_at,
        "training_data_snapshot_at": snapshot_at,
        "expires_at": _format(snapshot + EXPIRY),
        "dataset": dataset,
        "compatible_inputs": compatible_inputs,
        "model": {"family": "logistic_regression",
                  "features": [{"id": f, "preprocessing": p} for f, p in zip(FEATURES, preprocessing)],
                  "coefficients": list(coefficients), "intercept": intercept},
        "scoring": {"output": "probability", "range": [0, 1], "order": "score_desc_then_course_code"},
        "reasons": reasons,
        "evaluation": evaluation,
    }
    if approval_pr is not None:
        artifact["approval"] = {"pr": approval_pr}
    digest = artifact_digest(artifact)
    artifact["model_version"] = f"model_logistic_{created.strftime('%Y%m%d')}_{digest[:12]}"
    artifact["artifact_sha256"] = digest
    return artifact


def artifact_from_report(report: dict, report_sha256: str, compatible_inputs: dict, *, snapshot_at: str,
                         created_at: str, approval_pr: int | None = None) -> dict:
    """The artifact for the candidate a comparison report evaluated.

    The report must name the same input versions the artifact claims; a mismatch
    means the model would be served on inputs it was never evaluated on.
    """
    if report["configuration"]["reasons"]["fallback"] != "per_course":
        raise ValueError("report reason fallback must match the per-course server")
    if report["configuration"]["exposures"] != "verified_baseline":
        raise ValueError("promotion artifacts require verified-baseline-only training")
    versions, candidate = report["versions"], report["evaluation"]["candidate"]
    params = candidate["parameters"]
    checks = (("tag_version", [versions.get("tag_version")]),
              ("scoring_version", versions.get("served_scoring_versions", [])),
              ("feature_version", versions.get("interest_feature_versions", []) or ["features_v1"]),
              ("vector_version", versions.get("served_vector_versions", []) or [None]))
    for name, seen in checks:
        if len(seen) != 1 or compatible_inputs.get(name) != seen[0]:
            raise ValueError(f"compatible_inputs.{name} is not the one version the report evaluated ({seen})")
    if versions.get("export_schema_version") != EXPORT_SCHEMA_VERSION:
        raise ValueError(f"the report was not run on an {EXPORT_SCHEMA_VERSION} export")
    return build_artifact(
        created_at=created_at, snapshot_at=snapshot_at,
        dataset={"dataset_version": versions["dataset_version"], "export_schema_version": EXPORT_SCHEMA_VERSION,
                 "sha256": report["inputs_sha256"]["events"]},
        compatible_inputs=compatible_inputs,
        preprocessing=[{"type": "standardize", "mean": m, "std": s} for m, s in zip(params["mean"], params["std"])],
        coefficients=params["coefficients"], intercept=params["intercept"],
        min_contribution=report["configuration"]["reasons"]["min_contribution"],
        evaluation={"runner_version": report["runner_version"], "report_sha256": report_sha256},
        approval_pr=approval_pr)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--report", type=Path, required=True, help="report.json from ml/eval_runner.py")
    parser.add_argument("--compatible-inputs", type=Path, required=True,
                        help="JSON: the compatible_inputs block, copied from the served versions")
    parser.add_argument("--snapshot-at", required=True, help="when the export was taken, YYYY-MM-DDTHH:MM:SSZ")
    parser.add_argument("--created-at", help="default: now (UTC)")
    parser.add_argument("--approval-pr", type=int, help="only in the promotion PR")
    parser.add_argument("--allow-synthetic", action="store_true", help="write from a synthetic report (tests only)")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(argv)
    if PROMOTED in args.out.resolve().parents:
        parser.error("promotion copies an approved artifact into data/recommendations/models/; never write it here")
    raw = args.report.read_bytes()
    report = json.loads(raw)
    if report.get("data") == "synthetic":
        if not args.allow_synthetic:
            parser.error("this report is synthetic: pass --allow-synthetic to write a test artifact")
    elif report.get("real_data_evaluation") != "COMPARED" or not report["evaluation"]["promotion_check"]["all_met"]:
        parser.error("the report does not meet every promotion criterion; no artifact is written")
    artifact = artifact_from_report(
        report, hashlib.sha256(raw).hexdigest(), json.loads(args.compatible_inputs.read_text(encoding="utf-8")),
        snapshot_at=args.snapshot_at, created_at=args.created_at or _format(datetime.now(timezone.utc)),
        approval_pr=args.approval_pr)
    args.out.write_text(json.dumps(artifact, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps({"model_version": artifact["model_version"], "out": str(args.out)}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
