import { describe, expect, it } from "vitest";
import { evaluateEligibility } from "../../eligibility";
import { checkRegistration, UF_MAX_CREDITS } from "../registration";
import { RegistrationCheck, type ScheduleIssue, type Section } from "../schemas";
import { asynchronous, catalog, meeting, record, section, SPRING_2027, tba } from "./fixtures";

const phi = section("phi2010", "90001", [meeting("MON", "09:35", "10:25")]);
const amh = section("amh2020", "90002", [meeting("MON", "10:40", "11:30")]);
const check = (sections: Section[], extra: Record<string, unknown> = {}) =>
  checkRegistration(catalog, record, { term: SPRING_2027, sections, ...extra });
const codes = (issues: ScheduleIssue[], severity?: string) =>
  issues.filter((i) => !severity || i.severity === severity).map((i) => i.code);

describe("registration check", () => {
  it("passes clean sections and says what it didn't check", () => {
    const r = check([phi, amh], { creditLimit: 15 });
    expect([r.status, r.timeStatus, r.credits]).toEqual(["pass", "no_conflict", { min: 6, max: 6 }]);
    expect(r.issues).toEqual([]);
    expect(r.caveats.map((c) => c.code)).toContain("seats_not_checked");
    expect(r.caveats.map((c) => c.code)).not.toContain("credit_limit_not_checked");
    expect(check([phi]).caveats.map((c) => c.code)).toContain("credit_limit_not_checked");
  });

  it("reports time conflicts and blocked times", () => {
    const clash = section("amh2020", "90003", [meeting("MON", "10:00", "10:50")]);
    const r = check([phi, clash]);
    expect([r.status, r.timeStatus, codes(r.issues)]).toEqual(["fail", "conflict", ["time_conflict"]]);
    expect(r.issues[0].classNumbers).toEqual(["90001", "90003"]);
    const blocked = [{ day: "MON", start: "09:00", end: "10:00", label: "work" }];
    expect(codes(check([phi], { blocked }).issues)).toEqual(["blocked_time"]);
  });

  it("reports a duplicate course", () => {
    const again = section("phi2010", "90004", [meeting("TUE", "09:35", "10:25")]);
    expect(codes(check([phi, again]).issues)).toEqual(["duplicate_course"]);
  });

  it("never calls a TBA or missing time conflict-free", () => {
    for (const meetings of [[tba], [], [{ ...tba, online: true }]]) {
      const r = check([section("amh2020", "90002", meetings, { delivery: "AD" })]);
      expect([r.status, r.timeStatus, r.courses[0].times]).toEqual(["unknown", "unknown", "unknown"]);
      expect(codes(r.issues)).toEqual(["meeting_time_unknown"]);
    }
    const online = check([phi, section("amh2020", "90002", [asynchronous], { delivery: "AD" })]);
    expect([online.status, online.timeStatus, online.courses[1].times]).toEqual(["pass", "no_conflict", "asynchronous"]);
  });

  it("the schema refuses a conflict-free claim over unknown times", () => {
    const r = check([section("amh2020", "90002", [tba])]);
    expect(RegistrationCheck.safeParse({ ...r, timeStatus: "no_conflict" }).success).toBe(false);
    expect(RegistrationCheck.safeParse({ ...r, status: "pass" }).success).toBe(false);
  });

  it("knows UF's university maximum: over 18 needs college approval, not a flat ban", () => {
    expect(UF_MAX_CREDITS).toBe(18);
    const big = (id: string, n: string, day: "MON" | "TUE") => section(id, n, [meeting(day, "09:35", "10:25")], { creditsMin: 10, creditsMax: 10 });
    const two = [big("phi2010", "91001", "MON"), big("amh2020", "91002", "TUE")];
    const over = check(two, { creditLimit: UF_MAX_CREDITS });
    expect(codes(over.issues)).toEqual(["credit_cap"]);
    expect(over.issues[0].message).toMatch(/over 18 needs college approval [(]petition[)]/i);
    expect(over.issues[0].message).toMatch(/some colleges differ/i);
    expect(over.caveats.map((c) => c.code)).toContain("credit_limit_college_may_differ");
    expect(check([two[0]], { creditLimit: UF_MAX_CREDITS }).issues).toEqual([]);
    // A limit the student chose is not described as UF's rule.
    const own = check(two, { creditLimit: 15 });
    expect(own.issues[0].message).not.toMatch(/petition/i);
    expect(own.caveats.map((c) => c.code)).not.toContain("credit_limit_college_may_differ");
  });

  it("checks the credit limit without guessing hours", () => {
    expect(codes(check([phi, amh], { creditLimit: 5 }).issues)).toEqual(["credit_cap"]);
    const variable = section("amh2020", "90002", [asynchronous], { creditsMin: 1, creditsMax: 4 });
    const r = check([phi, variable], { creditLimit: 6 });
    expect([r.status, r.credits, codes(r.issues)]).toEqual(["unknown", { min: 4, max: 7 }, ["credits_unknown"]]);
    expect(check([phi, variable], { creditLimit: 6, chosenCredits: { amh2020: 3 } }).status).toBe("pass");
    expect(codes(check([variable], { chosenCredits: { amh2020: 5 } }).issues)).toEqual(["credits_out_of_range"]);
    // Section hours missing: the catalog's are used.
    const blank = section("amh2020", "90002", [asynchronous], { creditsMin: null, creditsMax: null });
    expect(check([blank]).credits).toEqual({ min: 3, max: 3 });
  });

  it("takes eligibility from the eligibility engine", () => {
    for (const id of ["phi2010", "cop3503c", "gly3603c"]) {
      const expected = evaluateEligibility(catalog, record, id, SPRING_2027).status;
      expect(check([section(id, "90010", [asynchronous])]).courses[0].eligibility).toBe(expected);
    }
    const no = check([section("cop3503c", "90010", [asynchronous])]);
    expect([no.status, codes(no.issues, "error")]).toEqual(["fail", ["not_eligible"]]);
    const unsure = check([section("gly3603c", "90011", [asynchronous])]);
    expect([unsure.status, codes(unsure.issues, "unknown")]).toEqual(["unknown", ["eligibility_unknown"]]);
  });

  it("counts the other chosen courses for a corequisite", () => {
    const lecture = section("chm2045", "90020", [meeting("MON", "09:35", "10:25")]);
    const lab = section("chm2045l", "90021", [meeting("TUE", "09:35", "12:35", { kind: "lab" })], { creditsMin: 1, creditsMax: 1 });
    const alone = evaluateEligibility(catalog, record, "chm2045", SPRING_2027).status;
    const together = evaluateEligibility(catalog, record, "chm2045", SPRING_2027, { concurrent: ["chm2045l"] }).status;
    expect(together).not.toBe(alone);
    expect(check([lecture]).courses[0].eligibility).toBe(alone);
    expect(check([lecture, lab]).courses[0].eligibility).toBe(together);
  });

  it("flags repeats, offerings, unknown courses and wrong terms", () => {
    expect(codes(check([section("sta2023", "90030", [asynchronous])]).issues, "warning")).toContain("already_held");
    expect(codes(check([section("gly3105c", "90031", [asynchronous])]).issues, "error")).toContain("not_offered");
    expect(codes(check([section("zzz9999", "90032", [asynchronous])]).issues, "error")).toEqual(["unknown_course"]);
    expect(codes(check([{ ...phi, term: "2268" }]).issues, "error")).toEqual(["term_mismatch"]);
    const spring2026 = { season: "spring", year: 2026 } as const;
    const past = checkRegistration(catalog, record, { term: spring2026, sections: [{ ...phi, term: "2261" }] });
    expect(past.courses[0].eligibility).toBeNull();
    expect(codes(past.issues, "error")).toContain("term_out_of_range");
  });

  // Drop/add: the current term is checked, with the current registrations
  // set aside (the schedule replaces them).
  it("checks a schedule for the current term", () => {
    const now = checkRegistration(catalog, record, { term: record.currentTerm, sections: [section("psb3340", "90040", [asynchronous], { term: "2268" })] });
    expect(codes(now.issues, "error")).not.toContain("term_out_of_range");
    expect(codes(now.issues, "warning")).not.toContain("already_held");
    expect(now.courses[0].eligibility).not.toBeNull();
  });

  it("reports an unpublished term's offering as unconfirmed", () => {
    const fall = { term: "2278" };
    const r = checkRegistration(catalog, record, {
      term: { season: "fall", year: 2027 },
      sections: [section("phi2010", "90001", [asynchronous], fall)],
    });
    expect(r.issues.map((i) => [i.severity, i.code])).toContainEqual(["warning", "offering_unconfirmed"]);
  });

  it("rejects malformed input", () => {
    expect(() => check([])).toThrow();
    expect(() => checkRegistration(catalog, {}, { term: SPRING_2027, sections: [phi] })).toThrow();
  });
});
