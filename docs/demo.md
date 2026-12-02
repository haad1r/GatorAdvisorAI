# Demo: one new student, start to finish

The integrated flow for #12, #6, #8 and #9: one brand-new student on the real APIs, the live Supabase database, the academic engines and Clerk. The screenshots are from an automated run on 2026-11-30 (`npm run test:e2e:signed-in`, `e2e/signed-in/journey.spec.ts`), so the same walkthrough can be rerun at any time.

The student is a throwaway Clerk test user (`+clerk_test`, never emailed) with a made-up degree audit PDF: COP 3502C and MAC 2311 at UF, and ENC 1101 as transfer credit. No real student's data appears. The run deletes the account at the end and checks that nothing is left.

To rerun it and refresh these images: `DEMO_SHOTS=$PWD/docs/demo npm run test:e2e:signed-in` (needs the Clerk development keys and the Supabase service key in `.env.local`; see `docs/frontend.md`).

## 1. Sign in and onboarding

![Onboarding finished](demo/01-onboarding.png)

- Signed out, every page redirects to sign-in and the API answers 401.
- A signed-in student with no profile is sent to onboarding. Majors and catalog years come from the catalog (`/api/programs`); first-term and graduation choices come from today's date.
- The optional interest survey is answered and saved (`POST /api/survey`), before the finish screen.

## 2. Settings

![Settings saved](demo/02-settings.png)

- The profile loads back with the chosen major, and a change saves. The email stored with it always comes from Clerk.

## 3. Import a degree audit

![Import review](demo/03-import-review.png)

- The PDF is read in memory and never stored. Three courses come back; only the transfer course is flagged, with the reason ("The document doesn't name the school.").
- Typing the school clears the flag; the courses save after the confirmation dialog.

## 4. Degree audit

![Degree audit](demo/04-audit.png)

- The engine's audit of the saved courses: requirement credits done out of what the program needs, with the percentage taken from the same numbers. Earned credits that don't fill a requirement are said to be so.
- Everything the engine couldn't decide is listed as unknown, above the requirements.

## 5. Plan

![Plan](demo/05-plan.png)

- The page builds and saves a plan on the first visit: graduation as soon as 15 credits a term allows, with terms kept even (14–15 here) and the catalog's prose elective hours spread across terms.
- This made-up student has already missed early Critical Tracking milestones, so "Critical Tracking you've already missed" opens first under "Things to know"; the plan is built around them. Courses on the tracking list carry a small orange flag; its deadline shows on hover or focus.

## 6. Dashboard

![Dashboard](demo/06-dashboard.png)

- The same credit numbers as the audit, the next Critical Tracking deadline with its status, recommendations ranked with the survey answers, and the saved plan.
- Each term bar shows its credits on hover, focus or tap: passed, in progress, planned, or "Not planned yet".

## 7. Schedule builder and registration check

![Registration check](demo/07-schedule-check.png)

- A schedule is created, a real Spring 2027 section of COP 3503C is added from the course search, and it saves.
- The registration check runs the schedule engine on the saved schedule and the student's record. With no meeting times entered it can't pass, and says so ("Overlaps can't be ruled out").

## 8. Delete the account

![Account deleted](demo/08-deleted.png)

- Deleting removes the profile and, by cascade, the courses, survey, plan and schedule, then the Clerk user. The run checks that no rows are left for that student.

## What this doesn't show, or still doesn't know

- **Meeting times:** UF's public data has none, so students type them in; schedule generation isn't used.
- **Unknown results:** about 45% of prerequisites can't be read from the catalog; they show as Unknown, never as met. The engine computes only the overall GPA, so the audit leaves out major and upper-division GPAs, and Critical Tracking's GPA rules show as Unknown.
- **Credit limit:** the registration check uses UF's university maximum of 18 credits per term (catalog, Course Load Requirements). Over 18 is flagged as needing college approval (a petition); some colleges differ and the check doesn't know the student's college, and it says so.
- **Recommendations:** the AI team's ranker, using subject-level interest tags nobody has reviewed yet. For this student it ranked individual study, practical work and co-op courses first; worth a look by the AI team.
- **The advisor** isn't in this run: its replies call Gemini, and the key and spending limits are Haadi's to set up.
