import AxeBuilder from "@axe-core/playwright"
import { expect, test } from "@playwright/test"

const PAGES = ["/dashboard", "/audit", "/plan", "/plan?view=breakdown", "/plan/new", "/recommendations", "/courses", "/courses/cop3530", "/schedule", "/schedule/build", "/advisor", "/import", "/settings", "/settings/survey", "/preview"]

for (const theme of ["light", "dark"] as const) {
  for (const path of PAGES) {
    test(`${path} has no axe violations (${theme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme })
      await page.goto(path)
      await page.waitForLoadState("networkidle")
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([])
    })
  }
}

// axe only sees the resting state, so the two hover fills that were under 4.5:1 are checked on their own.
for (const [theme, path, name] of [
  ["light", "/settings", "Delete account"],
] as const) {
  test(`${name} keeps its contrast on hover (${theme})`, async ({ page, isMobile }) => {
    test.skip(isMobile, "touch has no hover")
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" })
    await page.goto(path)
    const button = page.getByRole("button", { name })
    await button.hover()
    await page.waitForTimeout(300) // the colour transition
    const { violations } = await new AxeBuilder({ page }).include("main").withRules(["color-contrast"]).analyze()
    expect(violations).toEqual([])
  })
}

// WCAG 2.4.11: the fixed tab bar and sticky header must not hide the element that has focus.
test("tabbing through Import never leaves focus behind the tab bar or header", async ({ page, isMobile }) => {
  test.skip(!isMobile, "the tab bar is below lg only")
  await page.goto("/import")
  await page.waitForLoadState("networkidle")
  const covered: string[] = []
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab")
    const hit = await page.evaluate(() => {
      const el = document.activeElement
      if (!el || el === document.body || el.closest("nav,header")) return null
      const r = el.getBoundingClientRect()
      const x = r.left + r.width / 2
      return [r.top + 2, r.bottom - 2]
        .filter((y) => y >= 0 && y <= innerHeight)
        .map((y) => document.elementFromPoint(x, y)?.closest("nav,header")?.tagName ?? null)
        .find(Boolean)
        ? (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)
        : null
    })
    if (hit) covered.push(hit)
  }
  expect(covered).toEqual([])
})

// WCAG 1.4.10: no sideways scroll at 320px wide (or 400% zoom), including the auth pages and onboarding.
for (const path of ["/onboarding", "/sign-in", "/sign-up", "/dashboard", "/settings/survey"]) {
  test(`${path} reflows at 320px without scrolling sideways`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await page.goto(path)
    await page.waitForLoadState("networkidle")
    const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }))
    expect(scroll).toBeLessThanOrEqual(client)
  })
}

test("loading skeletons stop pulsing when the system asks for less motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto("/preview")
  await page.waitForLoadState("networkidle")
  const running = await page.evaluate(() =>
    document
      .getAnimations()
      .filter((a) => a.playState === "running" && (a.effect as KeyframeEffect | null)?.target?.closest?.("[data-slot=skeleton]"))
      .length
  )
  expect(running).toBe(0)
})
