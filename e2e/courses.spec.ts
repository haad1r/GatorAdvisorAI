import { expect, test } from "@playwright/test"

test("a new search shows loading, never the previous search's results", async ({ page }) => {
  await page.goto("/courses?q=COP3530&mock=off")
  const previous = page.locator('a[href="/courses/cop3530"]')
  await expect(previous).toBeVisible()

  await page.goto("/courses?q=COP3530&mock=slow")
  await expect(previous).toBeVisible({ timeout: 10_000 })
  await page.getByLabel("Search courses").fill("MAC2311")
  await expect(page.getByRole("status").first()).toBeVisible()
  await expect(previous).toHaveCount(0)
  await expect(page.locator('a[href="/courses/mac2311"]')).toBeVisible({ timeout: 10_000 })
})

test("a page past the end shows the last page, not an empty list", async ({ page }) => {
  // 45 preview courses at the 3000 level: 3 pages of 20.
  await page.goto("/courses?level=3000&page=99&mock=off")
  const pager = page.getByRole("navigation", { name: "Result pages" })
  await expect(pager).toContainText("Page 3 of 3")
  await expect(page.getByText("45 courses · showing 41–45")).toBeVisible()
  await expect(pager.getByRole("button", { name: "Next" })).toBeDisabled()
  await pager.getByRole("button", { name: "Previous" }).click()
  await expect(pager).toContainText("Page 2 of 3")
})

test("the course page answers whether you can take it, and unknown says so", async ({ page }) => {
  await page.goto("/courses/cop3530?mock=off")
  const card = page.getByRole("region", { name: "Can I take this?" })
  await expect(card.getByText("Unknown", { exact: true })).toBeVisible()
  await page.goto("/courses/mac2311?mock=off")
  await expect(card.getByText("Yes, if you pass your current courses")).toBeVisible()
})
