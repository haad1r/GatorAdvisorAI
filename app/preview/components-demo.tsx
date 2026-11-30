"use client"

import { RequirementCard, Sources } from "@/components/audit/audit-view"
import { ProgressBar, Stat } from "@/components/audit/stats"
import { ChatMessageView } from "@/components/advisor/advisor-chat"
import { CourseCard } from "@/components/courses/course-search"
import { PlanResult } from "@/components/plan/plan-view"
import { RecommendationCard } from "@/components/recommendations/recommendations-view"
import type { AdvisorMeta, ChatMessage, CourseSummary } from "@/lib/api/types"
import { auditFixture } from "@/lib/mocks/audit-fixtures"
import { mockPlan, planDefaults } from "@/lib/mocks/plan-fixtures"
import { recommendationsFixture } from "@/lib/mocks/recommendation-fixtures"

/* #21's shared pieces, rendered by the real components with the mock data. Buttons call the mock API at most. */

const noop = () => {}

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
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-medium">{title}</h2>
      {children}
    </section>
  )
}

export function ComponentsDemo() {
  const statuses = ["met", "in_progress", "not_met", "unknown"] as const
  const requirements = statuses.flatMap((s) => auditFixture.requirements.find((r) => r.status === s) ?? [])
  const recommendations = recommendationsFixture(new Set())
  const plan = mockPlan(planDefaults)

  return (
    <>
      <Block title="Stat card">
        <dl className="flex flex-wrap gap-x-10 gap-y-4">
          <Stat term="Overall GPA" value="3.35" />
          <Stat term="Upper-division GPA" value="—" note="Not computed yet." />
        </dl>
      </Block>

      <Block title="Progress bar">
        <ProgressBar percent={26} inProgress={11} label="Degree progress" />
      </Block>

      <Block title="Requirement card (met, in progress, not met, unknown)">
        <div className="flex flex-col gap-2">
          {requirements.map((r) => (
            <RequirementCard key={r.id} requirement={r} sharedWith={() => []} />
          ))}
        </div>
      </Block>

      <Block title="Source chip">
        <Sources sources={auditFixture.requirements[0].sources} />
      </Block>

      <Block title="Course card">
        <CourseCard course={course} term="Spring 2027" />
      </Block>

      <Block title="Recommendation card">
        <ul className="flex flex-col gap-3">
          <RecommendationCard item={recommendations.results[0]} list={recommendations} onSeen={noop} onDismissed={noop} />
        </ul>
      </Block>

      <Block title="Term column (plan)">
        <PlanResult plan={{ ...plan, terms: plan.terms.slice(0, 1) }} busy={false} onLock={noop} onUnlock={noop} />
      </Block>

      <Block title="Chat message (student, advisor, fallback, unknown)">
        <div className="flex flex-col gap-3">
          <ChatMessageView message={message("user", "Can I take COP3530 next term?")} recordVersion={1} />
          <ChatMessageView message={message("assistant", "COP 3530: eligible for Spring 2027.", meta({ kind: "ai" }))} recordVersion={1} />
          <ChatMessageView message={message("assistant", "COP 3530: eligible for Spring 2027.", meta({ notice: "no_key" }))} recordVersion={1} />
          <ChatMessageView message={message("assistant", "We couldn't answer that from your record.", meta({ kind: "unknown", sources: [] }))} recordVersion={1} />
        </div>
      </Block>
    </>
  )
}
