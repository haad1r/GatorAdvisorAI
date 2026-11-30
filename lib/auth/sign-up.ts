import { isUflEmail } from "@/lib/auth/ufl"
import { hasErrors, type FieldErrors } from "@/lib/forms"

/* The sign-up form's rules, kept out of the component so they can be tested. */

export const UFL_EMAIL_ERROR = "Use your @ufl.edu email address."
/* Keep the Clerk dashboard's minimum password length the same: Clerk enforces its own. */
export const PASSWORD_MIN = 8
export const PASSWORD_HINT = `At least ${PASSWORD_MIN} characters.`

export type SignUpProblem = { message?: string; fieldErrors: FieldErrors }

/**
 * Whether to ask for the emailed code. Clerk can keep an attempt with the email
 * unverified after refusing the password, and that must stay on the first step.
 */
export function isAwaitingCode(
  signUp: { emailAddress: string | null; unverifiedFields: string[]; missingFields: string[] },
  refused: boolean
) {
  return (
    !refused &&
    isUflEmail(signUp.emailAddress ?? "") &&
    signUp.unverifiedFields.includes("email_address") &&
    !signUp.missingFields.includes("password")
  )
}

/** The part of Clerk's SignUp resource (useSignUp) that creating an account uses. */
export type SignUpStarter = {
  password: (params: { emailAddress: string; password: string }) => Promise<{ error: unknown }>
  verifications: { sendEmailCode: () => Promise<{ error: unknown }> }
}

export function signUpFieldErrors(email: string, password: string): FieldErrors {
  const errors: FieldErrors = {}
  if (!email.trim()) errors.email = ["Enter your @ufl.edu email address."]
  else if (!isUflEmail(email.trim())) errors.email = [UFL_EMAIL_ERROR]
  if (!password) errors.password = ["Choose a password."]
  else if (password.length < PASSWORD_MIN) errors.password = [`Use at least ${PASSWORD_MIN} characters.`]
  return errors
}

const FIELDS: Record<string, string> = { email_address: "email", password: "password", code: "code" }

/* Clerk's own wording, except where it doesn't say what to do next. */
const MESSAGES: Record<string, string> = {
  form_identifier_exists: "There's already an account for this email. Sign in instead.",
  verification_expired: "That code has expired. Send a new one.",
}

type ClerkFailure = {
  code?: string
  message?: string
  longMessage?: string
  meta?: { paramName?: string }
}

/** A Clerk error, from a returned `{ error }` or a thrown one, under the field it's about. */
export function toSignUpProblem(error: unknown): SignUpProblem {
  const outer = (error ?? {}) as ClerkFailure & { errors?: ClerkFailure[] }
  const first = outer.errors?.[0] ?? outer
  const message =
    MESSAGES[first.code ?? ""] ?? first.longMessage ?? first.message ?? "Something went wrong. Check your connection and try again."
  const field = FIELDS[first.meta?.paramName ?? ""]
  return field ? { fieldErrors: { [field]: [message] } } : { message, fieldErrors: {} }
}

/**
 * Creates the account and emails the code. A non-UF address returns here, so
 * nothing about it is sent to Clerk.
 */
export async function startSignUp(
  signUp: SignUpStarter,
  email: string,
  password: string
): Promise<SignUpProblem | null> {
  const fieldErrors = signUpFieldErrors(email, password)
  if (hasErrors(fieldErrors)) return { fieldErrors }
  try {
    const created = await signUp.password({ emailAddress: email.trim(), password })
    if (created.error) return toSignUpProblem(created.error)
    const sent = await signUp.verifications.sendEmailCode()
    return sent.error ? toSignUpProblem(sent.error) : null
  } catch (e) {
    return toSignUpProblem(e)
  }
}
