"use client"

import * as React from "react"
import { RequirementCard, Sources } from "@/components/audit/audit-view"
import { ProgressBar, Stat } from "@/components/audit/stats"
import { ChatMessageView } from "@/components/advisor/advisor-chat"
import { EmptyState } from "@/components/feedback/empty-state"
import { LoadFailed } from "@/components/feedback/load-failed"
import { LoadingBlock } from "@/components/feedback/loading-block"
import { PageHeader, subtitleClass, titleClass } from "@/components/nav/page-header"
import { CourseCard } from "@/components/courses/course-search"
import { TermTimeline, type TermBar } from "@/components/dashboard/dashboard-view"
import { PlanYears } from "@/components/plan/plan-years"
import { RecommendationCard, RecommendationNotices } from "@/components/recommendations/recommendations-view"
import { Button } from "@/components/ui/button"
import { Select } from "@/components/ui/select"
import { FormField } from "@/components/forms/form-field"
import type { AdvisorMeta, ApiErrorCode, ChatMessage, CourseSummary } from "@/lib/api/types"
import { advisorQuotesFixture } from "@/lib/mocks/advisor-fixtures"
import { auditFixture } from "@/lib/mocks/audit-fixtures"
import { mockPlan, planDefaults } from "@/lib/mocks/plan-fixtures"
import { recommendationsFixture } from "@/lib/mocks/recommendation-fixtures"

/* #21's shared pieces, rendered by the real components with the mock data. Buttons call the mock API at most. */

const noop = () => {}

/* One of each kind of dashboard term bar. */
const termBars: TermBar[] = [
  { term: "Fall 2025", state: "done", credits: 15, plan: null },
  { term: "Spring 2026", state: "done", credits: null, plan: null },
  { term: "Fall 2026", state: "now", credits: 13, plan: null },
  { term: "Spring 2027", state: "planned", credits: null, plan: { credits: 15, courses: ["COP 3530", "MAS 3114"] } },
  { term: "Fall 2027", state: "planned", credits: null, plan: { credits: 12, courses: ["CDA 3101"] } },
  { term: "Spring 2028", state: "planned", credits: null, plan: null },
]

const course: CourseSummary = {
  id: "cop3530",
  code: "COP 3530",
  name: "Data Structures and Algorithm",
  credits: { min: 3, max: 3 },
  genEd: [],
  quest: null,
  department: { slug: "computer_and_information_science_and_engineering", name: "Computer and Information Science and Engineering" },
  level: 3000,
  offeredNextTerm: true,
  bestRating: { quality: 4.4, instructor: "Ana Good" },
}

const meta = (m: Partial<AdvisorMeta>): AdvisorMeta => ({ version: 1, kind: "engine", notice: null, sources: auditFixture.requirements[0].sources, recordVersion: 1, ...m })
const message = (role: ChatMessage["role"], content: string, sources: AdvisorMeta | null = null): ChatMessage => ({
  id: `${role}-${content.length}`,
  role,
  content,
  sources,
  createdAt: "2026-11-30T15:00:00Z",
})

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  const id = React.useId()
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-2">
      <h2 id={id} className="text-sm font-medium">
        {title}
      </h2>
      {children}
    </section>
  )
}

const GRADE_CHOICES = ["A", "A-", "B+", "B", "B-"].map((g) => ({ value: g, label: g }))

function DropdownDemo() {
  const [grade, setGrade] = React.useState("B+")
  const [term, setTerm] = React.useState("")
  return (
    <div className="grid max-w-xl gap-4 sm:grid-cols-2">
      <FormField id="demo-grade" label="Grade">
        {(p) => <Select {...p} value={grade} onValueChange={setGrade} options={GRADE_CHOICES} />}
      </FormField>
      <FormField id="demo-term" label="First term at UF" error={term ? undefined : "Choose your first term."} required>
        {(p) => <Select {...p} value={term} onValueChange={setTerm} placeholder="Select…" options={["Fall 2025", "Spring 2026"].map((t) => ({ value: t, label: t }))} />}
      </FormField>
      <FormField id="demo-disabled" label="Grade (in progress)">
        {(p) => <Select {...p} value="" disabled onValueChange={noop} options={[{ value: "", label: "In progress" }]} />}
      </FormField>
    </div>
  )
}

const failed = (code: ApiErrorCode) => <LoadFailed error={{ code, message: "" }} onRetry={noop} />
const empty = (title: string, description: string) => <EmptyState title={title} description={description} />

/* What the screen around a component shows when there is nothing to put in it yet (#21). Wording as in the real screens. */
function States({ name, emptyState, loading = <LoadingBlock />, error = failed("SERVER") }: { name: string; emptyState: React.ReactNode; loading?: React.ReactNode; error?: React.ReactNode }) {
  return (
    <details aria-label={`${name} states`} className="text-sm">
      <summary className="min-h-10 cursor-pointer py-2 font-medium text-muted-foreground">Loading, empty and error</summary>
      <div className="flex flex-col gap-4 pb-2">
        {(
          [
            ["Loading", loading],
            ["Empty", emptyState],
            ["Error", error],
          ] as const
        ).map(([label, state]) => (
          <div key={label} className="flex flex-col gap-2">
            <p className="text-xs font-medium text-muted-foreground">{label}</p>
            {state}
          </div>
        ))}
      </div>
    </details>
  )
}

export function ComponentsDemo() {
  const statuses = ["met", "in_progress", "not_met", "unknown"] as const
  const requirements = statuses.flatMap((s) => auditFixture.requirements.find((r) => r.status === s) ?? [])
  const recommendations = recommendationsFixture(new Set())
  const plan = mockPlan(planDefaults)

  return (
    <>
      <Block title="Page header">
        <div className="rounded-xl border border-border">
          {/* In the app the title is the page's <h1> and the line below it comes from the saved profile. */}
          <PageHeader title={<p className={titleClass}>Degree audit</p>} subtitle={<p className={subtitleClass}>Computer Science · 2026-2027 catalog</p>} />
        </div>
      </Block>

      <Block title="Dropdown (chosen, placeholder, error, disabled)">
        <DropdownDemo />
      </Block>

      <Block title="Stat card">
        <dl className="flex flex-wrap gap-x-10 gap-y-4">
          <Stat term="Overall GPA" value="3.35" />
          <Stat term="Overall GPA, new student" value="—" note="No graded UF attempts yet." />
        </dl>
        <States
          name="Stat card"
          emptyState={
            <dl>
              <Stat term="Overall GPA" value="—" note="No graded courses yet." />
            </dl>
          }
        />
      </Block>

      <Block title="Progress bar">
        <ProgressBar percent={26} inProgress={11} label="Degree progress" />
        <States name="Progress bar" emptyState={<ProgressBar percent={0} label="Nothing completed yet" />} />
      </Block>

      <Block title="Requirement card (met, in progress, not met, unknown)">
        <div className="flex flex-col gap-2">
          {requirements.map((r) => (
            <RequirementCard key={r.id} requirement={r} sharedWith={() => []} />
          ))}
        </div>
        <States name="Requirement card" emptyState={empty("No requirements to show", "Your program has no requirements of this type.")} />
      </Block>

      <Block title="Source chip">
        <Sources sources={auditFixture.requirements[0].sources} />
        <States name="Source chip" emptyState={<p className="text-muted-foreground">A result with no source shows no source line.</p>} />
      </Block>

      <Block title="Course card">
        <CourseCard course={course} term="Spring 2027" />
        <States name="Course card" emptyState={empty("No courses match", "Try fewer filters, or search by course code (COP3530) or a word in the title.")} />
      </Block>

      <Block title="Recommendation card">
        <ul className="flex flex-col gap-3">
          <RecommendationCard item={recommendations.results[0]} list={recommendations} onSeen={noop} onDismissed={noop} />
        </ul>
        <States
          name="Recommendation card"
          emptyState={empty("No courses to recommend", "No course could be confirmed as one you can take. Check that your courses are up to date on the Import page.")}
        />
      </Block>

      <Block title="Recommendation notices (interests matched by a model, or by subject tags)">
        {["course-vectors-v1", null].map((vectors) => (
          <RecommendationNotices
            key={String(vectors)}
            title={vectors ? "About this list (model match)" : "About this list (subject tags)"}
            list={{ ...recommendations, survey: "used", interestMatching: true, versions: { ...recommendations.versions, vectors } }}
          />
        ))}
      </Block>

      <Block title="Term column (plan)">
        <PlanYears plan={{ ...plan, terms: plan.terms.slice(0, 2) }} />
        <States name="Term column" emptyState={empty("No plan yet", "Choose when you want to graduate, then build your plan.")} />
      </Block>

      <Block title="Term bars (dashboard)">
        {/* Room above for the details that open on hover or focus. */}
        <div className="pt-8">
          <TermTimeline bars={termBars} />
        </div>
        <States name="Term bars" emptyState={empty("No terms to show", "Add your first term and expected graduation in Settings.")} />
      </Block>

      <Block title="Calendar event states">
        <States name="Calendar event" emptyState={empty("No classes in Spring 2027", "Build a schedule and make it primary, and its classes show here.")} />
      </Block>

      <Block title="Chat message (student, advisor, fallback, unknown, catalog quotes)">
        <div className="flex flex-col gap-3">
          <ChatMessageView message={message("user", "Can I take COP3530 next term?")} recordVersion={1} />
          <ChatMessageView message={message("assistant", "COP 3530: eligible for Spring 2027.", meta({ kind: "ai" }))} recordVersion={1} />
          <ChatMessageView message={message("assistant", "COP 3530: eligible for Spring 2027.", meta({ notice: "no_key" }))} recordVersion={1} />
          <ChatMessageView message={message("assistant", "We couldn't answer that from your record.", meta({ kind: "unknown", sources: [] }))} recordVersion={1} />
          <ChatMessageView
            message={message("assistant", "These passages from the UF catalog may help (sample data).", meta({ kind: "ai", sources: [], recordVersion: null, quotes: advisorQuotesFixture }))}
            recordVersion={1}
          />
        </div>
        <States name="Chat message" emptyState={empty("Ask about your plan", "A new conversation offers example questions.")} error={failed("QUOTA_EXCEEDED")} />
      </Block>

      <Block title="Confirm dialog states">
        {/* The dialog itself is in the Dialog example above. */}
        <States
          name="Confirm dialog"
          loading={
            <Button className="h-10 self-start" disabled>
              Saving…
            </Button>
          }
          emptyState={
            <>
              <Button className="h-10 self-start" disabled>
                Review and save
              </Button>
              <p className="text-muted-foreground">With nothing changed there is nothing to confirm.</p>
            </>
          }
          error={failed("STALE_WRITE")}
        />
      </Block>
    </>
  )
}
