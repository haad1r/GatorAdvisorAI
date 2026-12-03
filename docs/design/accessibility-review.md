# Accessibility review beyond axe

Reviewed 2026-12-02 on `main` (`2a27f73`) plus the fixes listed below. [accessibility.md](accessibility.md) is the screen-by-screen checklist; this page is what a hand review found that axe does not check, how it was checked, and what is left for a person.

## How it was checked

- A scratch Playwright script (Chromium, mocked APIs: `NEXT_PUBLIC_API_MOCKS=true`, `NEXT_PUBLIC_API_LIVE` empty) drove every page by keyboard. Clerk got a made-up publishable key and a `__clerk_db_jwt` cookie so the proxy let signed-out visits through. Nothing touched a real Clerk or Supabase project.
- Per page: pressed Tab until focus left the page, recording each stop's name, whether it had a visible focus indicator (computed box-shadow or outline) and its size; counted headings, landmarks, `h1`s and unlabelled controls; re-measured `scrollWidth` at 320px, 640x400 (200% zoom of 1280) and 320x256 (400%); and listed running animations with `prefers-reduced-motion: reduce`.
- Interaction checks: skip link, a route change from the sidebar, the mobile menu (open, Tab cycle, Escape), the plan course menu and its dialog, the Delete account dialog, onboarding validation.
- Contrast: every token pair in `app/globals.css` computed with the WCAG formula, light and dark (now kept true by `lib/design-tokens.test.ts`).
- Pages: Dashboard, Audit, Courses, a course, Recommendations, Plan, Schedule, Schedule builder, Advisor, Import, Settings, Survey, Onboarding, Sign-in, Sign-up, `/preview`, 404.

## Results

### Passed

- **Skip link** is the first tab stop on every app page and moves focus to `<main id="main">`.
- **Tab order** follows reading order on all pages; no keyboard trap; no page left focus on `<body>` mid-page. Every focus stop had a visible indicator.
- **Landmarks:** one `main`, a labelled `nav` ("Primary"), `header` and `footer` on each app page; one `h1` per page; no skipped heading levels. The Courses detail, Schedule builder and Survey pages keep the section name as `h1` and put the specific name (course, "Build and compare schedules") in an `h2`; acceptable, noted below.
- **Route changes:** the document title changes ("Courses · GatorAdvisor") and Next's route announcer reads it. Focus stays on the link that was activated, so the next Tab moves down the sidebar; the skip link is the way to the content. This is normal single-page behaviour, not a failure.
- **Dialogs and menus:** the mobile menu moves focus into itself, cycles Tab inside, closes on Escape and returns focus to "Open menu". The plan course menu opens on its first item, Escape returns focus to the trigger, removing a course leaves focus on the trigger. The Delete account dialog opens on its confirm field, and Escape returns focus to "Delete account".
- **Forms:** an empty onboarding submit moves focus to the error summary (`role="alert"` region), marks each bad field `aria-invalid` and ties its message through `aria-describedby`. Every visible input, select and textarea has a label.
- **Reduced motion:** nothing animates on the app pages under `prefers-reduced-motion` (apart from the skeleton, fixed below).
- **200% zoom** (640px wide) and **400%** (320px wide): no sideways scroll on any app page.
- **Colour contrast:** every text pair is at least 4.5:1 in both themes (lowest: `--brand-orange-text` on `--muted`, 4.9:1 light; `--event-lab` on its 12% tint, 4.6:1 light). Full table below.

### Fixed

| Problem | Standard | Fix |
| --- | --- | --- |
| The focus ring was `--ring` at 50% opacity, which is 2.1:1 (light) and 2.9:1 (dark) against the page, under the 3:1 a focus indicator needs. Buttons and inputs also change their border, which hid it there, but chips, links, tabs, nav items and the skip link relied on the ring alone. | 1.4.11 Non-text Contrast, 2.4.7 | `ring-ring/50` became `ring-ring` in the 21 files that draw a focus ring (5.8:1 light, 7.8:1 dark). The token itself is unchanged. |
| The only edge of a text field, select, textarea and switch track was `--input` (`#D3D8E1` on white is 1.4:1; dark `#3A3E47` 1.7:1). | 1.4.11 | `--input` is now `#80889B` light (3.6:1 on white, 3.2:1 on canvas) and `#6B7180` dark (3.7:1 on background). It also darkens the dashed "Unknown" outlines, which only helps. **Needs a design look** (see below). |
| The fixed bottom tab bar (57px) and sticky header (64px) covered the focused element while tabbing down a long page on phones (Import, Survey, Plan, Audit, Recommendations, Dashboard, Schedule builder). | 2.4.11 Focus Not Obscured | `scroll-padding-block: 5rem` below `lg` in `app/globals.css`. After the fix no focus stop on those pages is behind the nav. |
| Onboarding, sign-in and sign-up scrolled sideways at 320px: the auth layout forced `min-w-[360px]`. | 1.4.10 Reflow | The minimum width now applies from `lg` up only (`app/(auth)/layout.tsx`). |
| Loading skeletons kept pulsing with reduced motion. | 2.3.3 (AAA), good practice | `motion-reduce:animate-none` on `Skeleton`. The button spinner still spins: it is the only sign that a save is in progress. |
| The schedule's week heading read "Nov 30 – Dec 4, 2026Fall 2026" to a screen reader: no space between the range and the term. | 1.3.1 | A space between them (`components/calendar/schedule-view.tsx`). |

Tests added: `lib/design-tokens.test.ts` (58 checks of the token pairs above, light and dark), and in `e2e/accessibility.spec.ts` focus-not-obscured on Import at 375px, reflow at 320px for Onboarding, Sign-in, Sign-up, Dashboard and Survey, and skeletons not animating under reduced motion.

### Contrast table (after the fixes)

Computed from `app/globals.css`. Required: 4.5:1 for text, 3:1 for control edges, focus rings and fills.

| Pair | Light | Dark |
| --- | --- | --- |
| `--foreground` on `--background` / `--canvas` | 18.2 / 16.6 | 15.3 / 16.5 |
| `--primary-foreground` on `--primary` | 5.3 | 6.1 |
| `--muted-foreground` on `--background` / `--muted` / `--canvas` | 6.2 / 5.6 / 5.7 | 7.4 / 6.7 / 7.9 |
| `--brand-blue` on `--background` / `--canvas` / `--muted` | 11.9 / 10.8 / 10.7 | 7.8 / 8.4 / 7.1 |
| `--brand-orange-text` on `--background` / `--canvas` / `--muted` | 5.5 / 5.0 / 4.9 | 7.7 / 8.3 / 7.0 |
| `--destructive` on `--background` / `--canvas` / `--muted` | 5.9 / 5.4 / 5.3 | 7.9 / 8.5 / 7.2 |
| `--attention-foreground` on `--attention` | 6.5 | 9.6 |
| `--event-lab` (Met) on `--background` / on its 12% tint | 5.4 / 4.6 | 9.3 / 7.5 |
| `--brand-blue` on its 10% tint (In progress) | 9.8 | 6.6 |
| `--ring` on `--background` / `--canvas` (focus ring, 3:1) | 5.8 / 5.3 | 7.8 / 8.4 |
| `--input` on `--background` / `--canvas` (field edge, 3:1) | 3.6 / 3.2 | 3.7 / 4.0 |
| `--primary` on `--background` / `--canvas` (button fill, 3:1) | 3.5 / 3.2 | 5.8 / 6.2 |
| `--track-done` on `--track` (progress fill, 3:1) | 13.4 | 10.0 |
| `--brand-blue` on `--background` / `--canvas` (current term bar, 3:1) | 11.9 / 10.8 | 7.8 / 8.4 |

`--border` (1.2:1 light, 1.3:1 dark) is used for dividers and card outlines, which carry no information, so no ratio is required. Unselected survey chips use it too; they are identified by their text, and the checked state is a filled chip with a check mark.

### Left as is, for a decision

- **Small standalone links** ("View degree audit", "Details", course codes in the Plan) are 18 to 21px tall. WCAG 2.2's 24px minimum (2.5.8) excuses targets with enough space around them, and links inside sentences; the Plan's stacked course codes are the closest call. Not changed, because a fix means new spacing or a larger hit area on those components.
- **Page `h1` on detail pages:** `/courses/cop3530` has `h1` "Courses" and the course name as `h2`; the document title is "Course · GatorAdvisor". Naming the course in the title would help people with many tabs open; that is a page-metadata change in the route, not made here.
- **Dashboard term bars** show their details on focus through a custom popover; Escape closing it is covered by `e2e/dashboard.spec.ts`. A screen reader should confirm it announces the label.
- **The `/sign-in` and `/sign-up` pages** render Clerk's own widget, which this run could not load (made-up key). Clerk's markup and its focus behaviour are Clerk's; only the layout around it was reviewed.

## Needs a person

1. **Look at the `--input` change** in both themes (Nav or Zain, who own the shell and forms): every field border and the switch track is darker. It is the smallest change that passes 1.4.11; if the look is too heavy, an alternative is to keep the border and add a subtle fill.
2. **A real screen reader pass** (VoiceOver or NVDA) on Import, the Advisor, the Plan dialogs and the dashboard term bars. Announcements were checked in markup and live-region content, not heard.
3. **A real phone** with its keyboard and zoom settings; the checks above used a 375px viewport, not a device.
4. **Forced-colors (Windows High Contrast) mode** was not exercised. The status icons and text labels should carry through, but the ring (a box-shadow) is dropped in forced colors; if that matters, add an `outline` fallback to the shared `focusRing`.
