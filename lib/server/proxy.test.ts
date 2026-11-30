import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const clerk = vi.hoisted(() => ({
  userId: "user_a" as string | null,
  claims: {} as Record<string, unknown>,
  email: "a@ufl.edu",
  fail: false,
}))
vi.mock("@clerk/nextjs/server", () => ({
  // The handler itself, so a test can call it with a fake auth().
  clerkMiddleware: (handler: unknown) => handler,
  clerkClient: async () => ({
    users: {
      getUser: async () => {
        if (clerk.fail) throw new Error("clerk down")
        return { primaryEmailAddress: { emailAddress: clerk.email, verification: { status: "verified" } } }
      },
    },
  }),
}))

type Handler = (auth: unknown, req: NextRequest) => Promise<Response | undefined>

/* proxy.ts reads the mock settings when it loads. */
async function load(mocks: boolean) {
  vi.resetModules()
  vi.stubEnv("NEXT_PUBLIC_API_MOCKS", String(mocks))
  vi.stubEnv("NEXT_PUBLIC_API_LIVE", "")
  const handler = (await import("../../proxy")).default as unknown as Handler
  const protect = vi.fn(async () => {
    if (!clerk.userId) throw new Error("redirect to sign-in")
  })
  const auth = Object.assign(async () => ({ userId: clerk.userId, sessionClaims: clerk.claims }), { protect })
  return {
    protect,
    run: (path: string, method = "GET") => handler(auth, new NextRequest(`http://test${path}`, { method })),
  }
}

beforeEach(() => {
  clerk.userId = "user_a"
  clerk.claims = {}
  clerk.email = "a@ufl.edu"
  clerk.fail = false
  vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("proxy with real APIs", () => {
  it("lets a verified UF account into pages and the API", async () => {
    const { run } = await load(false)
    expect(await run("/dashboard")).toBeUndefined()
    expect(await run("/api/profile")).toBeUndefined()
  })

  it("redirects a blocked account's pages to /ufl-only and refuses its API calls", async () => {
    const { run } = await load(false)
    clerk.email = "a@gmail.com"
    for (const path of ["/dashboard", "/onboarding", "/"]) {
      expect((await run(path))?.headers.get("location"), path).toBe("http://test/ufl-only")
    }
    const res = await run("/api/profile")
    expect(res?.status).toBe(403)
    expect((await res!.json()).error.code).toBe("FORBIDDEN")
  })

  it("blocks from the session claims too", async () => {
    const { run } = await load(false)
    clerk.claims = { email: "a@ufl.edu", email_verified: false }
    expect((await run("/api/audit"))?.status).toBe(403)
  })

  it("keeps public pages open to a blocked account, with no redirect loop", async () => {
    const { run } = await load(false)
    clerk.email = "a@gmail.com"
    for (const path of ["/ufl-only", "/sign-in", "/sign-up", "/account-deleted", "/preview"]) {
      expect(await run(path), path).toBeUndefined()
    }
  })

  it("lets a blocked account delete itself, and nothing else", async () => {
    const { run } = await load(false)
    clerk.email = "a@gmail.com"
    expect(await run("/api/account", "DELETE")).toBeUndefined()
    expect((await run("/api/account", "GET"))?.status).toBe(403)
    expect((await run("/api/profile", "DELETE"))?.status).toBe(403)
    expect((await run("/api/account/other", "DELETE"))?.status).toBe(403)
  })

  it("is 401 signed out, including account deletion", async () => {
    const { run } = await load(false)
    clerk.userId = null
    expect((await run("/api/account", "DELETE"))?.status).toBe(401)
    expect((await run("/api/profile"))?.status).toBe(401)
    await expect(run("/dashboard")).rejects.toThrow("sign-in")
  })

  it("fails closed for API data when the lookup fails, but serves the empty page", async () => {
    const { run } = await load(false)
    clerk.fail = true
    const res = await run("/api/profile")
    expect(res?.status).toBe(500)
    expect((await res!.json()).error.message).toMatch(/UF email/)
    expect(await run("/dashboard")).toBeUndefined()
  })
})

describe("proxy with every endpoint mocked", () => {
  it("leaves pages open, signed out or not UF", async () => {
    const { run, protect } = await load(true)
    clerk.userId = null
    expect(await run("/dashboard")).toBeUndefined()
    clerk.userId = "user_a"
    clerk.email = "a@gmail.com"
    expect(await run("/dashboard")).toBeUndefined()
    expect(protect).not.toHaveBeenCalled()
  })

  it("still guards the real API routes", async () => {
    const { run } = await load(true)
    clerk.userId = null
    expect((await run("/api/profile"))?.status).toBe(401)
    clerk.userId = "user_a"
    clerk.email = "a@gmail.com"
    expect((await run("/api/profile"))?.status).toBe(403)
  })
})
