import type { LucideIcon } from "lucide-react"
import { cn } from "cn"

/** A small status icon; what it means shows on hover, focus or tap. */
export function CourseFlag({ icon: Icon, text, alert = false, atEdge = true }: { icon: LucideIcon; text: string; alert?: boolean; atEdge?: boolean }) {
  return (
    <span
      tabIndex={0}
      role="img"
      aria-label={text}
      className={cn(
        "group/flag relative inline-flex size-6 items-center justify-center self-center rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring",
        alert ? "text-brand-orange-text" : "text-muted-foreground"
      )}
    >
      <Icon aria-hidden="true" className="size-3.5" />
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none invisible absolute bottom-full z-20 mb-1 w-max max-w-56 rounded-md bg-popover px-2.5 py-1.5 text-xs font-medium text-popover-foreground opacity-0 shadow-md ring-1 ring-foreground/10 transition-opacity group-hover/flag:visible group-hover/flag:opacity-100 group-focus/flag:visible group-focus/flag:opacity-100 motion-reduce:transition-none",
          atEdge ? "right-0" : "left-1/2 -translate-x-1/2"
        )}
      >
        {text}
      </span>
    </span>
  )
}
