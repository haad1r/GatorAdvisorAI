import { expect, test } from "@playwright/test"

test.beforeEach(async ({ page }) => {
  await page.goto("/preview?mock=off")
})

test("each shared component shows its loading, empty and error states (#21)", async ({ page }) => {
  const names = ["Stat card", "Progress bar", "Requirement card", "Source chip", "Course card", "Recommendation card", "Term column", "Calendar event", "Chat message", "Confirm dialog"]
  for (const name of names) {
    const states = page.getByRole("group", { name: `${name} states` })
    await states.locator("summary").click()
    for (const label of ["Loading", "Empty", "Error"]) await expect(states.getByText(label, { exact: true })).toBeVisible()
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
})

test("the page header example shows the title, program and theme toggle without a second h1", async ({ page }) => {
  const example = page.getByRole("region", { name: "Page header" })
  await expect(example.getByText("Degree audit")).toBeVisible()
  await expect(example.getByText(/Computer Science · \d{4}-\d{4} catalog/)).toBeAttached()
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1)
})

// #58: the list says how interests were matched.
test("recommendation notices say whether a model or subject tags matched the interests", async ({ page }) => {
  await expect(page.getByText("Your interests are matched to course titles and descriptions by an AI model.", { exact: false })).toBeVisible()
  await expect(page.getByText("No person has reviewed these matches", { exact: false })).toBeVisible()
  await expect(page.getByText("Your interests are matched to each course's subject area, not its description", { exact: false })).toBeVisible()
})
