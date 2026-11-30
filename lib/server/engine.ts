import "server-only"
import { join } from "node:path"
import { createAcademicEngine, type AcademicEngine } from "@/lib/engines"
import { loadCatalog } from "@/lib/engines/catalog/load"

let engine: AcademicEngine | undefined

/**
 * One engine per server process: loading and validating the catalog CSVs takes
 * about a second, so it happens on first use and is reused after that. Routes
 * that call this need `export const runtime = "nodejs"` (it reads files).
 */
export function getEngine(): AcademicEngine {
  engine ??= createAcademicEngine(loadCatalog(join(process.cwd(), "data")))
  return engine
}
