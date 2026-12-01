import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createAcademicEngine } from "..";
import { loadCatalog } from "../catalog/load";
import type { AcademicRecord, Term } from "../schemas";

/**
 * Issue #20: hand-worked fixtures 004 to 009 (Computer Science BS, Finance
 * BSBA, Statistics minor). The expected values were derived from the CSVs
 * before the engine ran; the arithmetic is in
 * examples/fixtures/README-004-009.md.
 *
 * The "findings" block at the end holds the cases where the catalog's own
 * wording and the first run's answer differed. Fixed ones are normal tests,
 * with a check that the fix doesn't overreach; the ones still open are
 * `it.fails`, and open questions are `it.todo`.
 */

const DIR = join(__dirname, "..", "examples", "fixtures");
const catalog = loadCatalog(join(__dirname, "..", "..", "..", "data"));
const engine = createAcademicEngine(catalog);
const read = (f: string): unknown => JSON.parse(readFileSync(join(DIR, f), "utf8"));

type RequirementCase = { status: string; applied: string[]; pending: string[]; remainingTotal?: number; reasonCodes?: string[] };
type TrackingCase = { currentSemester: number; status: string; milestones: Record<string, string>; nextDeadline: unknown };
type Expected = {
  record: string;
  summary: string;
  audit: Record<string, { overallStatus: string; totals: Record<string, number | null>; requirements: Record<string, RequirementCase>; unapplied: string[] }>;
  student: {
    credits: { earned: number; inProgress: number };
    gpa: { uf_cumulative: number; gradePoints: number; gpaHours: number };
    sharedCourses: string[];
    unknownKeys: string[];
  };
  tracking: { untracked?: string[] } & Record<string, TrackingCase | string[] | undefined>;
  eligibility: { course: string; term: Term; status: string; taken: string; offering: string }[];
};

const NAMES = ["student-004", "student-005", "student-006", "student-007", "student-008", "student-009"];

for (const name of NAMES) {
  const expected = read(`${name}.expected.json`) as Expected;
  const record = read(expected.record);

  describe(`${name}: ${expected.summary.split(":")[0]}`, () => {
    const audit = engine.audit(record);

    it("audit", () => {
      expect(audit.programs.map((p) => p.programId)).toEqual(Object.keys(expected.audit));
      for (const [pid, want] of Object.entries(expected.audit)) {
        const a = audit.programs.find((p) => p.programId === pid)!;
        expect(a.overallStatus, pid).toBe(want.overallStatus);
        expect({
          required: a.totals.required.credits,
          completed: a.totals.completed.credits,
          inProgress: a.totals.inProgress.credits,
          remaining: a.totals.remaining.credits,
        }).toEqual(want.totals);
        // Every requirement group of the program has a hand-worked answer.
        expect(a.requirements.map((r) => r.requirementKey).sort()).toEqual(Object.keys(want.requirements).sort());
        for (const [key, w] of Object.entries(want.requirements)) {
          const r = a.requirements.find((x) => x.requirementKey === key)!;
          expect(r.status, key).toBe(w.status);
          expect(r.appliedCourses.map((c) => c.courseId), key).toEqual(w.applied);
          expect(r.pendingCourses.map((c) => c.courseId), key).toEqual(w.pending);
          if (w.remainingTotal !== undefined) expect(r.remainingOptions.total, key).toBe(w.remainingTotal);
          for (const code of w.reasonCodes ?? []) expect(r.reasons.map((x) => x.code), key).toContain(code);
        }
        expect(a.unappliedCourses.map((c) => c.courseId).sort()).toEqual([...want.unapplied].sort());
      }
    });

    it("credits, GPA, shared courses, unknowns", () => {
      const s = expected.student;
      expect(audit.credits).toEqual(s.credits);
      const gpa = audit.gpa.find((g) => g.kind === "uf_cumulative")!;
      expect(gpa.value).toBe(s.gpa.uf_cumulative);
      expect(gpa.gradePoints).toBeCloseTo(s.gpa.gradePoints, 9);
      expect(gpa.gpaHours).toBe(s.gpa.gpaHours);
      expect(audit.sharedCourses.map((c) => c.courseId)).toEqual(s.sharedCourses);
      expect(audit.unknowns.map((u) => u.requirementKey)).toEqual(s.unknownKeys);
    });

    it("tracking", () => {
      const t = engine.tracking(record);
      const { untracked, ...programs } = expected.tracking;
      if (untracked) expect(t.untracked.map((u) => u.programId)).toEqual(untracked);
      expect(t.programs.map((p) => p.programId)).toEqual(Object.keys(programs));
      for (const [pid, w] of Object.entries(programs)) {
        const want = w as TrackingCase;
        const p = t.programs.find((x) => x.programId === pid)!;
        expect(p.currentSemester).toBe(want.currentSemester);
        expect(p.status).toBe(want.status);
        for (const [i, status] of Object.entries(want.milestones))
          expect(p.milestones[Number(i)].status, `milestone ${i}: ${p.milestones[Number(i)].rawText}`).toBe(status);
        expect(p.nextDeadline).toEqual(want.nextDeadline);
      }
    });

    it("eligibility", () => {
      const got = expected.eligibility.map((w) => {
        const e = engine.eligibility(record, w.course, w.term);
        return [w.course, e.status, e.taken.status, e.offering.status];
      });
      expect(got).toEqual(expected.eligibility.map((w) => [w.course, w.status, w.taken, w.offering]));
    });
  });
}

describe("findings from the fixtures (issue #20)", () => {
  const spring: Term = { season: "spring", year: 2027 };
  const load = (n: string) => read(`student-${n}.record.json`) as AcademicRecord;
  const passed = (attemptId: string, courseId: string, credits: number): AcademicRecord["attempts"][number] => ({
    attemptId,
    courseId,
    status: "completed",
    grade: "B",
    credits,
    source: "uf",
    term: { season: "spring", year: 2026 },
  });

  // The inputs of the findings below. A normal test checks them, because an
  // it.fails stays green when anything in it throws.
  const withMas4105 = () => {
    const r = load("009");
    r.attempts.push(passed("z1", "mas4105", 4));
    return r;
  };
  const apStatsThreeOnly = () => {
    const r = load("008");
    r.attempts = [];
    r.examCredits = r.examCredits.filter((e) => e.awardId === "ap-statistics-3-5");
    return r;
  };
  const mixedPhysics = () => {
    const r = load("004");
    r.attempts = [passed("z1", "phy2048", 3), passed("z2", "phy2053l", 1)];
    return r;
  };
  const OTHER_CISE = ["cap4770", "cnt4007", "cis4930"];
  const otherCiseElectives = () => {
    const r = load("005");
    r.attempts = r.attempts.filter((a) => !["eel3701c", "eel4744c", "cis4905"].includes(a.courseId));
    r.attempts.push(...OTHER_CISE.map((id, i) => passed(`z${i + 1}`, id, 3)));
    return r;
  };
  const csRow = (r: AcademicRecord, key: string) =>
    engine.auditProgram(r, "uglas-csc_bs").requirements.find((x) => x.requirementKey === key);
  // The career readiness rows the degree waits on, as the audit reports them.
  const CAREER = ["career-readiness-requirement", "explore", "enrich", "apply", "advance"];
  const careerCredits = () =>
    engine
      .auditProgram(load("007"), "ugbus-fin_bsba")
      .requirements.filter((r) => r.countsTowardDegree && CAREER.includes(r.requirementKey))
      .reduce((s, r) => s + (r.required.credits ?? 0), 0);

  it("preconditions: the findings' inputs are what they claim to be", () => {
    const held = (r: AcademicRecord) => r.attempts.map((a) => a.courseId);
    for (const id of ["sta4241", "cop4600", "sta3100", "mas4105", ...OTHER_CISE])
      expect(catalog.courses[id], id).toBeDefined();

    expect(held(withMas4105())).toEqual(expect.arrayContaining(["mas4105", "sta4210", "sta4322"]));
    expect(held(withMas4105())).not.toContain("mas3114");
    expect(held(load("005"))).toEqual(expect.arrayContaining(["cda3101", "cop3530"]));
    expect(apStatsThreeOnly().examCredits.map((e) => [e.courseIds, e.score])).toEqual([[["sta2023"], 3]]);
    // Each of these throws on a malformed record.
    expect(() => engine.eligibility(withMas4105(), "sta4241", spring)).not.toThrow();
    expect(() => engine.eligibility(load("005"), "cop4600", spring)).not.toThrow();
    expect(() => engine.eligibility(apStatsThreeOnly(), "sta3100", spring)).not.toThrow();

    expect(csRow(mixedPhysics(), "select-one")).toBeDefined();
    expect(csRow(otherCiseElectives(), "required-major-electives")).toBeDefined();
    // At least the header's 6 credits are found, double counted or not.
    expect(careerCredits()).toBeGreaterThanOrEqual(6);
  });

  // data/catalog/requisites.csv, sta4241: "STA 4322 and STA 4210 and
  // ( MAS 3114 or 4105 )." Fixed in the requisite parser: a bare number takes
  // the subject before it.
  it("STA 4241: MAS 4105 satisfies 'MAS 3114 or 4105'", () => {
    expect(engine.eligibility(withMas4105(), "sta4241", spring).status).toBe("eligible");
  });

  // cop4600: "CDA 3101 and COP 3530 ; knowledge of C or C++ recommended."
  // Fixed in the requisite parser: an advice-only clause is not a requirement.
  // Student 005 holds both real prerequisites.
  it("COP 4600: a 'recommended' note is not a prerequisite", () => {
    expect(engine.eligibility(load("005"), "cop4600", spring).status).toBe("eligible");
    const withoutStructures = load("005");
    withoutStructures.attempts = withoutStructures.attempts.filter((a) => a.courseId !== "cop3530");
    expect(engine.eligibility(withoutStructures, "cop4600", spring).status).toBe("not_eligible");
  });

  // sta3100: "STA 2023 with a minimum grade of B or ( STA 3024 or STA 3032
  // with a minimum grade of B-) or (AP statistics score of 4 or 5)." AP score
  // 3 grants STA 2023 (exam_credit/awards.csv), and exam credit used to meet
  // any minimum grade, so a 3 read as eligible. The sentence names its own
  // exam score, so that score decides: the parser reads "AP statistics score
  // of 4 or 5" as an exam leaf, and in that sentence STA 2023's B is met by a
  // grade only.
  it("STA 3100: AP Statistics needs the 4 or 5 the prerequisite names", () => {
    expect(engine.eligibility(apStatsThreeOnly(), "sta3100", spring).status).toBe("not_eligible");
    const four = apStatsThreeOnly();
    four.examCredits[0].score = 4;
    expect(engine.eligibility(four, "sta3100", spring).status).toBe("eligible");
    // A real B in STA 2023 still counts, and a C doesn't.
    const graded = apStatsThreeOnly();
    graded.examCredits = [];
    graded.attempts = [passed("z1", "sta2023", 3)];
    expect(engine.eligibility(graded, "sta3100", spring).status).toBe("eligible");
    graded.attempts[0].grade = "C";
    expect(engine.eligibility(graded, "sta3100", spring).status).toBe("not_eligible");
  });

  // Where a requisite names no exam score, exam credit for a course still
  // meets its minimum grade: STA 2023 from AP 3 meets ALS 3200C's "( BSC 2891
  // or STA 2023 or STA 3032 or EEL 3872 ) with minimum grades of C".
  it("exam credit still meets a minimum grade where the requisite names no exam score", () => {
    const tree = JSON.stringify(catalog.courses.als3200c.prerequisite?.tree);
    expect(tree).toContain('{"type":"course","course_id":"sta2023","min_grade":"C"}');
    expect(tree).not.toContain('"type":"exam"');
    expect(engine.eligibility(apStatsThreeOnly(), "als3200c", spring).status).toBe("eligible");
  });

  // uglas-csc_bs "select-one" was a 4-credit pool over PHY 2048, 2048L, 2053,
  // 2053L. The model plan on the same page prints lecture + lab options; the
  // data now carries them (scraper: bundle_plan_options).
  it("CS physics: PHY 2048 with the PHY 2053 lab is not one of the choices", () => {
    expect(csRow(mixedPhysics(), "select-one")!.status).toBe("not_satisfied");
    const pair = mixedPhysics();
    pair.attempts = [passed("z1", "phy2053", 4), passed("z2", "phy2053l", 1)];
    expect(csRow(pair, "select-one")!.status).toBe("satisfied");
    pair.attempts.pop(); // the lecture alone has the credits, not the lab
    expect(csRow(pair, "select-one")!.status).toBe("not_satisfied");
  });

  // ugbus-fin_bsba: the 6-credit "Career Readiness Requirement" header says
  // "complete the minimum number of required credits in all four phases", and
  // explore 1 + enrich 2 + apply 1 + advance 2 are those same 6 credits. The
  // header is now in section "options": shown, not counted.
  it("Finance: career readiness credits are required once, not twice", () => {
    expect(careerCredits()).toBe(6);
  });

  // uglas-csc_bs electives also accept "Any 4000-level or higher CISE course,
  // beyond the Core Requirements". That was prose the engine couldn't match, so
  // 9 credits of such courses read as not_satisfied. The data now lists them
  // (scraper/program_overrides/uglas-csc_bs.json: the catalog's CISE
  // department, 4000 and up, minus the program's core rows), so the row is
  // satisfied, and the prose is gone rather than guessed at by the engine.
  it("CS electives: 4000-level CISE courses beyond the core count", () => {
    const row = csRow(otherCiseElectives(), "required-major-electives")!;
    expect(row.status).toBe("satisfied");
    expect(row.appliedCourses.map((c) => c.courseId).sort()).toEqual([...OTHER_CISE].sort());
    // Not every course counts: a 3000-level CISE course and a 4000-level course
    // of another department leave the row short.
    const short = load("005");
    short.attempts = short.attempts.filter((a) => !["eel3701c", "eel4744c", "cis4905"].includes(a.courseId));
    short.attempts.push(passed("z1", "cap3027", 3), passed("z2", "mas4105", 4), passed("z3", "cap4770", 3));
    expect(csRow(short, "required-major-electives")!.status).toBe("not_satisfied");
  });

  // ugbus-fin_bsba: "Professional Communication Course / Select one" prints no
  // credits, and the page's "Total Credits 65" leaves it out (32 + 20 + 7 + 6).
  // A requirement measured only in courses adds 0 credits to the totals, so
  // the total is the page's 65 plus 24 of gen ed, not unknown.
  it("Finance: the communication course is required, but adds no credits to the total", () => {
    const a = engine.auditProgram(load("007"), "ugbus-fin_bsba");
    const row = a.requirements.find((r) => r.requirementKey === "professional-communication-course")!;
    expect(row.required).toEqual({ credits: null, courses: 1 });
    expect(a.totals.required.credits).toBe(89);
    const major = a.requirements.filter((r) => r.countsTowardDegree && r.section === "major");
    expect(major.reduce((s, r) => s + (r.required.credits ?? 0), 0)).toBe(65);
  });

  // 004 holds PHY 2048 and 2048L, which fill both a major row and gen ed
  // natural science: the courses come to 26 credits, and so does the total.
  it("a course that fills two requirements counts once in the totals", () => {
    const a = engine.auditProgram(load("004"), "uglas-csc_bs");
    const shared = a.requirements.filter((r) => r.appliedCourses.some((c) => c.courseId === "phy2048"));
    expect(shared.length).toBeGreaterThan(1);
    expect(a.totals.completed.credits).toBe(26);
  });
  // Gen Ed International and the Writing Requirement aren't modeled yet, so an
  // audit with gen ed rows says so; a minor (no gen ed rows) doesn't.
  it("says Gen Ed International and the Writing Requirement aren't checked, where gen ed is audited", () => {
    const notChecked = (programId: string) =>
      engine.auditProgram(load("006"), programId).caveats.some((c) => /International \(N\).*Writing Requirement/.test(c.message));
    expect(notChecked("ugbus-fin_bsba")).toBe(true);
    const minor = Object.values(catalog.programs).find((p) => p.kind === "minor" && p.status === "published" && !p.requirements.some((g) => g.section === "geneed"))!;
    expect(notChecked(minor.id)).toBe(false);
  });

  // qmb3250: "STA 2023. Open only to students who need this course for their
  // major or who have permission from the WCBA." The parser read the start of
  // that sentence as a major's name. scraper/overrides.json names the majors
  // whose requirements include QMB 3250, or WCBA permission.
  it("QMB 3250: a major that requires it is eligible; any other student needs WCBA permission", () => {
    const finance = load("006");
    expect(engine.eligibility(finance, "qmb3250", spring).status).toBe("eligible");
    const other = load("006");
    other.programs = [{ programId: "uglas-csc_bs" }];
    expect(engine.eligibility(other, "qmb3250", spring).status).toBe("unknown");
    // STA 2023 is still required.
    const noStats = load("006");
    noStats.examCredits = noStats.examCredits.filter((e) => !e.courseIds.includes("sta2023"));
    expect(engine.eligibility(noStats, "qmb3250", spring).status).toBe("not_eligible");
  });
});
