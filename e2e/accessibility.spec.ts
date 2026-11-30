import AxeBuilder from "@axe-core/playwright"
import { expect, test } from "@playwright/test"

const PAGES = ["/dashboard", "/audit", "/plan", "/recommendations", "/courses", "/courses/cop3530", "/schedule", "/schedule/build", "/advisor", "/import", "/settings", "/settings/survey", "/preview"]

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
  ["dark", "/plan", "Build my plan"],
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
