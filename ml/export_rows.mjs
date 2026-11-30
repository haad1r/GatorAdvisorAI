/*
 * Passes SYNTHETIC database-shaped rows through the real `toExportRow`, so the
 * runner always reads the export script's current format. The Supabase client
 * is replaced by a stub that throws: this process cannot reach a database, and
 * it reads no environment variables.
 *
 * stdin: [row, ...]  stdout: [exported row, ...]
 */
import { readFileSync } from "node:fs"
import { registerHooks } from "node:module"

const stub = "data:text/javascript,export function createClient() { throw new Error('no database access here') }"
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "@supabase/supabase-js" ? { url: stub, shortCircuit: true } : next(specifier, context),
})
const { toExportRow } = await import("../scripts/export-events.mjs")

const rows = JSON.parse(readFileSync(0, "utf8"))
process.stdout.write(JSON.stringify(rows.map((row) => toExportRow(row, "synthetic-only-not-a-secret-salt"))))
