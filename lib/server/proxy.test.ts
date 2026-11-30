import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const clerk = vi.hoisted(() => ({
  userId: "user_a" as string | null,
  claims: {} as Record<string, unknown>,
  email: "a@ufl.edu",
  fail: false,
}))
vi.mock("@clerk/nextjs/server", () => ({
  // The handler itself, so a test can call it with a fake auth(), plus the options it was given.
  clerkMiddleware: (handler: object, options: unknown) => Object.assign(handler, { options }),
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

describe("proxy's authorized parties", () => {
  const SITE = "https://gatoradvisorai.haadirattansi.dev"

  /* proxy.ts reads these when it loads. */
  async function options(env: Record<string, string>) {
    vi.resetModules()
    const all = { VERCEL_URL: "", VERCEL_BRANCH_URL: "", VERCEL_PROJECT_PRODUCTION_URL: "", ...env }
    for (const [name, value] of Object.entries(all)) vi.stubEnv(name, value)
    return ((await import("../../proxy")).default as unknown as { options: unknown }).options
  }
  const live = { VERCEL_ENV: "production", CLERK_SECRET_KEY: "sk_live_x" }

  it("restricts the live site to its domain and the deployment's own Vercel addresses", async () => {
    expect(
      await options({
        ...live,
        VERCEL_URL: "app-abc123-team.vercel.app",
        VERCEL_BRANCH_URL: "app-git-main-team.vercel.app",
        VERCEL_PROJECT_PRODUCTION_URL: "app.vercel.app",
      }),
    ).toEqual({
      authorizedParties: [
        SITE,
        "https://app-abc123-team.vercel.app",
        "https://app-git-main-team.vercel.app",
        "https://app.vercel.app",
      ],
    })
  })

  it("leaves out unset Vercel variables and repeats", async () => {
    expect(await options(live)).toEqual({ authorizedParties: [SITE] })
    expect(await options({ ...live, VERCEL_PROJECT_PRODUCTION_URL: "gatoradvisorai.haadirattansi.dev" })).toEqual({
      authorizedParties: [SITE],
    })
  })

  it("does not restrict production without a live key", async () => {
    expect(await options({ VERCEL_ENV: "production", CLERK_SECRET_KEY: "sk_test_x" })).toEqual({})
    expect(await options({ VERCEL_ENV: "production", CLERK_SECRET_KEY: "" })).toEqual({})
  })

  it("does not restrict previews or local runs", async () => {
    expect(await options({ ...live, VERCEL_ENV: "preview" })).toEqual({})
    expect(await options({ ...live, VERCEL_ENV: "" })).toEqual({})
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
