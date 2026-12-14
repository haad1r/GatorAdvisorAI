# API contracts

Version 1 (2026-11-29). The TypeScript source of truth is `lib/api/types.ts`; screens call these only through `lib/api/client.ts`. Examples are synthetic, from the mocks, with lists cut to one item.

## Rules for every endpoint

- A signed-in Clerk session is required. The student's id always comes from the session, never from the request.
- The account's primary email must be a verified `@ufl.edu` address, or the answer is 403 `FORBIDDEN` (500 `SERVER` if it can't be checked). Only `DELETE /api/account` skips this. See [ufl-access.md](ufl-access.md).
- Errors are `{ "error": { "code", "message", "fieldErrors?" } }`:

| Status | code | Meaning |
| --- | --- | --- |
| 400 | VALIDATION_ERROR | Fix the request; `fieldErrors` names the fields |
| 401 | UNAUTHENTICATED | Sign in |
| 403 | FORBIDDEN | Not allowed |
| 404 | NOT_FOUND | Missing, or not yours; also "set up your profile first" |
| 409 | STALE_WRITE | Someone saved in between; reload |
| 500 | SERVER | Our failure; nothing is half-reported as done |

- **Server-Timing.** `GET`/`PUT /api/plan`, `POST /api/plans`, `/api/plan/add`, `/api/plan/move` and `/api/plan/estimate` send a `Server-Timing` header: `record` (reading the student's record), `plan-read`, `build`, `planner` and `validate` (with `desc="N runs"` when a step ran more than once), `details`, and `total`. It's for measuring speed in the browser's network panel; nothing reads it.

- **Caching.** The browser client (`lib/api/cache.ts`) keeps successful GET answers for 5 minutes and shares identical GETs in flight, so moving between pages doesn't load them again. Any write clears it, and a plan write's answer is stored as the `GET /api/plan` it equals. Failures are never kept. On the server, `GET /api/plan` keeps a built plan for 60 seconds per user, plan version, record version and choices (per instance, in memory).

## Server functions for the AI team

- `consumeUsage(userId, { requests, tokens })` in `lib/server/ai-usage.ts`: call before spending. Limits come from `AI_DAILY_REQUESTS_PER_STUDENT` (30), `AI_DAILY_TOKENS_PER_STUDENT` (60000) and `AI_DAILY_TOKENS_OVERALL` (1000000). It throws if it can't check.
- `appendMessage(userId, conversationId, { role, content, sources })` in `lib/server/conversations.ts`.
- `dismissedCourses(userId)` in `lib/server/recommendation-events.ts`.
- `studentRecord(userId)` in `lib/server/academic.ts` with `getEngine()` in `lib/server/engine.ts`.

## Data retention and deletion

- Private data lives until the student deletes their account. Deleting removes the profile and, by cascade, courses, survey answers, schedules, plans, conversations, feedback events and per-student usage. The daily usage total and the `account_deletions` progress row (Clerk id and timestamps) remain.
- Uploaded PDFs are never stored or logged.
- `scripts/export-events.mjs` exports events with pseudonymous ids; re-export rather than keeping old files, so deletions carry through.
- **Backups.** The project is on Supabase's free plan: no restorable backups and no point-in-time recovery (`supabase backups list`, checked 2026-11-30). So a deletion is final; nothing restores it. If the project moves to Pro, daily backups keep deleted data for up to 7 days, and this line and the deletion confirmation need updating. Ask Haadi before changing plans.
- **Email changes.** Clerk holds the student's email. `profiles.email` is a copy, taken from Clerk on every profile save (never from the request), so after a change in Clerk it updates on the student's next save. Nothing signs in or contacts anyone with the copy; the advisor only uses it to remove the student's own name and email from questions, and it removes any email address anyway.

## Endpoints

### GET /api/profile

The student's profile. 404 before onboarding.
Errors: 401, 500, 404.

Response:

```json
{
  "preferredName": "Test Student",
  "classStanding": "sophomore",
  "major": "ugeng-cps_bscs",
  "catalogYear": "2026-2027",
  "entryTerm": "Fall 2025",
  "expectedGraduation": "Spring 2029"
}
```

### PUT /api/profile

Creates or replaces it. `major` is a catalog program id or `undeclared`; `catalogYear` one with data. `entryTerm` is the first term as a degree-seeking UF student (transfers: the first UF term, not the first college term; a summer start's semester 1 is the next fall), from eight years back through the next Fall. The email comes from Clerk. 403 while the account is being deleted.
Errors: 401, 500, 400 (fieldErrors), 403.

Request:

```json
{
  "preferredName": "Test Student",
  "classStanding": "sophomore",
  "major": "ugeng-cps_bscs",
  "catalogYear": "2026-2027",
  "entryTerm": "Fall 2025",
  "expectedGraduation": "Spring 2029"
}
```

Response:

```json
{
  "preferredName": "Test Student",
  "classStanding": "sophomore",
  "major": "ugeng-cps_bscs",
  "catalogYear": "2026-2027",
  "entryTerm": "Fall 2025",
  "expectedGraduation": "Spring 2029"
}
```

### DELETE /api/account

Deletes every private row, then the Clerk account. Success only when both are done; safe to retry.
Errors: 401, 500.

Response:

```json
null
```

### GET /api/programs

Majors and the catalog years with data.
Errors: 401, 500.

Response:

```json
{
  "catalogYears": [
    "2026-2027"
  ],
  "programs": [
    {
      "id": "ugart-art_bfa",
      "name": "Art",
      "degree": "BFA",
      "college": "The Arts",
      "online": false,
      "status": "published"
    }
  ]
}
```

### GET /api/courses?q&department&level&genEd&credits&page

20 per page; a page past the end returns the last page. `credits` is `null` for a course that is only in the Schedule of Courses (not the catalog) and has no section in the open terms; show "Credits not listed", never 0.
Errors: 401, 500.

Response:

```json
{
  "results": [
    {
      "id": "cop3530",
      "code": "COP 3530",
      "name": "Data Structures and Algorithm",
      "credits": {
        "min": 3,
        "max": 3
      },
      "genEd": [],
      "quest": null,
      "department": {
        "slug": "computer_and_information_science_and_engineering",
        "name": "Computer and Information Science and Engineering"
      },
      "level": 3000,
      "offeredNextTerm": true,
      "bestRating": {
        "quality": 3.6,
        "instructor": "Cheryl Resch"
      }
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 20,
  "term": {
    "code": "2271",
    "name": "Spring 2027"
  },
  "departments": [
    {
      "slug": "advertising",
      "name": "Advertising"
    }
  ]
}
```

### GET /api/courses/:id

One course with requisites, sections and instructor ratings.
Errors: 401, 500, 404.

Response:

```json
{
  "id": "cop3530",
  "code": "COP 3530",
  "name": "Data Structures and Algorithm",
  "credits": {
    "min": 3,
    "max": 3
  },
  "genEd": [],
  "quest": null,
  "department": {
    "slug": "computer_and_information_science_and_engineering",
    "name": "Computer and Information Science and Engineering"
  },
  "level": 3000,
  "offeredNextTerm": true,
  "bestRating": {
    "quality": 3.6,
    "instructor": "Cheryl Resch"
  },
  "description": "Algorithm development using pseudo languages, basic program structures, program design techniques, storage ...",
  "requisites": [
    {
      "kind": "prereq",
      "status": "complete",
      "text": "(COP 3504 or COP 3503) and COT 3100 and ( MAC 2234 or MAC 2312 or MAC 2512 or MAC 3473 ), all with a minimu..."
    }
  ],
  "seasons": [
    "spring"
  ],
  "terms": [
    {
      "code": "2271",
      "name": "Spring 2027",
      "groups": [
        {
          "instructors": [
            {
              "name": "Cheryl Resch",
              "rating": {
                "rmpId": 2296802,
                "quality": 3.6,
                "difficulty": 2.4,
                "wouldTakeAgainPercent": 78,
                "numRatings": 126
              }
            }
          ],
          "sections": [
            {
              "section": "19HD",
              "classNumber": "12978",
              "delivery": "PC"
            }
          ]
        }
      ]
    }
  ],
  "source": {
    "label": "UF Catalog: Computer and Information Science and Engineering",
    "url": "https://catalog.ufl.edu/UGRD/courses/computer_and_information_science_and_engineering/",
    "fetchedAt": "2026-10-03T23:18:53.259195+00:00"
  }
}
```

### GET /api/courses/:id/eligibility

Engine answer for next term: eligible, pending, not_eligible or unknown.
Errors: 401, 500, 404.

Response:

```json
{
  "status": "unknown",
  "term": "Spring 2027",
  "reasons": [
    "Part of this course's prerequisite couldn't be read from the catalog."
  ],
  "taken": null,
  "offering": "In the published Spring 2027 schedule."
}
```

### GET /api/meta/freshness

How current the data is.
Errors: 401, 500.

Response:

```json
{
  "catalogYear": "2026-2027",
  "scheduleUpdatedAt": "2026-10-04T02:21:11Z"
}
```

### GET /api/coursework

The saved record. `version` is 0 before the first save.
Errors: 401, 500.

Response:

```json
{
  "version": 1,
  "rows": [
    {
      "id": "row-1",
      "courseCode": "COP3502C",
      "grade": "A",
      "credits": 4,
      "term": "Fall 2025",
      "source": "uf",
      "institution": null,
      "status": "completed",
      "reviewStatus": "confirmed",
      "enteredVia": "import",
      "originalLabel": null
    }
  ],
  "examCredits": [
    {
      "id": "exam-1",
      "awardId": "ap-psychology-3-5",
      "score": 4,
      "courseCodes": [
        "PSY2012"
      ],
      "credits": 3,
      "reviewStatus": "confirmed",
      "enteredVia": "import",
      "originalLabel": "AP Psychology"
    }
  ],
  "electiveCredits": [],
  "facts": {
    "hasFloridaAA": null,
    "languageProficiency": null
  }
}
```

### PUT /api/coursework/grade

`{ term: "Fall 2026", courseCode, grade | null }` sets the grade of one UF class in the current term or an earlier one, from the UF grade list (`GRADES`), or takes it back (null). In the current term a grade marks the row completed and null puts it back in progress; an earlier term's row stays completed and its grade counts at once. A later term is `VALIDATION_ERROR`, a class not on the record that term is `NOT_FOUND`, and a record changed in between is `STALE_WRITE`. Returns the body as saved.

The engine only counts grades from finished terms, so a class graded in the current term is planned as in progress, shown with its grade, and counts toward the GPA and audit once the next term's classes begin (UF's official dates).

### PUT /api/coursework

Replaces the whole record atomically. Send the `version` you loaded; 409 if it moved. 404 without a profile.
Errors: 401, 500, 400 (fieldErrors like rows.0.grade), 404, 409.

Request:

```json
{
  "version": 1,
  "rows": [
    {
      "id": "row-1",
      "courseCode": "COP3502C",
      "grade": "A",
      "credits": 4,
      "term": "Fall 2025",
      "source": "uf",
      "institution": null,
      "status": "completed",
      "reviewStatus": "confirmed",
      "enteredVia": "import",
      "originalLabel": null
    }
  ],
  "examCredits": [
    {
      "id": "exam-1",
      "awardId": "ap-psychology-3-5",
      "score": 4,
      "courseCodes": [
        "PSY2012"
      ],
      "credits": 3,
      "reviewStatus": "confirmed",
      "enteredVia": "import",
      "originalLabel": "AP Psychology"
    }
  ],
  "electiveCredits": [],
  "facts": {
    "hasFloridaAA": null,
    "languageProficiency": null
  }
}
```

Response: the saved record, with the new version and new row ids.

### POST /api/import/parse (multipart: file, document=degree_audit|transcript)

Reads a PDF (4 MB, 60 pages; Vercel refuses request bodies over 4.5 MB) in memory and saves nothing. A row is `needs-review` only when something is in doubt, and `reviewNotes` says what: no grade or term on a UF course, a status the reader doesn't recognize, an unnamed school, a course not in the current catalog, or UF credits that don't fit it. `reviewNotes` is never saved.
Errors: 401, 500, 400 (fieldErrors.file).

Response:

```json
{
  "document": "degree_audit",
  "rows": [
    {
      "id": "import-1",
      "courseCode": "COP3502C",
      "grade": "A",
      "credits": 4,
      "term": "Fall 2025",
      "source": "uf",
      "institution": null,
      "status": "completed",
      "reviewStatus": "needs-review",
      "enteredVia": "import",
      "originalLabel": null
    }
  ],
  "electiveCredits": [
    {
      "id": "import-elective-1",
      "label": "CGS L000 - Transfer CGS Course",
      "credits": 3,
      "source": "transfer",
      "institution": null,
      "reviewStatus": "needs-review",
      "enteredVia": "import"
    }
  ],
  "facts": {},
  "warnings": [
    "A transcript doesn't show AP, IB or other exam credit, or a Florida AA. The degree audit does."
  ]
}
```

### GET /api/audit

`credits.earned` is every passed credit on the record; `counted` is what the audit applied to a requirement, and `percentComplete` is counted / required. `notCounted` (earned minus counted, at least 0) is credit no requirement uses, such as extra transfer, exam or elective credit. Show counted against required, and explain notCounted, so the numbers agree. `terms` gives each dated term's passed and in-progress UF credits for the dashboard's bars (AP, IB, dual enrollment and transfer credit is left out); `passed` is null when a UF course there finished without a grade. `credits.uf` is `{ taken, now }`, UF credits counted the way the plan counts them, and `currentTerm` is UF's current term. `genEd` is UF Gen Ed credit by area (composition, humanities, mathematics, biological, physical, social, international), from each course's catalog designation, including transfer and exam credit, with in-progress work apart, writing-requirement words, and whether a Florida AA meets Gen Ed. UF's per-area totals aren't in the data yet, so it reports credit, not a verdict.

Engine degree audit. Statuses: met, in_progress, not_met, unknown. 404 without a profile or declared major.

It runs over every program on the student's main plan (majors and minors), else the declared major. `program`, `credits` and `percentComplete` describe the first; `programs` lists each one with `requirementsDone` of `requirementsTotal`; every requirement carries its `programId` (`category` is `"minor"` for a minor's own), and Gen Ed rows shared by programs appear once.

`items` is what the student should look at, fixes first: `{ key, kind, title, detail, programId, requirementId, action }`. A `fix` has an `action` (`{ label, href }`) and goes away once done; a `warning` can only be dismissed (below). `key` stays the same across loads. `unknowns` is unchanged.

### GET /api/audit/dismissals, PUT /api/audit/dismissals

The warnings the student dismissed, as `{ keys }`. `PUT { key, dismissed }` dismisses (true) or restores (false) one and returns every dismissed key. `key` is at most 200 characters. Errors: 400, 401, 500. Kept in `audit_dismissals`; until that migration is applied nothing reads as dismissed.

`credits.required`, `credits.remaining` and `percentComplete` are `null` when the engine can't total the program (some programs have no stated credit total). Show "unknown", never 0, and hide any progress bar that needs the percentage.
Errors: 401, 500, 404.

Response:

```json
{
  "program": {
    "id": "ugeng-cps_bscs",
    "name": "Computer Science",
    "catalogYear": "2026-2027"
  },
  "recordVersion": 1,
  "generatedAt": "2026-11-17T14:00:00Z",
  "credits": {
    "earned": 34,
    "inProgress": 13,
    "required": 120,
    "remaining": 76,
    "counted": 31,
    "countedInProgress": 13,
    "notCounted": 3,
    "uf": { "taken": 22, "now": 13 }
  },
  "currentTerm": "Fall 2026",
  "terms": [
    { "term": "Fall 2025", "passed": 11, "inProgress": 0 },
    { "term": "Spring 2026", "passed": 11, "inProgress": 0 },
    { "term": "Fall 2026", "passed": 0, "inProgress": 13 }
  ],
  "percentComplete": 26,
  "gpa": [
    {
      "kind": "overall",
      "value": 3.35
    }
  ],
  "requirements": [
    {
      "sources": [
        {
          "label": "UF Catalog: Computer Science (B.S.)",
          "url": "https://catalog.ufl.edu/UGRD/colleges-schools/UGLAS/CSC_BS/",
          "fetchedAt": "2026-10-04T01:40:28Z"
        }
      ],
      "id": "required-foundational-coursework",
      "category": "major",
      "title": "Foundational writing",
      "status": "in_progress",
      "needed": {
        "credits": 3,
        "courses": 1
      },
      "earned": {
        "credits": 0,
        "courses": 0
      },
      "counted": [
        {
          "courseCode": "ENC2210",
          "grade": null,
          "credits": 3,
          "term": "Fall 2026",
          "source": "uf",
          "inProgress": true
        }
      ],
      "stillToTake": [],
      "reason": "ENC 2210 is in progress this term."
    }
  ],
  "sharedCourses": [
    {
      "courseCode": "PHY2048",
      "requirementIds": [
        "select-one"
      ]
    }
  ],
  "unknowns": [
    {
      "requirementId": "required-foundational-coursework-2",
      "message": "Whether an S grade in MAC 2312 meets the C-or-better rule."
    }
  ]
}
```

### GET /api/tracking

Critical Tracking: met, at_risk, not_met, upcoming, unknown. `upcoming` is a milestone whose term hasn't come yet: not "not met", just not due.
`milestones` and `nextDeadline` are the first program's; `programs` has `{ programId, programName, milestones, nextDeadline }` for each program on the main plan that has tracking.
Errors: 401, 500, 404.

Response:

```json
{
  "milestones": [
    {
      "id": "ct-1",
      "semester": 1,
      "description": "Complete MAC 1147 or MAC 2311",
      "deadlineTerm": "Fall 2025",
      "status": "met",
      "reason": "MAC 2311 completed Fall 2025 (B+).",
      "sources": [
        {
          "label": "UF Catalog: Computer Science (B.S.)",
          "url": "https://catalog.ufl.edu/UGRD/colleges-schools/UGLAS/CSC_BS/",
          "fetchedAt": "2026-10-04T01:40:28Z"
        }
      ]
    }
  ],
  "nextDeadline": {
    "id": "ct-3",
    "semester": 3,
    "description": "Complete MAC 2312",
    "deadlineTerm": "Fall 2026",
    "status": "unknown",
    "reason": "MAC 2312 has an S grade; tracking needs a C or better.",
    "sources": [
      {
        "label": "UF Catalog: Computer Science (B.S.)",
        "url": "https://catalog.ufl.edu/UGRD/colleges-schools/UGLAS/CSC_BS/",
        "fetchedAt": "2026-10-04T01:40:28Z"
      }
    ]
  }
}
```

### GET /api/schedule?term=2268

The primary schedule of one semester, as `TermSchedule`; without `term`, the current one (by UF's official dates, as for the plan). With no saved schedule for the term, it lists the student's UF classes that term and any class with times entered from the plan (class details), with those times.
Errors: 401, 400 (not a term code), 500.

- `meetings` are the classes that repeat each week. Classes with no weekly meeting (online, or to be announced) have `time: null`.
- `exams` are every dated exam of the semester, oldest first, each a meeting plus `date` (`"YYYY-MM-DD"`, or null). `time.day` is the date's weekday. They are never in `meetings`.
- `terms` are the semesters to switch between: the current one, the open ones, and any the student has a schedule in.
- Nothing says which summer session (A, B, C) or half of a term a class meets in: the published schedule data we keep has no section dates.

Response:

```json
{
  "termCode": "2268",
  "term": "Fall 2026",
  "terms": [
    { "code": "2268", "name": "Fall 2026" },
    { "code": "2271", "name": "Spring 2027" }
  ],
  "meetings": [
    {
      "courseCode": "PHY2048",
      "title": "Physics with Calculus 1",
      "section": "2468",
      "classNumber": "14332",
      "online": false,
      "instructors": [{ "name": "Diana Pedraza Gil", "rating": null }],
      "id": "m1",
      "kind": "lecture",
      "time": { "day": "MON", "start": "09:35", "end": "10:25" },
      "location": "NPB 1001"
    }
  ],
  "exams": [
    {
      "courseCode": "PHY2048",
      "title": "Physics with Calculus 1",
      "section": "2468",
      "classNumber": "14332",
      "online": false,
      "instructors": [],
      "id": "x1",
      "kind": "exam",
      "date": "2026-11-19",
      "time": { "day": "THU", "start": "20:20", "end": "22:10" },
      "location": "CAR 100"
    }
  ]
}
```

### GET /api/schedules?term=2271

The student's saved schedules for an open term, oldest first; without `term`, the latest open term. No conflict, seat or registration checks.
Errors: 401, 400 (term not open), 404 (no open term), 500.

Response:

```json
{
  "term": { "code": "2268", "name": "Fall 2026" },
  "terms": [{ "code": "2268", "name": "Fall 2026" }, { "code": "2271", "name": "Spring 2027" }],
  "schedules": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "term": "2268",
      "name": "My schedule",
      "isPrimary": true,
      "version": 1,
      "updatedAt": "2026-08-20T14:00:00Z",
      "credits": { "min": 13, "max": 13 },
      "sections": [
        {
          "classNumber": "11529",
          "courseCode": "COT3100",
          "section": "1096",
          "title": "Applications of Discrete Structures",
          "credits": { "min": 3, "max": 3 },
          "delivery": "PC",
          "instructors": [{ "name": "Alireza Entezari", "rating": null }],
          "meetings": [
            { "kind": "lecture", "day": "MON", "start": "10:40", "end": "11:30", "examDate": null, "location": "CSE A101", "online": false },
            { "kind": "exam", "day": null, "start": "20:20", "end": "22:10", "examDate": "2026-11-19", "location": "CAR 100", "online": false }
          ]
        }
      ],
      "blocks": [{ "label": "Work", "day": "TUE", "start": "15:00", "end": "19:00" }]
    }
  ]
}
```

### POST /api/schedules

Body `{ "term": "2271", "name": "Plan B", "copyFrom"?: "<schedule id in the same term>" }`. The first schedule in a term becomes primary. At most 10 per term. Returns the new schedule (201).
Errors: 401, 400 (name, term, or 10 already), 404 (copyFrom isn't yours; or no profile: "Finish setting up your profile first."), 500.

### PUT /api/schedules/:id

Replaces the schedule if `version` is still current. Sections are class numbers from that term's published schedule; the course and section come from there. Times are "HH:MM" (24h); a weekly meeting with no day and no times is TBA or asynchronous; an exam has `examDate` and `day: null`. Returns the saved schedule.

```json
{
  "version": 1,
  "name": "Plan B",
  "sections": [{ "classNumber": "11529", "meetings": [{ "kind": "lecture", "day": "MON", "start": "10:40", "end": "11:30", "examDate": null, "location": "CSE A101", "online": false }] }],
  "blocks": [{ "label": "Work", "day": "TUE", "start": "15:00", "end": "19:00" }]
}
```

Errors: 401, 400 (`fieldErrors` like `sections.0.meetings.0.end`, or a class not offered that term), 404, 409, 500.

### DELETE /api/schedules/:id

Deletes it; if it was primary, the most recently changed one left in the term becomes primary. Returns the term's list (as GET).
Errors: 401, 404, 500.

### POST /api/schedules/:id/check

Runs the registration check on a saved schedule. The credit limit is UF's university maximum of 18 credits per term (UF catalog, Course Load Requirements). Over 18 is an `error` issue `credit_cap` whose message says going over needs college approval (a petition) and that some colleges differ; a `caveats` entry says the check doesn't know the student's college. This is separate from the plan's `creditCap` (6-18, default 15), which is a planning choice.
Each issue carries `courseCodes` and `classNumbers`, the classes it is about (both empty for schedule-wide ones such as `credit_cap`), so the builder can mark them in Your week.
Errors: 401, 404, 500.

### POST /api/schedules/:id/primary

Makes it the term's primary schedule (the one `GET /api/schedule` shows for that term). Returns the term's list.
Errors: 401, 404, 500.

### GET /api/survey

The student's newest survey submission, or `null` if they haven't taken it. Older submissions are kept as history.
Errors: 401, 500.

### POST /api/survey

Body: a `SurveySubmission` (see `lib/api/types.ts`): `surveyVersion: "survey_v1"`, `interestListVersion: "interests_v1"`, and one answer for each of the six questions (`status` answered, skipped or hidden; `value` null unless answered). A retake adds a new submission. The server sets `submittedAt`; the one sent is ignored. Returns the saved submission (201).

```json
{
  "surveyVersion": "survey_v1",
  "interestListVersion": "interests_v1",
  "submittedAt": "2026-11-29T20:00:00.000Z",
  "answers": [
    { "questionId": "interests", "status": "answered", "value": ["ai", "data"] },
    { "questionId": "lower_interest_topics", "status": "skipped", "value": null },
    { "questionId": "major_scope", "status": "answered", "value": "mostly_major" },
    { "questionId": "course_level", "status": "skipped", "value": null },
    { "questionId": "requirement_progress", "status": "answered", "value": "balanced" },
    { "questionId": "exploration_mode", "status": "hidden", "value": null }
  ]
}
```

Errors: 401, 400 (`fieldErrors` by question id, or `survey`), 404 ("Finish setting up your profile first."), 500. Until #39 merges, the check covers the shape (versions, every question once, statuses, value types, no topic in both lists); #39's `validateSurvey()` adds its option lists.

### How plans are built

The engine's planner fills each term up to its cap before the next, which front-loads. The server (`lib/server/plan-balance.ts`) sets the engine's per-term caps so plans come out even:

- **Load.** `creditCap` (6–18) is the most in a fall or spring term. The server finds the lightest even load that still fits, then evens the terms out one at a time, so the last terms aren't left with one class. Fall and spring stay at 12 or more (UF's full-time load, or the student's own load if lower); only the last terms, where a prerequisite chain can't go sooner, come out lighter.
- **Graduation.** `targetMode: "earliest"` (the default for a new plan) graduates as soon as that load allows, so changing the load moves the graduation term. `"chosen"` graduates in `targetTerm`; a later term than needed makes every term lighter. Missing `targetMode` means `"chosen"`.
- **Summers.** With `summer: true`, summers are filled after fall and spring at about 6 credits. A chosen graduation term that needs more raises them to 9, then 12, never higher.
- **Hours described in words** (a 14-credit "approved electives" block) are spread in 3-credit pieces over the terms with the most room, instead of one block in one term.
- **Pins.** A pinned course whose prerequisites are planned before it is no longer reported as a conflict: the server keeps only conflicts the engine's validator confirms on the finished plan.
- **Shared hours.** CS's 14 interdisciplinary elective credits can be "courses toward a formal minor" or "a 3000+ concentration outside CISE, prearranged with a CISE advisor" (catalog wording, read from the requirement). With a minor or second major declared, or added in a what-if, that program's own courses fill those hours instead of being planned on top (`shared`, with `needsApproval` for the second-major route).
- **Senior projects last.** Courses titled senior project, senior design, capstone, senior thesis or Integrated Product and Process Design are pinned by the server as late as they fit without moving graduation, the later part of a sequence first. These pins aren't the student's (`locked: false`), and a course the student placed stays where they put it.
- **Regular courses first.** In any requirement list, courses a student arranges with a sponsor (individual study, research, practical work, co-op, internships, study abroad) and 0-credit courses are only chosen when nothing else fills it.
- **Removed courses leave a gap.** A course in `removed` is taken out of the built plan and nothing replaces it: its requirement shows the credits not planned in `breakdown`, and planned courses that need it first carry `blockedBy`. A course the student is registered for can't be removed.
- **Higher courses vouch for lower ones.** For prerequisites and Critical Tracking, a course the record has no attempt of counts as done when the student holds a course whose prerequisite chain names it ("MAC 1147 or higher-level calculus" with Calc 3 passed). It never earns requirement credit (`lib/engines/README.md`).
- **Registered courses.** Courses the student is registered for in a later term are fixed in that term (`registered: true`), whether or not a requirement needs them.
- **Labs with lectures.** A course whose corequisite is planned later moves into that term, so "PHY 2049L, coreq PHY 2049 or the equivalent" sits with PHY 2049.
- **Credits described in words.** A course the student picks for them (`locks[].forHours`, the requirement id) takes their place. A course already taken that the words describe (an SPC course for "Writing or public speaking course") fills them too, with a "confirm with your department" check (`placeholder_filled`).
- **Things no choice can fix**, such as a Critical Tracking milestone that has already passed, are reported (`checks[].code: "tracking_missed"`) but don't stop the plan from being built.

### Plans as tabs

A student can keep up to 5 plans. One is the main plan (`plans[].primary`), which the dashboard and `POST /api/plan/add` use. A plan can add up to 3 programs on top of the major (`programs`, e.g. `["uglas-sta_bs"]`); it's planned on a copy of the record with them declared, and `plan.adds` names them.

- `GET /api/plan?id=<plan id>` opens one plan (the main one without `id`). `PUT /api/plan` takes `id` to save into that plan.
- `POST /api/plans` `{ name?, request? }` saves the choices from the New plan page (`/plan/new`) as a new plan. `{ name?, copyFrom?, addProgram? }` instead copies the main plan (or `copyFrom`), optionally adding a program (Duplicate, and the minor fit card). 201 with the new plan as `GET /api/plan?id=` returns it. `/plan?plan=<id>` opens that plan's tab.
- `PATCH /api/plans/:id` `{ name?, primary?: true }` renames a plan or makes it the main one. `DELETE /api/plans/:id` deletes one (not the last; a deleted main plan hands the role to the oldest left). Both return a plan as `GET /api/plan` does.

Every plan response also carries `plans` (the tabs: `id`, `name`, `primary`, `adds`), and `saved` carries the plan's `id` and `name`. The plan view carries `history` (terms from the first UF term through the current one, with grades) and `earlier` (credit from before it). Each history term has its schedule `code` ("2258") and `published` (its sections are in the schedule data); each of its courses has `details`, what the student entered about it, or null. A grade picked for a class this term shows as its `grade` while the rest of the term is still in progress.

### GET /api/plan

Saved choices (or null), their plan, defaults and plannable terms. The page saves the defaults on a first visit, so a plan exists from then on. `termOptions` are the fall and spring terms a plan can graduate in; `firstTerm` is the first term it can hold, summer included (Summer 2027 while Spring 2027 is under way), where the summers offered in settings start.

The current term comes from UF's official dates (`data/calendar/dates.csv`): a term is current from its first day of classes until the next term's first day, whatever the grades or registrations say. Outside the dates on file, January to April is spring, May to July summer and August on fall.
Errors: 401, 500, 404.

Response:

```json
{
  "saved": null,
  "plan": null,
  "defaults": {
    "targetTerm": "Spring 2029",
    "targetMode": "earliest",
    "creditCap": 15,
    "summer": false,
    "locks": [],
    "prefer": []
  },
  "termOptions": [
    "Spring 2027"
  ],
  "firstTerm": "Spring 2027"
}
```

### Class details

What the student entered about a class they're planning, kept by term and course (not by schedule): the section picked and its meeting times. `ClassDetail` is `{ term: "2271", courseCode: "COP3503C", classNumber, section, credits, delivery, instructors (with ratings), meetings: MeetingEntry[] }`; section, instructors and ratings are looked up from the published schedule on read.

- `GET /api/class-details?term=` returns `{ details }`.
- `PUT /api/class-details` `{ term, courseCode, classNumber | null, meetings, instructor? }` saves one class (same meeting rules as schedules; the class number must be a section of that course in that term). The term is an open one, or any term that has started: a class taken or under way can be filled in too. `instructor` (up to 80 characters, or null) is the teacher typed for a term whose sections aren't in the schedule data, and only with no class number. Never touches a schedule.
- Each detail has `instructor` (the typed name, or null); `instructors` lists the section's teachers, or the typed one, with ratings where they match.
- `GET /api/class-details/teachers?term=2258&courseCode=MAC2311` returns `{ term, courseCode, inTerm, otherTerms }`: the teachers UF listed for that course in that term, then up to 12 from other terms (newest first, no repeats), each `{ name, rating }`. The typed Teacher field suggests them, so a picked name matches its rating.
- `DELETE /api/class-details?term=&courseCode=` clears it and returns the term's remaining details.
- `GET /api/course-colors` returns `{ colors }`, the colour picked for each course by course code (`blue`, `green`, `yellow`, `orange`, `purple` or `grey`); unlisted courses keep the default colours. `PUT /api/course-colors` `{ courseCode, color | null }` sets one (null resets it) and returns `{ colors }`. Kept per student and course in `course_colors`, apart from class details. `GET /api/schedule` meetings carry `color` when one is picked; until the migration is applied every course reads as unset.
- Saving a schedule (`PUT /api/schedules/:id`) writes its sections' class numbers and meetings back, so the most recent edit wins.

In plan responses, each `PlanTerm` has `code` (the schedule term code, or null when no schedule is published) and each course in such a term has `details`. `PlanView.credits.uf` is `{ taken, now, planned, total }`: credits from UF classes only (exam and transfer credit are left out), measured in the app against 120. Each `PlanTab.credits` is that total, refreshed when the plan is saved or opened (null before totals were kept).

Each `TermSchedule` meeting carries a `classNumber`, and a class with no weekly meetings is listed with `time: null`.

### POST /api/plan/generate

A plan for these choices, not saved.
Errors: 401, 500, 400, 404.

Request (`prefer`: courses picked first where a requirement offers a choice, from Swap; `removed`: courses the student took out, which leave a gap. Plans saved before 2026-12-02 send `avoid`, read the same way. `programIds` (optional, 1 to 6): the plan's own programs, primary first, in place of the declared major plus `programs`; it may leave the declared major out. `summerTerms` (optional): the summers to plan, such as `["Summer 2027"]`; without it, `summer: true` means every summer. `hold` (optional, up to 120): the other planned classes as `{ courseCode, term }`, kept exactly where they are; the client sends it for a move, swap, add or remove so nothing else shifts, and leaves it out to plan from scratch (settings, Fix plan). Entries that don't apply (not a course, a past term, removed, or pinned by the student) are dropped, never refused. `GET /api/plan` returns it in `saved.request`, read back from the saved classes the student didn't pin. The list is exactly the student's pick: if the plan's graduation term later moves out, summers after the ones listed stay unplanned until picked, they are not added for the student):

```json
{
  "targetTerm": "Spring 2029",
  "targetMode": "earliest",
  "creditCap": 15,
  "summer": false,
  "locks": [
    {
      "courseCode": "COP3530",
      "term": "Fall 2027"
    }
  ],
  "prefer": ["ENC2210"],
  "removed": ["COP3530"]
}
```

Response:

```json
{
  "status": "feasible",
  "program": {
    "id": "ugeng-cps_bscs",
    "name": "Computer Science"
  },
  "targetTerm": "Spring 2029",
  "terms": [
    {
      "term": "Fall 2027",
      "credits": 13,
      "creditCap": 13,
      "summer": false,
      "courses": [
        {
          "courseCode": "COP3530",
          "label": "COP 3530",
          "title": "Data Structures and Algorithm",
          "credits": 3,
          "why": "locked",
          "fills": [
            "Major Core"
          ],
          "locked": true,
          "offering": "confirmed",
          "deadline": "Spring 2028",
          "notes": [],
          "unlocks": 8,
          "options": [],
          "takeWith": [],
          "removable": true,
          "blockedBy": [],
          "requirement": "Computing Core"
        }
      ]
    }
  ],
  "blockers": [],
  "unplaced": [],
  "assumptions": [
    "Every current and planned course is assumed passed."
  ],
  "issues": [
    {
      "severity": "warning",
      "message": "Whether CIS 4301 is offered in that term isn't confirmed.",
      "term": null
    }
  ],
  "notIncluded": [
    "Free electives: you may need more courses to reach your program's total credits."
  ],
  "credits": {
    "planned": 72,
    "earned": 31,
    "inProgress": 13
  },
  "targetMode": "earliest",
  "load": 15,
  "earliestTerm": "Spring 2029",
  "suggestions": null,
  "room": 12,
  "checks": [
    {
      "code": "placeholder",
      "severity": "info",
      "message": "9 credits: Interdisciplinary electives",
      "term": null,
      "courseCodes": []
    }
  ]
}
```

Per course: `unlocks` is how many later planned courses need it first; `options` are other courses that fill the same requirement (for Swap); `takeWith` lists corequisites in the same term; `removable` is true for every course but one the student is registered for (Remove adds it to `removed`); `blockedBy` lists removed courses it needs first, directly or through another planned course (an alternative still in the plan clears it). `requirement` is what it counts toward, by the requirement's own name ("Major Electives"; a second program's name goes first), or "Prerequisite", "Corequisite" or "Your pick". Offering notes ("not confirmed") are left off courses; the assumptions say it once.

`shared` (null unless a second program fills hours the major describes in words): `{ "credits": 12, "requirement": "Interdisciplinary Electives", "needsApproval": false }`.

`programs` lists every program the plan covers, primary first, each with `declared: true` when it's the student's own major (a plan from New plan may leave it out). `adds` is the same list without the declared major.

`breakdown` is the plan by requirement, for the Breakdown view:

```json
{
  "programs": [
    {
      "id": "ugeng-cps_bscs", "name": "Computer Science", "kind": "major",
      "credits": { "needed": 115, "done": 31, "inProgress": 13, "planned": 68 },
      "areas": [
        {
          "kind": "major",
          "requirements": [
            {
              "id": "ugeng-cps_bscs/major-core", "name": "Major Core",
              "needed": { "credits": 25, "courses": 9 }, "done": 4, "inProgress": 4, "planned": 14,
              "status": "short", "short": 3, "note": null,
              "courses": [{ "courseCode": "COP3503C", "label": "COP 3503C", "credits": 4, "state": "done", "term": "Spring 2026" }],
              "removed": ["COP3530"]
            }
          ]
        }
      ]
    }
  ],
  "genEd": [],
  "tracking": [{ "programId": "ugeng-cps_bscs", "programName": "Computer Science", "nextDeadline": "3-2", "milestones": [] }],
  "removedElsewhere": []
}
```

Done and in-progress credits are the audit's; `planned` sums the plan's courses in that requirement's slots. `status`: `done` (the audit says so), `covered` (done, in progress and planned reach what's needed), `short` (`short` credits nothing covers), `unknown` (the requirement's credits aren't stated). `areas` splits a program's own requirements into `major` and `college` (CLAS foreign language). `genEd` is UF Gen Ed merged across the plan's programs, each area once at the most any program asks. `tracking` is each program's Critical Tracking milestones (as `/api/tracking`) with `plannedIn`: the plan's courses due by that milestone, and `late` when planned after it. `removedElsewhere` lists removed courses that filled no requirement, so they can be put back.

`suggestions` (when `status` is `infeasible`): `earliestTerm` that fits at this load, the smallest `loadForTarget` that fits the graduation term, and whether turning on `summer` would. `room` is the credits still free in fall and spring terms at this load, for electives or a minor. `checks` holds every blocker, issue and assumption with the engine's reason code, for grouping. `blockers`, `issues` and `assumptions` stay for the advisor.

### PUT /api/plan

Saves the choices and courses. `version` is the saved plan's (0 for the first).
Errors: 401, 500, 400, 404, 409.

Request:

```json
{
  "version": 0,
  "targetTerm": "Spring 2029",
  "targetMode": "earliest",
  "creditCap": 15,
  "summer": false,
  "prefer": [],
  "locks": [
    {
      "courseCode": "COP3530",
      "term": "Spring 2027"
    }
  ]
}
```

Response: same shape as GET /api/plan. With `targetMode: "earliest"` the saved `target_graduation` is the term the plan worked out.

### POST /api/plan/estimate

For the New plan page: the credits each program adds on top of the ones before it, in the order sent. Saves nothing. Body `{ "programIds": ["ugeng-cps_bscs", "uglas-mat_umn"] }` (1 to 6 catalog ids).
Errors: 401, 400 (none, too many, or not in the catalog), 404 (no profile), 429 (over 30 calls a minute for one student), 500.

```json
{
  "programs": [
    { "id": "ugeng-cps_bscs", "name": "Computer Science", "kind": "major", "adds": 76, "blockers": 0 },
    { "id": "uglas-mat_umn", "name": "Mathematics", "kind": "minor", "adds": 9, "blockers": 0 }
  ],
  "total": 85
}
```

The planner runs once per prefix of the list (8 years ahead, no credit limit that matters), so a course two programs share counts once and prerequisites still needed are included; `adds` is the difference each program makes, as it comes out (it can be below zero when a program changes which options the planner picks for the others), and they add up to `total` exactly. It's an estimate: hours a minor's courses fill in the major are only shared once the plan is built, and the same list can total a few credits differently in another order.

Unknown stays unknown: when the planner can't place every course at a step (it leaves courses or requirement slots unplaced even with 8 years), its planned total is only a floor, so that program's `adds` and every later program's are `null`, and `total` is `null` when the last step is unfinished. `blockers` is how many problems the planner reported at that step (a Critical Tracking milestone already missed, for example); with any, show `adds` as approximate.

The planner is the cost, so the answer is cached per student, record version and program list for 60 seconds, and a student gets 30 calls a minute (429 `QUOTA_EXCEEDED` after). Both are per server instance, in memory (`lib/server/rate-limit.ts`): they stop a loop or a stuck client, not a determined attacker.

### POST /api/plan/move

Everywhere one planned course could go, for move mode. Saves nothing. Body: the plan request (with `hold`) plus `courseCode`.
Errors: 401, 400 (bad code, or not in the plan), 404, 500.

```json
{
  "options": [
    { "term": "Spring 2027", "current": false, "ok": false, "reason": "16 credits there, over your 15-credit limit.", "issues": ["16 credits there, over your 15-credit limit."], "graduation": null, "delayed": 0, "locks": [{ "courseCode": "PHI3681", "term": "Spring 2027" }] },
    { "term": "Fall 2027", "current": true, "ok": true, "reason": null, "issues": [], "graduation": "Spring 2029", "delayed": 0, "locks": [] },
    { "term": "Spring 2028", "current": false, "ok": true, "reason": null, "issues": [], "graduation": null, "delayed": 0, "locks": [{ "courseCode": "PHI3681", "term": "Spring 2028" }] }
  ],
  "swaps": [
    { "courseCode": "MAS3114", "term": "Spring 2027", "ok": true, "issues": [], "locks": [{ "courseCode": "PHI3681", "term": "Spring 2027" }, { "courseCode": "MAS3114", "term": "Fall 2027" }] },
    { "courseCode": "CEN3031", "term": "Spring 2028", "ok": false, "issues": ["CEN 3031's prerequisites won't be done by then: COP 3530."], "locks": [{ "courseCode": "PHI3681", "term": "Spring 2028" }, { "courseCode": "CEN3031", "term": "Fall 2027" }] }
  ]
}
```

`options` are the plan's terms (adding the course there); `swaps` are the planned classes in other terms it could trade places with. Each is checked by changing the plan as it stands and validating that once (`engine.validatePlan`), not by planning again: one plan build plus one quick check per choice. Everything can be picked. `issues` lists only what the change would newly break (prerequisites not done, over the credit limit, later courses that need it first, Critical Tracking, a lab apart from its class); `ok` is `issues` being empty, shown as an outlined spot. `locks` is exactly what to pin for that choice, with labs travelling with their class; the client saves those locks with everything else in `hold`. `reason`, `graduation` and `delayed` remain for older clients.

`keeps` (only when present) lists courses already in that term that are taken with this one (a lab and its class); they're in `locks` too.

### POST /api/plan/add

Body `{ "courseCode": "STA3032", "term": "Spring 2027" }`, from the Recommendations page. Adds the course to the student's saved choices as a lock in that term (starting from the defaults when nothing is saved), keeps their other choices, and asks the planner again. It saves only if the course lands in that term with no error for it; otherwise nothing changes and the message gives the planner's reason (e.g. "Prerequisite not met: …"). Warnings, such as prerequisites the catalog can't be read for, don't block it; the plan shows them. Returns the plan as `GET /api/plan` does.
Errors: 401, 400 (bad course or term, or it can't go there), 404 (no profile or major), 409, 500.

### POST /api/plan/validate

Checks a hand-made plan.
Errors: 401, 500, 400, 404.

Request:

```json
{
  "terms": [
    {
      "term": "Spring 2027",
      "courses": [
        "COP3530"
      ]
    }
  ]
}
```

Response:

```json
{
  "valid": false,
  "issues": [
    {
      "severity": "error",
      "message": "…",
      "term": "Spring 2027"
    }
  ]
}
```

### POST /api/what-if

Another program on a copy of the record, planned with the student's own choices; nothing is saved. `mode: "add"` takes a minor or second major on top (keeping the student's pins); `"switch"` (the default) replaces the major. The scenario is held to the current plan's graduation term at the same load, so `fit.fits` answers "does it fit". Minors come from `GET /api/programs?kind=minor` (also `certificate`; majors by default).
Errors: 401, 500, 400 (unknown program, or adding one the student already has), 404.

Request:

```json
{
  "programId": "uglas-mat_umn",
  "mode": "add",
  "targetTerm": "Spring 2029",
  "targetMode": "earliest",
  "creditCap": 15,
  "summer": false,
  "locks": []
}
```

Response (abridged; `currentPlan` and `scenarioPlan` are plan views as above):

```json
{
  "mode": "add",
  "fit": {
    "programName": "Mathematics",
    "kind": "minor",
    "extraCredits": 11,
    "room": 12,
    "fits": false,
    "by": "Spring 2029",
    "suggestions": { "earliestTerm": "Fall 2029", "loadForTarget": 16, "summer": true }
  },
  "baseline": [
    {
      "programId": "ugeng-cps_bscs",
      "name": "Computer Science",
      "status": "not_met",
      "completedCredits": 31,
      "inProgressCredits": 13,
      "remainingCredits": 76,
      "requirements": {
        "met": 4,
        "inProgress": 2,
        "notMet": 7,
        "unknown": 2
      }
    }
  ],
  "scenario": [
    {
      "programId": "uglas-soc_ba",
      "name": "Sociology",
      "status": "unknown",
      "completedCredits": 31,
      "inProgressCredits": 13,
      "remainingCredits": null,
      "requirements": {
        "met": 4,
        "inProgress": 2,
        "notMet": 7,
        "unknown": 2
      }
    }
  ],
  "currentPlan": {
    "status": "feasible",
    "program": {
      "id": "ugeng-cps_bscs",
      "name": "Computer Science"
    },
    "targetTerm": "Spring 2029",
    "terms": [
      {
        "term": "Spring 2027",
        "credits": 6,
        "creditCap": 15,
        "courses": [
          {
            "courseCode": "COP3530",
            "label": "COP 3530",
            "title": "Data Structures and Algorithm",
            "credits": 3,
            "why": "tracking",
            "fills": [
              "Major Core"
            ],
            "locked": false,
            "offering": "confirmed",
            "deadline": "Fall 2028",
            "notes": []
          }
        ]
      }
    ],
    "blockers": [],
    "unplaced": [],
    "assumptions": [
      "Every current and planned course is assumed passed."
    ],
    "issues": [
      {
        "severity": "warning",
        "message": "Whether CIS 4301 is offered in that term isn't confirmed.",
        "term": null
      }
    ],
    "notIncluded": [
      "Free electives: you may need more courses to reach your program's total credits."
    ],
    "credits": {
      "planned": 18,
      "earned": 31,
      "inProgress": 13
    }
  },
  "scenarioPlan": {
    "status": "feasible",
    "program": {
      "id": "uglas-soc_ba",
      "name": "Sociology"
    },
    "targetTerm": "Spring 2029",
    "terms": [
      {
        "term": "Spring 2027",
        "credits": 6,
        "creditCap": 15,
        "courses": [
          {
            "courseCode": "COP3530",
            "label": "COP 3530",
            "title": "Data Structures and Algorithm",
            "credits": 3,
            "why": "tracking",
            "fills": [
              "Major Core"
            ],
            "locked": false,
            "offering": "confirmed",
            "deadline": "Fall 2028",
            "notes": []
          }
        ]
      }
    ],
    "blockers": [],
    "unplaced": [],
    "assumptions": [
      "Every current and planned course is assumed passed."
    ],
    "issues": [
      {
        "severity": "warning",
        "message": "Whether CIS 4301 is offered in that term isn't confirmed.",
        "term": null
      }
    ],
    "notIncluded": [
      "Free electives: you may need more courses to reach your program's total credits."
    ],
    "credits": {
      "planned": 18,
      "earned": 31,
      "inProgress": 13
    }
  },
  "coursesAdded": [
    "PSY 2012"
  ],
  "coursesDropped": [
    "COP 4600"
  ],
  "caveats": [
    "Credits still needed are unknown where a requirement doesn't state them."
  ]
}
```

### GET /api/recommendations

Local issue-51 addition: each result now also projects `components` (the scorer's weighted contributions before normalization) and `diversityPenalty` (its exact diversity deduction). These do not replace `score` or `adjustedScore`, and component values need not sum to the normalized score. See `docs/recommendations/advisor-output-contract.md`; no ranking weights or feedback storage contracts change.

Up to 20 ranked courses for the next fall or spring. The academic engine filters (ineligible, held,
registered, unscheduled, and anything it can't confirm are left out; so are courses in the main plan), then dismissed courses are
removed and the scorer (`scoring_v11`, or `scoring_v12` below) ranks the rest, listing individually arranged courses (independent study, research, internships, co-ops; `versions.arranged`) after regular ones. Writes nothing: the page logs what it shows through
`POST /api/recommendations/events`, using `requestId` for the "shown" events.

Survey answers are the newest `/api/survey` submission. Interests are matched against
`subject_default` course tags (`data/recommendations/course-tags-v1.json`). `interestMatching` is
true when the student picked interests; `lowerInterestIgnored` is true when they marked topics of
less interest, which has no effect until reviewed tags exist. Reasons name interests by id.
`capture` (list and each result) is what the ranker was given; the page copies it into the
`context.snapshot` of "shown" events for offline evaluation.

Unless `RECOMMENDATIONS_SEMANTIC_INTERESTS` turns it off, and while the vector artifact is
usable (see `docs/recommendations/scoring-baseline.md`), a list for a student with picked
interests blends a small share of embedding similarity into the tag match: `versions.scoring` is
`scoring_v12`, `versions.vectors` names the artifact (null otherwise), `capture.featureVersion` is
`features_v3`, and each result's `capture` has `similarity` (`{ "interest", "value" }` or null).
These matches are not reviewed by a person.
Errors: 401, 404 (no profile), 500.

Response:

```json
{
  "requestId": "3f1b8c2e-9a44-4d5e-8b1a-0c9f7e6d5a41",
  "targetTerm": "Spring 2027",
  "results": [
    {
      "capture": {
        "level": "advanced",
        "tags": [{ "interest": "programming_software", "source": "subject_default" }],
        "features": { "interest_overlap": 0, "fills_requirement": 1, "level_match": 0 }
      },
      "rank": 1,
      "courseCode": "COP3530",
      "title": "Data Structures and Algorithm",
      "credits": {
        "min": 3,
        "max": 3
      },
      "eligibility": "conditional",
      "evidence": {
        "requisites": [
          "Prerequisite: COP 3503C and COT 3100 with minimum grades of C."
        ],
        "notes": [
          "COP 3503C is in progress."
        ]
      },
      "offering": {
        "status": "confirmed",
        "message": "In the published Spring 2027 Schedule of Courses."
      },
      "slot": {
        "fillsRequirement": "yes",
        "fillsMajorSlot": "yes",
        "requirements": [
          {
            "programName": "Computer Science",
            "name": "Core courses",
            "major": true,
            "status": "open"
          }
        ]
      },
      "reasons": [
        "Counts toward a requirement"
      ],
      "score": 1,
      "adjustedScore": 1
    }
  ],
  "versions": {
    "scoring": "scoring_v11",
    "survey": null,
    "interestList": "interests_v1",
    "tags": "tags_v1",
    "arranged": "arranged_v1",
    "vectors": null,
    "engine": "<engine version>",
    "contract": "0.2.0",
    "data": "<data hash>",
    "catalogYear": "2026-2027",
    "record": "3"
  },
  "survey": "none",
  "interestMatching": false,
  "lowerInterestIgnored": false,
  "capture": { "survey": {}, "candidates": 393, "featureVersion": "features_v1" },
  "requirementProgress": true,
  "excluded": {
    "dismissed": 0,
    "needsCheck": 2
  },
  "caveats": []
}
```

### POST /api/recommendations/events

Up to 100 events. Resending a requestId adds nothing. `context` is small and holds no personal data.
Errors: 401, 500, 400, 404.

Request:

```json
{
  "requestId": "3f1b8c2e-9a44-4d5e-8b1a-0c9f7e6d5a41",
  "scoringVersion": "scoring_v1",
  "surveyVersion": "survey_v1",
  "interestListVersion": "interests_v1",
  "events": [
    {
      "courseCode": "COP3530",
      "event": "shown",
      "position": 1
    }
  ]
}
```

Response:

```json
null
```

### GET /api/recommendations/dismissed

Courses whose latest feedback is not_interested.
Errors: 401, 500.

Response:

```json
{
  "courseCodes": [
    "STA2023"
  ]
}
```

### GET /api/recommendations/liked

Courses whose latest feedback is liked (a later disliked or not_interested takes it back), with catalog title and credits.
Errors: 401, 500.

Response:

```json
{
  "courses": [
    {
      "courseCode": "COP3530",
      "title": "Data Structures and Algorithm",
      "credits": { "min": 3, "max": 3 }
    }
  ]
}
```

### GET /api/conversations

Newest first, up to 100.
Errors: 401, 500.

Response:

```json
[
  {
    "id": "conversation-1",
    "title": "Next semester",
    "createdAt": "2026-11-29T13:07:37.141Z",
    "updatedAt": "2026-11-29T13:07:37.141Z"
  }
]
```

### POST /api/conversations

201.
Errors: 401, 500, 400, 404.

Request:

```json
{
  "title": "Next semester"
}
```

Response:

```json
{
  "id": "conversation-1",
  "title": "Next semester",
  "createdAt": "2026-11-29T13:07:37.141Z",
  "updatedAt": "2026-11-29T13:07:37.141Z"
}
```

### PATCH /api/conversations/:id

Renames the student's own conversation (1 to 120 characters).
Errors: 401, 500, 400, 404.

Request:

```json
{
  "title": "Minor in statistics"
}
```

Response: the conversation, as in `GET /api/conversations`.

### DELETE /api/conversations/:id

Deletes the student's own conversation and its messages. The daily AI limit is counted separately, so it isn't reset.
Errors: 401, 500, 404.

Response:

```json
null
```

### GET /api/conversations/:id/messages

The newest 50, oldest first.
Errors: 401, 500, 404.

Response:

```json
[
  {
    "id": "message-1",
    "role": "user",
    "content": "What should I take next?",
    "sources": null,
    "createdAt": "2026-11-29T13:07:37.142Z"
  }
]
```

### POST /api/conversations/:id/messages

Adds the student's message only and gets no answer. The advisor page uses `/reply` below.
Errors: 401, 500, 400, 404.

Request:

```json
{
  "content": "What should I take next?"
}
```

Response: the saved message (201).

### POST /api/conversations/:id/reply

Saves the question (1 to 1000 characters) and the advisor's answer to it, and returns both (201). Setup and limits: [advisor/setup.md](advisor/setup.md).
Errors: 401, 500, 400 (fieldErrors.content), 404, 429.

A reached usage limit or an AI failure is not an error: the answer uses service/engine facts and `sources.notice` says why (`no_key`, `quota`, `usage_check`, `timeout`, `provider_quota`, `provider_error`, `validation`, `stale`). Academic statuses remain the engine's; other read-only facts come from the existing course, schedule and recommendation services. `content` never contains model-written prose. `sources.kind` is `ai` (the AI picked and ordered the facts), `engine` (no AI) or `unknown`. New checked answers may include `sources.evidence` with input versions and opaque hashes for relevant plan, recommendation preferences and schedules; older messages need not have it.

More than 10 questions a minute from one student returns 429 QUOTA_EXCEEDED, with or without AI.

Request:

```json
{
  "content": "Am I on track?"
}
```

Response:

```json
{
  "question": {
    "id": "message-1",
    "role": "user",
    "content": "Am I on track?",
    "sources": null,
    "createdAt": "2026-11-29T13:07:37.142Z"
  },
  "answer": {
    "id": "message-2",
    "role": "assistant",
    "content": "- Next Critical Tracking deadline, semester 3, due by Fall 2026: ...",
    "sources": {
      "version": 1,
      "kind": "engine",
      "notice": "no_key",
      "sources": [
        {
          "label": "UF Catalog: Computer Science (B.S.)",
          "url": "https://catalog.ufl.edu/UGRD/colleges-schools/UGLAS/CSC_BS/",
          "fetchedAt": "2026-10-04T01:40:28Z"
        }
      ],
      "recordVersion": 1
    },
    "createdAt": "2026-11-29T13:07:39.001Z"
  }
}
```


## Learned recommendation serving and signed events

`GET /api/recommendations` additionally returns `versions.model` (served artifact or null), `versions.experiment` (`{id, cohort: "model" | "holdback"}` or null), `versions.modelFallback` (reason or null), and optional opaque `provenance`. A model is off until a separately approved registry promotion. Baseline and fallback keep their baseline scores; learned scores are logistic outputs, not calibrated confidence. Baseline score components are absent on learned results.

Each result may also have `reasonSource`. Consumers must preserve its meaning:

| `reasonSource` | Meaning and display |
| --- | --- |
| `"model"` | `reasons` are server-rendered model ranking reasons, each supported by a true engine/survey fact and a positive model contribution. |
| `"course_facts"` | `reasons` are checked engine facts. Label them **Course facts**, and explain that they do not explain the model rank. They describe the eligibility check (including current-course conditions), requirement contribution only when confirmed, and any arranged-course notice. |
| Missing | Baseline or older response; retain the existing baseline reason display. |

Per-course explanation fallback keeps the model's scores, order, `versions.model`
and cohort. It does not blend in baseline scores or set `versions.modelFallback`.
For example, a learned result can include:

```json
{
  "reasonSource": "course_facts",
  "reasons": ["Prerequisite check depends on passing your current courses"]
}
```

The advisor uses the same distinction. No event schema changes are needed;
learned-served lists remain excluded from baseline-only training even when all
courses show course facts. `components` and `diversityPenalty` remain absent on
learned results, including course-fact rows.

The existing event helper carries `provenance`, `modelVersion`, `experiment`, and `modelFallback` on every batch. Keep these from the original displayed list, including on later feedback/retry, not from current settings. Contexts/positions/courses are authenticated by the receipt. Invalid, altered, cross-owner, expired or missing-required provenance returns 400 before writes. With a signing key configured, old unsigned lists need refresh. The server persists original record/model/cohort values and a verification flag; null model alone cannot identify trusted baseline data. Deploy the additive migration before this event code. See `docs/ml/model-serving.md` for exact columns, rollout, export integration and promotion.
