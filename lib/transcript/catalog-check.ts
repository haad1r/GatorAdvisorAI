import type { ImportPreview } from "@/lib/api/types"
import { parseCourseId } from "@/lib/engines/schemas/common"

/** Credits as the catalog lists them; undefined when the course isn't in it, null bounds when it gives no figure. */
export type CatalogCredits = (courseId: string) => { min: number | null; max: number | null } | undefined

/** Flags imported rows whose course isn't in the catalog, or UF courses whose credits don't fit it. */
export function checkAgainstCatalog(preview: ImportPreview, credits: CatalogCredits): ImportPreview {
  const rows = preview.rows.map((row) => {
    const id = parseCourseId(row.courseCode)
    const listed = id ? credits(id) : undefined
    let note: string | null = null
    if (!listed)
      note = row.source === "uf" ? "This course number isn't in the current UF catalog. Check it against your audit." : "UF has no course with this number; it counts toward total credits only."
    // Transfer hours often differ from UF's equivalent (a 5-credit calculus for a 4-credit one); the audit shows what UF accepted.
    else if (row.source === "uf" && listed.min != null && listed.max != null && (row.credits < listed.min || row.credits > listed.max))
      note = `The document shows ${row.credits} credits; the catalog lists ${listed.min === listed.max ? listed.min : `${listed.min} to ${listed.max}`}.`
    return note ? { ...row, reviewStatus: "needs-review" as const, reviewNotes: [...(row.reviewNotes ?? []), note] } : row
  })
  return { ...preview, rows }
}
