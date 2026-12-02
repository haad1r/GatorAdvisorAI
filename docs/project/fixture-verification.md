# Independent check of hand-worked fixtures (#20)

2026-12-02. 22 expected values from fixtures 004 to 009
(`lib/engines/examples/fixtures/`) re-derived from the CSVs in `data/`, without
running the engine. Numbers (credits, GPA) were recomputed from the
`.record.json` files. No expected value was changed.

Result: 21 agree. One is a judgement call worth a human look (row 21).

| # | fixture | claim | derived from | result |
|---|---|---|---|---|
| 1 | CS BS | Required total 114 | `requirements.csv` `uglas-csc_bs`: 3+15+4+4+3+14+21+9+3+9+6+9+3+3+8 | agrees |
| 2 | CS BS | Major core is 7 slots of 3 credits though 8 courses are listed | logic slots: `["cis4914","egn4952"]` is one either-or slot | agrees |
| 3 | 004 | AP Calculus BC 4 gives MAC 2311 and 2312 (8) | `awards.csv` `ap-calculus-bc-4-5` | agrees |
| 4 | 004 | AP English Language 4 gives ENC 1101 and 1102 (6) | `ap-english-language-and-composition-4-5` (credits from a table note) | agrees |
| 5 | 004 | AP Psychology 4 gives PSY 2012 (3) | `ap-psychology-3-5` | agrees |
| 6 | 004 | GPA 2.73 on 16 hours; earned 29; 14 in progress | recomputed: 43.64 / 16 = 2.728; 17 exam + 12 = 29 | agrees |
| 7 | 004 | COP 3530 `eligible_pending` | `requisites.csv`: (COP 3504 or 3503) and COT 3100 and (MAC 2234/2312/...), min grade C; 3503 and COT 3100 in progress, MAC 2312 by exam | agrees |
| 8 | 004 | MAS 3114 `unknown`; COP 3504C `unknown` | both are `partial` ("scientific programming language", "programming experience") | agrees |
| 9 | 004 | MAS 4105 and CEN 3031 `not_eligible` | MAS 4105 needs MAS 3300 or MHF 3202; CEN 3031 needs COP 3530 | agrees |
| 10 | 004 | Tracking `met`; next deadline semester 4 = Spring 2027, rows 7 and 8 | `milestones.csv` rows 0 to 8 for `uglas-csc_bs`; Fall 2025 is semester 1 | agrees |
| 11 | 005 | Earned 98, GPA 3.22 on 38 UF hours | recomputed: 23 transfer + 37 AA elective + 38 = 98; 122.33 / 38 = 3.219 | agrees |
| 12 | 005 | STA 3032 `eligible`; EGN 4952 and ENC 3246 `not_eligible` | STA 3032 needs MAC 2311 (held); EGN 4952 needs EGN 4951; ENC 3246 needs ENC 1101 or 1102 (student has ENC 2210) | agrees |
| 13 | 006 | AP gives 18 credits (ECO 2023 4, ECO 2013 4, MAC 2311 4, STA 2023 3, ENC 1101 3); GPA 2.93; earned 28 | `awards.csv` rows for economics, calculus AB, statistics; recomputed 41 / 14 = 2.929 | agrees |
| 14 | 006 | FIN 3403 `eligible_pending` (28 credits now, 44 with current courses, sophomore at 30) | `requisites.csv`: ACG 2021 and ECO 2023 and sophomore standing; the 30-credit threshold is in `eligibility.ts` and the engine README | agrees |
| 15 | 006 | Finance core 32 credits, major 20, professional communication has no credit total so required is null | `requirements.csv` `ugbus-fin_bsba` (professional-communication row has no `required_credits`) | agrees |
| 16 | 007 | Earned 103, GPA 3.14 on 43 hours | recomputed: 24 + 36 + 43 = 103; 135 / 43 = 3.14 | agrees |
| 17 | 007 | ACG 3101 `not_eligible` (ACG 2071 earned a C, B required); FIN 4414 `eligible` | ACG 3101 tree needs ACG 2021 and 2071 at B; FIN 4414 needs FIN 4504 and ACG 3101 | agrees |
| 18 | 007 | Tracking `not_met` on row 11 (ACG 2071 minimum B); row 14 (FIN 3403 B) met | `milestones.csv` rows 11 and 14 | agrees |
| 19 | 008 | Earned 18, GPA 2.40; STA 3100 `eligible` with STA 3032 at B (B- needed) | recomputed 24 / 10; `sta3100` tree | agrees |
| 20 | 009 | Earned 33, GPA 3.13; STA 4211 `eligible`; STA 4241 and 4273 `not_eligible` (no MAS 3114 or 4105) | recomputed 93.99 / 30; `sta4211`, `sta4241`, `sta4273` trees; minor total 3 + 9 + 6 = 18 | agrees |
| 21 | 006 | Critical-tracking GPA rows 1, 4, 8 (3.0 on all attempts of tracking courses) are `unknown`, so tracking is `unknown` | `milestones.csv` rows 1, 4, 8 say "3.0 GPA on all attempts of critical-tracking courses, excluding FIN 3403 and MAC 2234 and MAC 2312". The student's graded attempts of tracking courses are ACG 2021 C- (4) and B+ (4) and CGS 2531 A (3): (6.68 + 13.32 + 12) / 11 = 2.91, below 3.0 | judgement call |
| 22 | 005 | Critical-tracking GPA rows 7 and 10 (2.5) `unknown` | `milestones.csv` rows 7 and 10 | agrees (same convention) |

## Row 21, in detail

The README says the engine reports `critical_tracking` GPAs but does not
compute them (rules differ by program), so `unknown` follows the documented
convention and is not wrong. But for this student the rule's own wording
("all attempts") lets a person compute 2.91 from the data, which is under 3.0.
If UF's rule is read the way it is printed, rows 4 and 8 would be `not_met` and
the 006 tracking status `not_met`. I did not change the fixture: whether the
engine should compute this scope is the engine owner's call. AP credit has no
grade and would not count; that is an assumption too.

## Limits

- Only data in the repo was used. UF's catalog pages could not be reached
  from this machine on 2026-12-02, so the scraped text was not re-checked
  against the live pages.
- The earlier fixtures 001 to 003 were not sampled.
- Conventions the README states but the data does not decide (which of two
  eligible courses fills a shared row first, for example ECO 2013 before ECO
  2023 in 006's social row) were not re-derived; both choices satisfy the
  requirement.
- This is one reviewer. It does not replace the sample review #20 asks for
  from the engine owner.
