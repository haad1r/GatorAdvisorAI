import { expect, test, type Page } from "@playwright/test"
import { choose } from "./choose"

/* The mock keeps plans in memory, so each test starts from /plan (which saves the first plan) and moves on without a reload. */
test.beforeEach(async ({ page }) => {
  // These tests change settings, which show while editing.
  await page.addInitScript(() => localStorage.setItem("plan-editing", "true"))
  await page.goto("/plan?mock=off")
  await expect(page.getByText("Saved", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: /^Plans and options/ }).click()
  await page.getByRole("menuitem", { name: "New plan" }).click()
  await expect(page.getByRole("heading", { name: "Programs" })).toBeVisible()
})

const programs = (page: Page) => page.getByRole("region", { name: "Programs" })
const summary = (page: Page) => page.getByRole("complementary").filter({ visible: true })

async function addProgram(page: Page, query: string, name: RegExp) {
  await page.getByLabel("Add a major, minor or certificate").fill(query)
  await page.getByRole("list", { name: "Matching programs" }).getByRole("button", { name }).click()
}

test("starts from your major, and each program shows what it adds", async ({ page, isMobile }) => {
  await expect(programs(page).getByText("Computer Science, BSCS")).toBeVisible()
  await expect(programs(page).getByText(/your declared major/)).toBeVisible()
  await addProgram(page, "math", /Mathematics/)
  await expect(programs(page).getByText("Mathematics", { exact: true })).toBeVisible()
  if (!isMobile) {
    await expect(summary(page).getByText("85", { exact: true })).toBeVisible()
    await expect(summary(page).getByText("+9")).toBeVisible()
  } else {
    await expect(page.getByText(/About 85 credits to take/)).toBeVisible()
  }
  await expect(page.getByLabel("Plan name")).toHaveValue("Computer Science + Mathematics")
})

test("your declared major can be left out, and another program leads", async ({ page }) => {
  await addProgram(page, "sociology", /^Sociology, BA Major/)
  await page.getByRole("button", { name: "Remove Computer Science" }).click()
  await expect(programs(page).getByText("Computer Science, BSCS")).toHaveCount(0)
  await expect(page.getByLabel("Plan name")).toHaveValue("Sociology")
  await page.getByRole("button", { name: "Remove Sociology" }).click()
  await expect(page.getByText("Add at least one program to build a plan.")).toBeVisible()
  await expect(page.getByRole("button", { name: "Create plan" }).filter({ visible: true })).toBeDisabled()
})

test("summers follow the graduation term", async ({ page }) => {
  const summers = page.getByRole("group", { name: "Summers" })
  await expect(summers.getByRole("button")).toHaveText(["Summer 2027", "Summer 2028"])
  await choose(page.getByLabel("Graduate"), "Spring 2028")
  await expect(summers.getByRole("button")).toHaveText(["Summer 2027"])
})

test("creating the plan opens it on its own tab with those choices", async ({ page }) => {
  await addProgram(page, "math", /Mathematics/)
  await page.getByRole("button", { name: "More credits per term" }).click()
  await page.getByRole("group", { name: "Summers" }).getByRole("button", { name: "Summer 2027" }).click()
  await page.getByLabel("Plan name").fill("Math minor plan")
  await page.getByRole("button", { name: "Create plan" }).filter({ visible: true }).click()
  await expect(page).toHaveURL(/\/plan$/)
  await expect(page.getByRole("button", { name: /^Plans and options, open plan: Math minor plan( \d+ credits)?$/ })).toBeVisible()
  await expect(page.getByText(/This plan covers/)).toContainText("Mathematics (minor)")
  await expect(page.getByRole("group", { name: "Summers" }).getByRole("button", { name: "Summer 2027" })).toHaveAttribute("aria-pressed", "true")
  await expect(page.locator("output").filter({ visible: true }).first()).toHaveText("16")
})

test("a plan can still be duplicated from its menu", async ({ page }) => {
  await page.getByRole("link", { name: "Back to your plans" }).click()
  await page.getByRole("button", { name: /^Plans and options/ }).click()
  await page.getByRole("menuitem", { name: "Duplicate this plan" }).click()
  const menu = page.getByRole("button", { name: /^Plans and options/ })
  await expect(menu).toBeEnabled()
  await menu.click()
  await expect(page.getByRole("group", { name: "Your plans" }).getByRole("menuitem")).toHaveCount(2)
})

test("fits a phone screen", async ({ page }) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})
