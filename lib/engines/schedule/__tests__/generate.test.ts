import { describe, expect, it } from "vitest";
import { generateSchedules } from "../generate";
import { checkRegistration } from "../registration";
import type { ScheduleGeneration, Section } from "../schemas";
import { asynchronous, catalog, meeting, record, section, SPRING_2027, tba } from "./fixtures";

const POOL: Section[] = [
  section("phi2010", "90001", [meeting("MON", "07:25", "08:15"), meeting("WED", "07:25", "08:15")]),
  section("phi2010", "90002", [meeting("MON", "10:40", "11:30"), meeting("WED", "10:40", "11:30")]),
  section("phi2010", "90003", [tba]),
  section("amh2020", "90011", [meeting("MON", "10:40", "11:30")]),
  section("amh2020", "90012", [meeting("MON", "11:45", "12:35")]),
  section("amh2020", "90013", [meeting("FRI", "15:00", "16:00")]),
];

const run = (courses: string[], extra: Record<string, unknown> = {}, pool = POOL, shouldStop?: () => boolean) =>
  generateSchedules(
    catalog,
    record,
    pool,
    { term: SPRING_2027, courses: courses.map((course) => ({ course })), ...extra },
    { shouldStop },
  );
const ask = (courses: Record<string, unknown>[]) => generateSchedules(catalog, record, POOL, { term: SPRING_2027, courses });
const picks = (r: ScheduleGeneration) => r.schedules.map((s) => s.check.courses.map((c) => c.classNumber).join("+"));
const codes = (r: ScheduleGeneration) => r.reasons.map((x) => x.code);
const BOTH = ["PHI 2010", "amh2020"];
const allDay = (day: string) => ({ day, start: "00:00", end: "23:59" });

describe("generation", () => {
  it("returns every conflict-free combination, unknown times last", () => {
    const r = run(BOTH);
    expect([r.status, r.truncation, r.reasons]).toEqual(["complete", [], []]);
    // 9 combinations, minus 90002 with 90011 (same Monday period).
    expect([r.feasibleFound, r.schedules.length]).toEqual([8, 8]);
    expect(picks(r)).not.toContain("90002+90011");
    expect(picks(r).slice(-3)).toEqual(["90003+90011", "90003+90012", "90003+90013"]);
    expect([r.schedules.at(-1)!.check.status, r.schedules.at(-1)!.check.timeStatus]).toEqual(["unknown", "unknown"]);
    expect(r.schedules[0].check.status).toBe("pass");
  });

  it("finds exactly the combinations the validator doesn't fail", () => {
    // Made-up times on two days, a TBA now and then, three courses of four (64 sets).
    const ids = ["phi2010", "amh2020", "ant2000"];
    const per = ids.map((id, c) =>
      Array.from({ length: 4 }, (_, i) => {
        const hour = 8 + ((c * 5 + i * 3) % 7);
        const times = meeting(i % 3 ? "MON" : "TUE", `${String(hour).padStart(2, "0")}:00`, `${String(hour + 1 + (i % 2)).padStart(2, "0")}:00`);
        return section(id, `${c + 1}000${i}`, [i === 3 ? tba : times]);
      }),
    );
    const blocked = [{ day: "MON", start: "12:00", end: "13:00" }];
    const expected = per[0]
      .flatMap((a) => per[1].flatMap((b) => per[2].map((c) => [a, b, c])))
      .filter((sections) => checkRegistration(catalog, record, { term: SPRING_2027, sections, blocked }).status !== "fail")
      .map((sections) => sections.map((s) => s.classNumber).join("+"));
    const r = run(ids, { blocked, maxResults: 100 }, per.flat());
    expect(expected.length).toBeGreaterThan(0);
    expect(expected.length).toBeLessThan(64);
    expect(r.feasibleFound).toBe(expected.length);
    expect(picks(r).sort()).toEqual(expected.sort());
  });

  it("doesn't depend on the order of the section pool", () => {
    expect(run(BOTH, {}, [...POOL].reverse())).toEqual(run(BOTH));
  });

  it("keeps blocked times, pins and required known times", () => {
    const r = run(BOTH, { blocked: [{ day: "MON", start: "07:00", end: "09:00" }], requireKnownTimes: true });
    expect(picks(r)).toEqual(["90002+90012", "90002+90013"]);
    expect(picks(ask([{ course: "phi2010", classNumber: "90002" }, { course: "amh2020" }]))).toEqual(["90002+90012", "90002+90013"]);
  });

  it("orders by soft preferences without removing schedules", () => {
    const r = run(BOTH, { preferences: { earliestStart: "09:00", daysOff: ["FRI"], minimizeGaps: true } });
    expect(r.schedules.length).toBe(8);
    expect(picks(r)[0]).toBe("90002+90012");
    // 11:30 to 11:45 on Monday.
    expect(r.schedules[0].score).toEqual({ unknownTimeSections: 0, daysOffMeetings: 0, minutesOutsideWindow: 0, gapMinutes: 15 });
    const early = r.schedules.find((s) => s.check.courses[0].classNumber === "90001")!;
    expect(early.score.minutesOutsideWindow).toBe(100);
    // A section with no times can't win by having nothing to dislike.
    expect(r.schedules.findIndex((s) => s.score.unknownTimeSections > 0)).toBe(5);
  });

  it("reports the result cap, keeping the best", () => {
    const r = run(BOTH, { maxResults: 2 });
    expect([r.status, r.truncation, r.feasibleFound]).toEqual(["truncated", ["result_cap"], 8]);
    expect(picks(r)).toEqual(picks(run(BOTH)).slice(0, 2));
  });

  it("reports a step limit and a time limit, and neither as infeasible", () => {
    const steps = run(BOTH, { maxSteps: 1 });
    expect([steps.status, steps.truncation, steps.schedules, codes(steps)]).toEqual(["truncated", ["step_limit"], [], ["search_incomplete"]]);
    const timed = run(BOTH, {}, POOL, () => true);
    expect([timed.status, timed.truncation, codes(timed)]).toEqual(["timed_out", ["time_limit"], ["search_incomplete"]]);
    let calls = 0;
    const partial = run(BOTH, {}, POOL, () => ++calls > 3);
    expect([partial.status, partial.schedules.length > 0, partial.reasons]).toEqual(["timed_out", true, []]);
  });

  it("stays bounded on a large request", () => {
    // 40 asynchronous sections each of five courses: 102 million combinations.
    const ids = ["phi2010", "amh2020", "ant2000", "syg2000", "eco2013"];
    const many = ids.flatMap((id, c) => Array.from({ length: 40 }, (_, i) => section(id, `${c}${100 + i}`, [asynchronous])));
    const r = run(ids, { maxSteps: 2000 }, many);
    expect([r.status, r.steps, r.schedules.length]).toEqual(["truncated", 2000, 20]);
  });

  it("explains why nothing fits", () => {
    const none = (r: ScheduleGeneration, ...expected: string[]) =>
      expect([r.status, r.schedules, codes(r)]).toEqual(["infeasible", [], expected]);
    none(run(["phi2010", "ant2000"]), "no_sections");
    none(run(["phi2010", "PHI 2010"]), "duplicate_course");
    none(run(["not a course"]), "unknown_course");
    none(run(["cop3503c"], {}, [section("cop3503c", "90040", [asynchronous])]), "not_eligible");
    none(run(["gly3105c"], {}, [section("gly3105c", "90041", [asynchronous])]), "not_offered");
    none(run(BOTH, { creditLimit: 5 }), "credit_cap");
    none(run(["phi2010"], { blocked: [allDay("MON")], requireKnownTimes: true }), "unknown_times_excluded");
    none(run(["amh2020"], { blocked: [allDay("MON"), allDay("FRI")] }), "blocked_time");
    none(ask([{ course: "phi2010", classNumber: "1" }]), "pinned_section_unavailable");
    none(ask([{ course: "phi2010", credits: 1 }]), "credits_out_of_range");

    const r = run(BOTH, {}, [POOL[1], POOL[3]]);
    none(r, "courses_always_conflict");
    expect(r.reasons[0].courseIds).toEqual(["phi2010", "amh2020"]);
    expect(r.reasons[0].message).toContain("PHI 2010");
  });

  it("says when only the whole set fails to fit", () => {
    // Each pair has a way; three courses share two periods.
    const two = (id: string, n: number) => [
      section(id, `${n}1`, [meeting("MON", "09:35", "10:25")]),
      section(id, `${n}2`, [meeting("MON", "10:40", "11:30")]),
    ];
    const r = run(["phi2010", "amh2020", "ant2000"], {}, [...two("phi2010", 1), ...two("amh2020", 2), ...two("ant2000", 3)]);
    expect([r.status, codes(r)]).toEqual(["infeasible", ["no_combination"]]);
  });

  it("rejects a pool with a repeated class number", () => {
    expect(() => run(BOTH, {}, [POOL[0], POOL[0]])).toThrow(/class number/);
  });
});
