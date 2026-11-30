import { describe, expect, it } from "vitest";
import type { ScheduleMeeting } from "../../../api/types";
import { meetingFromRow, meetingFromScheduleMeeting, type ScheduleMeetingRow } from "../adapters";
import { compareSections, compareWithBlocked, timesKnown } from "../conflicts";
import { generateSchedules } from "../generate";
import { checkRegistration } from "../registration";
import { BlockedTime, type Section } from "../schemas";
import { asynchronous, catalog, meeting, record, section, SPRING_2027 } from "./fixtures";

/** One block per bug found in review. */

const check = (sections: Section[], extra: Record<string, unknown> = {}, term: unknown = SPRING_2027) =>
  checkRegistration(catalog, record, { term, sections, ...extra });
const generate = (pool: Section[], courses: Record<string, unknown>[], extra: Record<string, unknown> = {}, term: unknown = SPRING_2027) =>
  generateSchedules(catalog, record, pool, { term, courses, ...extra });

describe("chosen credits when the section states none", () => {
  const blank = { creditsMin: null, creditsMax: null };

  it("are held to the catalog's range", () => {
    const phi = section("phi2010", "90001", [asynchronous], blank);
    const r = check([phi], { creditLimit: 2, chosenCredits: { phi2010: 0 } });
    expect(r.status).toBe("fail");
    expect(r.issues.map((i) => i.code)).toContain("credits_out_of_range");
    const g = generate([phi], [{ course: "phi2010", credits: 0 }], { creditLimit: 2 });
    expect([g.status, g.reasons.map((x) => x.code)]).toEqual(["infeasible", ["credits_out_of_range"]]);
  });

  it("are unknown when the catalog states none either", () => {
    expect(catalog.courses.abe6931.creditsMin).toBeNull();
    const s = section("abe6931", "90002", [asynchronous], blank);
    for (const extra of [{}, { creditLimit: 2 }]) {
      const r = check([s], { ...extra, chosenCredits: { abe6931: 0 } });
      expect(r.status).not.toBe("pass");
      expect(r.credits).toBeNull();
      expect(r.issues.map((i) => i.code)).toContain("credits_unknown");
    }
  });
});

describe("missing session dates", () => {
  const SUMMER = { season: "summer", year: 2027 };
  const at = (courseId: string, n: string) => section(courseId, n, [meeting("MON", "09:35", "10:25")], { term: "2275" });
  const pair = [at("phi2010", "90001"), at("amh2020", "90002")];
  const both = [{ course: "phi2010" }, { course: "amh2020" }];

  it("make a summer overlap possible, not definite, and don't prune it", () => {
    const c = compareSections(pair[0], pair[1]);
    expect([c.status, c.possible]).toEqual(["unknown", true]);
    const r = check(pair, {}, SUMMER);
    expect([r.timeStatus, r.issues.filter((i) => i.code === "time_conflict")]).toEqual(["unknown", []]);
    expect(r.issues.map((i) => i.code)).toContain("possible_conflict");
    const g = generate(pair, both, {}, SUMMER);
    expect(g.reasons).toEqual([]);
    expect(g.schedules.map((s) => [s.score.possibleConflicts, s.check.status])).toEqual([[1, "unknown"]]);
  });

  it("rank a possible overlap after a clear schedule", () => {
    const clear = section("amh2020", "99999", [meeting("TUE", "09:35", "10:25")], { term: "2275" });
    const g = generate([...pair, clear], both, {}, SUMMER);
    expect(g.schedules.map((s) => s.check.courses[1].classNumber)).toEqual(["99999", "90002"]);
  });

  it("leave a blocked time, which is every week, a definite conflict", () => {
    const work = BlockedTime.parse({ day: "MON", start: "09:00", end: "11:00" });
    expect(compareWithBlocked(pair[0], [work]).status).toBe("conflict");
  });

  it("keep a dated finals exam from definitely clashing with an undated class", () => {
    const finals = section("phi2010", "90001", [
      meeting("TUE", "07:25", "08:15"),
      meeting("WED", "10:00", "12:00", { kind: "exam", examDate: "2027-04-28" }),
    ]);
    const weekly = section("amh2020", "90002", [meeting("WED", "10:40", "11:30")]);
    const c = compareSections(finals, weekly);
    expect([c.status, c.possible]).toEqual(["unknown", true]);
    // With dates that cover the exam, it is definite.
    const through = { ...weekly, startDate: "2027-01-11", endDate: "2027-05-01" };
    expect(compareSections(finals, through).status).toBe("conflict");
  });
});

describe("stored and API meeting shapes", () => {
  const row: ScheduleMeetingRow = {
    kind: "lecture",
    day: "MON",
    start_time: "09:35:00",
    end_time: "10:25:00",
    exam_date: null,
    location: null,
    online: false,
  };
  const monday = { kind: "lecture", time: { day: "MON", start: "09:35", end: "10:25" }, location: null, online: false };

  it("converts a database row, extra columns and null exam_date included", () => {
    const stored = { ...row, id: "m1", user_id: "user_synthetic", schedule_section_id: "s1" };
    expect(meetingFromRow(stored)).toEqual(monday);
    expect(meetingFromRow({ ...row, day: null, start_time: null, end_time: null }).time).toBeNull();
    // 2027-02-15 is a Monday.
    expect(meetingFromRow({ ...row, kind: "exam", exam_date: "2027-02-15" }).examDate).toBe("2027-02-15");
  });

  it("makes a contradictory or unreadable exam_date unknown instead of throwing", () => {
    for (const bad of [
      { ...row, exam_date: "2027-02-15" },
      { ...row, kind: "exam" as const, exam_date: "2027-02-17" },
      { ...row, kind: "exam" as const, exam_date: "2027-02-30" },
      { ...row, kind: "exam" as const, exam_date: "soon" },
    ]) {
      const m = meetingFromRow(bad);
      expect([m.time, m.examDate]).toEqual([null, undefined]);
      expect(timesKnown(section("phi2010", "90001", [meeting("TUE", "07:25", "08:15"), m]))).toBe("unknown");
    }
  });

  it("converts a ScheduleMeeting with all its fields", () => {
    const api: ScheduleMeeting = {
      id: "m1",
      courseCode: "PHI 2010",
      title: "Synthetic",
      section: "SYN01",
      kind: "lecture",
      time: { day: "MON", start: "09:35", end: "10:25" },
      location: null,
      online: false,
      instructors: [],
    };
    expect(meetingFromScheduleMeeting(api)).toEqual(monday);
  });

  it("accepts a saved section with no class number or section, and a null examDate", () => {
    const saved = (courseId: string) =>
      section(courseId, "x", [meeting("MON", "09:35", "10:25", { examDate: null })], { classNumber: null, section: null });
    const r = check([saved("phi2010"), saved("amh2020")]);
    expect([r.status, r.courses[0].classNumber]).toEqual(["fail", null]);
    expect(r.issues.map((i) => i.code)).toEqual(["time_conflict"]);
    expect(generate([saved("phi2010")], [{ course: "phi2010" }]).schedules).toHaveLength(1);
  });
});

describe("sections that weren't supplied", () => {
  it("are missing data, not proof of infeasibility", () => {
    const g = generate([], [{ course: "phi2010" }]);
    expect([g.status, g.schedules]).toEqual(["unknown", []]);
    expect(g.reasons.map((r) => [r.severity, r.code])).toEqual([["unknown", "no_sections"]]);
  });

  it("don't hide a definite reason", () => {
    expect(generate([], [{ course: "phi2010" }, { course: "cop3503c" }]).status).toBe("infeasible");
  });
});

describe("a section with only a dated exam", () => {
  it("has unknown class times", () => {
    const only = section("phi2010", "90001", [meeting("WED", "10:00", "12:00", { kind: "exam", examDate: "2027-04-28" })]);
    expect(timesKnown(only)).toBe("unknown");
    const r = check([only]);
    expect([r.status, r.timeStatus]).toEqual(["unknown", "unknown"]);
    const weekly = section("amh2020", "90002", [meeting("MON", "10:40", "11:30")]);
    expect(compareSections(only, weekly).status).toBe("unknown");
  });
});
