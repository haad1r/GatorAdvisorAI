import { describe, expect, it } from "vitest";
import type { ScheduleMeeting } from "../../../api/types";
import { compareSections, compareWithBlocked, timesKnown } from "../conflicts";
import { BlockedTime, Meeting, Section } from "../schemas";
import { asynchronous, meeting, section, tba } from "./fixtures";

const at = (...meetings: Meeting[]) => section("phi2010", "90001", meetings);
const other = (...meetings: Meeting[]) => section("amh2020", "90002", meetings);
const status = (a: Section, b: Section) => compareSections(a, b).status;

describe("meeting conflicts", () => {
  const mon = at(meeting("MON", "09:35", "10:25"));

  it("overlapping times on one day conflict", () => {
    expect(status(mon, other(meeting("MON", "10:00", "10:50")))).toBe("conflict");
    expect(status(mon, other(meeting("MON", "09:00", "12:00")))).toBe("conflict");
  });

  it("back-to-back, other days and other terms don't", () => {
    expect(status(mon, other(meeting("MON", "10:25", "11:15")))).toBe("no_conflict");
    expect(status(mon, other(meeting("MON", "08:30", "09:35")))).toBe("no_conflict");
    expect(status(mon, other(meeting("TUE", "09:35", "10:25")))).toBe("no_conflict");
    expect(status(mon, section("amh2020", "90002", mon.meetings, { term: "2268" }))).toBe("no_conflict");
  });

  it("any of a section's meetings can conflict (lecture and lab)", () => {
    const withLab = other(meeting("TUE", "09:35", "10:25"), meeting("MON", "09:35", "11:30", { kind: "lab" }));
    const c = compareSections(mon, withLab);
    expect(c.status).toBe("conflict");
    expect(c.overlaps.map((o) => o.b.kind)).toEqual(["lab"]);
  });

  it("summer sessions that don't share dates don't conflict", () => {
    const m = meeting("MON", "09:35", "10:25");
    const sessionA = { term: "2275", startDate: "2027-05-10", endDate: "2027-06-18" };
    const a = section("phi2010", "90001", [m], sessionA);
    const b = section("amh2020", "90002", [m], { term: "2275", startDate: "2027-06-28", endDate: "2027-08-06" });
    const whole = section("amh2020", "90003", [m], { term: "2275" });
    expect(status(a, b)).toBe("no_conflict");
    // Which session the third is in isn't known.
    expect(status(a, whole)).toBe("unknown");
    // No meeting data in session A still can't collide with session B.
    expect(status(section("phi2010", "90001", [], sessionA), b)).toBe("no_conflict");
  });

  it("a short shared range counts only if it contains the weekday", () => {
    // The ranges share Thursday 18 and Friday 19 February 2027.
    const first = { startDate: "2027-01-11", endDate: "2027-02-19" };
    const second = { startDate: "2027-02-18", endDate: "2027-04-23" };
    const on = (day: "MON" | "FRI") =>
      status(at(meeting(day, "09:35", "10:25", first)), other(meeting(day, "09:35", "10:25", second)));
    expect(on("MON")).toBe("no_conflict");
    expect(on("FRI")).toBe("conflict");
  });

  it("a dated exam conflicts only with what runs that day", () => {
    // 2027-02-17 is a Wednesday.
    const exam = at(asynchronous, meeting("WED", "19:00", "21:00", { kind: "exam", examDate: "2027-02-17" }));
    const during = { startDate: "2027-01-11", endDate: "2027-04-21" };
    expect(status(exam, other(meeting("WED", "20:00", "21:00", during)))).toBe("conflict");
    const later = { startDate: "2027-03-01", endDate: "2027-04-23" };
    expect(status(exam, other(meeting("WED", "20:00", "21:00", later)))).toBe("no_conflict");
  });

  it("an undated exam is a possible conflict, not a definite one", () => {
    const exam = at(asynchronous, meeting("WED", "19:00", "21:00", { kind: "exam" }));
    const c = compareSections(exam, other(meeting("WED", "20:00", "21:00")));
    expect([c.status, c.possible]).toEqual(["unknown", true]);
  });

  it("TBA and missing meeting data are unknown, never clear", () => {
    expect(status(mon, other(tba))).toBe("unknown");
    expect(status(mon, other())).toBe("unknown");
    // Online with no time, and nothing saying it is asynchronous.
    expect(status(mon, other({ ...tba, online: true }))).toBe("unknown");
    expect([timesKnown(other(tba)), timesKnown(other()), timesKnown(mon)]).toEqual(["unknown", "unknown", "known"]);
    // A definite overlap still shows next to a TBA meeting.
    expect(status(mon, other(tba, meeting("MON", "09:35", "10:25")))).toBe("conflict");
  });

  it("stated asynchronous work occupies no time", () => {
    expect(status(mon, other(asynchronous))).toBe("no_conflict");
    expect(status(other(), at(asynchronous))).toBe("no_conflict");
    expect(timesKnown(other(asynchronous))).toBe("asynchronous");
  });

  it("blocked times", () => {
    const work = BlockedTime.parse({ day: "MON", start: "10:00", end: "12:00", label: "work" });
    expect(compareWithBlocked(mon, [work]).status).toBe("conflict");
    expect(compareWithBlocked(mon, [{ ...work, start: "10:25" }]).status).toBe("no_conflict");
    expect(compareWithBlocked(other(tba), [work]).status).toBe("unknown");
  });
});

describe("meeting shapes", () => {
  it("takes the calendar's ScheduleMeeting fields as they are", () => {
    const fromApi: Pick<ScheduleMeeting, "kind" | "time" | "location" | "online"> = {
      kind: "discussion",
      time: { day: "FRI", start: "12:50", end: "13:40" },
      location: null,
      online: false,
    };
    // A type error here means the two shapes have drifted apart.
    const input: Meeting = fromApi;
    expect(Meeting.parse(input)).toEqual(fromApi);
  });

  it("shortens the database's HH:MM:00", () => {
    expect(Meeting.parse(meeting("MON", "09:35:00", "10:25:00")).time).toEqual({ day: "MON", start: "09:35", end: "10:25" });
  });

  it("rejects impossible meetings", () => {
    for (const bad of [
      meeting("MON", "10:25", "09:35"),
      meeting("MON", "9:35", "10:25"),
      meeting("MON", "09:35", "25:00"),
      meeting("MON", "09:35", "10:25", { asynchronous: true }),
      meeting("MON", "09:35", "10:25", { startDate: "2027-01-11" }),
      meeting("MON", "09:35", "10:25", { examDate: "2027-02-15" }),
      meeting("MON", "09:35", "10:25", { kind: "exam", examDate: "2027-02-17" }),
    ])
      expect(Meeting.safeParse(bad).success).toBe(false);
    expect(Section.safeParse(section("phi2010", "1", [], { creditsMax: null })).success).toBe(false);
  });
});
