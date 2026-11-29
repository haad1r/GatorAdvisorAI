import { expect, test } from "@playwright/test"

test.beforeEach(async ({ page }) => {
  await page.goto("/import?mock=off")
  await expect(page.getByRole("heading", { name: "Courses you've taken" })).toBeVisible()
})

test("rows that need review come first, and exam credit has its own list", async ({ page }) => {
  const first = page.locator("fieldset").first()
  await expect(first.getByText("Needs review", { exact: true })).toBeVisible()
  const exam = page.getByRole("region", { name: "Exam credit (AP, IB, AICE, CLEP)" })
  await expect(exam.getByText("AP Psychology", { exact: true }).first()).toBeVisible()
  await expect(exam.getByText(/Score 4 · 3 credits · counts as PSY 2012/)).toBeVisible()
})

test("a course in progress has no grade", async ({ page }) => {
  const row = page.locator("fieldset").filter({ hasText: "CHM 2045" })
  await row.getByLabel(/I'm taking this now/).check()
  await expect(row.getByLabel("Grade")).toBeDisabled()
  await expect(row.getByLabel("Grade")).toHaveValue("")
})

test("a transfer course needs its school before saving, then saves", async ({ page }) => {
  const row = page.locator("fieldset").filter({ hasText: "CHM 2045" })
  await row.getByLabel("Taken at").selectOption("transfer")
  await page.getByRole("button", { name: "Review and save" }).click()
  await expect(page.getByRole("link", { name: /school/i })).toBeVisible()

  await row.getByLabel("School").fill("Santa Fe College")
  await page.getByRole("button", { name: "Review and save" }).click()
  await page.getByRole("dialog").getByRole("button", { name: "Save courses" }).click()
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible()
})
