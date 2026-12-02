import AxeBuilder from "@axe-core/playwright"
import { expect, test } from "@playwright/test"

test("an unknown address shows the app's own not-found page", async ({ page }) => {
  const response = await page.goto("/no-such-page")
  expect(response?.status()).toBe(404)
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible()
  await expect(page.getByRole("link", { name: "Go to your dashboard" })).toHaveAttribute("href", "/dashboard")
  const scrolls = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
  expect(scrolls).toBe(false)
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations).toEqual([])
})
