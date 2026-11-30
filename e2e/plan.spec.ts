import { expect, test } from "@playwright/test"

test.beforeEach(async ({ page }) => {
  await page.goto("/plan?mock=off")
})

test("building a plan shows terms, and a short deadline says why there is no workable plan", async ({ page }) => {
  await expect(page.getByText("No plan yet")).toBeVisible()
  await page.getByRole("button", { name: "Build my plan" }).click()
  await expect(page.getByRole("heading", { name: "Your terms" })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Not included in any plan" })).toBeVisible()

  await page.getByLabel("Graduate by").selectOption("Spring 2027")
  await expect(page.getByText("Choices changed: update the plan")).toBeVisible()
  await page.getByRole("button", { name: "Update plan" }).click()
  await expect(page.getByRole("heading", { name: "No workable plan with these choices" })).toBeVisible()
})

test("locking a course keeps it, and the plan saves", async ({ page }) => {
  await page.getByRole("button", { name: "Build my plan" }).click()
  await page.getByRole("button", { name: "Lock COP 3530 to Spring 2027" }).click()
  await expect(page.getByRole("button", { name: /Unlock COP 3530 \(Spring 2027\)/ })).toBeVisible()
  await page.getByRole("button", { name: "Save plan" }).click()
  await expect(page.getByRole("button", { name: "Save plan" })).toBeDisabled()
  await expect(page.getByText("Saved", { exact: true })).toBeVisible()
})

test("comparing another major shows both sides without changing the plan", async ({ page }) => {
  await page.getByLabel("Major to compare").selectOption("uglas-soc_ba")
  await page.getByRole("button", { name: "Compare" }).click()
  await expect(page.getByRole("heading", { name: "Courses the new plan adds" })).toBeVisible()
  await expect(page.getByText("credits still needed unknown")).toBeVisible()
  await expect(page.getByText("No plan yet")).toBeVisible()
})

test("a plan fits a phone screen", async ({ page }) => {
  await page.getByRole("button", { name: "Build my plan" }).click()
  await expect(page.getByRole("heading", { name: "Your terms" })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})
