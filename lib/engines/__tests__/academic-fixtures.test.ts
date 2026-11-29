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
 * with a check that the fix doesn't overreach; the one that needs a rules
 * decision is still `it.fails`, and open questions are `it.todo`.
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

  // NOT FIXED: needs the engine owner's decision.
  // sta3100: "STA 2023 with a minimum grade of B or ( STA 3024 or STA 3032
  // with a minimum grade of B-) or (AP statistics score of 4 or 5)." AP score
  // 3 grants STA 2023 (exam_credit/awards.csv), and the engine lets exam
  // credit meet any minimum grade, so a score of 3 reads as eligible although
  // the same sentence asks for a 4 or 5. "Exam credit counts as met" is the
  // engine's documented rule; that this sentence overrides it is our reading.
  it.fails("STA 3100: AP Statistics score 3 is not enough", () => {
    expect(engine.eligibility(apStatsThreeOnly(), "sta3100", spring).status).not.toBe("eligible");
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
  // beyond the Core Requirements", which is prose the audit can't match. With
  // courses that could close the gap that way, the answer is unknown.
  it("CS electives: 4000-level CISE courses make the row unknown, not unmet", () => {
    expect(csRow(otherCiseElectives(), "required-major-electives")!.status).toBe("unknown");
    // 6 credits can't close a 9-credit gap however the prose is read.
    const two = otherCiseElectives();
    two.attempts = two.attempts.filter((a) => a.courseId !== "cis4930");
    expect(csRow(two, "required-major-electives")!.status).toBe("not_satisfied");
    // "A similar course with prior approval" is a substitution in the record:
    // free courses alone don't make Finance's communication row unknown.
    const finance = load("007");
    finance.attempts = finance.attempts.filter((a) => a.courseId !== "geb3218");
    const talk = engine.auditProgram(finance, "ugbus-fin_bsba").requirements;
    expect(talk.find((x) => x.requirementKey === "professional-communication-course")!.status).toBe("not_satisfied");
  });

  it.todo("Finance: professional-communication-course has no required_credits, so totals.required is null for every Finance student; should it be 3 (or 4)?");
  it.todo("QMB 3250: 'Open only to students who need this course for their major...' is parsed as a major named by that sentence; should a major that requires QMB 3250 be eligible instead of unknown?");
  it.todo("totals.completed / inProgress sum requirement rows, so a course shared by the major and gen ed is counted twice; is that what the UI should show?");
});
