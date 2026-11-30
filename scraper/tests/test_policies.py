"""Policy passages are quoted to students, so the parser must not reword them."""

import pytest

from scraper import policies

PAGE = """
<h1 class="page-title">Grades and Grading Policies</h1>
<ul><li id="gradestexttab"><a href="#gradestext">Grades</a></li></ul>
<div class="page_content tab_content" id="textcontainer"> </div>
<div class="page_content tab_content" id="gradestextcontainer" aria-labelledby="gradestexttab">
  <a name="gradestext"></a>
  <div class="notinpdf onthispage"><ul><li>On This Page</li></ul></div>
  <h2>Passing Grades</h2>
  <h3>Effective 2009</h3>
  <p>A student must earn a grade of <em>C</em> or higher.​</p>
  <ul><li>Once.<ul><li>Unless approved.</li></ul></li><li>See <a href="/x">the rules</a>.</li></ul>
  <table><tr><th>Grade</th><th>Points</th></tr><tr><td>A</td><td>4.0</td></tr></table>
  <h2>Other</h2>
  <p>Loose &amp; plain.</p>
</div>
"""


def test_keeps_the_words_the_heading_path_and_the_tab():
    title, passages = policies.parse_policy_page(PAGE)
    assert title == "Grades and Grading Policies"
    first, second = passages
    assert (first.anchor, first.heading) == ("gradestext", "Grades > Passing Grades > Effective 2009")
    assert first.text == (
        "A student must earn a grade of C or higher.\n"
        "- Once.\n  - Unless approved.\n- See the rules.\n"
        "Grade | Points\nA | 4.0"
    )
    assert (second.heading, second.text, second.part, second.parts) == ("Grades > Other", "Loose & plain.", 1, 1)


def test_long_sections_split_between_blocks_and_keep_a_list_with_its_lead_in():
    long = "x" * (policies.MAX_PASSAGE_CHARS - 5)
    page = (f'<h1 class="page-title">T</h1><div class="page_content" id="textcontainer">'
            f"<h2>H</h2><p>{long}</p><p>You must:</p><ul><li>{long}</li></ul></div>")
    _, passages = policies.parse_policy_page(page)
    assert [(p.heading, p.part, p.parts, p.anchor) for p in passages] == [("H", 1, 2, ""), ("H", 2, 2, "")]
    assert passages[1].text.startswith("You must:\n- x")


@pytest.mark.parametrize("html", ["<p>moved</p>", '<h1 class="page-title">T</h1><div class="page_content" id="textcontainer"></div>'])
def test_a_changed_layout_stops_the_run(html):
    with pytest.raises(policies.PolicyParseError):
        policies.parse_policy_page(html)
