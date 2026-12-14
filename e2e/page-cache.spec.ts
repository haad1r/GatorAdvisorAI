import { expect, test, type Page } from "@playwright/test"

const go = (page: Page, href: string) => page.locator(`a[href="${href}"]`).first().evaluate((a: HTMLAnchorElement) => a.click())
const headline = (page: Page) => page.getByRole("heading", { level: 2, name: /^(Graduate in|Doesn't fit by) / })
const terms = (page: Page) => page.getByRole("list", { name: /Your terms/ })

test("going back to a page shows it at once, without loading it again", async ({ page }) => {
  await page.goto("/plan?mock=off")
  await expect(page.getByText("Saved", { exact: true })).toBeVisible()
  await go(page, "/dashboard")
  await expect(terms(page)).toBeVisible()

  // From here every call to the backend would take 3 s, so anything faster came from memory.
  await page.evaluate(() => localStorage.setItem("api-mock-scenario", "slow"))
  await go(page, "/plan")
  await expect(headline(page)).toBeVisible({ timeout: 1_500 })
  await go(page, "/dashboard")
  await expect(terms(page)).toBeVisible({ timeout: 1_500 })
  await page.evaluate(() => localStorage.removeItem("api-mock-scenario"))
})
