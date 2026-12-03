# Frontend conventions

Working agreement for issue #12. This covers the routes, layouts, component folders, and API client boundary that exist now, and who edits the shared files.

Screens stay presentation-only: they get data through the API client and never compute academic values. Do not add a second Clerk or Supabase project, and do not put service-role keys or database credentials in browser code.

## Routes

Route groups in brackets do not appear in the URL. `/sign-in`, `/sign-up`, and `/onboarding` share `app/(auth)/layout.tsx`. The signed-in pages share `app/(app)/layout.tsx`.

| Path | File | What it is now | Owner |
| --- | --- | --- | --- |
| `/` | `app/(app)/page.tsx` | Redirects to `/dashboard`. | Braydin |
| `/dashboard`, `/audit`, `/courses`, `/recommendations`, `/plan`, `/schedule`, `/advisor`, `/import`, `/settings` | `app/(app)/<name>/page.tsx` | The #21 page map. All of them are built, with real routes behind them (see the live/mocked table below). | Owners per #21 |
| `/preview` | `app/preview/page.tsx` | Gallery of the shared components with their loading, empty, error, and status states, plus a mock API demo. The API demo always uses the mocks. Card buttons go through `useApi()`, so with live endpoints they would call the real, signed-in API. Needs no sign-in. | Braydin |
| `/sign-in` | `app/(auth)/sign-in/[[...sign-in]]/page.tsx` | Clerk `<SignIn />`, which can't create accounts. A redirect here is not access control. | Zain |
| `/sign-up` | `app/(auth)/sign-up/[[...sign-up]]/page.tsx` | Our own `@ufl.edu` form with an email code (`components/auth/sign-up-form.tsx`). | Zain |
| `/ufl-only` | `app/(auth)/ufl-only/page.tsx` | Where an account without a verified `@ufl.edu` primary email lands: sign out, try again, or delete it. Public. See [ufl-access.md](ufl-access.md). | Zain |
| `/onboarding` | `app/(auth)/onboarding/page.tsx` | Wizard with real majors and catalog years from `/api/programs`; first-term and graduation choices are generated from today's date. Saves the profile on Review, ends with the optional interest survey (#19), then offers transcript import. Needs sign-in once an endpoint is live. | Zain |
| `/settings/survey` | `app/(app)/settings/survey/page.tsx` | Take or retake the interest survey, pre-filled from the latest answers. Opened from Settings. | Zain |
| `/account-deleted` | `app/(auth)/account-deleted/page.tsx` | Where deleting an account lands, after signing out. Public. Says "signed out" only once Clerk confirms it; otherwise offers a Sign out button. | Braydin |

`proxy.ts` is the first gate. Signed out, every `/api/*` request gets a JSON 401 (`UNAUTHENTICATED`), and every page except `/sign-in`, `/sign-up`, `/preview`, `/account-deleted` and `/ufl-only` redirects to `/sign-in`. A signed-in account without a verified `@ufl.edu` primary email is sent to `/ufl-only` and gets 403 from the API ([ufl-access.md](ufl-access.md)). Pages stay open while every endpoint is mocked (`NEXT_PUBLIC_API_MOCKS=true` and `NEXT_PUBLIC_API_LIVE` empty), since there is no real data behind them and the e2e suite browses signed out. The proxy is not authorization on its own: each route handler still gets the user from `requireUser()` and filters by it.

Pages without an agreed API shape stay placeholders. New signed-in routes go in `app/(app)/` and get one entry in `components/nav/nav-items.ts`, which drives the sidebar, menu, tab bar, and page title.

## Layouts

**Root** (`app/layout.tsx`). Sets the Host Grotesk font, page metadata, and wraps the tree in `ClerkProvider`. Every page gets this.

**Auth** (`app/(auth)/layout.tsx`). Logo, `AuthShell`, the page content, and the "not an official UF service" footer. New sign-in, sign-up, and onboarding screens go in the `(auth)` group so they pick this up. Do not copy the logo or footer into a page.

**App** (`app/(app)/layout.tsx`). Wraps every signed-in page in `AppShell`, following #21:

- Desktop (`lg`+): left sidebar (logo, main pages, Settings, account) and, on the content sheet, a top bar with the page title, the student's program and catalog year, and the theme toggle. The top bar is sticky only below `lg`.
- Below `lg`: top bar with a menu button (all pages, in a panel built on the shared dialog) and a bottom tab bar for Dashboard, Audit, Plan, Schedule, Advisor.
- Footer: data freshness (catalog year, last schedule data update) from `api.getDataFreshness()`, plus the "not an official UF service" note.
- A skip link and `<main id="main">`.

The top bar renders the page title as the page's only `<h1>`, from `nav-items.ts`. Pages render only their content: no `<h1>`, header, or `<main>`. Auth pages and `/preview` stay outside this group.

The account control shows Clerk's `UserButton` (with a Dark/Light mode item) when signed in and a "Sign in" link when not. That is display only. It does not protect the route.

## Component conventions

Import from the `@/` aliases in `components.json`. New UI follows the folder it belongs to:

| Folder | Use it for | Owner |
| --- | --- | --- |
| `components/ui/` | shadcn primitives (button, input, badge, alert, skeleton, label, native select, dialog). Feature code composes these. It does not restyle them for one screen. | Shared. See below. |
| `components/feedback/` | `LoadingBlock`, `EmptyState`, `ErrorPanel`, `LoadFailed` (error plus "Try again"), `StatusBadge`, `ResultStatusBadge` (met / in progress / not met / at risk / unknown, always with a label and icon). | Braydin |
| `components/courses/` | `/courses` search (filters live in the URL, wrapped in `<Suspense>` because it reads search params) and `/courses/[id]` detail with prerequisites, a "not checked yet" eligibility box, and professors grouped and ranked by RMP rating per term. | Braydin |
| `components/ratings/` | `InstructorRating`: an instructor's RateMyProfessors numbers, the rating count, and a link to RMP (or a search link when there's no match). Hidden when `NEXT_PUBLIC_SHOW_RMP=false`. | Braydin |
| `components/audit/`, `components/dashboard/`, `components/import/`, `components/settings/` | The `/audit`, `/dashboard`, `/import`, and `/settings` screens. Import's replace/merge wording is placeholder text in `IMPORT_COPY` until #9 decides. `audit/stats.tsx` has `ProgressBar` and `Stat`, shared with the dashboard. | Braydin (moved from Zain) |
| `components/forms/` | `FormField`, `FormErrorSummary`, `SubmitButton`. | Zain |
| `components/auth/` | `AuthShell` and other auth chrome. | Zain |
| `components/nav/` | `AppShell`, `nav-items.ts` (the page map), `NavList`/`MobileTabBar`/`MobileMenu` (`aria-current` on the active link), `PageHeader` (the top bar, also shown on `/preview`), `PageTitle`, `ProgramSummary`, `FreshnessFooter`, `AccountButton`, `LogoLink`. | Braydin (was Nav) |
| `components/schedule-builder/` | `ScheduleBuilder` (term, schedule list, new/duplicate), `ScheduleEditor` (classes, meeting times, blocked times, weekly preview, save/stale), `AddClass` (course search to section), `CompareSchedules`. Rules in `lib/schedules.ts`. Each class card has a `PeriodFill` box: tick days (M T W R F S), pick a UF class period (or a run, "4 through 5") and it adds one meeting per day with the chart's start and end; the rows stay editable, so times can still be typed. The period chart (fall/spring 1-11, E1-E3; summer's nine 75-minute periods, chosen from the term code) is one constant in `lib/uf-periods.ts`, sourced from https://www.handbook.aa.ufl.edu/teaching. It only fills the same `start`/`end`/`day` fields, so the save API is unchanged. Check a section against the registrar before relying on it. | Braydin |
| `components/calendar/` | `ScheduleView` (one semester at a time: a semester switch, the weekly pattern as a Calendar/List, online classes above it, exam dates listed below, an Instructors dialog with ratings, loading/empty/error), `WeekGrid`, `AgendaList`, `OnlineTiles`, `ExamList`, `ClassPeek`, `CalendarEvent`. There is no week-by-week navigation. Time and label helpers are in `lib/schedule.ts`. | Braydin (was Nav) |
| `components/theme/` | `ThemeScript` (in the root layout's `<head>`, sets `.dark` before first paint) and `ThemeToggle`. With no saved choice the theme follows the OS setting. | Braydin (was Nav) |
| `components/onboarding/` | The onboarding wizard, `SurveyForm` (the interest survey, shared by onboarding and `/settings/survey`), and `SurveyRetake`. Survey questions, interests and `validateSurvey()` live in `lib/survey.ts`. | Zain |
| `lib/forms.ts` | The `FormState` contract every form returns. | Zain |
| `lib/onboarding.ts` | Profile fields and their checks. Majors and catalog years come from `/api/programs`; first-term and graduation choices are generated from today's date (`entryTermOptions()`, `gradTermOptions()`). "First term at UF" means the first term as a degree-seeking UF student (transfers: the first UF term), with `ENTRY_TERM_HELP` as its helper text in onboarding and settings; the list runs through the next Fall so an admitted student can pick it. The placeholder majors remain only for the mock API. | Zain |

Nav's work (shell, theme, calendar, accessibility review) is now covered by Braydin.

Conventions already in the code:

- Forms return `FormState` from `lib/forms.ts`. Field errors render under the control through `FormField`. The summary renders through `FormErrorSummary`, which takes focus only when `submittedAt` changes.
- `FormField` wires `label`, `aria-describedby`, and `aria-invalid`. Pass its control props through to the input.
- Status is never color alone. `StatusBadge` takes a `kind` and a visible `label`.
- Brand colors come from tokens in `app/globals.css`, never hex values in components (#21). `text-brand-blue`/`bg-brand-blue` for navigation, active states, headings, and links (UF blue in light, a lighter blue in dark so it passes 4.5:1). Primary actions use the default `Button`, which is UF orange with near-black text (white on UF orange fails contrast). `--orange`/`--blue` are the raw values; use the `brand-*` tokens instead.
- `LoadingBlock` sets `aria-busy` and an accessible name.
- Dialogs use `components/ui/dialog.tsx` (Base UI). Focus trapping, Escape, and returning focus to the trigger are built in. Always give it a `DialogTitle`. If the action removes the trigger (e.g. deleting a row), pass `finalFocus` so focus lands somewhere sensible instead of the top of the page. See `app/preview/dialog-demo.tsx`.
- Preview new feedback states on `/preview` before using them in a feature page.

## Responsive and accessibility patterns

These are the patterns the shell, dialog, and calendar already follow. New screens use them too.

**Breakpoints.** One switch point: `lg` (1024px). Below it is the phone/tablet layout, at and above it the desktop layout. Check every screen at 375px (no sideways scroll) and at 1280px, in both themes.

| Pattern | Below `lg` | `lg` and up |
| --- | --- | --- |
| Navigation | Top bar with a menu button (the sidebar in a dialog panel) plus a 5-item bottom tab bar | Left sidebar |
| Calendar | Agenda list only | Weekly grid, with a Calendar/List switch |
| Dialog buttons | Stacked, full width | Side by side, equal width |
| Content | `px-4` | `px-8`, max width `6xl` |

**Rules**

- **Status is never color alone.** Pair color with text or a shape: `StatusBadge` labels, the calendar's "Lecture"/"Exam" tags, the "Today" tag, and the bar beside the active nav item.
- **Every control has a name.** Icon-only buttons get an `aria-label` ("Open menu", "Change MAS 3114"). When several buttons share visible text, add hidden context (`Remove<span className="sr-only"> COP3502</span>`).
- **One `<h1>` per page,** and no skipped levels. In the app the top bar renders it; pages start at `<h2>`.
- **Long or visual content gets a text version.** Calendar events have a full `aria-label` ("COP3503 lecture, Monday 10:40 AM to 11:30 AM, CSE A101"); the grid is also offered as a list (#21: calendars always have a list alternative).
- **Calendar events are tinted by type** (lecture/discussion blue, lab green via `--event-lab`, exam orange), and the type is always shown as text too. Class names must be written out in full, never built with template strings, or Tailwind won't generate them.
- **Calendar cards** look the same in every view: course and type on the first line, time and room on the second, 12px apart (which puts the time at the bottom of a one-period grid block). The grid drops AM/PM because its hour labels show it; the lists keep it.
- **Meeting times and rooms have no data source yet.** The SOC scraper does not collect them (they need a signed-in UF session), so they will likely be entered manually by the student. The mock rooms and times are made up. Missing values show as "Time TBA" / "Location TBA", never a guess.
- **Never invent data.** TBA and online meetings are listed under "Not on the calendar", never placed at a made-up time. A failed request says so (`ErrorPanel`, "Data freshness is unavailable") instead of showing a guess.
- **Announce changes.** Content that updates without a page load (the semester shown, mock results) sits in an `aria-live="polite"` region.
- **Contrast is at least 4.5:1** for text, including muted text on the canvas and on tinted calendar cards. Use the tokens (`text-muted-foreground`, `text-destructive`); they were tuned to pass axe in both themes.
- **Scrollable areas are focusable** (`tabIndex={0}`, a `role="region"` with an `aria-label`, and a focus ring) so keyboard users can scroll them, like the calendar grid.
- **Loading states are announced.** `LoadingBlock` is a `role="status"` region with hidden "Loading…" text.
- **Touch targets** are at least 40px tall (nav rows and tabs are 44px+). `app/globals.css` gives every `Button` and button-styled link 40px on touch screens, so compact sizes need no extra classes.
- **Details shown on hover or focus** can be dismissed with Escape and stay open while the pointer is on them (the dashboard term bars).
- **Focus is always visible** (`focus-visible:ring-3`), and dialogs use `finalFocus` when the action removes the button that opened them.
- **Dates are formatted by hand or in `America/New_York`.** `Intl` output can differ between Node and the browser, which breaks hydration (see `formatDay`).

On `/sign-in` and `/sign-up`, the card title (Clerk's and ours) is the `<h1>`, so the `AuthShell` headline renders as a `<p>` there. On `/onboarding` the headline is the `<h1>`.

## API client boundary

The rules:

- Feature components call one shared client. They do not `fetch` Supabase, the degree engines, or live academic services themselves.
- Mock responses use the same client functions, so a screen cannot tell a fixture from a later network call.
- The client is responsible for expired-session, authorization, validation, quota, and stale-record responses. Map those onto `FormState`, `ErrorPanel`, and `StatusBadge` in the screen. Do not invent a second error shape.
- Browser code receives only the Clerk publishable key. Server secrets stay on the server. Only `@ufl.edu` accounts get in; the dashboard steps are in [ufl-access.md](ufl-access.md) (Haadi).

### Using it

```tsx
const api = useApi()
const result = await api.getCoursework()
if (result.ok) setRows(result.data.rows)
else setPanel(toErrorPanel(result.error)) // or toFormState(result.error) in a form
```

Calls never throw. Check `result.ok` before reading `data`.

| File | What it does |
| --- | --- |
| `lib/api/types.ts` | Request, response, and error shapes, version 1. [api-contracts.md](api-contracts.md) documents each endpoint with examples. |
| `lib/api/client.ts` | The functions screens call: `getProfile`/`saveProfile`, `getLatestSurvey`/`submitSurvey`, `getCoursework`/`saveCoursework`, `getSchedule(term?)`, `getDataFreshness()`, `deleteAccount()`, `getAudit()`/`getTracking()`, and `getCourses(filters)`/`getCourse(id)`. The audit and tracking shapes are provisional, taken from the engine plan on #8, until Shaun confirms them. The course shapes are ours (catalog tables, see `docs/database.md`). |
| `lib/api/use-load.ts` | `useLoad(fetcher)` loads on mount and again when `fetcher` changes (a new search, a new id): returns `{ state, retry }` with `loading`/`ok`/`error`, and never shows the previous fetcher's result while the new one loads. Pair it with `LoadFailed`. |
| `lib/profile-events.ts` | `announceProfile(profile)` after a profile save (or `null` after account deletion) so the top bar's `ProgramSummary` updates without a reload. |
| `lib/api/use-api.ts` | `useApi()` for client components. Uses the mocks when `NEXT_PUBLIC_API_MOCKS=true`, except for paths listed in `NEXT_PUBLIC_API_LIVE`, which go to the real backend with the Clerk session token. |
| `lib/api/transport.ts` | The real backend: `fetch` plus HTTP status to error code (401 `UNAUTHENTICATED`, 403 `FORBIDDEN`, 409 `STALE_WRITE`, 400/422 `VALIDATION_ERROR`, 429 `QUOTA_EXCEEDED`, 5xx `SERVER`, failed fetch `NETWORK`). |
| `lib/api/errors.ts` | `toFormState()` for forms and `toErrorPanel()` for `ErrorPanel`. One message per error code. |
| `lib/mocks/fixtures.ts` | Synthetic starting data. No real student records. |
| `lib/mocks/course-fixture.json`, `lib/mocks/courses.ts` | 300 real UF courses with real Fall 2026 / Spring 2027 sections and RMP matches, built by `python3 tools/mock/build_course_fixture.py`. Loaded on first use so it stays out of the main bundle. The mock schedule's sections are real, so its instructors come from here too. |
| `lib/mocks/audit-fixtures.ts` | A made-up audit and tracking result for the mock CS student, following the real CS requirement groups. Includes an unknown, a course counted twice, and an at-risk deadline. |
| `lib/mocks/advisor-fixtures.ts` | Made-up catalog passages. In the mocks, an advisor question about probation or academic standing returns them. |
| `lib/mocks/handlers.ts` | The fake backend (routes like `GET /api/courses/:id` get the id as `query.get("id")`; handlers may be async): in-memory saves, validation, and `STALE_WRITE` when a save sends an old `version`. |
| `lib/mocks/transport.ts` | Fake latency (300 to 700 ms) and forced error scenarios. |

### Mocks

Copy `NEXT_PUBLIC_API_MOCKS=true` from `.env.example` into `.env.local`. To use a finished endpoint while the rest stay mocked, list it in `NEXT_PUBLIC_API_LIVE` (for example `/api/profile`) and restart `npm run dev`. Route handlers live in `app/api/`; they use `db()` from `lib/server/db.ts` and `ok()` / `fail()` from `lib/server/responses.ts`, which produce the error shape the client expects. Every endpoint has a real route (see [Live endpoints](#live-endpoints)).

To see an error state, add `?mock=<scenario>` to any URL: `expired`, `forbidden`, `validation`, `quota`, `stale`, `network`, `server`, or `slow` (3 s delay). It is remembered until `?mock=off`. `validation` and `stale` only affect saves. `/preview` has a demo with a scenario picker.

`OnboardingForm` saves through `api.saveProfile`, so `?mock=` scenarios show up in its error summary. Majors and catalog years come from `/api/programs`. In `lib/onboarding.ts`, first-term and graduation choices are generated (`entryTermOptions()`, `gradTermOptions()`); only class standing is a fixed list. The first term is the first term as a degree-seeking UF student, not the first college term; `ENTRY_TERM_HELP` says so.

## Checks and tests

Run these before opening a PR:

| Command | What it does |
| --- | --- |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm test` | Unit tests (vitest). Runs with the default 5 s timeout; tests that load the catalog warm it first with `warmEngine()` from `lib/server/__tests__/warm-engine.ts` |
| `npm run check` | Typecheck, lint, then a production build |
| `npm run test:e2e` | Playwright smoke tests and axe checks |
| `npm run test:e2e:signed-in` | One real student, signed in, on the live APIs (below) |

First time only: `npx playwright install chromium`.

`npm run test:e2e` reuses a dev server on port 3001 if one is running, otherwise it starts one. It needs `.env.local` with the Clerk publishable key and `NEXT_PUBLIC_API_MOCKS=true`, the same setup as `npm run dev`. A server it starts has every endpoint mocked (`NEXT_PUBLIC_API_LIVE` is forced empty), whatever `.env.local` says; a reused `npm run dev` must have `NEXT_PUBLIC_API_LIVE` empty too. No extra Clerk, Supabase, or test projects are needed. Every test runs twice: desktop (1280px) and mobile (375px).

`npm run test:e2e:signed-in` (`e2e/signed-in/`, `playwright.signed-in.config.ts`) signs in for real. It needs `.env.local` with the Clerk development keys (`sk_test_`) and the Supabase service role key. Each run creates one throwaway Clerk user (`gatoradvisor-e2e-…+clerk_test@ufl.edu`, which never receives email) and takes that student through onboarding with the interest survey, Settings, Import (a made-up degree audit PDF), Audit, Plan, the Dashboard, the schedule builder with its registration check, and account deletion. With `DEMO_SHOTS=<folder>` it saves a screenshot per step; [demo.md](demo.md) is built from those. Afterwards it deletes that user's rows and Clerk account, even if a step failed. It starts its own server on port 3002 with every endpoint live, building into `.next-signed-in`. Like `test:e2e`, run it where no other `next dev` is running in the same folder (a scratch worktree works).

| File in `e2e/` | Covers |
| --- | --- |
| `navigation.spec.ts` | Root redirect, skip link, every sidebar link and its `aria-current`, the mobile tab bar and menu (Escape returns focus), no sideways scroll at 375px |
| `auth-boundary.spec.ts` | Signed-out "Sign in" link reaches Clerk's form, the sign-up form rejects a non-UF address, `/ufl-only` renders, expired-session and forbidden responses show their messages, one `<h1>` on each auth page |
| `loading-failures.spec.ts` | Loading state, server/network/quota errors with "Try again", recovery after a retry, footer freshness failure, no `/api` requests while mocks are on |
| `theme.spec.ts` | Follows the OS with no saved choice, the toggle saves and survives a reload, a saved dark theme applies before first paint |
| `accessibility.spec.ts` | axe (WCAG 2.1 A/AA) on `/dashboard`, `/audit`, `/plan`, `/courses`, `/courses/cop3530`, `/schedule`, `/schedule/build`, `/import`, `/settings`, `/settings/survey`, `/preview` in light and dark |
| `preview.spec.ts` | Per-component loading, empty and error states, the page header example, both interest-matching notices |
| `advisor.spec.ts` | Engine and unknown answers, quoted catalog passages, a refused request |
| `dashboard.spec.ts` | Credit numbers, term details on hover, tap, focus and Escape, recommendation and plan cards |
| `courses.spec.ts` | A new course search shows loading, never the previous search's results |
| `import.spec.ts` | Transcript upload, flagged rows, corrections, save, failed import |
| `plan.spec.ts`, `schedule-builder.spec.ts`, `recommendations.spec.ts` | The plan, schedule builder and recommendations screens on mocks |
| `survey.spec.ts` | Onboarding ends with the survey, Q1/Q2 turn off each other's topics with a reason, undeclared hides Q3 and starts Q6 at "exploring", Skip for now, per-question Clear, keyboard use, a failed save keeps answers and retries, Settings retake is pre-filled, axe on the survey step with turned-off topics |
| `settings.spec.ts` | Saving a new major updates the top bar, changing the first term clears the graduation-order error, deleting the account clears the top bar, signs out and lands on `/account-deleted`, and `/settings` shows the form again afterwards; an old `?account=deleted` link opens Settings. Signed-in cases need a Clerk test user. |

Signed-in flows are covered by `npm run test:e2e:signed-in` (above), which uses Clerk's testing tokens and a throwaway test user rather than a real account.

A failed test keeps a trace in `test-results/`. Open it with `npx playwright show-trace <path>/trace.zip`.

## Shared files

Message the owner before editing a file you do not own. Braydin checks with Zain before touching a shared file.

| File | Owner | What they control |
| --- | --- | --- |
| `app/layout.tsx` | Zain | `ClerkProvider`, font, metadata. Nav adds the theme class on `<html>` and coordinates that edit with Zain. |
| `app/(auth)/layout.tsx` | Zain | Auth chrome. |
| `app/globals.css` | Nav | Light/dark tokens and the theme switch. `--orange` and `--blue` are shared brand tokens. Coordinate before changing them. |
| `components/ui/*` | Whoever needs the primitive | Add a shadcn component in its own commit. Review it with the other two before merging. Do not fork a primitive for one feature. |
| `package.json`, `package-lock.json` | Whoever adds the dependency | Say why in the PR. No extra auth or database packages. |
| `proxy.ts` | Braydin | Clerk middleware and route protection. |
| `app/preview/page.tsx` | Braydin | Gallery only. Feature pages do not import this route. |

## Live endpoints

Shapes and errors are in [api-contracts.md](api-contracts.md). A path in `NEXT_PUBLIC_API_LIVE` covers everything under it (`/api/schedule` doesn't cover `/api/schedules`).

| Path | Screen | Real route |
| --- | --- | --- |
| `/api/profile`, `/api/account` | Onboarding, Settings, top bar | Yes |
| `/api/programs` | Onboarding, Settings, top bar, Plan what-if | Yes |
| `/api/courses` | Courses, eligibility | Yes |
| `/api/meta` | Footer freshness | Yes |
| `/api/coursework`, `/api/import` | Import, Dashboard, Settings | Yes |
| `/api/audit`, `/api/tracking` | Audit, Dashboard | Yes |
| `/api/schedule` | Schedule page and the dashboard's Today (a semester's primary schedule) | Yes |
| `/api/schedules` | Schedule builder (`/schedule/build`, `components/schedule-builder/`): save, copy, compare, primary, blocked times, and a registration check on a saved schedule. | Yes |
| `/api/plan`, `/api/plans`, `/api/what-if` | Plan (`components/plan/`, owner Braydin) | Yes |
| `/api/recommendations` | Recommendations (`components/recommendations/`): the list, dismissals and feedback events. Provenance is verified with `RECOMMENDATIONS_PROVENANCE_KEY`; the learned model is off. | Yes |
| `/api/conversations` | Advisor (`components/advisor/`, #10); answers need `GEMINI_API_KEY`, see [advisor/setup.md](advisor/setup.md) | Yes |
| `/api/survey` | Survey (#39, Zain). Recommendations read the latest answers on the server. | Yes. Answers are checked against the option lists (`validateSurvey()` in `lib/survey.ts`). |
