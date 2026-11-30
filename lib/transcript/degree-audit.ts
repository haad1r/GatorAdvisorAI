import { asGrade, normalizeTerm, NOT_LISTED, toRows, type Found, type Lines } from "@/lib/transcript/common"
import type { ImportPreview } from "@/lib/api/types"

/*
 * The ONE.UF degree audit, printed to PDF. Each course is a block of labels
 * and values (Course, Credits, Term, Grade, Status), repeated under every
 * requirement it counts for, and blocks run across page breaks.
 */

const LIST_START = "The following courses were used to satisfy this requirement:"
const COURSE = /^([A-Z]{3}\s[A-Z0-9]{4,5})\s-\s(.+)$/

/** Browser print header and footer, and the floating "Guide" button. */
function tokens(lines: Lines) {
  return lines
    .filter((l) => !/^https?:\/\//.test(l[0] ?? "") && !l.some((t) => t.startsWith("Degree Audit - one.uf")))
    .flat()
    .map((t) => t.trim())
    .filter((t) => t && t !== "Guide")
}

type Block = Found & { statusText: string }

function readBlock(all: string[], at: number): Block | null {
  const course = COURSE.exec(all[at + 1] ?? "")
  if (all[at] !== "Course" || !course) return null
  // The labels come in order; look only a few pieces ahead so a broken block can't borrow the next one's values.
  const find = (label: string, from: number) => {
    const i = all.indexOf(label, from)
    return i >= 0 && i - from <= 4 ? i : -1
  }
  const credits = find("Credits", at + 2)
  const term = credits < 0 ? -1 : find("Term", credits + 1)
  const grade = term < 0 ? -1 : find("Grade", term + 1)
  const status = grade < 0 ? -1 : find("Status", grade + 1)
  if (status < 0) return null
  const statusText = all.slice(status + 1, status + 4).find((t) => t !== "IP") ?? ""
  const between = all.slice(grade + 1, status)
  const inProgress = statusText === "In Progress" || between.includes("IP")
  const uf = statusText === "Completed at UF" || statusText === "In Progress"
  const value = Number(all[credits + 1])
  if (!Number.isFinite(value)) return null
  return {
    code: course[1],
    title: course[2],
    credits: value,
    term: normalizeTerm(all[term + 1] ?? ""),
    grade: between.map(asGrade).find(Boolean) ?? null,
    source: uf ? "uf" : "transfer",
    institution: uf ? null : NOT_LISTED,
    status: inProgress ? "in_progress" : "completed",
    statusText,
    ...(!KNOWN_STATUS.includes(statusText) && {
      doubts: [`The audit lists it as “${statusText}”, which we don't recognize, so it's marked as transfer credit.`],
    }),
  }
}

const KNOWN_STATUS = ["Completed at UF", "Transfer Credit", "In Progress"]

export function parseDegreeAudit(lines: Lines): ImportPreview {
  const all = tokens(lines)

  // The same course appears under several requirements, but one requirement can
  // also list two real courses that look identical ("COP L000" twice). So each
  // course is counted the most times any single list shows it.
  const best = new Map<string, Block[]>()
  let list = new Map<string, Block[]>()
  const closeList = () => {
    for (const [key, blocks] of list) if (blocks.length > (best.get(key)?.length ?? 0)) best.set(key, blocks)
    list = new Map()
  }
  for (let i = 0; i < all.length; i++) {
    if (all[i] === LIST_START) closeList()
    const block = readBlock(all, i)
    if (!block) continue
    const key = [block.code, block.term, block.grade, block.credits, block.statusText].join("|")
    list.set(key, [...(list.get(key) ?? []), block])
  }
  closeList()

  const found = [...best.values()].flat()
  const { rows, electiveCredits } = toRows(found)

  const warnings: string[] = []
  const odd = [...new Set(found.filter((f) => !KNOWN_STATUS.includes(f.statusText)).map((f) => `${f.code} (“${f.statusText}”)`))]
  if (odd.length) warnings.push(`Check these rows: we don't recognize how the audit lists them, so they're marked as transfer credit: ${odd.join(", ")}.`)
  if (rows.some((r) => r.source !== "uf")) warnings.push("The degree audit doesn't name the school for transfer credit. Fill in the school for those rows if you know it.")
  if (rows.some((r) => r.source !== "uf" && !r.grade && r.status === "completed")) warnings.push("Some transfer courses show no grade UF uses; they're saved without one.")
  if (electiveCredits.length) warnings.push("Credit with no UF course number is listed as elective credit. It counts toward total credits only.")
  warnings.push("AP, IB and other exam credit may be listed as transfer courses here. Compare the list with your audit before saving.")

  const facts = all.some((t) => /Articulated Associate of Arts/i.test(t)) ? { hasFloridaAA: true } : {}
  return { document: "degree_audit", rows, electiveCredits, facts, warnings }
}
