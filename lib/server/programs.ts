import "server-only"
import { getEngine } from "@/lib/server/engine"
import type { ProgramList } from "@/lib/api/types"

/** College codes in the catalog data. UGCMN is left out until its name is confirmed (catalog.ufl.edu was down). */
const COLLEGES: Record<string, string> = {
  UGACT: "Fisher School of Accounting",
  UGAGL: "Agricultural and Life Sciences",
  UGART: "The Arts",
  UGBUS: "Business",
  UGDCP: "Design, Construction and Planning",
  UGEDU: "Education",
  UGENG: "Engineering",
  UGHHU: "Health and Human Performance",
  UGJRC: "Journalism and Communications",
  UGLAS: "Liberal Arts and Sciences",
  UGNTR: "Natural Resources and Environment",
  UGNUR: "Nursing",
  UGPBH: "Public Health and Health Professions",
  hamilton: "Hamilton School for Classical and Civic Education",
}

let list: ProgramList | undefined

export function listPrograms(): ProgramList {
  if (list) return list
  const { catalog } = getEngine()
  const programs = Object.values(catalog.programs)
    .filter((p) => p.kind === "major")
    .map((p) => ({
      id: p.id,
      name: p.name,
      degree: p.degree,
      college: COLLEGES[p.collegeSlug] ?? null,
      online: p.id.endsWith("_ufo"),
      status: p.status,
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || Number(a.online) - Number(b.online) || a.id.localeCompare(b.id))
  list = { catalogYears: [catalog.catalogYear], programs }
  return list
}
