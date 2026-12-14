export type NamedProgram = { name: string; kind: "major" | "minor" | "certificate" }

/** "Geology — Geophysics | BS" -> "Geology". */
export const shortProgramName = (name: string) => name.split(/ — | \| /)[0]

const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`)

/** "Computer Science and Mathematics majors, Statistics minor". */
export function programsLabel(programs: NamedProgram[]) {
  return (["major", "minor", "certificate"] as const)
    .flatMap((kind) => {
      const names = programs.filter((p) => p.kind === kind).map((p) => shortProgramName(p.name))
      return names.length ? [`${list(names)} ${kind}${names.length > 1 ? "s" : ""}`] : []
    })
    .join(", ")
}

/** The id of a requirement's row on the plan's breakdown, for linking to it. */
export const requirementAnchor = (requirementId: string) => `bd-${requirementId.replace(/[^a-z0-9]+/gi, "-")}`
