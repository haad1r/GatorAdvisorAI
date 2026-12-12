import { cn } from "cn"
import type { PlanView } from "@/lib/api/types"
import { UF_CREDIT_GOAL } from "@/lib/plan"

const PARTS = [
  { key: "taken", label: "Taken at UF", swatch: "bg-foreground" },
  { key: "now", label: "This term", swatch: "bg-primary" },
  { key: "planned", label: "Planned", swatch: "bg-brand-blue" },
] as const

/** UF credits against the goal: a big number, a bar with a tick at 120, and what it's made of. */
export function UfCredits({ plan, editing = true }: { plan: PlanView; editing?: boolean }) {
  const { uf } = plan.credits
  const over = uf.total - UF_CREDIT_GOAL
  const scale = Math.max(uf.total, UF_CREDIT_GOAL)
  const width = (n: number) => `${(n / scale) * 100}%`
  return (
    <section aria-label="UF credits" className="flex max-w-xl flex-col gap-3">
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-6xl leading-none font-semibold tracking-[-0.04em] tabular-nums">{uf.total}</span>
        <span className="text-[15px] text-muted-foreground">UF credits</span>
        {editing && (
          <span className={cn("ml-auto text-sm", over > 0 ? "font-semibold text-brand-orange-text" : "text-muted-foreground")}>
            {over > 0 ? `${over} over ${UF_CREDIT_GOAL}` : over === 0 ? `Right at ${UF_CREDIT_GOAL}` : `${-over} under ${UF_CREDIT_GOAL}`}
          </span>
        )}
      </p>
      <div aria-hidden="true" className="relative">
        <div className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-track">
          {PARTS.map((p) => (uf[p.key] > 0 ? <span key={p.key} className={cn("h-full", p.swatch)} style={{ width: width(uf[p.key]) }} /> : null))}
        </div>
        {over > 0 && <span className="absolute -inset-y-1 w-0.5 bg-brand-orange-text" style={{ left: width(UF_CREDIT_GOAL) }} />}
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {PARTS.filter((p) => uf[p.key] > 0).map((p) => (
          <li key={p.key} className="flex items-baseline gap-2">
            <span aria-hidden="true" className={cn("size-2.5 translate-y-0.5 rounded-full", p.swatch)} />
            <span className="tabular-nums font-semibold">{uf[p.key]}</span>
            <span className="text-muted-foreground">{p.label}</span>
          </li>
        ))}
      </ul>
      {plan.earlier && <p className="text-xs text-muted-foreground">{plan.earlier.credits} AP and transfer credits aren&apos;t counted.</p>}
    </section>
  )
}
