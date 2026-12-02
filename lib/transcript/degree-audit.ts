import { asGrade, EXAM, EXAM_NOTE, normalizeTerm, NOT_LISTED, REAL_COURSE, toRows, type Found, type Lines } from "@/lib/transcript/common"
import type { ImportPreview } from "@/lib/api/types"

/*
 * The ONE.UF degree audit, printed to PDF. Each course is a block of labels
 * and values (Course, Credits, Term, Grade, Status), repeated under every
 * requirement it counts for, and blocks run across page breaks. Printed wide,
 * the labels become one header row and each course one row of values.
 */

const LIST_START = "The following courses were used to satisfy this requirement:"
const COURSE = /^([A-Z]{3}\s[A-Z0-9]{4,5})\s-\s(.+)$/

/** A wide print's row ("MAC 2311 - …", "4", "Fall 2025", "A", "Completed at UF"), spelled out as the narrow print's labelled block. */
function unfold(line: string[]) {
  if (line[0] === "Course" && line[1] === "Credits") return []
  if (line.length < 3 || !COURSE.test(line[0]) || !/^\d+(\.\d+)?$/.test(line[1])) return line
  // Any cell can be missing, so each is found by its shape: a term, a status in words, a grade.
  const [course, credits, ...rest] = line
  const cells = rest.map((t) => t.trim()).filter((t) => t && t !== "Guide")
  const term = cells.find((t) => normalizeTerm(t))
  const status = cells.find((t) => t !== term && /[a-z]/.test(t))
  const grade = cells.find((t) => t !== term && t !== status)
  return ["Course", course, "Credits", credits, "Term", ...(term ? [term] : []), "Grade", ...(grade ? [grade] : []), "Status", ...(status ? [status] : [])]
}

/** Browser print header and footer. */
const printed = (lines: Lines) => lines.filter((l) => !/^https?:\/\//.test(l[0] ?? "") && !l.some((t) => t.startsWith("Degree Audit - one.uf")))

/** And the floating "Guide" button. */
function tokens(lines: Lines) {
  return printed(lines)
    .flatMap(unfold)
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
  const after = all.slice(status + 1, status + 4)
  const next = after.findIndex((t) => t === "Course" || t === LIST_START)
  const statusText = (next < 0 ? after : after.slice(0, next)).find((t) => t !== "IP") ?? ""
  const between = all.slice(grade + 1, status)
  const inProgress = statusText === "In Progress" || between.includes("IP")
  const uf = statusText === "Completed at UF" || statusText === "In Progress"
  const exam = statusText === "Exam or Test"
  const value = Number(all[credits + 1])
  if (!Number.isFinite(value)) return null
  return {
    code: course[1],
    title: course[2],
    credits: value,
    term: normalizeTerm(all[term + 1] ?? ""),
    grade: between.map(asGrade).find(Boolean) ?? null,
    source: uf ? "uf" : "transfer",
    institution: uf ? null : exam ? EXAM : NOT_LISTED,
    status: inProgress ? "in_progress" : "completed",
    statusText,
    ...(exam && REAL_COURSE.test(course[1]) && { doubts: [EXAM_NOTE] }),
    ...(!KNOWN_STATUS.includes(statusText) && {
      doubts: [
        statusText
          ? `The audit lists it as “${statusText}”, which we don't recognize, so it's marked as transfer credit.`
          : "The audit shows no status for it, so it's marked as transfer credit.",
      ],
    }),
  }
}

const KNOWN_STATUS = ["Completed at UF", "Transfer Credit", "In Progress", "Exam or Test"]

const SUBJECT = /^[A-Z]{3}$/
const NUMBER = /^[0-9L][A-Z0-9]{3,4}$/
const FULL_CODE = /^[A-Z]{3}\s[A-Z0-9]{4,5}$/
/** Letter grades that count in a UF GPA. */
const GPA_GRADES = /^([A-D][+-]?|E|WF)$/
const P_NOTE = "The audit shows P: credit from another school or an exam (AP, IB, AICE, CLEP), and it doesn't say which. Check where it came from."

/**
 * The Course History table at the end of the wide print: term, course (its
 * number may wrap to the next line), title, credits, grade or a requirement
 * designation. Some prints list each requirement's options rather than the
 * courses used, so this table is then the main record of what was taken.
 * "Repeat Code: N" (no credit awarded) and "R" (repeated, no credit) mark
 * credit that doesn't count, such as a second exam for the same course.
 */
function history(lines: Lines): { rows: Found[]; noCredit: string[] } {
  const at = lines.findIndex((l) => l.length === 1 && l[0] === "Course History")
  if (at < 0) return { rows: [], noCredit: [] }
  const out: (Found & { noCredit?: boolean })[] = []
  // The row a "Repeat Code:" line belongs to: the one just before it, or none if that row was skipped.
  let last: (typeof out)[number] | null = null
  for (let i = at + 1; i < lines.length; i++) {
    if (lines[i][0] === "Repeat Code:") {
      const mark = /^([NR])\b/.exec(lines[i][1] ?? "")?.[1]
      // N: no credit, not in the GPA. R: no credit but in the GPA, so a graded UF attempt stays, at zero credit.
      if (last && mark === "N") last.noCredit = true
      else if (last && mark === "R") {
        if (last.source === "uf" && last.grade && GPA_GRADES.test(last.grade)) last.credits = 0
        else last.noCredit = true
      }
      continue
    }
    const [termText = "", course = "", title = "", credits = "", gradeText = ""] = lines[i]
    const term = normalizeTerm(termText)
    if (!term || !/^\d+(\.\d+)?$/.test(credits)) continue
    const number = SUBJECT.test(course) ? lines[i + 1]?.find((t) => NUMBER.test(t)) : undefined
    const code = FULL_CODE.test(course) ? course : number ? `${course} ${number}` : null
    if (!code) {
      last = null
      continue
    }
    // With no grade, the designation ("Math Requirement") takes its place.
    const grade = gradeText && !/[a-z]/.test(gradeText) ? gradeText : null
    // UF gives S or U, not P, so a P is credit from somewhere else.
    const transfer = grade === "P"
    last = {
      code,
      title,
      credits: Number(credits),
      term,
      grade: grade && asGrade(grade),
      source: transfer ? "transfer" : "uf",
      institution: transfer ? NOT_LISTED : null,
      status: grade ? "completed" : "in_progress",
      ...(transfer && { doubts: [P_NOTE] }),
    }
    out.push(last)
  }
  return { rows: out.filter((r) => !r.noCredit), noCredit: [...new Set(out.filter((r) => r.noCredit).map((r) => r.code))] }
}

const joined = (codes: string[]) => (codes.length < 2 ? codes.join("") : `${codes.slice(0, -1).join(", ")} and ${codes.at(-1)}`)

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
  // Only what the requirement lists leave out; a repeat in the same term (several exams for one course) isn't a new attempt.
  const seen = new Set(found.map((f) => `${f.code}|${f.term}`))
  const past = history(printed(lines))
  const extra = past.rows.filter((h) => !seen.has(`${h.code}|${h.term}`) && !!seen.add(`${h.code}|${h.term}`))
  const { rows, electiveCredits } = toRows([...found, ...extra])

  const warnings: string[] = []
  const odd = [...new Set(found.filter((f) => !KNOWN_STATUS.includes(f.statusText)).map((f) => (f.statusText ? `${f.code} (“${f.statusText}”)` : `${f.code} (no status)`)))]
  if (odd.length) warnings.push(`Check these rows: we don't recognize how the audit lists them, so they're marked as transfer credit: ${odd.join(", ")}.`)
  if (rows.some((r) => r.institution === NOT_LISTED)) warnings.push("The degree audit doesn't name the school for transfer credit. Fill in the school for those rows if you know it.")
  if (rows.some((r) => r.institution === EXAM)) warnings.push(`Credit the audit lists as “Exam or Test” is saved as credit for that UF course, with no grade and “${EXAM}” as the school.`)
  if (rows.some((r) => r.institution === NOT_LISTED && !r.grade && r.status === "completed")) warnings.push("Some transfer courses show no grade UF uses; they're saved without one.")
  if (electiveCredits.length) warnings.push("Credit with no UF course number is listed as elective credit. It counts toward total credits only.")
  // A course kept once (the first of three exams for it) isn't "left out".
  const dropped = past.noCredit.filter((code) => !rows.some((r) => r.courseCode === code.replace(" ", "")) && !electiveCredits.some((e) => e.label.startsWith(code)))
  if (dropped.length)
    warnings.push(`The audit marks ${joined(dropped)} as no credit awarded (a second exam for the same course, or a repeat), so ${dropped.length === 1 ? "it's" : "they're"} left out.`)
  if (extra.some((r) => r.grade === null && r.source === "transfer"))
    warnings.push("Credit marked P in the audit's course history could be from AP, IB, AICE, CLEP or another school, and the audit doesn't say which. Your FloridaShines transcript does: upload it too to fill that in.")
  else warnings.push("AP, IB and other exam credit may be listed as transfer courses here. Compare the list with your audit before saving.")

  const facts = all.some((t) => /Articulated Associate of Arts/i.test(t)) ? { hasFloridaAA: true } : {}
  return { document: "degree_audit", rows, electiveCredits, facts, warnings }
}
