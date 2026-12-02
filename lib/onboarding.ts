import type { FieldErrors } from "@/lib/forms"
import { todayInGainesville } from "@/lib/schedule"
/**
 * Onboarding profile collected after sign-up.
 *
 * Majors and catalog years come from GET /api/programs; the placeholder lists
 * below remain only for the mock API. Terms are generated from today's date.
 */
export type OnboardingProfile = {
  preferredName: string
  classStanding: string
  major: string
  catalogYear: string
  /** First term as a degree-seeking UF student ("Fall 2025"); not the first college term anywhere. Anchors Critical Tracking semesters. */
  entryTerm: string
  expectedGraduation: string
}
export const emptyProfile: OnboardingProfile = {
  preferredName: "",
  classStanding: "",
  major: "",
  catalogYear: "",
  entryTerm: "",
  expectedGraduation: "",
}
export type Option = { value: string; label: string }
export const CLASS_STANDING_OPTIONS: Option[] = [
  { value: "freshman", label: "Freshman" },
  { value: "sophomore", label: "Sophomore" },
  { value: "junior", label: "Junior" },
  { value: "senior", label: "Senior" },
]
export const PLACEHOLDER_MAJOR_OPTIONS: Option[] = [
  { value: "computer-engineering", label: "Computer Engineering" },
  { value: "computer-science", label: "Computer Science" },
  { value: "electrical-engineering", label: "Electrical Engineering" },
  { value: "undeclared", label: "Undeclared / exploring" },
]
export const PLACEHOLDER_CATALOG_YEARS: Option[] = [
  "2023-2024",
  "2024-2025",
  "2025-2026",
  "2026-2027",
].map((y) => ({ value: y, label: y }))
const SEASONS = ["Spring", "Summer", "Fall"] as const
const YEARS_BACK = 8
const YEARS_AHEAD = 8

const termAt = (order: number) => `${SEASONS[order % 3]} ${Math.floor(order / 3)}`
const asOptions = (orders: number[]) => orders.map((o) => ({ value: termAt(o), label: termAt(o) }))

/** The UF term a day ("YYYY-MM-DD") falls in, as termOrder(): Jan-Apr Spring, May-Jul Summer, Aug-Dec Fall. */
function currentOrder(today: string) {
  const [year, month] = today.split("-").map(Number)
  return year * 3 + (month <= 4 ? 0 : month <= 7 ? 1 : 2)
}

/** The latest first term allowed: the next Fall after this term, so an admitted student can pick it. */
function latestEntryOrder(now: number) {
  return now % 3 === 2 ? now + 3 : now + 2 - (now % 3)
}

/** First terms to offer: Fall eight years back through the next Fall, newest first. */
export function entryTermOptions(today = todayInGainesville()): Option[] {
  const now = currentOrder(today)
  const last = latestEntryOrder(now)
  const first = (Math.floor(now / 3) - YEARS_BACK) * 3 + 2
  return asOptions(Array.from({ length: last + 1 - first }, (_, i) => last - i))
}

/** Label and helper text for the first-term field, shared by onboarding and settings. */
export const ENTRY_TERM_HELP =
  "Your first term as a degree-seeking UF student. Transfers: your first UF term. After a summer start, semester 1 is the next fall."

/** Graduation terms to offer: this term through eight years ahead, soonest first. */
export function gradTermOptions(today = todayInGainesville()): Option[] {
  const now = currentOrder(today)
  return asOptions(Array.from({ length: YEARS_AHEAD * 3 + 1 }, (_, i) => now + i))
}

/** A saved value stays selectable even once it's outside the generated list. */
export function withCurrent(options: Option[], value: string): Option[] {
  return !value || options.some((o) => o.value === value) ? options : [{ value, label: value }, ...options]
}

/* Validation is wider than the lists, so a returning student's older term still saves. */
const EARLIEST_YEAR = 1990
const termInRange = (term: string, latest: number) => {
  const order = termOrder(term)
  return order !== null && order >= EARLIEST_YEAR * 3 && order <= latest
}

const GRAD_ORDER_ERROR = "Graduation has to come after your first term."

/**
 * Field errors once `field` has been edited: its own error goes, and so does
 * the graduation-order error when the first term changes, since that can fix it.
 */
export function errorsAfterChange(errors: FieldErrors | undefined, field: keyof OnboardingProfile) {
  if (!errors) return errors
  const next: FieldErrors = { ...errors, [field]: undefined }
  if (field === "entryTerm" && errors.expectedGraduation?.[0] === GRAD_ORDER_ERROR) next.expectedGraduation = undefined
  return next
}

/** Human-readable labels, used by FormErrorSummary links and the review step. */
export const PROFILE_LABELS: Record<keyof OnboardingProfile, string> = {
  preferredName: "Preferred name",
  classStanding: "Class standing",
  major: "Major",
  catalogYear: "Catalog year",
  entryTerm: "First term at UF",
  expectedGraduation: "Expected graduation",
}
export const ONBOARDING_STEPS = [
  {
    id: "about",
    title: "About you",
    fields: ["preferredName", "classStanding"],
  },
  {
    id: "program",
    title: "Your program",
    fields: ["major", "catalogYear", "entryTerm", "expectedGraduation"],
  },
  { id: "review", title: "Review", fields: [] },
  /*
   * After the profile is saved: the survey is stored against the profile, and
   * Q3/Q6 depend on the major. Optional; its schema lives in lib/survey.ts.
   */
  { id: "interests", title: "Interests", fields: [] },
] as const satisfies ReadonlyArray<{
  id: string
  title: string
  fields: ReadonlyArray<keyof OnboardingProfile>
}>
const NAME_MAX = 50
/** "Fall 2025" -> a number that sorts terms in time order, or null. */
export function termOrder(term: string): number | null {
  const m = term.match(/^(Spring|Summer|Fall) (\d{4})$/)
  if (!m) return null
  return Number(m[2]) * 3 + ["Spring", "Summer", "Fall"].indexOf(m[1])
}

function oneOf(options: Option[], value: string) {
  return options.some((o) => o.value === value)
}
/**
 * Validate the given fields of a profile. Pure function so it can be
 * reused by a server action later (never trust client-side checks alone).
 */
export function validateProfile(
  profile: OnboardingProfile,
  fields: ReadonlyArray<keyof OnboardingProfile> = Object.keys(
    profile
  ) as (keyof OnboardingProfile)[]
): FieldErrors {
  const errors: FieldErrors = {}
  const add = (k: keyof OnboardingProfile, msg: string) => {
    ;(errors[k] ??= []).push(msg)
  }
  for (const field of fields) {
    const value = profile[field].trim()
    switch (field) {
      case "preferredName":
        if (!value) add(field, "Enter the name you'd like us to use.")
        else if (value.length > NAME_MAX)
          add(field, `Keep it under ${NAME_MAX} characters.`)
        break
      case "classStanding":
        if (!oneOf(CLASS_STANDING_OPTIONS, value))
          add(field, "Choose your class standing.")
        break
      case "major":
        if (!oneOf(PLACEHOLDER_MAJOR_OPTIONS, value))
          add(field, "Choose your major, or pick “Undeclared”.")
        break
      case "catalogYear":
        if (!oneOf(PLACEHOLDER_CATALOG_YEARS, value))
          add(field, "Choose the catalog year you entered under.")
        break
      case "entryTerm":
        if (!termInRange(value, latestEntryOrder(currentOrder(todayInGainesville()))))
          add(field, "Choose your first term at UF.")
        break
      case "expectedGraduation": {
        if (!termInRange(value, currentOrder(todayInGainesville()) + YEARS_AHEAD * 3)) {
          add(field, "Choose when you expect to graduate.")
          break
        }
        const start = termOrder(profile.entryTerm.trim())
        const end = termOrder(value)
        if (fields.includes("entryTerm") && start !== null && end !== null && end <= start)
          add(field, GRAD_ORDER_ERROR)
        break
      }
    }
  }
  return errors
}