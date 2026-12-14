import { expect, test } from "@playwright/test"

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-10T12:00:00-05:00"))
  await page.emulateMedia({ colorScheme: "light" })
  await page.goto("/dashboard?mock=off")
})

test("credit numbers agree with the percentage and say what doesn't count", async ({ page }) => {
  const path = page.getByRole("region", { name: "Expected graduation" })
  await expect(path.getByText("31 of 120 requirement credits done")).toBeVisible()
  await expect(path.getByText("26% · 13 more in progress · 76 still needed")).toBeVisible()
  await expect(path.getByText("You've earned 34 credits in all; 3 aren't used by a requirement yet, such as extra transfer, exam or elective credit.")).toBeVisible()
})

test("each term's bar shows its credits on hover or tap, and on keyboard focus", async ({ page, isMobile }) => {
  const terms = page.getByRole("list", { name: /Your terms/ })
  const spring = terms.getByLabel(/^Spring 2028:/)
  if (isMobile) await spring.focus()
  else await spring.hover()
  await expect(terms.getByRole("listitem").filter({ has: page.getByLabel(/^Spring 2028:/) }).getByText("Not planned yet", { exact: true })).toBeVisible()
  await terms.getByLabel(/^Fall 2025:/).focus()
  await expect(terms.getByLabel(/^Fall 2025: \d+ credits passed\.$/)).toBeFocused()
})

test("planned terms show their credits once a plan is saved", async ({ page }) => {
  await page.goto("/plan?mock=off")
  // A first visit builds and saves the plan.
  await expect(page.getByText("Saved", { exact: true })).toBeVisible()
  // Client-side navigation keeps the mock's saved plan.
  await page.getByRole("link", { name: /^(Dashboard|Home)$/ }).locator("visible=true").first().click()
  const plan = page.getByRole("region", { name: "Continue planning" })
  await expect(plan.getByText(/\d+ credits/).first()).toBeVisible()
  await expect(plan.getByRole("link", { name: "Open plan" })).toBeVisible()
  await expect(page.getByRole("list", { name: /Your terms/ }).getByLabel(/^Spring 2027: \d+ credits planned/)).toBeVisible()
})

test("each bar shows its credits, and tapping one lists that term's classes", async ({ page }) => {
  await page.goto("/plan?mock=off")
  await expect(page.getByText("Saved", { exact: true })).toBeVisible()
  await page.getByRole("link", { name: /^(Dashboard|Home)$/ }).locator("visible=true").first().click()
  const terms = page.getByRole("list", { name: /Your terms/ })
  const spring = terms.getByRole("button", { name: /^Spring 2027: \d+ credits planned/ })
  const credits = (await spring.getAttribute("aria-label"))!.match(/(\d+) credits/)![1]
  await expect(spring.getByText(credits, { exact: true })).toBeVisible()

  await spring.click()
  await expect(spring).toHaveAttribute("aria-pressed", "true")
  const panel = page.getByRole("region", { name: "Spring 2027" })
  await expect(panel.getByText(`${credits} credits`, { exact: false })).toBeVisible()
  await expect(panel.getByRole("link", { name: "COT 3100" })).toBeVisible()
  await expect(panel.getByText("No class or times yet").first()).toBeVisible()
  // The details over the chart give way to the panel, so they never sit on the numbers.
  await expect(terms.getByRole("listitem").filter({ has: spring }).getByText(/credits planned:/)).toBeHidden()

  await page.getByRole("button", { name: "Close Spring 2027" }).click()
  await expect(panel).toHaveCount(0)
  await terms.getByRole("button", { name: /^Fall 2025:/ }).click()
  await expect(page.getByRole("region", { name: "Fall 2025" }).getByText(/credits · \d+ class/)).toBeVisible()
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

test("the term bars are solid, and a key and ticks name them without colour", async ({ page }) => {
  const key = page.getByRole("list", { name: "Term bar key" })
  for (const label of ["Done", "Now", "Not planned"]) await expect(key.getByText(label, { exact: true })).toBeVisible()
  const terms = page.getByRole("list", { name: /Your terms/ })
  await expect(terms.getByText("Now", { exact: true })).toBeVisible()
  const colours = await page.evaluate(() => {
    const bar = (term: string) => getComputedStyle(document.querySelector(`[aria-label^="${term}:"] > div > div`)!)
    return { done: bar("Fall 2025").backgroundColor, now: bar("Fall 2026").backgroundColor, dashed: document.querySelectorAll('[aria-label^="Your terms"] .border-dashed').length }
  })
  expect(colours).toEqual({ done: "rgb(250, 70, 22)", now: "rgb(0, 33, 165)", dashed: 0 })
})

// WCAG 1.4.13: details shown on hover or focus can be dismissed and pointed at.
test("a term's details close with Escape and stay open under the pointer", async ({ page, isMobile }) => {
  const terms = page.getByRole("list", { name: /Your terms/ })
  const bar = terms.getByLabel(/^Spring 2028:/)
  const details = terms.getByRole("listitem").filter({ has: page.getByLabel(/^Spring 2028:/) }).getByText("Spring 2028", { exact: true }).locator("..")

  await bar.focus()
  await expect(details).toHaveCSS("opacity", "1")
  await page.keyboard.press("Escape")
  await expect(details).toHaveCSS("opacity", "0")
  await bar.blur()
  await bar.focus()
  await expect(details).toHaveCSS("opacity", "1")
  await bar.blur()

  if (isMobile) return
  await bar.hover()
  await expect(details).toHaveCSS("opacity", "1")
  const box = (await details.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 12 })
  await expect(details).toHaveCSS("opacity", "1")
  await page.keyboard.press("Escape")
  await expect(details).toHaveCSS("opacity", "0")
})
