import { describe, expect, it } from "vitest";
import { toScoringFlags } from "../flags";
import { courseFeatures } from "../recommendations/features";
import { rank } from "../recommendations/scoring";
import type { CourseFlags, Flag } from "../schemas/student";

const flags = (fillsRequirement: Flag, fillsMajorSlot: Flag) =>
  ({ courseId: "aaa1000", code: "AAA 1000", fillsRequirement, fillsMajorSlot, requirements: [], reasons: [] }) as CourseFlags;

describe("toScoringFlags: unknown never becomes a positive claim", () => {
  it("maps every yes/no/unknown pair", () => {
    const all: Flag[] = ["yes", "no", "unknown"];
    for (const a of all)
      for (const b of all)
        expect(toScoringFlags(flags(a, b)), `${a}/${b}`).toEqual({
          fillsRequirement: a === "unknown" ? null : a === "yes",
          fillsMajorSlot: b === "unknown" ? null : b === "yes",
        });
  });

  it("an unknown course never outscores a confirmed no, and never gets a requirement reason", () => {
    const survey = { major_scope: "inside_major" as const };
    const mk = (code: string, f: CourseFlags) => ({ code, level: "intro" as const, tags: [], ...toScoringFlags(f) });
    const rows = rank([mk("UUU 1000", flags("unknown", "unknown")), mk("NNN 1000", flags("no", "no")), mk("YYY 1000", flags("yes", "yes"))], survey);
    const by = Object.fromEntries(rows.map((r) => [r.code, r]));
    expect(by["UUU 1000"].score).toBeLessThanOrEqual(by["NNN 1000"].score);
    expect(by["YYY 1000"].score).toBeGreaterThan(by["UUU 1000"].score);
    expect(by["UUU 1000"].reasons.join(" ")).not.toMatch(/requirement|major/i);
  });

  it("the model feature treats unknown as 0, the same as no (never 1)", () => {
    const base = { tags: [], level: "intro" as const, similarity: null };
    expect(courseFeatures({ ...base, fillsRequirement: null }, {}).fills_requirement).toBe(0);
    expect(courseFeatures({ ...base, fillsRequirement: true }, {}).fills_requirement).toBe(1);
  });
});
