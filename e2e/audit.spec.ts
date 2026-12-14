import { expect, test } from "@playwright/test"

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-10T12:00:00-05:00"))
  await page.goto("/audit?mock=off")
})

test("things to fix link to where they're fixed, and the dashboard counts the same ones", async ({ page }) => {
  const needs = page.getByRole("region", { name: /Needs you/ })
  await expect(needs.getByRole("link", { name: "Answer it" })).toHaveAttribute("href", "/import#import-facts")
  const count = (await needs.getByRole("heading").textContent())!.match(/\d+/)![0]
  // Client-side navigation keeps the mock's saved plan.
  await page.getByRole("link", { name: /^(Dashboard|Home)$/ }).locator("visible=true").first().click()
  await expect(page.getByText(new RegExp(`^${count} things? to fix in your degree audit$`))).toBeVisible()
})

test("a note can be dismissed and brought back", async ({ page }) => {
  const needs = page.getByRole("region", { name: /Needs you/ })
  const dismiss = needs.getByRole("button", { name: /^Dismiss:/ })
  await expect(dismiss.first()).toBeVisible()
  const notes = await dismiss.count()
  await dismiss.first().click()
  await expect(dismiss).toHaveCount(notes - 1)
  await needs.getByRole("button", { name: /^1 dismissed/ }).click()
  await needs.getByRole("button", { name: "Undo" }).click()
  await expect(dismiss).toHaveCount(notes)
})

test("the question mark walks through the audit", async ({ page }) => {
  await page.getByRole("button", { name: "How your audit works" }).click()
  const guide = page.getByRole("dialog")
  for (const title of ["Your programs", "Gen Ed", "Critical Tracking", "Reading the page"]) {
    await expect(guide.getByRole("heading", { name: title })).toBeVisible()
    await guide.getByRole("button", { name: /^(Next|Start over)$/ }).click()
  }
  await page.keyboard.press("Escape")
  await expect(guide).toHaveCount(0)
})
