# GatorAdvisor design

> **Draft for agreement.** Written from what is built on `main` (2026-11-30). Zain and Nav: change anything you disagree with, then tick #21's design box. The source of truth for values is `app/globals.css`; this page explains them.

## Principles (#21)

1. **Clear before clever.** A student sees what's done, what's left and what to do next within a few seconds.
2. **Never fake certainty.** Every result shows its status in words and an icon, never colour alone: Met, In progress, Not met, Unknown. Unknown is shown as unknown, never as OK.
3. **Show where it came from.** Audit rows, eligibility and advisor answers link to their source (catalog page, date, catalog year).
4. **Calm and UF-branded.** UF orange for primary actions and highlights, blue for navigation and headings, plenty of white space. Light and dark themes.
5. **Mobile first.** Everything works at 375px and by keyboard only. Calendars always have a list alternative.
6. **The AI explains, it doesn't decide.** Advisor answers are the engines' own text; the AI at most picks and orders them, and every answer says which (see `components/advisor/advisor-chat.tsx`).
7. **Screens compute nothing academic.** Every number comes from the API (`lib/api/client.ts`); mocks sit at that boundary only.

## Colour

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--primary` / `--brand-orange` | `#FA4616` | `#FF5A2A` | Primary buttons, planned term bars, highlights |
| `--brand-orange-text` | `#C2370F` | `#FF8A63` | Orange text and links (meets 4.5:1) |
| `--brand-blue` | `#0021A5` | `#8EA7FF` | Page titles, headings, "in progress" tint, the current term's bar |
| `--foreground` / `--background` | `#0E1525` / `#FFFFFF` | `#ECEDF0` / `#16171B` | Body text and surfaces |
| `--canvas` | `#F3F4F7` | `#0D0E11` | Page background behind cards |
| `--muted-foreground` | `#596173` | `#A2A6B0` | Secondary text (6.2:1 light, 7.3:1 dark) |
| `--border` | `#E6E9EF` | `#2A2D34` | Dividers and card outlines (decorative) |
| `--input` | `#80889B` | `#6B7180` | Field borders, switch track, dashed "unknown" outlines, finished terms' bars on the dashboard (3:1 on the page) |
| `--attention` | `#FCF3E1` | `#2A2112` | "Couldn't check" panels and at-risk badges |
| `--event-lab` | `#16794A` | `#4BD293` | Met tint, lab meetings |
| `--track` / `--track-done` | `#EEF0F5` / `#1C2539` | `#2A2D34` / `#D9DCE3` | Progress bar track and fill; the empty slot of an unplanned term |
| `--destructive` | `#C0262D` | `#FF8A8A` | Errors and delete |
| `--ring` | `#2F5BD8` | `#8EA7FF` | Focus rings (`ring-3 ring-ring`, 3:1 or more) |
| `--course-*` | blue `#2F6BFF`, green `#1FA85B`, yellow `#EAB308`, orange `#F97316`, purple `#8B5CF6`, grey `#6B7280` | `#8EB4FF`, `#5EDB94`, `#FACC15`, `#FB923C`, `#C4A5FD`, `#A1A8B5` | Course colours a student picks for a class (`lib/course-colors.ts`). No red, which means a problem. A block is the colour at 20%; exams keep their orange tint, with an orange outline and an "Exam" tag |

### Status

`components/feedback/result-status-badge.tsx`. Each status has its own icon shape, so it reads in greyscale.

| Status | Icon | Tint |
| --- | --- | --- |
| Met | check | `--event-lab` at 12% |
| In progress | dashed circle | `--brand-blue` at 10% |
| Not met | empty circle | `--muted` |
| At risk | warning triangle | `--attention` |
| Unknown | question mark | none, dashed `--input` border |

## Type

Host Grotesk for text (`--font-sans`), JetBrains Mono for course codes (`--font-code`). Sizes are Tailwind's:

| Role | Class |
| --- | --- |
| Hero numbers (expected graduation, credits done) | `text-5xl` / `sm:text-6xl`, `font-semibold`, tight tracking |
| Page title (top bar) | `text-xl` / `lg:text-[28px]`, `font-semibold`, brand blue |
| Section heading | `text-lg font-semibold` |
| Card heading | `text-base font-semibold` |
| Body | `text-[15px]` or `text-base` |
| Secondary text, labels | `text-sm` |
| Badges, chips, term labels | `text-xs` |

## Spacing and shape

A 4px scale (Tailwind's). Cards use `px-5 py-4` (`lg:px-6 lg:py-5`), sections `gap-12` (`lg:gap-14`). `--radius` is `0.625rem`; cards use `rounded-xl`, badges and chips `rounded-full`. Touch targets are at least 40px (`h-10`, `min-h-10`, and a `pointer: coarse` rule for buttons in `app/globals.css`).

## Page map

| Page | Route | Main parts |
| --- | --- | --- |
| Dashboard | `/dashboard` | Programs, expected graduation, credits done, term bars (hover, focus or tap for each term's classes), Next up, Today, Top recommendations, Continue planning |
| Degree audit | `/audit` | Each program's requirements done and UF GPA, "Needs you" (things to fix and dismissible notes), tabs per program, Gen Ed and Critical Tracking, a "?" walkthrough |
| Courses | `/courses`, `/courses/[id]` | Search and filters; detail with eligibility, prerequisites, sections and professor ratings |
| Recommendations | `/recommendations` | Ranked cards with reasons, the requirement filled, eligibility in words, feedback |
| New plan | `/plan/new` | Programs with what each adds, pace (credits per term, start, graduation, summers), name; a summary with the total and Create plan |
| Plan | `/plan` | Schedule view (choices, school-year rows, locks, problems) and Breakdown view (requirements as credit blocks, Gen Ed, Critical Tracking map, things to know, minor fit) |
| Schedule | `/schedule`, `/schedule/build` | One semester as a weekly grid or list, with exam dates under it; builder with sections, meeting times, blocked times, compare and registration check |
| Advisor | `/advisor` | Conversations, questions, engine answers with sources and notices |
| Import | `/import` | Degree audit or transcript upload, review list, save |
| Settings | `/settings`, `/settings/survey` | Profile and program, survey retake, delete account |

## Shared components

All on `/preview` with their states, rendered by the real components: dropdowns, status badges, loading, empty and error blocks, confirm dialog, calendar events, week grid and exam dates, stat card, progress bar, requirement card, source chip, course card, recommendation card, dashboard term bars, term column, chat messages (student, advisor with and without AI, unknown, catalog quotes), and the page header (`components/nav/page-header.tsx`, the app shell's top bar).

Dropdowns are always `Select` (`components/ui/select.tsx`), never a native `<select>`: its list matches the ⋯ menus (popover surface, 40px rows, muted highlight, a brand-blue check on the chosen one), and its trigger matches the text fields. Give it `id` for its `<label>`, or use it inside `FormField`. The #21 components each have a "Loading, empty and error" section there.

## Wireframes

The pages are built, so these are annotated screenshots of `main` on the mock data, at 1280px and 375px. On the phone captures the bottom tab bar appears mid-page; that's how a full-page screenshot draws a fixed bar.

### Dashboard

| Desktop | Phone |
| --- | --- |
| ![Dashboard, desktop](screens/dashboard-1280.png) | ![Dashboard, phone](screens/dashboard-375.png) |

- The programs (short names, no degree letters), then the graduation term, then "X of Z credits done": UF credits finished plus this term's, out of the plan's UF total.
- One bar per fall and spring term, no summers, all solid: done in grey (`--input`), now in blue, planned (from the saved plan) in orange, and a pale empty slot when nothing is planned. Colour is never the only cue: "Now" is written under the current term, finished terms have a tick under their label, a past term with unknown credits is an outline with "?", and a key under the bars names each. Each bar has its credits written above it. Hovering a bar (or focusing it from the keyboard, or tapping it) dims the others and opens that term's classes under the chart: code, credits and title, then the instructor and times entered, or "No class or times yet". Leaving the chart and the classes, or Escape, goes back to normal. Each class has a thin rail in its bar's colour instead of a box.
- Keyboard order: summary link, term bars, Next up links, Today, recommendations, plan.

### Degree audit

| Desktop | Phone |
| --- | --- |
| ![Audit, desktop](screens/audit-1280.png) | ![Audit, phone](screens/audit-375.png) |

- Top to bottom: each program's requirements done (with a bar) and UF GPA, "Needs you", then the requirements. Credit totals live on the dashboard, not here.
- "Needs you" holds everything the student can act on. A fix has a button to where it's fixed and leaves on its own once done; only fixes are counted, and the dashboard counts the same list (`lib/audit-plan-items.ts`). A note can't be fixed here, so it can be dismissed (saved to the account), with Show and Undo to bring it back. With nothing left, one line says they're in good shape. Titles are short; the engine's full sentence opens under them.
- Tabs: one per program (majors, then minors), Gen Ed, Critical Tracking. "Hide done" replaces a status filter. A finished requirement shows a tick and "Done" instead of its amounts; the rest show "x of y", a small bar and the status badge.
- Unknown is never green and never only colour: the dashed badge on the row, and its note under "Needs you".
- The "?" opens a four-step walkthrough with the student's own numbers. It never opens by itself.

### Plan

| Desktop | Phone |
| --- | --- |
| ![Plan, desktop](screens/plan-1280.png) | ![Plan, phone](screens/plan-375.png) |
| ![Plan breakdown, desktop](screens/plan-breakdown-1280.png) | ![Plan breakdown, phone](screens/plan-breakdown-375.png) |
| ![Move mode, desktop](screens/plan-move-1280.png) | ![Move mode, phone](screens/plan-move-375.png) |

- The answer comes first: "Graduate in Spring 2029", in the hero size, then one sentence (terms left, average load, room for a minor). When a plan doesn't fit, the same spot reads "Doesn't fit by …" with buttons that fix it, not an error.
- Three settings, no Build or Save buttons: credits per term (a stepper, which moves the graduation term), summers (a switch; summers stay near 6 credits), and graduation ("As soon as possible" or a term). Every change saves on its own; "Saving…" and "Saved" show beside the headline.
- Terms sit in school-year rows, fall, spring and summer side by side, with a thin load bar (blue, orange for summer). On phones they stack and only the next term is open; the rest fold to one line.
- Classes in a term with a published schedule are **class cards** (`components/classes/class-card.tsx`): code and credits, title, then instructor (last name and quality rating) with the class number, then one row per time with its own room. No pills or placeholders: what isn't entered isn't shown. The whole card opens it, as an enlarged card to read with Edit, or straight into the fields when nothing is entered yet.
- Classes are named by **class number**, never section code.
- Status (a problem, Critical Tracking, take with, registered) is a small icon at the top right with its meaning on hover or focus (`components/classes/course-flag.tsx`). There is no pin icon: where a class sits is just where it is.
- Every class has room around it. Outside class-card terms, each class is a borderless, lightly tinted rounded row (`bg-muted/50`), the same gap apart as the cards; no divider lines.
- The plan shows **UF credits** against 120 (`components/plan/uf-credits.tsx`): a big number, a three-part bar and a legend.
- In the builder, a class with times folds to its card. On the calendar, tapping a class opens the same enlarged card; online and unscheduled classes sit as small tiles above its top-left corner.
- Fewer words: at most one short line under a heading, only when it says what the control doesn't.
- A course line is its code, title and credits. Small flags appear only for what a student wouldn't assume: an orange flag beside the credits for Critical Tracking (its deadline shows on hover, focus or tap), "Take with" a corequisite, "N later courses need this", and an orange warning when the plan check finds a problem with it there. Offering notes are left off; "How this plan was made" says it once.
- **Every class opens.** A class in a later term opens its course info: credits, when it's usually offered, the catalog description, why it's in that term, what it counts toward, and a link to the course page. A class taken or under way opens the same enlarged card as Upcoming (teacher, class number, times) with a **Grade** row: just the grade, and clicking it opens the UF grade list, saved on pick with no extra wording. Edit has a Class lookup where the term's sections are published (one field: type a teacher or class number, pick from a short list grouped by teacher; the chosen teacher's rating shows under it), or a typed Teacher field where they aren't (suggesting the teachers UF listed for the course, that term first, with their rating), then Times.
- In the rows, a finished class shows its grade on the right ("No grade" muted when the record has none). A class this term shows "In progress", with the picked grade beside it. A teacher, once entered, shows by last name under the title.
- Each course has a menu: Move…, Replace with another course (for requirements with a choice) and Remove (any course but one you're registered for). Removing leaves a gap: nothing replaces the course, and planned courses that need it first turn red and dimmed, with "Needs COP 3530 first, which you removed." written under them and on hover or focus of the code. A notice under the view switch offers Put it back.
- **Move mode.** Move… turns the plan into the picker instead of opening a list. A dark bar at the top says what's moving, with Cancel (Esc works too). Every class in a later term becomes a "swap with" button and every term's Add a course becomes **Add here**. Spots that break nothing get a dashed brand-blue outline (never the solid Upcoming border). Anything else can still be picked: a short confirm over the blurred page lists up to three reasons ("17 credits there, over your 15-credit limit.") with **Move anyway** or **Swap anyway**. The change shows at once, nothing else in the plan moves, and a note offers Undo.
- **Summer column per year.** Only a school year with a summer has three columns; the other years keep fall and spring at half width each.
- **Upcoming** outlines the first planned term with classes in it. A chosen summer that's still empty never takes it from the fall after it. Moving a class into a summer turns that summer on (it becomes Upcoming if it's first); moving or removing its last class turns it off again, so the planner doesn't refill it.
- **The plan stays put.** Moving, swapping, adding or removing a class keeps every other class where it is. Settings (credits per term, summers, graduation, programs) plan again from scratch.
- **Fix plan** sits at the right of the view switch, only when the plan has a problem it can fix. It plans again from scratch, lets the planner re-place classes the student put where they break things, and puts back removed classes others need, then says what it did with Undo.
- Two views of one plan, a switch under the summary kept in the address (`?view=breakdown`): **Schedule** (settings and the school-year rows above, plus any problems) and **Breakdown** (the plan by requirement, then Things to know and the minor fit check).
- Breakdown draws every credit as a block, grouped by course: done in ink (`--track-done`), taking now in orange, planned in a blue tint, and the gap as dashed red outlines, so "3 credits not planned" reads as three empty blocks. Each program opens with its credits in the hero size and one segmented bar; each requirement is a `<details>` row (status in words and an icon, then its courses and Put back for removed ones). Gen Ed is one list merged across programs. Requirements over 40 credits draw a slim bar instead of blocks.
- Critical Tracking is a line of semesters: in a row on wide screens, where one stop opens below (the next deadline first, ringed in orange), and down the page on phones with every stop's details. Planned courses due by a milestone show as chips, red when planned after the deadline.
- "Things to know" groups the checks in plain-language disclosures; problems start open, background starts closed.

### New plan

| Desktop | Phone |
| --- | --- |
| ![New plan, desktop](screens/plan-new-1280.png) | ![New plan, phone](screens/plan-new-375.png) |

- "New plan" on the Plan page opens `/plan/new`; Duplicate in the tab menu still copies a plan. The first plan still builds itself from the defaults.
- One card, three sections with plain headings (Programs, Pace, Name) and a line under each saying what it's for. Headings, not questions.
- Programs start with the declared major, which can be removed. A type-to-filter box adds any major, minor or certificate (UF Online versions say so). Each row shows "+N credits": what it adds on top of the ones above it, so a shared course counts once. The arrow makes a program lead the plan.
- Pace: the credits-per-term stepper, the start term (fixed: the next term), graduation ("As soon as possible" or a term, defaulting to the profile's), and one chip per summer up to graduation, all off to start.
- The summary column (a bar above the tab bar on phones) carries the one bold moment: the credits left to take, with a bar split by what each program adds in the same colours as their dots. Under it, whether the plan fits by the graduation term, then Create plan.
- The settings bar on the Plan page uses the same summer chips in place of the old switch.

### Schedule

| Desktop | Phone |
| --- | --- |
| ![Schedule, desktop](screens/schedule-1280.png) | ![Schedule, phone](screens/schedule-375.png) |

- Semesters are picked from one row of pills (`components/calendar/term-switcher.tsx`, also in the builder), not a dropdown. On phones it scrolls sideways with arrows either side.
- One semester at a time, as the week that repeats: a semester switch, no week-by-week navigation and no dates on the day columns. Calendar grid on desktop, list on phones; today's column is marked only in the current semester.
- Meetings without a time sit above the calendar, never placed. Exams happen once, so they are listed by date under it (past ones marked), with a link to them at the top.
- Summer says that A, B and C classes show together: the data we keep has no section dates.
- On a laptop the week fits without scrolling inside itself: hours stretch to fill the screen but never get shorter than 40px. A one-period block that short puts its course and time on one line.
- In the builder, Your week is drawn at full height, never scrolling inside itself. Classes side by side split the column only while they overlap. The registration check is a switch; while on it rechecks each save. Overlapping classes sit in one red box with a warning icon at its top; any other finding is an icon on the class (red problem, orange couldn't check, grey worth knowing). Icons have no words: each opens a focus card saying what and why. The panel shows one tile per kind of finding with the classes as chips, and the credits; nothing else.
- A class's colour is picked while editing it (the builder's class panel, or Edit in the class dialog): a dot in the current colour, ringed in a lighter shade of it, and a chevron that drops the other colours down one after another. It saves at once and colours that course on the week everywhere.

### Advisor

| Desktop | Phone |
| --- | --- |
| ![Advisor, desktop](screens/advisor-1280.png) | ![Advisor, phone](screens/advisor-375.png) |

- The chat is its own box, as tall as the screen allows: the title and ⋯ menu stay at the top, messages scroll inside, and the question box stays at the bottom. Conversations are listed beside it on desktop and in a Conversations menu on phones; ⋯ renames or deletes one.
- Messages are soft bubbles without borders; an unknown answer keeps a dashed outline.
- Every answer says whether AI was used, carries its sources, and shows notices (AI off, limit reached) as their own panel.

Accessibility, screen by screen: [accessibility.md](accessibility.md).
