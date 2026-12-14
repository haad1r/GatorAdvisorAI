"use client"

import * as React from "react"
import Link from "next/link"
import { PencilIcon, StarIcon } from "lucide-react"
import { cn } from "cn"
import { SHOW_RMP } from "@/components/ratings/instructor-rating"
import type { ClassDetail, Instructor } from "@/lib/api/types"
import { lastName, timeRows } from "@/lib/class-summary"
import { formatCourseCode } from "@/lib/format"
import { isOnline } from "@/lib/schedule"

export type ClassInfo = Pick<ClassDetail, "classNumber" | "delivery" | "instructors" | "meetings">

/**
 * One class and what's been entered about it. Anything not entered simply isn't
 * there, so cards look alike. The whole card opens it when `onOpen` is given.
 */
export function ClassCard({
  courseCode,
  title,
  credits,
  detail,
  onOpen,
  openLabel,
  actions,
  footer,
  className,
}: {
  courseCode: string
  title: string | null
  credits: number | null
  detail: ClassInfo | null
  onOpen?: () => void
  openLabel?: string
  /** Top right: status icons, menu or button. */
  actions?: React.ReactNode
  footer?: React.ReactNode
  className?: string
}) {
  const code = formatCourseCode(courseCode)
  return (
    <div
      className={cn(
        "group/card relative isolate flex flex-col gap-1.5 rounded-lg border border-border bg-card px-3 py-2.5",
        onOpen && "transition-colors hover:border-foreground/30 motion-reduce:transition-none",
        className
      )}
    >
      {onOpen && (
        <button type="button" onClick={onOpen} className="absolute inset-0 cursor-pointer rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring">
          <span className="sr-only">{openLabel ?? `Edit ${code} class and times`}</span>
        </button>
      )}
      <div>
        <div className="flex min-h-7 items-center gap-2">
          <p className="flex min-w-0 flex-1 items-baseline gap-2">
            <Link href={`/courses/${courseCode.toLowerCase()}`} className="relative z-10 font-mono text-sm font-semibold whitespace-nowrap text-brand-blue underline-offset-4 hover:underline">
              {code}
            </Link>
            {credits !== null && <span className="text-xs whitespace-nowrap tabular-nums text-muted-foreground">{credits} cr</span>}
          </p>
          <div className="-my-1.5 flex shrink-0 items-center">
            {onOpen && <PencilIcon aria-hidden="true" className="mr-1 size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover/card:opacity-100 motion-reduce:transition-none" />}
            {actions && <div className="relative z-10 flex items-center">{actions}</div>}
          </div>
        </div>
        {title && <p className="line-clamp-1 text-sm leading-snug">{title}</p>}
      </div>
      <ClassFacts detail={detail} />
      {footer}
    </div>
  )
}

/** The instructor and class number, then one row per time with its room. */
export function ClassFacts({ detail, timesOnly = false }: { detail: ClassInfo | null; timesOnly?: boolean }) {
  if (!detail) return null
  const rows = timeRows(detail.meetings)
  const online = rows.length === 0 && (isOnline(detail.delivery) || detail.meetings.some((m) => m.online && m.kind !== "exam"))
  return (
    <>
      {!timesOnly && (detail.instructors.length > 0 || detail.classNumber) && (
        <p className="flex items-baseline justify-between gap-3 text-sm">
          <Instructors instructors={detail.instructors} />
          {detail.classNumber && (
            <span className="ml-auto font-mono text-xs text-muted-foreground">
              <span className="sr-only">Class number </span>
              {detail.classNumber}
            </span>
          )}
        </p>
      )}
      {rows.length > 0 && (
        <ul className="grid grid-cols-[auto_auto_1fr] gap-x-3 gap-y-0.5 border-t border-border pt-1.5 text-[13px] tabular-nums">
          {rows.map((r) => (
            <li key={`${r.days}${r.time}${r.room}${r.kind}`} className="col-span-3 grid grid-cols-subgrid">
              <span className="font-semibold">{r.days}</span>
              <span>{r.time}</span>
              <span className="line-clamp-1 text-right text-muted-foreground">{[r.kind, r.room].filter(Boolean).join(" · ")}</span>
            </li>
          ))}
        </ul>
      )}
      {online && <p className="border-t border-border pt-1.5 text-[13px] text-muted-foreground">Online</p>}
    </>
  )
}

function Instructors({ instructors }: { instructors: Instructor[] }) {
  if (instructors.length === 0) return null
  const rated = instructors.filter((i) => i.rating?.quality != null).sort((a, b) => b.rating!.quality! - a.rating!.quality!)[0]
  const names = instructors.map((i) => i.name).join(", ")
  return (
    <span className="flex min-w-0 items-baseline gap-1.5" title={names}>
      <span className="line-clamp-1 font-medium">
        <span aria-hidden="true">{instructors.map((i) => lastName(i.name)).join(", ")}</span>
        <span className="sr-only">{names}</span>
      </span>
      {SHOW_RMP && rated && (
        <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold tabular-nums">
          <StarIcon aria-hidden="true" className="size-3 self-center fill-current text-brand-orange-text" />
          {rated.rating!.quality!.toFixed(1)}
          <span className="sr-only">
            {" "}
            out of 5 on RateMyProfessors from {rated.rating!.numRatings} {rated.rating!.numRatings === 1 ? "rating" : "ratings"}
          </span>
        </span>
      )}
    </span>
  )
}
