import { parseDegreeAudit } from "@/lib/transcript/degree-audit"
import { parseTranscript } from "@/lib/transcript/transcript"
import type { Lines } from "@/lib/transcript/common"
import type { ImportDocument, ImportPreview } from "@/lib/api/types"

export type { Lines }

/** A message for the student: the file isn't what they chose, or nothing could be read. */
export class UnreadableDocument extends Error {}

const SIGNATURE: Record<ImportDocument, { marker: RegExp; name: string }> = {
  degree_audit: { marker: /Degree Audit/, name: "degree audit" },
  transcript: { marker: /Transcript Report|Florida ?Shine/i, name: "transcript" },
}

export function parseDocument(kind: ImportDocument, lines: Lines): ImportPreview {
  const text = lines.flat().join("\n")
  if (!SIGNATURE[kind].marker.test(text)) {
    const other: ImportDocument = kind === "degree_audit" ? "transcript" : "degree_audit"
    throw new UnreadableDocument(
      SIGNATURE[other].marker.test(text)
        ? `This looks like a ${SIGNATURE[other].name}. Choose “${SIGNATURE[other].name}” and upload it again.`
        : `We couldn't recognize this as a UF ${SIGNATURE[kind].name}. Upload the PDF you saved from ${kind === "degree_audit" ? "ONE.UF" : "FloridaShines"}, or add your courses by hand.`
    )
  }
  const preview = kind === "degree_audit" ? parseDegreeAudit(lines) : parseTranscript(lines)
  if (!preview.rows.length && !preview.electiveCredits.length)
    throw new UnreadableDocument("We couldn't find any courses in this file. A scanned PDF can't be read; add your courses by hand instead.")
  return preview
}
