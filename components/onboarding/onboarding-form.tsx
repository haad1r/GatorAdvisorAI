"use client"

import * as React from "react"
import Link from "next/link"
import { CheckIcon } from "lucide-react"
import { cn } from "cn"
import { Button } from "../ui/button"
import { Input } from "../ui/input"
import { NativeSelect } from "../ui/native-select"
import { FormField } from "../forms/form-field"
import { FormErrorSummary } from "../forms/form-error-summary"
import { SubmitButton } from "../forms/submit-button"
import {
  errorState,
  fieldError,
  hasErrors,
  initialFormState,
  type FormState,
} from "../../lib/forms"
import {
  CLASS_STANDING_OPTIONS,
  ONBOARDING_STEPS,
  PLACEHOLDER_ENTRY_TERMS,
  PLACEHOLDER_GRAD_TERMS,
  PROFILE_LABELS,
  emptyProfile,
  errorsAfterChange,
  validateProfile,
  type OnboardingProfile,
  type Option,
} from "../../lib/onboarding"
import { useApi } from "../../lib/api/use-api"
import { useLoad } from "@/lib/api/use-load"
import type { ProgramList } from "@/lib/api/types"
import { majorOptions, profileErrors } from "@/lib/programs"
import { LoadFailed } from "@/components/feedback/load-failed"
import { LoadingBlock } from "@/components/feedback/loading-block"
import { toFormState } from "../../lib/api/errors"
import { SurveyForm } from "./survey-form"

const INTERESTS_STEP = ONBOARDING_STEPS.findIndex((s) => s.id === "interests")
/** The steps that collect profile fields, shown on the review step. */
const PROFILE_STEPS = ONBOARDING_STEPS.filter((s) => s.fields.length > 0)

/** Matches the raised, frosted card Clerk uses for sign-in and sign-up. */
const clerkCardClass =
  "w-full max-w-[25rem] rounded-2xl border border-black/8 bg-white/80 p-8 backdrop-blur-[20px] dark:border-white/10 dark:bg-card/80"

const clerkCardStyle = {
  boxShadow:
    "0 5px 15px rgba(0, 0, 0, 0.08), 0 15px 35px -5px rgba(25, 28, 33, 0.2)",
} as const

/** Saves through the shared API client unless `onSubmit` is passed (e.g. in tests). */
export function OnboardingForm({
  onSubmit,
}: {
  onSubmit?: (profile: OnboardingProfile) => Promise<FormState>
}) {
  const api = useApi()
  async function saveProfile(profile: OnboardingProfile): Promise<FormState> {
    const result = await api.saveProfile(profile)
    return result.ok
      ? { status: "success", message: "Profile saved." }
      : toFormState(result.error)
  }
  const programsFetcher = React.useCallback(() => api.getPrograms(), [api])
  const programs = useLoad(programsFetcher)
  const programList = programs.state.kind === "ok" ? programs.state.data : null
  const [step, setStep] = React.useState(0)
  const [profile, setProfile] = React.useState<OnboardingProfile>(emptyProfile)
  const [state, setState] = React.useState<FormState>(initialFormState)
  const [pending, setPending] = React.useState(false)
  const [done, setDone] = React.useState<null | { surveySaved: boolean }>(null)
  const headingRef = React.useRef<HTMLHeadingElement>(null)

  const current = ONBOARDING_STEPS[step]
  const isReview = current.id === "review"

  function update(field: keyof OnboardingProfile, value: string) {
    setProfile((p) => ({ ...p, [field]: value }))
    // Clear that field's error as soon as the user fixes it.
    setState((s) => ({ ...s, fieldErrors: errorsAfterChange(s.fieldErrors, field) }))
  }

  function goTo(next: number) {
    setStep(next)
    setState(initialFormState)
    // Move focus to the new step's heading for screen readers / keyboard.
    requestAnimationFrame(() => headingRef.current?.focus())
  }

  /** validateProfile, with the major and catalog year checked against the real catalog. */
  function check(fields: readonly (keyof OnboardingProfile)[]) {
    const errors = validateProfile(profile, fields.filter((f) => f !== "major" && f !== "catalogYear"))
    const real = programList ? profileErrors(profile, programList) : null
    for (const field of ["major", "catalogYear"] as const) {
      if (!fields.includes(field)) continue
      const found = real ? real[field] : ["The list of majors hasn't loaded yet."]
      if (found) errors[field] = found
    }
    return errors
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!isReview) {
      const errors = check(current.fields)
      if (hasErrors(errors)) return setState(errorState(errors))
      return goTo(step + 1)
    }

    const errors = check(Object.keys(PROFILE_LABELS) as (keyof OnboardingProfile)[])
    if (hasErrors(errors)) return setState(errorState(errors))
    setPending(true)
    try {
      const saved = await (onSubmit ?? saveProfile)(profile)
      // Profile saved: move on to the optional interest survey.
      if (saved.status === "success") goTo(INTERESTS_STEP)
      else setState(saved)
    } catch {
      setState({
        status: "error",
        message: "We couldn't save your profile. Check your connection and try again.",
        submittedAt: Date.now(),
      })
    } finally {
      setPending(false)
    }
  }

  if (done) {
    return <Done name={profile.preferredName} surveySaved={done.surveySaved} />
  }

  if (current.id === "interests") {
    return (
      <div className={cn(clerkCardClass, "flex flex-col gap-6")} style={clerkCardStyle}>
        <StepIndicator current={step} />
        <SurveyForm
          major={profile.major}
          last={null}
          header={
            <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold outline-none">
              {current.title}
            </h2>
          }
          secondaryAction={
            <Button type="button" variant="outline" onClick={() => setDone({ surveySaved: false })}>
              Skip for now
            </Button>
          }
          submitLabel="Save and finish"
          onSaved={() => setDone({ surveySaved: true })}
        />
      </div>
    )
  }

  return (
    <div className={cn(clerkCardClass, "flex flex-col gap-6")} style={clerkCardStyle}>
      <StepIndicator current={step} />

      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-5">
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="text-lg font-semibold outline-none"
        >
          {current.title}
        </h2>

        <FormErrorSummary state={state} labels={PROFILE_LABELS} />

        {current.id === "about" ? (
          <>
            <FormField
              id="preferredName"
              label={PROFILE_LABELS.preferredName}
              description="Shown in your dashboard and advisor chat."
              error={fieldError(state, "preferredName")}
              required
            >
              {(p) => (
                <Input
                  {...p}
                  autoComplete="given-name"
                  maxLength={60}
                  value={profile.preferredName}
                  onChange={(e) => update("preferredName", e.target.value)}
                />
              )}
            </FormField>
            <SelectField
              field="classStanding"
              options={CLASS_STANDING_OPTIONS}
              profile={profile}
              state={state}
              update={update}
            />
          </>
        ) : null}

        {current.id === "program" ? (
          <>
            {programs.state.kind === "loading" && <LoadingBlock />}
            {programs.state.kind === "error" && <LoadFailed error={programs.state.error} onRetry={programs.retry} />}
            <SelectField
              field="major"
              options={programList ? majorOptions(programList) : []}
              profile={profile}
              state={state}
              update={update}
            />
            <SelectField
              field="catalogYear"
              description="Usually the year you started at UF. It decides which requirements apply to you."
              options={(programList?.catalogYears ?? []).map((y) => ({ value: y, label: y }))}
              profile={profile}
              state={state}
              update={update}
            />
            <SelectField
              field="entryTerm"
              description="Used to count your semesters for Critical Tracking."
              options={PLACEHOLDER_ENTRY_TERMS}
              profile={profile}
              state={state}
              update={update}
            />
            <SelectField
              field="expectedGraduation"
              options={PLACEHOLDER_GRAD_TERMS}
              profile={profile}
              state={state}
              update={update}
            />
          </>
        ) : null}

        {isReview ? <Review profile={profile} programs={programList} onEdit={goTo} /> : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          {step > 0 ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => goTo(step - 1)}
              disabled={pending}
            >
              Back
            </Button>
          ) : (
            <span />
          )}
          <SubmitButton pending={pending} pendingLabel="Saving…">
            {isReview ? "Save and continue" : "Continue"}
          </SubmitButton>
        </div>
      </form>
    </div>
  )
}

function SelectField({
  field,
  options,
  description,
  profile,
  state,
  update,
}: {
  field: keyof OnboardingProfile
  options: Option[]
  description?: string
  profile: OnboardingProfile
  state: FormState
  update: (field: keyof OnboardingProfile, value: string) => void
}) {
  return (
    <FormField
      id={field}
      label={PROFILE_LABELS[field]}
      description={description}
      error={fieldError(state, field)}
      required
    >
      {(p) => (
        <NativeSelect
          {...p}
          value={profile[field]}
          onChange={(e) => update(field, e.target.value)}
        >
          <option value="" disabled>
            Select…
          </option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </NativeSelect>
      )}
    </FormField>
  )
}

function StepIndicator({ current }: { current: number }) {
  return (
    <nav aria-label="Onboarding progress">
      <p className="mb-2 text-xs text-muted-foreground">
        Step {current + 1} of {ONBOARDING_STEPS.length}
      </p>
      <ol className="flex gap-2">
        {ONBOARDING_STEPS.map((s, i) => (
          <li
            key={s.id}
            aria-current={i === current ? "step" : undefined}
            className="flex flex-1 flex-col gap-1.5"
          >
            <span
              aria-hidden="true"
              className={cn(
                "h-1 rounded-full",
                i <= current ? "bg-primary" : "bg-muted"
              )}
            />
            <span
              className={cn(
                "text-xs",
                i === current ? "font-medium" : "text-muted-foreground"
              )}
            >
              {i < current ? <span className="sr-only">Completed: </span> : null}
              {s.title}
            </span>
          </li>
        ))}
      </ol>
    </nav>
  )
}

function labelFor(field: keyof OnboardingProfile, value: string, programs: ProgramList | null) {
  const lists: Partial<Record<keyof OnboardingProfile, Option[]>> = {
    classStanding: CLASS_STANDING_OPTIONS,
    major: programs ? majorOptions(programs) : [],
  }
  return lists[field]?.find((o) => o.value === value)?.label ?? value
}

function Review({
  profile,
  programs,
  onEdit,
}: {
  profile: OnboardingProfile
  programs: ProgramList | null
  onEdit: (step: number) => void
}) {
  return (
    <div className="flex flex-col gap-4">
      {PROFILE_STEPS.map((s) => (
        <section key={s.id} className="rounded-lg border border-border p-3">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-medium">{s.title}</h3>
            <Button
              type="button"
              variant="link"
              size="sm"
              onClick={() => onEdit(ONBOARDING_STEPS.indexOf(s))}
              aria-label={`Edit ${s.title}`}
            >
              Edit
            </Button>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            {s.fields.map((f) => (
              <React.Fragment key={f}>
                <dt className="text-muted-foreground">{PROFILE_LABELS[f]}</dt>
                <dd className="break-words">
                  {labelFor(f, profile[f], programs) || "—"}
                </dd>
              </React.Fragment>
            ))}
          </dl>
        </section>
      ))}
    </div>
  )
}

function Done({ name, surveySaved }: { name: string; surveySaved: boolean }) {
  return (
    <div
      className={cn(clerkCardClass, "flex flex-col gap-5")}
      style={clerkCardStyle}
      role="status"
    >
      <div className="flex items-center gap-3">
        <span className="flex size-9 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <CheckIcon aria-hidden="true" className="size-5" />
        </span>
        <h2 className="text-lg font-semibold">You&apos;re all set, {name.trim()}.</h2>
      </div>
      <p className="text-sm text-muted-foreground">
        {surveySaved
          ? "Your interests are saved, and recommendations will follow them. "
          : "You can take the interest survey any time from Settings. "}
        Next, import your transcript so we can mark the courses you&apos;ve
        already completed. You can also do this later.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button render={<Link href="/import" />} nativeButton={false}>
          Import transcript
        </Button>
        <Button variant="outline" render={<Link href="/" />} nativeButton={false}>
          Skip for now
        </Button>
      </div>
    </div>
  )
}
