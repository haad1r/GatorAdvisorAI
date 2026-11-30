import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadCatalog } from "../../catalog/load";
import { AcademicRecord, type Term } from "../../schemas";
import type { Meeting, Section, Weekday } from "../schemas";

/**
 * SYNTHETIC SECTIONS. Every class number, section number, meeting time, room
 * and date below is made up: UF's public data has no meeting times. Only the
 * course ids are real (so eligibility and offerings run on the real catalog),
 * with the engine's synthetic student.
 */

export const catalog = loadCatalog(join(__dirname, "..", "..", "..", "..", "data"));
export const record = AcademicRecord.parse(
  JSON.parse(readFileSync(join(__dirname, "..", "..", "examples", "record.json"), "utf8")),
);
export const SPRING_2027: Term = { season: "spring", year: 2027 };

export const meeting = (day: Weekday, start: string, end: string, extra: Partial<Meeting> = {}): Meeting => ({
  kind: "lecture",
  time: { day, start, end },
  location: "SYNTHETIC 100",
  online: false,
  ...extra,
});

export const tba: Meeting = { kind: "lecture", time: null, location: null, online: false };
export const asynchronous: Meeting = { kind: "lecture", time: null, location: null, online: true, asynchronous: true };

export const section = (
  courseId: string,
  classNumber: string,
  meetings: Meeting[],
  extra: Partial<Section> = {},
): Section => ({
  term: "2271",
  classNumber,
  courseId,
  section: `SYN${classNumber.slice(-2)}`,
  creditsMin: 3,
  creditsMax: 3,
  delivery: "PC",
  instructors: [],
  meetings,
  ...extra,
});
