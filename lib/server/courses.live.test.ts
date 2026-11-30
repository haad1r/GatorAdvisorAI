import { describe, expect, it } from "vitest"

/*
 * Against the real Supabase catalog (read only). Run with:
 *   LIVE_DB=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run lib/server/courses.live.test.ts
 */
describe.skipIf(!process.env.LIVE_DB)("courses on the live catalog", async () => {
  const { getCourse, searchCourses } = await import("./courses")

  it("rates COP 3530's next-term instructors from RMP", async () => {
    const c = (await getCourse("cop3530"))!
    expect(c.terms[0].groups.length).toBeGreaterThan(0)
    const rated = c.terms.flatMap((t) => t.groups.flatMap((g) => g.instructors)).filter((i) => i.rating)
    expect(rated.length).toBeGreaterThan(0)
  })

  it("searches the full catalog and pages through it", async () => {
    const r = await searchCourses(new URLSearchParams("q=calculus"))
    expect(r.total).toBeGreaterThan(5)
    expect(r.results.some((x) => x.offeredNextTerm)).toBe(true)
  })

  it("lists every undergrad section of the biggest course (60 in data/soc/sections/2271.csv)", async () => {
    const c = (await getCourse("enc2256"))!
    expect(c.terms[0].groups.flatMap((g) => g.sections)).toHaveLength(60)
  })
})
