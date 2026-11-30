/** A one-page PDF with these lines of text, like a degree audit printed from ONE.UF. Synthetic: no real student's data. */
export function syntheticPdf(lines: string[]) {
  const text = lines.map((l, i) => `BT /F1 10 Tf 40 ${760 - i * 14} Td (${l.replace(/[()\\]/g, "\\$&")}) Tj ET`).join("\n")
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ]
  let out = "%PDF-1.4\n"
  const offsets = objects.map((body, i) => {
    const at = out.length
    out += `${i + 1} 0 obj\n${body}\nendobj\n`
    return at
  })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return Buffer.from(out, "latin1")
}

const course = (code: string, title: string, credits: number, term: string, grade: string, status: string) => [
  "Course", `${code} - ${title}`, "Credits", String(credits), "Term", term, "Grade", grade, "Status", status,
]

export const auditPdf = syntheticPdf([
  "Degree Audit",
  "The following courses were used to satisfy this requirement:",
  ...course("COP 3502C", "Programming Fundamentals 1", 4, "Fall 2025", "A", "Completed at UF"),
  ...course("MAC 2311", "Analytic Geometry and Calculus 1", 4, "Fall 2025", "B+", "Completed at UF"),
  ...course("ENC 1101", "Expository and Argumentative Writing", 3, "Fall 2024", "A", "Transfer Credit"),
])
