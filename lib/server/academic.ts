import "server-only"
import { getEngine } from "@/lib/server/engine"
import { prepareRecord, type LeftOut } from "@/lib/server/academic-record"
import { loadRecordInput } from "@/lib/server/record"
import { fail } from "@/lib/server/responses"
import { UNDECLARED } from "@/lib/programs"
import type { AcademicRecord } from "@/lib/engines/schemas/record"

/**
 * The signed-in student's record, ready for the engine, or the response to
 * send instead: no profile, no declared major, or saved rows the engine's
 * schema rejects.
 */
export async function studentRecord(userId: string): Promise<{ record: AcademicRecord; leftOut: LeftOut[]; early: Record<string, string> } | { response: Response }> {
  const loaded = await loadRecordInput(userId)
  if ("response" in loaded) return loaded
  if (loaded.input.profile.program_id === UNDECLARED)
    return { response: fail("NOT_FOUND", "Declare a major in Settings to see your degree audit and Critical Tracking.") }
  if (!getEngine().catalog.programs[loaded.input.profile.program_id])
    return { response: fail("NOT_FOUND", "Your major isn't in the catalog. Choose it again in Settings.") }
  try {
    return prepareRecord(loaded.input)
  } catch {
    return { response: fail("SERVER", "Some of your saved courses can't be read for the audit. Check them on the Import page.") }
  }
}
