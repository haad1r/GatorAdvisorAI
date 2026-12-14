import { describe, expect, it } from "vitest"
import type { PlanView } from "@/lib/api/types"
import { planItems } from "./audit-plan-items"

const row = (id: string, status: string, short: number) => ({ id, name: id, status, short })

describe("planItems", () => {
  it("asks for a plan when there is none", () => {
    expect(planItems(null).map((i) => i.action?.href)).toEqual(["/plan"])
  })

  it("lists only the requirements the plan leaves short", () => {
    const plan = {
      breakdown: {
        programs: [{ areas: [{ requirements: [row("cs:core", "covered", 0), row("cs:stats", "short", 3)] }] }],
        genEd: [row("gened-s", "short", 1)],
      },
    } as unknown as PlanView
    expect(planItems(plan).map((i) => [i.title, i.action?.href])).toEqual([
      ["cs:stats: 3 credits not planned", "/plan?view=breakdown#bd-cs-stats"],
      ["gened-s: 1 credit not planned", "/plan?view=breakdown#bd-gened-s"],
    ])
  })
})
