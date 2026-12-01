/** A synthetic PDF with one page per list of text lines. No real student's data. */
export function syntheticPdf(pages: string[][]) {
  return placedPdf(pages.map((lines) => lines.map((text, j) => ({ text, x: 40, y: 760 - j * 14 }))))
}

/** A synthetic PDF with each piece of text at its own position, as a table's cells print. */
export function placedPdf(pages: { text: string; x: number; y: number }[][]) {
  const n = pages.length
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${n} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ]
  pages.forEach((cells, i) => {
    const text = cells.map((c) => `BT /F1 10 Tf ${c.x} ${c.y} Td (${c.text.replace(/[()\\]/g, "\\$&")}) Tj ET`).join("\n")
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`)
    objects.push(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`)
  })
  let out = "%PDF-1.4\n"
  const offsets = objects.map((body, i) => {
    const at = out.length
    out += `${i + 1} 0 obj\n${body}\nendobj\n`
    return at
  })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return out
}
