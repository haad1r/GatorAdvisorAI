"use client"

import * as React from "react"
import { Select } from "@base-ui/react/select"
import { CheckIcon, ChevronDownIcon } from "lucide-react"
import { cn } from "cn"
import { useApi } from "@/lib/api/use-api"
import { COLOR_DOT, COLOR_LABEL, COURSE_COLORS, type CourseColor } from "@/lib/course-colors"
import { formatCourseCode } from "@/lib/format"

function Dot({ color, ringed = false }: { color: CourseColor; ringed?: boolean }) {
  return <span aria-hidden="true" className={cn("block size-5 rounded-full", COLOR_DOT[color], ringed && "outline-2 outline-offset-2")} />
}

/**
 * The course's colour as a ringed dot; the chevron drops down the others. Saves
 * on pick. Unset shows Blue, the lecture default. Without `value` it loads the
 * saved colour itself.
 */
export function ColorPicker({
  courseCode,
  value,
  onSaved,
  labelled = true,
}: {
  courseCode: string
  value?: CourseColor | null
  onSaved?: (colors: Record<string, CourseColor>) => void
  /** Show the word "Color" before the dot. */
  labelled?: boolean
}) {
  const api = useApi()
  const [shown, setShown] = React.useState<CourseColor | null>(value ?? null)
  const [failed, setFailed] = React.useState(false)
  const [seen, setSeen] = React.useState(value)
  if (value !== seen) {
    setSeen(value)
    if (value !== undefined) setShown(value)
  }
  React.useEffect(() => {
    if (value !== undefined) return
    let live = true
    void api.getCourseColors().then((r) => live && r.ok && setShown(r.data.colors[courseCode] ?? null))
    return () => {
      live = false
    }
  }, [api, courseCode, value])
  const current = shown ?? "blue"

  async function pick(color: CourseColor) {
    const before = shown
    setShown(color)
    setFailed(false)
    const r = await api.saveCourseColor({ courseCode, color })
    if (r.ok) onSaved?.(r.data.colors)
    else {
      setShown(before)
      setFailed(true)
    }
  }

  return (
    <div className="flex items-center gap-3">
      {labelled && <span className="text-sm font-medium">Color</span>}
      <Select.Root value={current} onValueChange={(v) => v && v !== current && void pick(v as CourseColor)}>
        <Select.Trigger
          aria-label={`${formatCourseCode(courseCode)} color: ${COLOR_LABEL[current]}`}
          className="group flex h-9 cursor-pointer items-center gap-1.5 rounded-full pr-1.5 pl-2 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring data-popup-open:bg-muted"
        >
          <Dot color={current} ringed />
          {/* The name too: hue alone doesn't tell every colour apart. */}
          <span className="ml-1 hidden text-sm sm:inline">{COLOR_LABEL[current]}</span>
          <ChevronDownIcon aria-hidden="true" className="size-4 text-muted-foreground transition-transform group-data-popup-open:rotate-180 motion-reduce:transition-none" />
        </Select.Trigger>
        <Select.Portal>
          <Select.Positioner alignItemWithTrigger={false} align="start" sideOffset={6} className="z-50 outline-none">
            <Select.Popup className="origin-top rounded-xl bg-popover p-1 shadow-md ring-1 ring-foreground/10 outline-none transition-[opacity,transform] duration-150 data-ending-style:-translate-y-1 data-ending-style:opacity-0 data-starting-style:-translate-y-1 data-starting-style:opacity-0 motion-reduce:transition-none">
              <Select.List className="flex flex-col gap-0.5">
                {COURSE_COLORS.map((c, i) => (
                  <Select.Item
                    key={c}
                    value={c}
                    style={{ animationDelay: `${i * 35}ms` }}
                    className="flex h-10 cursor-pointer items-center gap-2 rounded-lg pr-2 pl-3 outline-none animate-in fill-mode-backwards fade-in-0 slide-in-from-top-2 duration-200 data-highlighted:bg-muted motion-reduce:animate-none"
                  >
                    <Dot color={c} />
                    <Select.ItemText className="flex-1 pr-2 text-sm">{COLOR_LABEL[c]}</Select.ItemText>
                    <span className="flex size-4 shrink-0 items-center">
                      <Select.ItemIndicator>
                        <CheckIcon aria-hidden="true" className="size-4" />
                      </Select.ItemIndicator>
                    </span>
                  </Select.Item>
                ))}
              </Select.List>
            </Select.Popup>
          </Select.Positioner>
        </Select.Portal>
      </Select.Root>
      {failed && <span role="alert" className="text-sm text-destructive">Couldn&apos;t save the color.</span>}
    </div>
  )
}
