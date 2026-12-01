from scraper import catalog

# A trimmed copy of a real department page: one course block, same markup UF uses
# (including the non-breaking space between prefix and number).
PAGE = """
<html><body>
<div id="header">2026-2027 Catalog</div>
<div class="courseblock courseblocktoggle">
  <p class="courseblocktitle noindent"><strong>EVS&#160;1010 First Year Environmental Science
    <span class="credits">1-3 Credits</span></strong></p>
  <p class="courseblockextra noindent"><strong>Grading Scheme:</strong> S/U</p>
  <p class="courseblockdesc noindent">Onboarding course for first year students.</p>
  <p class="courseblockextra noindent"><strong>Prerequisite:</strong> EVS_BA or EVS_BS.</p>
  <p class="courseblockextra noindent"><strong>Attributes:</strong> General Education - Biological Science,
    Quest 1, Satisfies 2000 Words of Writing Requirement, Artificial Intelligence</p>
</div>
</body></html>
"""


def tree(text):
    return catalog.parse_requisite(text).tree


def course(cid, grade=None, or_s=False):
    leaf = {"type": "course", "course_id": cid}
    if grade:
        leaf["min_grade"] = grade
    if or_s:
        leaf["or_s"] = True
    return leaf


def test_department_page_fields():
    page = catalog.parse_department_page(PAGE, "environmental_science")
    assert page.catalog_year == "2026-2027"
    (c,) = page.courses
    assert (c.id, c.code, c.name) == ("evs1010", "EVS 1010", "First Year Environmental Science")
    assert (c.credits_min, c.credits_max) == (1.0, 3.0)
    assert c.grading == "su"
    assert c.gen_ed == ["biological"] and c.quest == ["quest1"]
    assert c.writing_words == 2000
    assert c.other_attributes == ["Artificial Intelligence"]
    assert c.prereq.tree == {"type": "or", "items": [{"type": "program", "code": "EVS_BA"},
                                                     {"type": "program", "code": "EVS_BS"}]}


def test_grade_covers_every_course_in_its_group():
    assert tree("( BSC 2005 or BSC 2010 with minimum grades of C-) and CHM 2045") == {
        "type": "and", "items": [
            {"type": "or", "items": [course("bsc2005", "C-"), course("bsc2010", "C-")]},
            course("chm2045"),
        ]}


def test_grade_applies_only_to_courses_before_it():
    assert tree("MAN 3025 with a minimum grade of C and MAR 3023") == {
        "type": "and", "items": [course("man3025", "C"), course("mar3023")]}


def test_or_s_is_part_of_the_grade_not_a_separate_condition():
    assert tree("ITA 1130 with minimum grade of C, or S, or the equivalent") == {
        "type": "or", "items": [course("ita1130", "C", or_s=True), {"type": "equivalent"}]}


def test_commas_take_the_operator_that_follows():
    assert tree("MAC 2311, MAC 2312, or MAC 2313")["type"] == "or"
    assert tree("MAC 2311, MAC 2312, and MAC 2313")["type"] == "and"


def test_non_course_conditions_become_typed_leaves():
    assert tree("junior standing, upper division GPA of 3.75 or higher") == {
        "type": "and", "items": [
            {"type": "standing", "level": "junior", "or_higher": False},
            {"type": "gpa", "min": 3.75, "scope": "upper division"},
        ]}


def test_unrecognized_text_is_kept_and_marked():
    r = catalog.parse_requisite("MCB 2000L ; concurrent registration in FOS 4222 .")
    assert r.status == "partial"
    assert r.mentions == ["mcb2000l", "fos4222"]  # still visible to the dependency graph


def test_credits_within_subjects_or_from_a_list_are_one_leaf():
    # ~200 prerequisites were unparsed: the "or"s and commas split them apart.
    assert tree("6 credits of ENC or CRW or AML or ENG or ENL.") == {
        "type": "credits", "min": 6, "prefixes": ["enc", "crw", "aml", "eng", "enl"]}
    assert tree("\u200b6 credits of an AFH, AMH, ASH, EUH, LAH, or WOH course.") == {
        "type": "credits", "min": 6, "prefixes": ["afh", "amh", "ash", "euh", "lah", "woh"]}
    assert tree("Six credits of GER credit at the 3000-level.") == {
        "type": "credits", "min": 6, "prefixes": ["ger"], "min_level": 3000}
    # a subject in words is kept as written, never mapped to prefixes
    assert tree("6 credits of history.") == {"type": "credits", "min": 6, "subject": "history"}
    r = catalog.parse_requisite("(6 credits from AFS 2002 or HUM 2420 or AFH 2000 ) or (junior standing).")
    assert r.status == "complete" and r.mentions == ["afs2002", "hum2420", "afh2000"]
    assert r.tree["items"][0] == {"type": "credits", "min": 6, "from": ["afs2002", "hum2420", "afh2000"]}


def test_lowercase_words_are_never_course_codes():
    r = catalog.parse_requisite("3 credits at the 3000 level or above")
    assert r.mentions == []
    assert r.status == "unparsed"


def _courses_in(raw):
    return [leaf["course_id"] for leaf in catalog.leaves(catalog.parse_requisite(raw).tree)
            if leaf["type"] == "course"]


def test_a_bare_number_takes_the_subject_before_it():
    req = catalog.parse_requisite("STA 4322 and STA 4210 and ( MAS 3114 or 4105 ).")
    assert req.status == "complete"
    assert req.tree["items"][2] == {"type": "or", "items": [
        {"type": "course", "course_id": "mas3114"}, {"type": "course", "course_id": "mas4105"}]}
    assert _courses_in("BSC 2011 and 2011L with minimum grades of C.") == ["bsc2011", "bsc2011l"]
    assert _courses_in("PET 2320C, 2350C, 3351C.") == ["pet2320c", "pet2350c", "pet3351c"]


def test_numbers_that_name_no_course_stay_as_words():
    assert _courses_in("MAC 2311 and 3000-level standing") == ["mac2311"]
    assert _courses_in("ENC 1101 and 2000 words of writing") == ["enc1101"]
    assert _courses_in("STA 3024 or 4000 or higher") == ["sta3024"]
    # left as written, so they stay "unknown" instead of reading wrong
    assert _courses_in("BCN 4612C/BCN 5618C, 4720 graduate standing") == ["bcn4612c", "bcn5618c"]
    assert "bot3303c" not in _courses_in("BOT 2011C or 3303C; or consent of instructor.")


def test_a_recommendation_clause_is_not_a_requirement():
    for raw in ("CDA 3101 and COP 3530 ; knowledge of C or C++ recommended.",
                "CDA 3101 and COP 3530. Recommended: PHY 2048."):
        req = catalog.parse_requisite(raw)
        assert req.status == "complete" and req.raw_text == raw
        assert req.mentions == ["cda3101", "cop3530"]
    assert _courses_in("FOS 4310L ; biochemistry recommended but not required.") == ["fos4310l"]


def test_advice_is_kept_when_dropping_it_could_lose_a_requirement():
    # nothing but advice: dropping it would read as "no prerequisite"
    assert catalog.parse_requisite("ARH 2051 recommended.").status != "complete"
    assert catalog.parse_requisite("FRE 3320 or LIN 2011 recommended.").status != "complete"
    # a clause that may also hold a requirement
    assert "eco7424" in catalog.parse_requisite("STA 2023; ECO 7424 required, ECO 7426 recommended").mentions
    assert "mac2311" in catalog.parse_requisite("STA 2023; MAC 2311, MAC 2312 recommended").mentions


def _exams(raw):
    return [(leaf["exam"], leaf["subject"], leaf["min_score"])
            for leaf in catalog.leaves(catalog.parse_requisite(raw).tree) if leaf["type"] == "exam"]


def test_a_named_exam_at_a_named_score_is_an_exam_leaf():
    # STA 3100: the "or 5" belongs to the score, not a new alternative
    req = catalog.parse_requisite("STA 2023 with a minimum grade of B or ( STA 3024 or STA 3032 with a minimum "
                                  "grade of B-) or (AP statistics score of 4 or 5).")
    assert req.status == "complete"
    assert _exams(req.raw_text) == [("AP", "statistics", 4)]
    assert _exams("CHM 2045 minimum grade of B+, or a score of 5 in AP Chem or 6 in IB Chem") == [
        ("AP", "chem", 5), ("IB", "chem", 6)]
    assert _exams("SPN1131 OR 3 or higher on AP Spanish OR 4 or higher on IB Spanish") == [
        ("AP", "spanish", 3), ("IB", "spanish", 4)]
    assert _exams("[AP Spanish 3+] or [IB Spanish 4+] or [SPN1121+]") == [("AP", "spanish", 3), ("IB", "spanish", 4)]


def test_an_exam_without_a_subject_or_score_stays_a_placement():
    for raw in ("FRE 2221 or AP score of 5", "MAC 2311 with minimum grade of C or appropriate AP/IB score",
                "BSC 2005 with a minimum grade of C or AP Biology"):
        assert _exams(raw) == []
        assert any(leaf["type"] == "placement" for leaf in catalog.leaves(catalog.parse_requisite(raw).tree))
