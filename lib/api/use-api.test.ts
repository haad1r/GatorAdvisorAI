import { describe, expect, it, vi } from "vitest"

vi.mock("@clerk/nextjs", () => ({ useAuth: () => ({ getToken: async () => null, userId: null }) }))
const { planSeeds } = await import("./use-api")

const response = (id: string, primary: boolean) => ({ ok: true as const, data: { saved: { id }, plans: [{ id, primary }] } })

describe("planSeeds", () => {
  it("stores a saved main plan under both its id and the main plan path", () => {
    expect(planSeeds({ method: "PUT", path: "/api/plan" }, response("p1", true)).map(([path]) => path)).toEqual(["/api/plan?id=p1", "/api/plan"])
  })

  it("stores another plan only under its id", () => {
    expect(planSeeds({ method: "POST", path: "/api/plans" }, response("p2", false)).map(([path]) => path)).toEqual(["/api/plan?id=p2"])
  })

  it("ignores writes that don't answer with a plan", () => {
    expect(planSeeds({ method: "PUT", path: "/api/profile" }, response("p1", true))).toEqual([])
    expect(planSeeds({ method: "POST", path: "/api/plan/move" }, response("p1", true))).toEqual([])
  })
})
