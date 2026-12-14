"""One academic year of UF dates -> dated rows the app and the advisor read.

The source is dates.js from Vince Vatter's UF calendar page, a copy of the
official catalog dates-and-deadlines pages, which it cites in `sources`. It is
a JavaScript object literal, so it is turned into JSON token by token rather
than run. Anything not shaped as expected stops the run.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from datetime import date

KINDS = ("classes", "exams", "reading", "holiday", "drop_add", "withdraw_deadline", "registration", "commencement", "grades_posted", "other")
SEASON_MONTH = {"Spring": 1, "Summer": 5, "Fall": 8}


@dataclass(frozen=True)
class DateRow:
    term_code: str
    term: str
    session: str  # "" for fall and spring; "A", "B", "C" or "A/C" for summer
    kind: str
    label: str
    starts: str
    ends: str  # "" for a single day


@dataclass(frozen=True)
class AcademicYear:
    year: int  # the fall it starts with
    checked: str
    sources: list[str]
    rows: list[DateRow]


class CalendarParseError(ValueError):
    """The file doesn't look the way this parser expects."""


_TOKEN = re.compile(
    r"""(?P<space>\s+|//[^\n]*|/\*.*?\*/)
      |(?P<string>'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*")
      |(?P<name>[A-Za-z_$][\w$]*)
      |(?P<number>-?\d+(?:\.\d+)?)
      |(?P<punct>[{}\[\]:,])""",
    re.S | re.X,
)


def _unquote(literal: str) -> str:
    inner = literal[1:-1]
    if re.search(r"\\(?![\\'\"])", inner):
        raise CalendarParseError(f"unsupported escape in {literal}")
    return re.sub(r"\\(.)", r"\1", inner)


def js_literal_to_json(text: str) -> object:
    """A JS object literal (comments, bare keys, single quotes, trailing commas) as Python data."""
    out: list[str] = []
    pos = 0
    while pos < len(text):
        m = _TOKEN.match(text, pos)
        if not m:
            raise CalendarParseError(f"unexpected text at {pos}: {text[pos:pos + 30]!r}")
        pos = m.end()
        kind = m.lastgroup
        token = m.group()
        if kind == "space":
            continue
        if kind == "string":
            out.append(json.dumps(_unquote(token)))
        elif kind == "name":
            out.append(token if token in ("null", "true", "false") else json.dumps(token))
        elif kind == "punct" and token in "}]" and out and out[-1] == ",":
            out[-1] = token
        else:
            out.append(token)
    try:
        return json.loads("".join(out))
    except json.JSONDecodeError as exc:
        raise CalendarParseError(f"not a plain data literal: {exc}") from exc


def _object_literal(source: str) -> str:
    m = re.search(r"\bacademicYear\s*=\s*", source)
    if not m:
        raise CalendarParseError("no `academicYear = {...}` in the file")
    start = m.end()
    if source[start:start + 1] != "{":
        raise CalendarParseError("academicYear isn't an object literal")
    depth = 0
    pos = start
    while pos < len(source):
        tok = _TOKEN.match(source, pos)
        if not tok:
            raise CalendarParseError(f"unexpected text at {pos}")
        if tok.group() == "{":
            depth += 1
        elif tok.group() == "}":
            depth -= 1
            if depth == 0:
                return source[start:tok.end()]
        pos = tok.end()
    raise CalendarParseError("academicYear never closes")


def term_code(term: str) -> str:
    season, year = term.split()
    return f"2{year[2:]}{SEASON_MONTH[season]}"


def _iso(value: object, what: str) -> str:
    if not isinstance(value, str):
        raise CalendarParseError(f"{what}: expected a date, got {value!r}")
    try:
        return date.fromisoformat(value).isoformat()
    except ValueError as exc:
        raise CalendarParseError(f"{what}: {value!r} isn't an ISO date") from exc


def _kind(label: str) -> str:
    text = label.lower()
    if "drop/add" in text:
        return "drop_add"
    if "withdrawal deadline" in text:
        return "withdraw_deadline"
    if "commencement" in text:
        return "commencement"
    if "final grades" in text:
        return "grades_posted"
    if "regular registration" in text:
        return "registration"
    return "other"


def parse_dates_js(source: str) -> AcademicYear:
    data = js_literal_to_json(_object_literal(source))
    if not isinstance(data, dict) or not isinstance(data.get("year"), int):
        raise CalendarParseError("academicYear has no numeric `year`")
    year = data["year"]
    terms = {"Fall": f"Fall {year}", "Spring": f"Spring {year + 1}", "Summer": f"Summer {year + 1}"}
    rows: list[DateRow] = []

    def add(term: str, session: str, kind: str, label: str, starts: object, ends: object) -> None:
        first = _iso(starts, label)
        last = _iso(ends, label) if ends is not None else ""
        if last and last < first:
            raise CalendarParseError(f"{label}: ends before it starts")
        rows.append(DateRow(term_code(term), term, session, kind, label, first, last if last != first else ""))

    sessions = data.get("sessions")
    if not isinstance(sessions, list) or not sessions:
        raise CalendarParseError("academicYear has no sessions")
    starts: dict[str, str] = {}
    for s in sessions:
        name = s.get("name", "") if isinstance(s, dict) else ""
        m = re.fullmatch(r"(Fall|Spring|Summer)(?: ([ABC]))?", name)
        if not m:
            raise CalendarParseError(f"unknown session {name!r}")
        term = terms[m.group(1)]
        add(term, m.group(2) or "", "classes", f"{name} classes", s.get("start"), s.get("end"))
        starts[term] = min(starts.get(term, rows[-1].starts), rows[-1].starts)
    missing = [t for t in terms.values() if t not in starts]
    if missing:
        raise CalendarParseError(f"no classes for {', '.join(missing)}")

    ordered = sorted(starts.items(), key=lambda kv: kv[1])

    def by_label(label: str) -> tuple[str, str] | None:
        m = re.match(r"(Fall|Spring|Summer)(?: ([ABC](?:/[ABC])*))?\b", label)
        return (terms[m.group(1)], m.group(2) or "") if m else None

    def by_date(day: str) -> str:
        held = [t for t, first in ordered if first <= day]
        return held[-1] if held else ordered[0][0]

    for key, kind in (("holidays", "holiday"), ("reading", "reading"), ("exams", "exams"), ("events", None)):
        entries = data.get(key, [])
        if not isinstance(entries, list):
            raise CalendarParseError(f"`{key}` isn't a list")
        for entry in entries:
            if not isinstance(entry, list) or len(entry) < 3 or not isinstance(entry[2], str):
                raise CalendarParseError(f"`{key}` entry {entry!r} isn't [start, end, label]")
            label = entry[2]
            term, session = by_label(label) or (by_date(_iso(entry[0], label)), "")
            add(term, session, kind or _kind(label), label, entry[0], entry[1])

    rows.sort(key=lambda r: (r.starts, KINDS.index(r.kind), r.label))
    sources = [u for u in data.get("sources", []) if isinstance(u, str)]
    return AcademicYear(year, str(data.get("checked", "")), sources, rows)
