import { describe, expect, it, vi } from "vitest"
import { isAwaitingCode, signUpFieldErrors, startSignUp, toSignUpProblem, UFL_EMAIL_ERROR, type SignUpStarter } from "./sign-up"

function clerk(results: { password?: unknown; send?: unknown } = {}) {
  return {
    password: vi.fn<SignUpStarter["password"]>(async () => ({ error: results.password ?? null })),
    verifications: { sendEmailCode: vi.fn(async () => ({ error: results.send ?? null })) },
  }
}

describe("startSignUp", () => {
  it.each(["a@gmail.com", "a@ufl.edu.evil.com", "a@cise.ufl.edu", "a@evil-ufl.edu", "a", ""])(
    "sends nothing to Clerk for %j",
    async (email) => {
      const signUp = clerk()
      const problem = await startSignUp(signUp, email, "correct horse battery")
      expect(problem?.fieldErrors.email).toBeTruthy()
      expect(signUp.password).not.toHaveBeenCalled()
      expect(signUp.verifications.sendEmailCode).not.toHaveBeenCalled()
    }
  )

  it("creates the account with the trimmed address, then sends the code", async () => {
    const signUp = clerk()
    expect(await startSignUp(signUp, "  Albert@UFL.edu ", "eight ch")).toBeNull()
    expect(signUp.password).toHaveBeenCalledWith({ emailAddress: "Albert@UFL.edu", password: "eight ch" })
    expect(signUp.verifications.sendEmailCode).toHaveBeenCalledOnce()
  })

  it("sends no code when Clerk refuses the account", async () => {
    const signUp = clerk({ password: { errors: [{ code: "form_password_pwned", longMessage: "Pick another.", meta: { paramName: "password" } }] } })
    expect(await startSignUp(signUp, "a@ufl.edu", "long enough")).toEqual({ fieldErrors: { password: ["Pick another."] } })
    expect(signUp.verifications.sendEmailCode).not.toHaveBeenCalled()
  })

  it("reports a code that couldn't be sent, and a thrown error", async () => {
    expect((await startSignUp(clerk({ send: { message: "Too many requests." } }), "a@ufl.edu", "long enough"))?.message).toBe("Too many requests.")
    const offline = clerk()
    offline.password.mockRejectedValue(new Error("Failed to fetch"))
    expect((await startSignUp(offline, "a@ufl.edu", "long enough"))?.message).toBe("Failed to fetch")
  })
})

describe("signUpFieldErrors", () => {
  it("names each missing or wrong field", () => {
    expect(signUpFieldErrors("a@gmail.com", "")).toEqual({ email: [UFL_EMAIL_ERROR], password: ["Choose a password."] })
    expect(signUpFieldErrors("a@ufl.edu", "eight ch")).toEqual({})
  })

  it("wants at least 8 characters, and sends nothing to Clerk for fewer", async () => {
    expect(signUpFieldErrors("a@ufl.edu", "seven c").password).toEqual(["Use at least 8 characters."])
    const signUp = clerk()
    await startSignUp(signUp, "a@ufl.edu", "short")
    expect(signUp.password).not.toHaveBeenCalled()
  })
})

describe("isAwaitingCode", () => {
  const attempt = { emailAddress: "a@ufl.edu", unverifiedFields: ["email_address"], missingFields: [] as string[] }

  it("asks for the code only once the account was accepted", () => {
    expect(isAwaitingCode(attempt, false)).toBe(true)
    expect(isAwaitingCode(attempt, true)).toBe(false)
    expect(isAwaitingCode({ ...attempt, missingFields: ["password"] }, false)).toBe(false)
    expect(isAwaitingCode({ ...attempt, emailAddress: null }, false)).toBe(false)
  })
})

describe("toSignUpProblem", () => {
  it("puts a field error under its field, rewording an existing account", () => {
    const problem = toSignUpProblem({ errors: [{ code: "form_identifier_exists", meta: { paramName: "email_address" } }] })
    expect(problem.fieldErrors.email?.[0]).toMatch(/Sign in instead/)
  })

  it("keeps other errors for the form as a whole", () => {
    expect(toSignUpProblem({ code: "captcha_invalid", longMessage: "The CAPTCHA failed." })).toEqual({ message: "The CAPTCHA failed.", fieldErrors: {} })
    expect(toSignUpProblem(undefined).message).toMatch(/went wrong/)
  })
})
