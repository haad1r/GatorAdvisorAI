// Evaluation bridge: replay the real deterministic ranker, never reimplement it.
// stdin:  [{ survey, courses }]  stdout: { scoring_version, rankings }
// A course's `similarity` (when captured) is passed to the ranker as it was.
import { readFileSync } from "node:fs"
// @ts-expect-error Node requires the extension when stripping types directly.
import { rank, SCORING_VERSION, type Course, type Survey } from "../lib/engines/recommendations/scoring.ts"
// Arranged courses are looked up by code, as the server does: snapshots don't carry the flag.
const arranged: Record<string, unknown> = JSON.parse(readFileSync(new URL("../data/recommendations/arranged-courses-v1.json", import.meta.url), "utf8")).courses

const requests: { survey: Survey; courses: Course[] }[] = JSON.parse(readFileSync(0, "utf8"))
if (!Array.isArray(requests)) throw new Error("Expected an array of ranking requests")
const rankings = requests.map(({ survey, courses }) =>
  rank(courses.map((c) => ({ ...c, arranged: c.code.replace(/\s+/g, "").toLowerCase() in arranged })), survey))
// What the ranker itself says it ran (one version without similarity, another with), in
// version order: v11 before v12.
const versions = [...new Set(rankings.flatMap((ranked) => ranked.map((row) => row.scoring_version)))].sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
process.stdout.write(JSON.stringify({ scoring_version: versions.join(",") || SCORING_VERSION, rankings }))
