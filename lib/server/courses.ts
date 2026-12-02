import "server-only"
import { db } from "@/lib/server/db"
import { getEngine } from "@/lib/server/engine"
import type { Course } from "@/lib/engines/schemas/catalog"
import type {
  CourseDetail,
  CourseSearchResult,
  CourseSummary,
  Delivery,
  GenEdArea,
  Instructor,
  InstructorSections,
  ProfessorRating,
  Quest,
} from "@/lib/api/types"

/*
 * /api/courses and /api/courses/:id. Course facts come from the engine's
 * catalog (the same CSVs the loader puts in Supabase), so search, detail and
 * eligibility agree. Sections and RMP ratings are read from the catalog
 * schema. The rules match lib/mocks/courses.ts, which the e2e suite runs on.
 */

const PAGE_SIZE = 20
/** Below this, a rating is shown but not used to rank ("too few to rely on"). */
const MIN_RATINGS = 5
/** PostgREST returns at most this many rows per request. */
const PAGE_ROWS = 1000
const SEASONS = ["fall", "spring", "summer"] as const

const compact = (s: string) => s.toLowerCase().replace(/\s+/g, "")

export function departmentName(slug: string) {
  const small = new Set(["and", "of", "the", "for", "in"])
  return slug
    .split("_")
    .map((w) => (small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ")
}

export function levelOf(id: string) {
  const m = /^[a-z]{3}(\d)/.exec(id)
  return m ? Number(m[1]) * 1000 : 0
}

function termName(season: string, year: number) {
  return `${season.charAt(0).toUpperCase()}${season.slice(1)} ${year}`
}

/** The term students register for next, and the one in session: the two newest open SOC terms. */
export function openTerms() {
  const open = getEngine()
    .catalog.schedule.terms.filter((t) => !t.closed)
    .sort((a, b) => b.code.localeCompare(a.code))
  const name = (t: (typeof open)[number]) => ({ code: t.code, name: termName(t.term.season, t.term.year) })
  return { upcoming: name(open[0]), current: name(open[1] ?? open[0]) }
}

type SectionRow = {
  course_id: string
  term: string
  section: string
  class_number: string
  delivery: string
  instructors: string[]
  credits_min: number | string | null
  credits_max: number | string | null
  dept_name: string | null
}

async function undergradSections(courseIds: string[], terms: string[]): Promise<SectionRow[]> {
  if (!courseIds.length) return []
  const out: SectionRow[] = []
  for (let from = 0; ; from += PAGE_ROWS) {
    const { data, error } = await db()
      .schema("catalog")
      .from("sections")
      .select("course_id, term, section, class_number, delivery, instructors, credits_min, credits_max, dept_name")
      .in("course_id", courseIds)
      .in("term", terms)
      .eq("career", "UGRD")
      .order("term")
      .order("class_number")
      .range(from, from + PAGE_ROWS - 1)
    if (error) throw error
    out.push(...(data as SectionRow[]))
    if (data.length < PAGE_ROWS) return out
  }
}

export async function ratingsFor(names: string[]): Promise<Map<string, ProfessorRating | null>> {
  const ratings = new Map<string, ProfessorRating | null>(names.map((n) => [n, null]))
  if (!names.length) return ratings
  const matches = await db().schema("catalog").from("instructor_matches").select("instructor_name, rmp_id").in("instructor_name", names)
  if (matches.error) throw matches.error
  const byName = new Map((matches.data as { instructor_name: string; rmp_id: number | null }[]).map((m) => [m.instructor_name, m.rmp_id]))
  const ids = [...new Set([...byName.values()].filter((id): id is number => id != null))]
  if (!ids.length) return ratings

  const profs = await db()
    .schema("catalog")
    .from("professor_ratings")
    .select("rmp_id, quality, difficulty, would_take_again, num_ratings")
    .in("rmp_id", ids)
  if (profs.error) throw profs.error
  const num = (v: number | string | null) => (v == null ? null : Number(v))
  const byId = new Map(
    (profs.data as { rmp_id: number; quality: number | null; difficulty: number | null; would_take_again: number | null; num_ratings: number }[]).map((p) => [
      p.rmp_id,
      {
        rmpId: p.rmp_id,
        quality: num(p.quality),
        difficulty: num(p.difficulty),
        wouldTakeAgainPercent: p.would_take_again == null ? null : Math.round(Number(p.would_take_again)),
        numRatings: p.num_ratings,
      } satisfies ProfessorRating,
    ])
  )
  for (const [name, id] of byName) ratings.set(name, id == null ? null : (byId.get(id) ?? null))
  return ratings
}

function reliableQuality(i: Instructor) {
  return i.rating && i.rating.quality != null && i.rating.numRatings >= MIN_RATINGS ? i.rating.quality : null
}

function summary(c: Course, upcoming: SectionRow[], ratings: Map<string, ProfessorRating | null>): CourseSummary {
  let best: CourseSummary["bestRating"] = null
  for (const s of upcoming)
    for (const name of s.instructors) {
      const q = reliableQuality({ name, rating: ratings.get(name) ?? null })
      if (q != null && (!best || q > best.quality)) best = { quality: q, instructor: name }
    }
  const slug = c.deptSlug ?? ""
  return {
    id: c.id,
    code: c.code,
    name: c.name,
    credits: creditsOf(c, upcoming),
    genEd: c.genEd as GenEdArea[],
    quest: (c.quest as Quest | null) ?? null,
    department: { slug, name: slug ? departmentName(slug) : (upcoming[0]?.dept_name ?? "") },
    level: levelOf(c.id),
    offeredNextTerm: upcoming.length > 0,
    bestRating: best,
  }
}

/** A schedule-only course has no catalog credits (#40); its sections say. */
function creditsOf(c: Course, sections: SectionRow[]): CourseSummary["credits"] {
  if (c.creditsMin != null && c.creditsMax != null) return { min: c.creditsMin, max: c.creditsMax }
  const mins = sections.map((s) => Number(s.credits_min)).filter(Number.isFinite)
  const maxs = sections.map((s) => Number(s.credits_max)).filter(Number.isFinite)
  // No section to read: the credits are unknown, never 0.
  return mins.length && maxs.length ? { min: Math.min(...mins), max: Math.max(...maxs) } : null
}

let departments: CourseSearchResult["departments"] | undefined

function catalogCourses() {
  return Object.values(getEngine().catalog.courses).filter((c) => c.origin === "catalog")
}

export async function searchCourses(query: URLSearchParams): Promise<CourseSearchResult> {
  const q = (query.get("q") ?? "").trim().toLowerCase()
  const words = q.split(/\s+/).filter(Boolean)
  const department = query.get("department")
  const level = Number(query.get("level")) || null
  const genEd = query.get("genEd")
  const credits = Number(query.get("credits")) || null
  const requested = Math.max(1, Math.floor(Number(query.get("page"))) || 1)

  const all = catalogCourses()
  const matches = all.filter((c) => {
    if (q && !(c.id.includes(compact(q)) || words.every((w) => c.name.toLowerCase().includes(w)))) return false
    if (department && c.deptSlug !== department) return false
    if (level && levelOf(c.id) !== level) return false
    if (genEd && !(c.genEd.includes(genEd) || c.quest === genEd)) return false
    if (credits && !(c.creditsMin != null && c.creditsMax != null && c.creditsMin <= credits && credits <= c.creditsMax)) return false
    return true
  })
  // Code matches first ("cop3530" before courses that only mention it), then by code.
  const codeHit = (c: Course) => (q && c.id.startsWith(compact(q)) ? 0 : 1)
  matches.sort((a, b) => codeHit(a) - codeHit(b) || a.id.localeCompare(b.id))
  const page = Math.min(requested, Math.max(1, Math.ceil(matches.length / PAGE_SIZE)))
  const shown = matches.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  const { upcoming } = openTerms()
  const sections = await undergradSections(shown.map((c) => c.id), [upcoming.code])
  const ratings = await ratingsFor([...new Set(sections.flatMap((s) => s.instructors))])

  departments ??= [...new Set(all.map((c) => c.deptSlug).filter((s): s is string => !!s))]
    .map((slug) => ({ slug, name: departmentName(slug) }))
    .sort((a, b) => a.name.localeCompare(b.name))

  return {
    results: shown.map((c) => summary(c, sections.filter((s) => s.course_id === c.id), ratings)),
    total: matches.length,
    page,
    pageSize: PAGE_SIZE,
    term: upcoming,
    departments,
  }
}

function groupsOf(sections: SectionRow[], ratings: Map<string, ProfessorRating | null>): InstructorSections[] {
  // The same people in any order teach one group.
  const byTeam = new Map<string, SectionRow[]>()
  for (const s of sections) {
    const key = [...s.instructors].sort().join("|")
    byTeam.set(key, [...(byTeam.get(key) ?? []), s])
  }
  const groups = [...byTeam.entries()].map(([key, rows]) => ({
    // Best reliable rating first within a team-taught group; unrated last.
    instructors: (key ? key.split("|") : [])
      .map((name) => ({ name, rating: ratings.get(name) ?? null }))
      .sort((a, b) => (reliableQuality(b) ?? -1) - (reliableQuality(a) ?? -1)),
    sections: rows.map((s) => ({ section: s.section, classNumber: s.class_number, delivery: s.delivery as Delivery })),
  }))
  // Best reliable rating first; groups with no reliable rating after, staff-only last.
  const rank = (g: InstructorSections) => Math.max(-1, ...g.instructors.map((i) => reliableQuality(i) ?? -1)) + (g.instructors.length ? 0 : -10)
  return groups.sort((a, b) => rank(b) - rank(a))
}

export async function getCourse(id: string): Promise<CourseDetail | null> {
  const { catalog } = getEngine()
  const key = compact(id)
  const c = Object.hasOwn(catalog.courses, key) ? catalog.courses[key] : undefined
  if (!c) return null

  const { upcoming, current } = openTerms()
  const sections = await undergradSections([c.id], [upcoming.code, current.code])
  const ratings = await ratingsFor([...new Set(sections.flatMap((s) => s.instructors))])
  const inTerm = (code: string) => sections.filter((s) => s.term === code)

  const offered = new Set((catalog.schedule.offeredTerms[c.id] ?? []).map((code) => catalog.schedule.terms.find((t) => t.code === code)?.term.season))
  const base = summary(c, inTerm(upcoming.code), ratings)
  const requisites = [c.prerequisite, c.corequisite]
    .filter((r) => r !== null)
    .map((r) => ({ kind: r.kind, status: r.status, text: r.rawText }))

  return {
    ...base,
    credits: creditsOf(c, sections),
    description: c.origin === "catalog" ? c.description : `Not in the ${catalog.catalogYear} catalog. Details come from the Schedule of Courses.`,
    requisites,
    seasons: SEASONS.filter((s) => offered.has(s)),
    terms: [upcoming, current].map((t) => ({ ...t, groups: groupsOf(inTerm(t.code), ratings) })),
    source: {
      label: `UF Catalog: ${base.department.name}`,
      url: c.source.url ?? "",
      fetchedAt: c.source.fetchedAt ?? "",
    },
  }
}
