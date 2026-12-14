import type { AuditItem, PlanView } from "@/lib/api/types"
import { requirementAnchor } from "@/lib/programs-label"

/** What the plan leaves short, as things to fix. The audit and the dashboard count the same list. */
export function planItems(plan: PlanView | null): AuditItem[] {
  const fix = (key: string, title: string, label: string, href: string): AuditItem => ({ key, kind: "fix", title, detail: null, programId: null, requirementId: null, action: { label, href } })
  if (!plan) return [fix("fix:no-plan", "Build your plan to see what's left to schedule", "Build a plan", "/plan")]
  const rows = [...plan.breakdown.programs.flatMap((p) => p.areas.flatMap((a) => a.requirements)), ...plan.breakdown.genEd]
  return rows
    .filter((r) => r.status === "short" && r.short)
    .map((r) => fix(`fix:short:${r.id}`, `${r.name}: ${r.short} ${r.short === 1 ? "credit" : "credits"} not planned`, "Plan it", `/plan?view=breakdown#${requirementAnchor(r.id)}`))
}
