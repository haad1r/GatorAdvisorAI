import { expect, test } from "@playwright/test"

test.beforeEach(async ({ page }) => {
  await page.goto("/recommendations?mock=off")
  await expect(page.getByRole("heading", { name: "Courses for Spring 2027" })).toBeVisible()
})

test("shows reasons and links to the survey when none was taken", async ({ page }) => {
  const about = page.getByRole("button", { name: "About this list" })
  await expect(about).toHaveAttribute("aria-expanded", "false")
  await about.click()
  await expect(page.getByRole("link", { name: "Take the interest survey" })).toHaveAttribute("href", "/settings/survey")
  await expect(page.getByText("Counts toward your major")).toBeVisible()
})

test("like is saved and not interested removes the course", async ({ page }) => {
  await page.getByRole("button", { name: "Like COP 3530", exact: true }).click()
  await expect(page.getByRole("button", { name: "Like COP 3530", exact: true })).toHaveAttribute("aria-pressed", "true")
  await page.getByRole("button", { name: "Not interested in MUL 2010" }).click()
  await expect(page.getByRole("link", { name: "MUL 2010" })).toHaveCount(0)
})

test("failed feedback is shown and can be retried", async ({ page }) => {
  await page.evaluate(() => localStorage.setItem("api-mock-scenario", "server"))
  await page.getByRole("button", { name: "Like COP 3530", exact: true }).click()
  await expect(page.getByText("Your feedback on COP 3530 wasn't saved.", { exact: false })).toBeVisible()
  await page.evaluate(() => localStorage.removeItem("api-mock-scenario"))
  await page.getByRole("button", { name: "Try again" }).click()
  await expect(page.getByRole("button", { name: "Like COP 3530", exact: true })).toHaveAttribute("aria-pressed", "true")
})

test("liked courses stay liked and are listed together", async ({ page }) => {
  await expect(page.getByRole("button", { name: "Liked 0" })).toBeVisible()
  await page.getByRole("button", { name: "Like COP 3530", exact: true }).click()
  await expect(page.getByRole("button", { name: "Liked 1" })).toBeVisible()
  await page.getByRole("button", { name: "Liked 1" }).click()
  const dialog = page.getByRole("dialog", { name: "Liked courses" })
  await expect(dialog.getByRole("link", { name: "COP 3530" })).toBeVisible()
  await expect(dialog.getByRole("button", { name: "Add to plan COP 3530 for Spring 2027" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
})

test("recommendations fit a phone screen", async ({ page }) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test("add to plan saves the course in that term, and the plan shows it locked there", async ({ page }) => {
  await page.getByRole("button", { name: "Add to plan STA 3032 for Spring 2027" }).click()
  await expect(page.getByText("Added to your plan for Spring 2027.")).toBeVisible()
  await expect(page.getByRole("button", { name: "In your plan STA 3032 for Spring 2027" })).toBeDisabled()
  // Client-side navigation keeps the mock's saved plan.
  await page.getByRole("link", { name: "Open plan" }).click()
  const spring = page.locator("li", { has: page.getByRole("heading", { level: 4, name: "Spring 2027" }) })
  await expect(spring.getByRole("link", { name: "STA 3032" })).toBeVisible()
  await expect(spring.getByRole("img", { name: "You added this" })).toBeVisible()
})
