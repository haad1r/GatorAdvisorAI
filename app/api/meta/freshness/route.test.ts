import { describe, expect, it, vi } from "vitest"
import { warmEngine } from "@/lib/server/__tests__/warm-engine"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))

const { GET } = await import("./route")

warmEngine()

describe("GET /api/meta/freshness", () => {
  it("gives the catalog year and the newest open-term schedule read", async () => {
    const res = await GET()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.catalogYear).toBe("2026-2027")
    expect(Date.parse(body.scheduleUpdatedAt)).not.toBeNaN()
  })

  it("is 401 when signed out", async () => {
    clerk.userId = null
    expect((await GET()).status).toBe(401)
  })
})
