"""The plan decides the current term from these dates, so they must come through exactly."""

from pathlib import Path

import pytest

from scraper import calendar

FIXTURE = (Path(__file__).parent / "fixtures" / "calendar" / "dates.js.txt").read_text(encoding="utf-8")


def rows(year, **match):
    return [r for r in year.rows if all(getattr(r, k) == v for k, v in match.items())]


def test_reads_the_year_and_every_session():
    year = calendar.parse_dates_js(FIXTURE)
    assert year.year == 2026
    assert year.sources[0] == "https://catalog.ufl.edu/UGRD/dates-deadlines/2026-2027/"
    classes = {(r.term, r.session): (r.starts, r.ends) for r in rows(year, kind="classes")}
    assert classes == {
        ("Fall 2026", ""): ("2026-08-20", "2026-12-02"),
        ("Spring 2027", ""): ("2027-01-11", "2027-04-21"),
        ("Summer 2027", "A"): ("2027-05-10", "2027-06-17"),
        ("Summer 2027", "B"): ("2027-06-28", "2027-08-06"),
        ("Summer 2027", "C"): ("2027-05-10", "2027-08-06"),
    }


def test_term_codes_match_the_schedule_of_courses():
    year = calendar.parse_dates_js(FIXTURE)
    assert {(r.term, r.term_code) for r in rows(year, kind="classes")} == {("Fall 2026", "2268"), ("Spring 2027", "2271"), ("Summer 2027", "2275")}


def test_events_get_their_term_session_and_kind():
    year = calendar.parse_dates_js(FIXTURE)
    (drop_add,) = rows(year, term="Spring 2027", kind="drop_add")
    assert (drop_add.starts, drop_add.ends) == ("2027-01-11", "2027-01-15")
    (withdraw,) = rows(year, term="Spring 2027", kind="withdraw_deadline")
    assert withdraw.starts == "2027-04-09" and withdraw.ends == ""
    summer = rows(year, term="Summer 2027", kind="drop_add")
    assert [(r.session, r.starts) for r in summer] == [("A/C", "2027-05-10"), ("B", "2027-06-28")]
    assert rows(year, term="Spring 2027", kind="commencement")[0].starts == "2027-04-30"
    assert rows(year, term="Fall 2026", kind="grades_posted")[0].starts == "2026-12-16"


def test_unlabelled_holidays_go_to_the_term_they_fall_in():
    year = calendar.parse_dates_js(FIXTURE)
    by_label = {r.label: r.term for r in rows(year, kind="holiday")}
    assert by_label["Labor Day"] == "Fall 2026"
    assert by_label["Winter closure — university closed"] == "Fall 2026"
    assert by_label["Martin Luther King, Jr. Day"] == "Spring 2027"
    assert by_label["Memorial Day"] == "Summer 2027"


def test_rows_are_in_date_order():
    year = calendar.parse_dates_js(FIXTURE)
    assert [r.starts for r in year.rows] == sorted(r.starts for r in year.rows)


def test_js_literals_become_data():
    text = "{ a: 'it\\'s', /* note */ b: [1, null, \"x\",], // end\n }"
    assert calendar.js_literal_to_json(text) == {"a": "it's", "b": [1, None, "x"]}


@pytest.mark.parametrize(
    "source",
    [
        "const other = {};",
        "const academicYear = { year: 2026, sessions: [] };",
        "const academicYear = { year: 2026, sessions: [{ name: 'Fall', start: '2026-13-01', end: '2026-12-02' }] };",
        "const academicYear = { year: 2026, sessions: [{ name: 'Fall', start: '2026-08-20', end: '2026-12-02' }] };",
        "const academicYear = { year: 2026, sessions: [{ name: 'Winter', start: '2026-08-20', end: '2026-12-02' }] };",
        "const academicYear = { year: 2026, sessions: run() };",
    ],
)
def test_refuses_anything_unexpected(source):
    with pytest.raises(calendar.CalendarParseError):
        calendar.parse_dates_js(source)
