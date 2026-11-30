import type { FieldErrors } from "@/lib/forms"
import { validateProfile, type OnboardingProfile } from "@/lib/onboarding"
import type { ProgramList, ProgramOption } from "@/lib/api/types"

/*
 * The real majors and catalog years (GET /api/programs) for a profile.
 * Pure, so Settings, the mock and PUT /api/profile run the same check.
 */

export const UNDECLARED = "undeclared"

/** "Computer Science (BSCS, Engineering)", "Sociology (BA, Liberal Arts and Sciences, UF Online)". */
export function programLabel(p: ProgramOption) {
  const details = [p.degree, p.college, p.online ? "UF Online" : null].filter(Boolean)
  return details.length ? `${p.name} (${details.join(", ")})` : p.name
}

/** The major dropdown's options: the real programs, then "Undeclared". */
export function majorOptions(list: ProgramList) {
  return [
    ...list.programs.map((p) => ({
      value: p.id,
      label: p.status === "needs_review" ? `${programLabel(p)}: not verified yet` : programLabel(p),
    })),
    { value: UNDECLARED, label: "Undeclared / exploring" },
  ]
}

/** The short name for the top bar: "Computer Science", or the id when it isn't in the list. */
export function programName(id: string, list: ProgramList | null) {
  if (id === UNDECLARED) return "Undeclared"
  return list?.programs.find((p) => p.id === id)?.name ?? null
}

const OTHER_FIELDS = ["preferredName", "classStanding", "entryTerm", "expectedGraduation"] as const

/** validateProfile for every field, with the major and catalog year checked against the real catalog instead of the placeholder lists. */
export function profileErrors(profile: OnboardingProfile, list: ProgramList): FieldErrors {
  const errors = validateProfile(profile, OTHER_FIELDS)
  const major = profile.major.trim()
  if (major !== UNDECLARED && !list.programs.some((p) => p.id === major))
    errors.major = ["Choose your major, or pick “Undeclared”."]
  if (!list.catalogYears.includes(profile.catalogYear.trim()))
    errors.catalogYear = [`Choose a catalog year we have data for (${list.catalogYears.join(", ")}).`]
  return errors
}
