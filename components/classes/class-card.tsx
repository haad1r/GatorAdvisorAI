"use client"

import * as React from "react"
import Link from "next/link"
import { CheckIcon, ClockIcon, MapPinIcon, StarIcon, UserIcon, UsersIcon } from "lucide-react"
import { cn } from "cn"
import { SHOW_RMP } from "@/components/ratings/instructor-rating"
import type { ClassDetail } from "@/lib/api/types"
import { roomSummaries, timeSummaries } from "@/lib/class-summary"
import { formatCourseCode } from "@/lib/format"

/**
 * One planned class and what's been entered about it. Filled pieces are solid
 * chips; missing ones are dashed chips that open the details when tapped.
 */
export function ClassCard({
  courseCode,
  title,
  credits,
  detail,
  size = "full",
  onOpen,
  actions,
  footer,
  className,
}: {
  courseCode: string
  title: string | null
  credits: number | null
  detail: ClassDetail | null
  size?: "compact" | "full"
  /** Opens the details; the chips are only buttons when this is given. */
  onOpen?: () => void
  /** Top right: a menu or button. */
  actions?: React.ReactNode
  footer?: React.ReactNode
  className?: string
}) {
  const code = formatCourseCode(courseCode)
  const compact = size === "compact"
  const times = detail ? timeSummaries(detail.meetings) : []
  const rooms = detail ? roomSummaries(detail.meetings) : []
  return (
    <div className={cn("flex flex-col gap-2 rounded-lg border border-border bg-card", compact ? "px-3 py-2" : "px-4 py-3", className)}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="flex items-baseline gap-2">
            <Link href={`/courses/${courseCode.toLowerCase()}`} className="font-mono text-sm font-semibold text-brand-blue underline-offset-4 hover:underline">
              {code}
            </Link>
            {credits !== null && <span className="text-xs tabular-nums text-muted-foreground">{credits} cr</span>}
          </p>
          {title && <p className={cn("text-sm leading-snug", compact && "truncate")}>{title}</p>}
        </div>
        {actions}
      </div>
      <ul className="flex flex-wrap gap-1.5" aria-label={`Details for ${code}`}>
        <Chip icon={UsersIcon} label="Section" value={detail?.section ? `Sec ${detail.section}` : null} code={code} onOpen={onOpen} />
        {detail?.instructors.length ? (
          detail.instructors.map((i) => (
            <Chip
              key={i.name}
              icon={UserIcon}
              label="Instructor"
              value={i.name}
              code={code}
              onOpen={onOpen}
              extra={
                SHOW_RMP && i.rating?.quality != null ? (
                  <span className="inline-flex items-center gap-0.5 font-semibold">
                    <StarIcon aria-hidden="true" className="size-3 fill-current text-brand-orange-text" />
                    {i.rating.quality.toFixed(1)}
                    <span className="sr-only"> out of 5 on RateMyProfessors</span>
                  </span>
                ) : null
              }
            />
          ))
        ) : (
          <Chip icon={UserIcon} label="Instructor" value={null} code={code} onOpen={onOpen} />
        )}
        {times.length ? times.map((t) => <Chip key={t} icon={ClockIcon} label="Times" value={t} code={code} onOpen={onOpen} />) : <Chip icon={ClockIcon} label="Times" value={null} code={code} onOpen={onOpen} />}
        {rooms.length ? rooms.map((r) => <Chip key={r} icon={MapPinIcon} label="Room" value={r} code={code} onOpen={onOpen} />) : <Chip icon={MapPinIcon} label="Room" value={null} code={code} onOpen={onOpen} />}
      </ul>
      {footer}
    </div>
  )
}

function Chip({
  icon: Icon,
  label,
  value,
  extra,
  code,
  onOpen,
}: {
  icon: typeof CheckIcon
  label: string
  value: string | null
  extra?: React.ReactNode
  code: string
  onOpen?: () => void
}) {
  const body = (
    <>
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="truncate">{value ?? label}</span>
      {extra}
    </>
  )
  const style = cn(
    "inline-flex min-h-7 max-w-full items-center gap-1 rounded-full border px-2.5 text-xs",
    value ? "border-transparent bg-muted text-foreground" : "border-dashed border-input text-muted-foreground"
  )
  return (
    <li className="max-w-full">
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          // 40px touch target around a smaller chip.
          className={cn(style, "relative cursor-pointer outline-none after:absolute after:-inset-y-1.5 after:inset-x-0 hover:border-foreground/40 focus-visible:ring-3 focus-visible:ring-ring/50")}
          aria-label={value ? `${code} ${label.toLowerCase()}: ${value}. Edit` : `Add ${code} ${label.toLowerCase()}`}
        >
          {body}
        </button>
      ) : (
        <span className={style}>
          <span className="sr-only">{label}: </span>
          {value ? body : <span className="inline-flex items-center gap-1"><Icon aria-hidden="true" className="size-3.5" />{label}<span className="sr-only"> not added</span></span>}
        </span>
      )}
    </li>
  )
}
