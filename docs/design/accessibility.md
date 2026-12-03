# Accessibility checklist

Hand-review findings beyond axe are in [accessibility-review.md](accessibility-review.md).

Screen by screen, against #21: keyboard order, labels, errors tied to their fields, status never by colour alone, 375px, both themes. Checked 2026-11-30 on `main` plus `feat/frontend-remaining`. Each line names the browser test that keeps it true (`npm run test:e2e`).

## Every page

- [x] **No axe violations** (WCAG 2.1 A and AA) in light and dark on Dashboard, Audit, Plan, Recommendations, Courses, a course, Schedule, Schedule builder, Advisor, Import, Settings, Survey and `/preview`. `e2e/accessibility.spec.ts`
- [x] **Nothing scrolls sideways at 375px.** `e2e/navigation.spec.ts` ("no page scrolls sideways at 375px")
- [x] **Skip link** first in the tab order, moving focus to the main content. `e2e/navigation.spec.ts`
- [x] **Mobile menu** closes with Escape or its Close button and returns focus to its button. `e2e/navigation.spec.ts`
- [x] **Status in words and an icon**, never colour alone: `ResultStatusBadge` gives every status a label and its own icon shape (see [README](README.md#status)).
- [x] **Form errors** are tied to their field (`aria-invalid`, `aria-describedby` in `components/forms/form-field.tsx`), and a summary that takes focus links to each field (`FormErrorSummary`).
- [x] **Touch targets** at least 40px for buttons and chips on touch screens (`h-10`, `min-h-10`, and the `pointer: coarse` rule in `app/globals.css`). With a mouse some compact buttons are 28 to 36px, above WCAG 2.2's 24px. Text links inside sentences are smaller. No test measures this.
- [x] **Hover** keeps text at 4.5:1 on primary (dark) and destructive (light) buttons. `e2e/accessibility.spec.ts`
- [x] **Reduced motion**: the dashboard bars, their details and the survey chips don't animate when the system asks for less motion (`motion-reduce:`).

## Dashboard

- [x] Keyboard order: View degree audit, each term bar, Next up links, Full schedule, recommendations, plan.
- [x] Each term bar is focusable, named for screen readers ("Spring 2027: 15 credits planned: …" or "Not planned yet"), and shows the same details on hover, focus or tap. Escape closes them, and the pointer can move onto them. `e2e/dashboard.spec.ts`
- [x] Credit numbers come from one definition and say when earned credits don't fill a requirement. `e2e/dashboard.spec.ts`
- [x] Eligibility on recommendation rows in words with an icon ("You can take it", "Once your current courses pass").

## Degree audit

- [x] Unknown results sit in their own panel above the requirements, with links that open the matching requirement.
- [x] Requirement cards are native `<details>`, so they open with Enter or Space.
- [x] Tabs and the status filter are real buttons and a labelled select.

## Courses

- [x] Search is a labelled `search` form; each result is one link.
- [x] Eligibility on the detail page shows its status in words, with the reasons.

## Plan

- [x] The headline is the plan's state in words ("Graduate in …" or "Doesn't fit by …"), and changes are announced in a live region. `e2e/plan.spec.ts`
- [x] Course menus are named for the course ("Change COP 3530"); every dialog has a title, and a term that won't work is a disabled option that says why. `e2e/plan.spec.ts`
- [x] The credit stepper's buttons are named ("Fewer credits per term") and the value is an `output`; the summer control is a labelled switch.
- [x] On phones, folded terms are buttons with `aria-expanded`. `e2e/plan.spec.ts`
- [x] The fix button in the "doesn't fit" state keeps its contrast on hover in dark mode. `e2e/plan.spec.ts`

## Schedule and builder

- [x] The calendar grid has a list alternative, the only view on phones; meetings without a time are listed, never placed.
- [x] Every builder field has a label; errors name the class and the meeting ("COP 3502C lecture 1 end"). `e2e/schedule-builder.spec.ts`
- [x] Registration check result in words and an icon; "Nothing found" never reads as "OK to register".

## Advisor

- [x] The conversation is a labelled `log`; answers say whether AI was used and list their sources. `e2e/advisor.spec.ts` (with axe on a live conversation and on quoted catalog passages)

## Import

- [x] Works by keyboard only: add a course, fill it, Review and save, confirm. `e2e/import.spec.ts`
- [x] A failed or stale save keeps every edit and says why. `e2e/import.spec.ts`
- [x] The file picker is a labelled button; the chosen file's name is shown, with Change and Remove.
- [x] Rows that need review say why in words.

## Settings and survey

- [x] Survey topics and options work by keyboard (Space, arrows); focus moves to each step's heading. `e2e/survey.spec.ts`
- [x] A topic can't be in both lists; the turned-off one is announced as unavailable. `e2e/survey.spec.ts`
- [x] Delete account needs the word "delete" typed. `e2e/settings.spec.ts`. A partial failure says some data may remain (`deleteErrorPanel` in `components/settings/settings-view.tsx`); no browser test covers that message yet.

## Not covered by tests

- Screen-reader announcements are checked in code (`aria-live`, `role="status"`), not with a real screen reader. Someone should try VoiceOver on Import and the Advisor before release.
- Colour contrast inside charts and images isn't measured by axe; the term bars use `--brand-blue` and `--primary`, both 3:1 or more on the page (`lib/design-tokens.test.ts`), with words and a tick so neither colour is needed.
