import type { Metadata } from "next"
import { ScheduleBuilder } from "@/components/schedule-builder/schedule-builder"

export const metadata: Metadata = { title: "Build schedules · GatorAdvisor" }

export default function ScheduleBuildPage() {
  return <ScheduleBuilder />
}
