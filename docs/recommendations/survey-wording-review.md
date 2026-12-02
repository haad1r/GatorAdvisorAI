# Survey wording review (`survey_v1`)

Proposal for Alan (#11, survey wording) to accept or change. Reviewed 2026-12-02 against `docs/recommendations/survey.md`, `lib/survey.ts`, `components/onboarding/survey-form.tsx` and what the scorer does (`scoring-baseline.md`, `lib/server/recommendations.ts`). Nothing here is applied: these are display-text changes that don't touch question IDs, option values or stored answers, so they need no new survey version (see "Wording changes within survey_v1" in survey.md).

Reading level is Flesch-Kincaid grade, estimated by a syllable heuristic: every current string is grade 9 or below (most 2 to 6), so reading level is fine. The issues are what the text promises.

## What the scorer actually does with each answer

| Q | Effect | Wording must not imply |
| --- | --- | --- |
| Q1 | Adds the share of a course's tags that match. Skipped: the interest part is dropped, and the list is spread across topics. | That unpicked topics are excluded. |
| Q2 | Subtracts the share of a course's tags that match, counting only reviewed tags. It never raises a score. A course with only a subject-level tag is not touched, and if no course has a reviewed tag for the topic the app says so (`lowerInterestIgnored`). | That every course on the topic drops, or that it can help a course. |
| Q3 | `inside_major` favours courses that fill a major requirement; `outside_major` favours the rest. `mix`: nothing. Hidden if undeclared. | That anything is filtered. |
| Q4 | Adds a small boost (weight 0.08) for courses of that level. `no_preference` does nothing. | That other levels are hidden, or that it is a big factor. |
| Q5 | Requirement courses already lead. `yes` moves the weights from 0.50/0.17 to 0.60/0.12 (requirements/interests). | That "Keep the default" turns requirements off. (Already fixed 2026-12-01.) |
| Q6 | `exploring` spreads the list across topics (each repeat of a tag costs 0.03). `settled` doesn't. It starts at `exploring` for undeclared students. | That it changes eligibility or adds new subjects. |

All six are preferences. A lowered course can still drop below the 20 shown (`LIST_SIZE`), so "never hidden" is true of the course search and eligibility but not strictly of the recommendations list.

## Proposed changes

| # | Where | Now | Proposed | Why |
| --- | --- | --- | --- | --- |
| 1 | Q2 help (`lib/survey.ts`) | "We'll rank these lower. They're never hidden from you." | "Courses clearly about these topics will rank lower. This never raises a course. You can still find them in Courses." | "These" reads as the topics, not courses, and "never hidden" overstates it: a lowered course can fall off the 20 shown. Says it only lowers, and where the course still is. This is the one the brief asked about. |
| 2 | Q2 question | "Which topics interest you less?" | Keep. Optional alternative: "Which topics do you want fewer suggestions about?" | The current text is fine and matches Q1; the alternative says the effect, not the feeling, if Alan prefers. |
| 3 | Q5 question | "Courses that count toward your degree are already ranked first. Should we lean on that even more?" | "Courses that fill a degree requirement already rank higher. Should they count for even more?" | "Ranked first" overstates it: spreading and interests can put others above some requirement courses. Shorter, grade 5. |
| 4 | Q6 help | "If you are, we'll spread suggestions across more of your interests." | "If yes, we'll mix in courses from more of your topics, not just your top matches." | "Your interests" is odd for a student who skipped Q1; the spread is across topics. |
| 5 | Q6 options | "No, I know what I want" | "No, I know what I want to study" | Said alone it can read as "I know what I want to take next term", which the survey doesn't ask. Optional. |
| 6 | Intro line (`survey-form.tsx`) | "Every question is optional. Your answers only change how courses are ranked; they never hide a course." | "Every question is optional. Your answers only change the order of courses. They never hide a course or change whether you can take it." | Splits the semicolon sentence, and says what eligibility owes to the engine, not to this survey. Same hide caveat as 1: "never hide a course" is true of the courses you can find, not of the top 20. |
| 7 | Q3 | (no text when the major is undeclared) | A one-line note where Q3 would be: "Inside or outside your major starts once you pick a major." | Today the question just isn't there; a student who sees it in a friend's survey won't know why. Optional, and a new element, so Zain's call. |
| 8 | Q4 options | "Intro (1000-2000 level)", "Advanced (3000-4000 level)" | Use an en dash: "1000–2000", "3000–4000". | Typography only; leaves 5000+ out, which is right while the catalog is undergraduate. |
| 9 | Q4 help (new) | none | "This gives a small boost to courses at that level. It doesn't hide the others." | The effect is small (weight 0.08); the question is easy to over-read. Optional. |

Q1, Q3 and the topic labels are neutral and clear as written. "Engineering & Building Things" is the least formal label; it is fine for a topic picker.

## Tone and neutrality

- No answer is framed as better: "Yes, still exploring" and "No, I know what I want" are balanced, and Q5 offers "Keep the default" rather than "No".
- Nothing asks for sensitive data; every question has a clear (`Clear answer: …`) and a skip.
- The starting `exploring` answer for undeclared students is pre-selected and sent as a real answer. The form shows it checked, so the student can see and clear it; keep that visible.

## Applied

None. No typo or clear-cut clarity error was found in the survey text; every change above changes what the text promises, which is Alan's call.
