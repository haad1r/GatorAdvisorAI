# Gen Ed International and the Writing Requirement (#8)

Not built, on purpose. The repo does not contain enough to build either check
without guessing, so the audit still says "not checked"
(`lib/engines/audit/index.ts`, caveat `rule_not_modeled`).

## What the repo has

- 174 courses tagged `international` and 279 with `writing_words` (2,000, 4,000
  or 6,000) in `data/catalog/courses.csv`; exam awards carry `gen_ed` and
  `writing_words` too.
- Model plans in the program data print "Gen Ed International" as a 3 credit
  placeholder (for example `ugagl-ans_bs01`).

## What is missing

1. **The International rule itself.** How many credits (the model plans suggest
   3, but they are one program's schedule, not UF's rule), and whether the
   course may also count toward Humanities, Social or another area. The data
   suggests it overlaps (a course has both `humanities` and `international`),
   but the policy that says so is not in the repo.
2. **The Writing Requirement rule.** The total number of words, the minimum
   grade each writing course needs, whether only passing grades count toward
   the total, and how exam credit words count
   (`ap-english-language-and-composition-3-3` carries 6,000). None of this is in
   `data/policies/passages.csv` (7 pages, none on Gen Ed); "Writing requirement"
   appears only as a line in the AA degree list.
3. **UF's General Education policy page.** It was unreachable on 2026-11-09,
   11-20, 11-30 and again 2026-12-02. Once it is read, copy the exact wording
   into `data/policies/` so the amounts have a source.
4. **A design decision for the audit.** The audit counts a course toward one
   gen ed row. International needs an overlay requirement (a second row that a
   course can fill while also filling its main area), and Writing needs a
   word-count rule type. Both are new rule types in the requirement schema,
   which is the engine owner's area.
5. **Diversity (D)** has no tag in the data at all.

## What the audit screen can already do

`lib/server/audit-view.ts` totals writing words from the student's courses and
shows them. That is a count, not a verdict, and it is labelled that way.
