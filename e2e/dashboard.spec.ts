import { expect, test } from "@playwright/test"

test.beforeEach(async ({ page }) => {
  await page.goto("/dashboard?mock=off")
})

test("credit numbers agree with the percentage and say what doesn't count", async ({ page }) => {
  const path = page.getByRole("region", { name: "Expected graduation" })
  await expect(path.getByText("31 of 120 requirement credits done")).toBeVisible()
  await expect(path.getByText("26% · 13 more in progress · 76 still needed")).toBeVisible()
  await expect(path.getByText("You've earned 34 credits in all; 3 aren't used by a requirement yet, such as extra transfer, exam or elective credit.")).toBeVisible()
})

test("each term's bar shows its credits on hover or keyboard focus", async ({ page }) => {
  const terms = page.getByRole("list", { name: /Your terms/ })
  await terms.getByLabel(/^Spring 2028:/).hover()
  await expect(terms.getByText("Not planned yet").first()).toBeVisible()
  await terms.getByLabel(/^Fall 2025:/).focus()
  await expect(terms.getByLabel(/^Fall 2025: \d+ credits passed\.$/)).toBeFocused()
})

test("planned terms show their credits once a plan is saved", async ({ page }) => {
  await page.goto("/plan?mock=off")
  await page.getByRole("button", { name: "Build my plan" }).click()
  await page.getByRole("button", { name: "Save plan" }).click()
  await expect(page.getByText("Saved", { exact: true })).toBeVisible()
  // Client-side navigation keeps the mock's saved plan.
  await page.getByRole("link", { name: /^(Dashboard|Home)$/ }).locator("visible=true").first().click()
  const plan = page.getByRole("region", { name: "Continue planning" })
  await expect(plan.getByText(/\d+ credits/).first()).toBeVisible()
  await expect(plan.getByRole("link", { name: "Open plan" })).toBeVisible()
  await expect(page.getByRole("list", { name: /Your terms/ }).getByLabel(/^Spring 2027: \d+ credits planned/)).toBeVisible()
})

test("top recommendations show three with eligibility in words, and no plan says where to start", async ({ page }) => {
  const recs = page.getByRole("region", { name: "Top recommendations" })
  await expect(recs.getByRole("listitem")).toHaveCount(3)
  await expect(recs.getByText("COP 3530")).toBeVisible()
  await expect(recs.getByRole("link", { name: "All recommendations" })).toHaveAttribute("href", "/recommendations")
  const plan = page.getByRole("region", { name: "Continue planning" })
  await expect(plan.getByText("No plan saved yet. Build one to see your terms through graduation.")).toBeVisible()
  await expect(plan.getByRole("link", { name: "Build your plan" })).toHaveAttribute("href", "/plan")
})
