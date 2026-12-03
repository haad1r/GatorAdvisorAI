import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

/*
 * Contrast of the colour tokens in app/globals.css, computed from the file, so
 * changing a token cannot quietly drop a pair under WCAG. 4.5:1 for text, 3:1
 * for the edges and fills a person needs to find a control (1.4.11). The full
 * table is in docs/design/accessibility-review.md.
 */
const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8").replace(/\r/g, "")

function tokens(selector: string) {
  const block = css.match(new RegExp(String.raw`\n${selector} \{([\s\S]*?)\n\}`))
  if (!block) throw new Error(`no ${selector} block in globals.css`)
  return Object.fromEntries([...block[1].matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))
}
const light = tokens(":root")
const dark = { ...light, ...tokens(String.raw`\.dark`) }

function color(set: Record<string, string>, name: string): [number, number, number] {
  let value = set[name]
  while (value?.startsWith("var(")) value = set[value.slice(6, -1)]
  if (!/^#[0-9a-f]{6}$/i.test(value ?? "")) throw new Error(`--${name} is not a hex colour: ${value}`)
  return [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)) as [number, number, number]
}
const linear = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const luminance = ([r, g, b]: number[]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
function ratio(a: number[], b: number[]) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
const over = (fg: number[], bg: number[], alpha: number) => fg.map((c, i) => c * alpha + bg[i] * (1 - alpha))

const TEXT: [string, string][] = [
  ["foreground", "background"], ["foreground", "canvas"], ["card-foreground", "card"], ["popover-foreground", "popover"],
  ["primary-foreground", "primary"], ["secondary-foreground", "secondary"],
  ["muted-foreground", "background"], ["muted-foreground", "muted"], ["muted-foreground", "canvas"],
  ["brand-blue", "background"], ["brand-blue", "canvas"], ["brand-blue", "muted"],
  ["brand-orange-text", "background"], ["brand-orange-text", "canvas"], ["brand-orange-text", "muted"],
  ["destructive", "background"], ["destructive", "canvas"], ["destructive", "muted"],
  ["attention-foreground", "attention"], ["event-lab", "background"],
]
const NON_TEXT: [string, string][] = [
  ["input", "background"], ["input", "canvas"], ["ring", "background"], ["ring", "canvas"],
  ["primary", "background"], ["primary", "canvas"], ["track-done", "track"],
  ["brand-blue", "background"], ["brand-blue", "canvas"],
]

for (const [theme, set] of [["light", light], ["dark", dark]] as const) {
  describe(`${theme} tokens`, () => {
    it.each(TEXT)("--%s on --%s is at least 4.5:1", (fg, bg) => {
      expect(ratio(color(set, fg), color(set, bg))).toBeGreaterThanOrEqual(4.5)
    })
    it.each(NON_TEXT)("--%s against --%s is at least 3:1", (fg, bg) => {
      expect(ratio(color(set, fg), color(set, bg))).toBeGreaterThanOrEqual(3)
    })
    it("the focus ring, drawn as ring-ring, is at least 3:1 on the page and the sheet", () => {
      for (const bg of ["background", "canvas"]) expect(ratio(color(set, "ring"), color(set, bg))).toBeGreaterThanOrEqual(3)
    })
    it("the Met status text stays 4.5:1 on its 12% tint", () => {
      const bg = color(set, "background")
      expect(ratio(color(set, "event-lab"), over(color(set, "event-lab"), bg, 0.12))).toBeGreaterThanOrEqual(4.5)
    })
  })
}
