"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useAuth, useSignUp } from "@clerk/nextjs"
import { FormErrorSummary } from "@/components/forms/form-error-summary"
import { FormField } from "@/components/forms/form-field"
import { SubmitButton } from "@/components/forms/submit-button"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { isAwaitingCode, PASSWORD_HINT, startSignUp, toSignUpProblem, type SignUpProblem } from "@/lib/auth/sign-up"
import { errorState, fieldError, initialFormState, type FormState } from "@/lib/forms"

const LABELS = { email: "UF email", password: "Password", code: "Verification code" }
const RESEND_SECONDS = 30

const asState = (problem: SignUpProblem): FormState => errorState(problem.fieldErrors, problem.message)

/*
 * Our own sign-up in place of Clerk's <SignUp/>, so a non-UF address is turned
 * away before it reaches Clerk. That is a courtesy, not the lock: the server
 * checks every account (lib/server/ufl-access.ts).
 */
export function SignUpForm() {
  const { signUp } = useSignUp()
  const { isSignedIn } = useAuth()
  const router = useRouter()
  const [email, setEmail] = React.useState("")
  const [password, setPassword] = React.useState("")
  const [code, setCode] = React.useState("")
  const [state, setState] = React.useState<FormState>(initialFormState)
  const [pending, setPending] = React.useState(false)
  const [notice, setNotice] = React.useState("")
  const [wait, setWait] = React.useState(0)
  /* True after creating the account failed, so a half-made attempt doesn't move on. */
  const [refused, setRefused] = React.useState(false)

  /* Clerk keeps the attempt, so a reload on the code step comes back to it. */
  const awaitingCode = isAwaitingCode(signUp, refused)
  const complete = signUp.status === "complete"

  React.useEffect(() => {
    if (isSignedIn) router.replace("/")
  }, [isSignedIn, router])

  React.useEffect(() => {
    if (wait <= 0) return
    const timer = setTimeout(() => setWait(wait - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])

  async function run(action: () => Promise<SignUpProblem | null>) {
    if (pending) return
    setPending(true)
    setNotice("")
    setState(initialFormState)
    try {
      const problem = await action()
      if (problem) setState(asState(problem))
    } catch (e) {
      setState(asState(toSignUpProblem(e)))
    } finally {
      setPending(false)
    }
  }

  async function finish(): Promise<SignUpProblem | null> {
    const { error } = await signUp.finalize({
      navigate: ({ decorateUrl }) => {
        const url = decorateUrl("/")
        if (url.startsWith("http")) window.location.href = url
        else router.push(url)
      },
    })
    return error ? toSignUpProblem(error) : null
  }

  function createAccount(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    run(async () => {
      setRefused(true)
      const problem = await startSignUp(signUp, email, password)
      if (!problem) {
        setRefused(false)
        setWait(RESEND_SECONDS)
      }
      return problem
    })
  }

  function verify(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    run(async () => {
      if (!code.trim()) return { fieldErrors: { code: ["Enter the code from the email."] } }
      const { error } = await signUp.verifications.verifyEmailCode({ code: code.trim() })
      // Complete even with an error means an earlier try already verified it.
      if (signUp.status === "complete") return finish()
      if (error) return toSignUpProblem(error)
      if (signUp.missingFields.length) {
        return {
          message: `Your email is verified, but sign-up also asks for: ${signUp.missingFields.join(", ")}. Please tell the GatorAdvisor team.`,
          fieldErrors: {},
        }
      }
      return null
    })
  }

  function resend() {
    run(async () => {
      const { error } = await signUp.verifications.sendEmailCode()
      if (error) return toSignUpProblem(error)
      setNotice("We sent a new code.")
      setWait(RESEND_SECONDS)
      return null
    })
  }

  function startOver() {
    run(async () => {
      await signUp.reset()
      setCode("")
      setWait(0)
      return null
    })
  }

  return (
    <div className="w-full max-w-[25rem] rounded-2xl border border-border bg-card p-6 sm:p-8">
      <h1 className="text-lg font-semibold">{awaitingCode ? "Check your email" : "Create your account"}</h1>
      <p className="mt-2 text-sm break-words text-muted-foreground">
        {awaitingCode
          ? `Enter the code we sent to ${signUp.emailAddress}.`
          : "GatorAdvisor is for UF students. Use your @ufl.edu email."}
      </p>

      <div className="mt-5 flex flex-col gap-4">
        <FormErrorSummary state={state} labels={LABELS} />

        {complete ? (
          <Button className="h-11 w-full" disabled={pending} onClick={() => run(finish)}>
            {pending ? "Signing you in…" : "Continue"}
          </Button>
        ) : awaitingCode ? (
          <form noValidate onSubmit={verify} className="flex flex-col gap-4">
            <FormField id="code" label={LABELS.code} error={fieldError(state, "code")} required>
              {(p) => (
                <Input
                  {...p}
                  autoFocus
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  className="h-11"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              )}
            </FormField>
            <SubmitButton pending={pending} pendingLabel="Checking…" className="h-11 w-full">
              Verify email
            </SubmitButton>
            <div className="flex flex-wrap justify-between gap-2">
              <Button type="button" variant="link" className="h-11 px-0" disabled={pending || wait > 0} onClick={resend}>
                {wait > 0 ? `Resend code in ${wait}s` : "Resend code"}
              </Button>
              <Button type="button" variant="link" className="h-11 px-0" disabled={pending} onClick={startOver}>
                Use a different email
              </Button>
            </div>
          </form>
        ) : (
          <form noValidate onSubmit={createAccount} className="flex flex-col gap-4">
            <FormField id="email" label={LABELS.email} error={fieldError(state, "email")} required>
              {(p) => (
                <Input
                  {...p}
                  type="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="you@ufl.edu"
                  className="h-11"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              )}
            </FormField>
            <FormField
              id="password"
              label={LABELS.password}
              description={PASSWORD_HINT}
              error={fieldError(state, "password")}
              required
            >
              {(p) => (
                <Input
                  {...p}
                  type="password"
                  autoComplete="new-password"
                  className="h-11"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              )}
            </FormField>
            <SubmitButton pending={pending} pendingLabel="Creating account…" className="h-11 w-full">
              Create account
            </SubmitButton>
          </form>
        )}

        <p aria-live="polite" className="text-sm text-muted-foreground empty:hidden">
          {notice}
        </p>
        {/* Clerk puts its bot check here when the instance has bot sign-up protection on. */}
        <div id="clerk-captcha" data-cl-theme="auto" data-cl-size="flexible" className="empty:hidden" />
      </div>

      <p className="mt-5 text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/sign-in" className="font-medium text-brand-blue underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  )
}
