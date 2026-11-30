// Evaluation bridge: replay the real deterministic ranker, never reimplement it.
// stdin:  [{ survey, courses }]  stdout: { scoring_version, rankings }
// A course's `similarity` (when captured) is passed to the ranker as it was.
import { readFileSync } from "node:fs"
// @ts-expect-error Node requires the extension when stripping types directly.
import { rank, SCORING_VERSION, type Course, type Survey } from "../lib/engines/recommendations/scoring.ts"

const requests: { survey: Survey; courses: Course[] }[] = JSON.parse(readFileSync(0, "utf8"))
if (!Array.isArray(requests)) throw new Error("Expected an array of ranking requests")
const rankings = requests.map(({ survey, courses }) => rank(courses, survey))
// What the ranker itself says it ran: scoring_v5 for requests that carried similarity.
const versions = [...new Set(rankings.flatMap((ranked) => ranked.map((row) => row.scoring_version)))].sort()
process.stdout.write(JSON.stringify({ scoring_version: versions.join(",") || SCORING_VERSION, rankings }))
