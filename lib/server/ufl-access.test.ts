import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { isUflEmail, uflFromClaims } from "@/lib/auth/ufl"

type Address = { emailAddress: string; verification: { status: string } | null }
const clerk = vi.hoisted(() => ({
  userId: "user_a" as string | null,
  claims: {} as Record<string, unknown>,
  user: { primaryEmailAddress: null as unknown, emailAddresses: [] as unknown[] },
  fail: false,
  lookups: 0,
}))
vi.mock("@clerk/nextjs/server", () => ({
  auth: async () => ({ userId: clerk.userId, sessionClaims: clerk.claims }),
  clerkClient: async () => ({
    users: {
      getUser: async () => {
        clerk.lookups++
        if (clerk.fail) throw Object.assign(new Error("clerk down"), { status: 500 })
        return clerk.user
      },
    },
  }),
}))

const { clearUflCache, uflAccess } = await import("./ufl-access")
const { requireUser } = await import("./route")

const address = (emailAddress: string, status = "verified"): Address => ({ emailAddress, verification: { status } })
const primary = (a: Address | null, others: Address[] = []) => {
  clerk.user = { primaryEmailAddress: a, emailAddresses: [...(a ? [a] : []), ...others] }
}

beforeEach(() => {
  clerk.userId = "user_a"
  clerk.claims = {}
  clerk.fail = false
  clerk.lookups = 0
  primary(address("albert@ufl.edu"))
  clearUflCache()
  vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("isUflEmail", () => {
  it.each(["albert@ufl.edu", "Albert@UFL.EDU", "a.b-c_d@Ufl.Edu", "x+clerk_test@ufl.edu"])("accepts %s", (email) => {
    expect(isUflEmail(email)).toBe(true)
  })

  it.each([
    "albert@gmail.com",
    "albert@ufl.edu.evil.com",
    "albert@evil-ufl.edu",
    "albert@notufl.edu",
    "albert@cise.ufl.edu",
    "albert@ufl.education",
    "albert@ufl.ed",
    "albert@ufl.edu.",
    "albert@ufl.edu ",
    "albert@ufl.edu\n@evil.com",
    "albert@ufl.edu@evil.com",
    "albert@evil.com@ufl.edu",
    "@ufl.edu",
    "ufl.edu",
    "albert@uﬂ.edu",
    "",
    null,
    undefined,
    42,
  ])("rejects %j", (email) => {
    expect(isUflEmail(email)).toBe(false)
  })
})

describe("uflFromClaims", () => {
  it("decides from a verified or unverified email claim", () => {
    expect(uflFromClaims({ email: "a@ufl.edu", email_verified: true })).toBe(true)
    expect(uflFromClaims({ email: "a@ufl.edu", email_verified: false })).toBe(false)
    expect(uflFromClaims({ email: "a@gmail.com", email_verified: true })).toBe(false)
    expect(uflFromClaims({ email: "a@ufl.edu.evil.com", email_verified: true })).toBe(false)
  })

  it.each([
    undefined,
    {},
    { email: "a@ufl.edu" },
    { email_verified: true },
    { email: "", email_verified: true },
    { email: null, email_verified: false },
    { email: "a@ufl.edu", email_verified: "true" },
    { email: "{{user.primary_email_address}}" },
  ])("defers to a lookup for %j", (claims) => {
    expect(uflFromClaims(claims)).toBeNull()
  })
})

describe("uflAccess", () => {
  it("uses the claims without calling Clerk", async () => {
    expect(await uflAccess("user_a", { email: "a@ufl.edu", email_verified: true })).toBe("allowed")
    expect(await uflAccess("user_a", { email: "a@gmail.com", email_verified: true })).toBe("blocked")
    expect(clerk.lookups).toBe(0)
  })

  it("looks the account up when the token has no claims", async () => {
    expect(await uflAccess("user_a", {})).toBe("allowed")
    expect(clerk.lookups).toBe(1)
  })

  it.each([
    ["a non-UF primary email", address("a@gmail.com"), []],
    ["a lookalike domain", address("a@ufl.edu.evil.com"), []],
    ["an unverified UF email", address("a@ufl.edu", "unverified"), []],
    ["an email with no verification", { emailAddress: "a@ufl.edu", verification: null }, []],
    ["a UF address that is only secondary", address("a@gmail.com"), [address("a@ufl.edu")]],
    ["no primary email", null, [address("a@ufl.edu")]],
  ] as const)("blocks %s", async (_, first, others) => {
    primary(first, [...others])
    expect(await uflAccess("user_a", {})).toBe("blocked")
  })

  it("caches an answer briefly, per user", async () => {
    vi.useFakeTimers()
    await uflAccess("user_a", {})
    primary(address("a@gmail.com"))
    expect(await uflAccess("user_a", {})).toBe("allowed")
    expect(clerk.lookups).toBe(1)
    expect(await uflAccess("user_b", {})).toBe("blocked")
    vi.advanceTimersByTime(60_001)
    expect(await uflAccess("user_a", {})).toBe("blocked")
  })

  it("rechecks a blocked account after a few seconds", async () => {
    vi.useFakeTimers()
    primary(address("a@ufl.edu", "unverified"))
    expect(await uflAccess("user_a", {})).toBe("blocked")
    primary(address("a@ufl.edu"))
    vi.advanceTimersByTime(5_001)
    expect(await uflAccess("user_a", {})).toBe("allowed")
  })

  it("reports a failed lookup as unknown and doesn't cache it", async () => {
    clerk.fail = true
    expect(await uflAccess("user_a", {})).toBe("unknown")
    clerk.fail = false
    expect(await uflAccess("user_a", {})).toBe("allowed")
  })
})

describe("requireUser", () => {
  const refusal = async (options?: { anyEmail: boolean }) => {
    const result = await requireUser(options)
    if (!("response" in result)) return null
    return { status: result.response.status, ...(await result.response.json()).error }
  }

  it("is 401 signed out", async () => {
    clerk.userId = null
    expect((await refusal())?.status).toBe(401)
    expect((await refusal({ anyEmail: true }))?.status).toBe(401)
  })

  it("returns the user id for a verified UF account", async () => {
    expect(await requireUser()).toEqual({ userId: "user_a" })
  })

  it("is 403 with the reason for anyone else", async () => {
    primary(address("a@gmail.com"))
    expect(await refusal()).toMatchObject({ status: 403, code: "FORBIDDEN", message: expect.stringContaining("@ufl.edu") })
  })

  it("fails closed, saying why, when the account can't be checked", async () => {
    clerk.fail = true
    expect(await refusal()).toMatchObject({ status: 500, code: "SERVER", message: expect.stringContaining("UF email") })
  })

  it("lets a blocked account through only when the caller allows any email", async () => {
    clerk.claims = { email: "a@gmail.com", email_verified: true }
    expect(await requireUser({ anyEmail: true })).toEqual({ userId: "user_a" })
  })
})

describe("API routes", () => {
  const root = join(process.cwd(), "app", "api")
  const routes = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((f) => /(^|[\\/])route\.ts$/.test(f))
    .map((f) => [f.replaceAll("\\", "/"), readFileSync(join(root, f), "utf8")] as const)

  it("all go through requireUser, never auth() on their own", () => {
    expect(routes.length).toBeGreaterThan(20)
    for (const [file, source] of routes) {
      expect(source, file).toContain("requireUser(")
      expect(source, file).not.toMatch(/\bauth\(\)/)
    }
  })

  it("only let account deletion skip the UF check", () => {
    expect(routes.filter(([, source]) => source.includes("anyEmail")).map(([file]) => file)).toEqual(["account/route.ts"])
  })
})
