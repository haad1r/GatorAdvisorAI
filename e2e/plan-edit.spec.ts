import { expect, test } from "@playwright/test"

test.beforeEach(async ({ page }) => {
  await page.goto("/plan?mock=off")
  await expect(page.getByText("Saved", { exact: true })).toBeVisible()
})

test("settings and the longer summary stay hidden until Edit plan, and the choice is kept", async ({ page }) => {
  await expect(page.getByRole("button", { name: "More credits per term" })).toHaveCount(0)
  await expect(page.getByText(/more fall or spring term/)).toHaveCount(0)
  await expect(page.getByRole("region", { name: "UF credits" })).toBeVisible()
  const toGoal = page.getByText(/^(\d+ (under|over) 120|Right at 120)$/)
  const earlier = page.getByText(/transfer and exam credits from/)
  await expect(toGoal).toHaveCount(0)
  await expect(earlier).toHaveCount(0)

  await page.getByRole("button", { name: /^Plans and options/ }).click()
  await page.getByRole("menuitem", { name: "Edit plan" }).click()
  await expect(page.getByRole("button", { name: "More credits per term" })).toBeVisible()
  await expect(page.getByText(/more fall or spring term/)).toBeVisible()
  await expect(toGoal).toBeVisible()
  await expect(earlier).toBeVisible()

  await page.reload()
  await expect(page.getByRole("button", { name: "More credits per term" })).toBeVisible()
  await page.getByRole("button", { name: "Done editing" }).click()
  await expect(page.getByRole("button", { name: "More credits per term" })).toHaveCount(0)
})

test("the next term is outlined and labelled Upcoming", async ({ page }) => {
  const upcoming = page.getByText("Upcoming", { exact: true })
  await expect(upcoming).toBeVisible()
  await expect(page.getByRole("heading", { level: 4, name: /upcoming/ })).toContainText("Spring 2027")
})

test("UF credits leave out parts that are zero", async ({ page }) => {
  const credits = page.getByRole("region", { name: "UF credits" })
  for (const item of await credits.getByRole("listitem").all()) await expect(item).not.toContainText(/^0/)
})
