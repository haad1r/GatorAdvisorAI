import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createAcademicEngine } from "..";
import { loadCatalog } from "../catalog/load";
import { CourseHistory } from "../history";
import { AcademicRecord, type Term } from "../schemas";

/*
 * A higher course vouches for the lower ones its prerequisites name: passing
 * MAC 2313 means MAC 2312, MAC 2311 and MAC 1147 ("or higher") were met. For
 * prerequisites and Critical Tracking only, never for requirement credit.
 */

const catalog = loadCatalog(join(__dirname, "..", "..", "..", "data"));
const engine = createAcademicEngine(catalog);
const SUMMER_2026: Term = { season: "summer", year: 2026 };
const FALL_2026: Term = { season: "fall", year: 2026 };

function record(programs: string[], attempts: Record<string, unknown>[]) {
  return AcademicRecord.parse({
    contractVersion: "0.2.0",
    recordId: "hierarchy",
    recordVersion: "1",
    catalogYear: "2026-2027",
    currentTerm: FALL_2026,
    firstTerm: SUMMER_2026,
    programs: programs.map((programId) => ({ programId })),
    attempts: attempts.map((a, i) => ({ attemptId: `a${i}`, status: "completed", credits: 4, source: "transfer", institution: "Santa Fe College", term: SUMMER_2026, ...a })),
    examCredits: [],
    electiveCredits: [],
    exceptions: [],
    facts: { hasFloridaAA: true },
  });
}

const calculus = [
  { courseId: "mac2311", grade: "A" },
  { courseId: "mac2312", grade: "A" },
  { courseId: "mac2313", grade: "B" },
];

describe("courses vouched for by a higher course", () => {
  it("follows the prerequisite chain down, including an 'or higher' floor in unparsed text", () => {
    const history = new CourseHistory(record(["uglas-sta_ba"], [{ courseId: "mac2313", grade: "B" }]), catalog);
    expect(history.implied("mac2312")).toEqual({ value: "met", by: "mac2313" });
    expect(history.implied("mac1147")).toEqual({ value: "met", by: "mac2313" });
    expect(history.implied("cop3530")).toBeNull();
  });

  it("never overrides the student's own attempt, even a failing one", () => {
    const history = new CourseHistory(record(["uglas-sta_ba"], [{ courseId: "mac2313", grade: "B" }, { courseId: "mac2312", grade: "E" }]), catalog);
    expect(history.implied("mac2312")).toBeNull();
  });

  it("meets 'MAC 1147 or higher-level calculus' for a student with Calc 3, and says why", () => {
    const milestone = engine.tracking(record(["uglas-sta_ba"], [{ courseId: "mac2313", grade: "B" }])).programs[0].milestones[0];
    expect(milestone.status).toBe("met");
    expect(milestone.reasons).toContainEqual(expect.objectContaining({ code: "implied_by_higher", message: "MAC 1147 counts as done: you passed MAC 2313, which needs it." }));
  });

  it("is pending while the higher course is in progress, naming that course", () => {
    const milestone = engine.tracking(record(["uglas-sta_ba"], [{ courseId: "mac2313", status: "in_progress", grade: undefined, term: FALL_2026 }])).programs[0].milestones[0];
    expect(milestone.status).toBe("pending");
    expect(milestone.pendingCourses).toEqual(["mac2313"]);
  });

  it("doesn't plan precalculus or trigonometry for a CS + Statistics BA student past Calc 3", () => {
    const plan = engine.generatePlan(record(["ugeng-cps_bscs", "uglas-sta_ba"], calculus), { targetTerm: { season: "spring", year: 2030 }, creditCap: 15 });
    const planned = plan.terms.flatMap((t) => t.courses.map((c) => c.courseId));
    for (const id of ["mac1147", "mac1140", "mac1114", "mac2311"]) expect(planned).not.toContain(id);
  });

  it("earns no requirement credit", () => {
    const audit = engine.audit(record(["uglas-sta_ba"], [{ courseId: "mac2313", grade: "B" }]));
    const foundation = audit.programs[0].requirements.find((r) => r.requirementKey === "required-foundation-coursework-12-credits")!;
    expect(foundation.completed.credits).toBe(4);
  });
});
