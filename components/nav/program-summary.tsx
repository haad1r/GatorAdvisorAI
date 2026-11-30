"use client"

import * as React from "react"
import { useApi } from "@/lib/api/use-api"
import type { Profile, ProgramList } from "@/lib/api/types"
import { PLACEHOLDER_MAJOR_OPTIONS } from "@/lib/onboarding"
import { onProfileChange } from "@/lib/profile-events"
import { programName } from "@/lib/programs"

/** "Computer Science · 2026-2027 catalog". Renders nothing until the profile loads, if it fails, or if it is empty. */
export function ProgramSummary({ className }: { className?: string }) {
  const api = useApi()
  const [profile, setProfile] = React.useState<Profile | null>(null)
  const [programs, setPrograms] = React.useState<ProgramList | null>(null)

  React.useEffect(() => {
    let live = true
    api.getProfile().then((result) => {
      if (live && result.ok) setProfile(result.data)
    })
    api.getPrograms().then((result) => {
      if (result.ok) setPrograms(result.data)
    })
    const stop = onProfileChange((p) => {
      live = false
      setProfile(p)
    })
    return () => {
      live = false
      stop()
    }
  }, [api])

  // A new or deleted account has an empty profile: show nothing rather than " ·  catalog".
  if (!profile?.major || !profile.catalogYear) return null
  const major =
    programName(profile.major, programs) ?? PLACEHOLDER_MAJOR_OPTIONS.find((o) => o.value === profile.major)?.label
  // Until the list of majors loads, show nothing rather than a raw id like "ugeng-cps_bscs".
  if (!major && !programs) return null
  return (
    <p className={className}>
      {major ?? profile.major} · {profile.catalogYear} catalog
    </p>
  )
}
