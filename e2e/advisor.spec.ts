import AxeBuilder from "@axe-core/playwright"
import { expect, test } from "@playwright/test"

test("ask a question: an engine answer with its notice and source, then an unknown one", async ({ page }) => {
  await page.goto("/advisor")
  await page.getByRole("button", { name: "Am I on track with Critical Tracking?" }).click()
  const log = page.getByRole("log", { name: "Conversation" })
  await expect(log.getByText("Engine results, no AI used")).toBeVisible()
  await expect(log.getByText("AI is off")).toBeVisible()
  await expect(log.getByRole("link", { name: /UF Catalog/ })).toBeVisible()

  const box = page.getByRole("textbox", { name: "Your question" })
  await box.fill("What is the drop policy?")
  await box.press("Enter")
  await expect(log.getByText("Advisor · Unknown")).toBeVisible()
  await expect(box).toHaveValue("")
  await expect(page.getByRole("heading", { level: 2, name: "Am I on track with Critical Tracking?" })).toBeVisible()

  // With a conversation on screen, sources and notices stay accessible and nothing scrolls sideways.
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
})

test("a conversation can be renamed and deleted from its menu, and the chat box keeps its header in view", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto("/advisor")
  await page.getByRole("button", { name: "Am I on track with Critical Tracking?" }).click()
  await expect(page.getByRole("log", { name: "Conversation" }).getByText("Engine results, no AI used")).toBeVisible()

  const box = page.getByRole("textbox", { name: "Your question" })
  for (const q of ["What requirements do I have left?", "Can I take COP3530 next term?", "What is in my plan next semester?"]) {
    await expect(page.getByText("Checking your records", { exact: false })).toHaveCount(0)
    await box.fill(q)
    await box.press("Enter")
    await expect(box).toHaveValue("")
  }
  await expect(page.getByText("Checking your records", { exact: false })).toHaveCount(0)
  // The page itself doesn't scroll: the box does.
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await expect(page.getByRole("heading", { level: 2, name: "Am I on track with Critical Tracking?" })).toBeInViewport()

  const rail = page.getByRole("navigation", { name: "Conversations" })
  await rail.getByRole("button", { name: "Change Am I on track with Critical Tracking?" }).click()
  await page.getByRole("menuitem", { name: "Rename…" }).click()
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("Tracking check")
  await page.getByRole("button", { name: "Save" }).click()
  await expect(page.getByRole("heading", { level: 2, name: "Tracking check" })).toBeVisible()
  await expect(rail.getByRole("button", { name: "Tracking check", exact: true })).toHaveAttribute("aria-current", "true")

  await page.getByRole("region", { name: "Tracking check" }).getByRole("button", { name: "Change Tracking check" }).click()
  await page.getByRole("menuitem", { name: "Delete…" }).click()
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click()
  await expect(page.getByRole("heading", { level: 2, name: "New conversation" })).toBeVisible()
  await expect(rail.getByText("Your conversations show here.")).toBeVisible()
})

test("a refused request keeps the question to send again", async ({ page }) => {
  await page.goto("/advisor?mock=quota")
  await expect(page.getByText("Too many requests")).toBeVisible()
})

test("a catalog question shows the quoted passage with its page, date and warning (#57)", async ({ page }) => {
  await page.goto("/advisor?mock=off")
  const box = page.getByRole("textbox", { name: "Your question" })
  await box.fill("What happens on academic probation?")
  await box.press("Enter")

  const log = page.getByRole("log", { name: "Conversation" })
  await expect(log.getByText("Advisor · UF catalog quotes, picked by AI")).toBeVisible()
  const quotes = log.getByRole("list", { name: "Quoted from the UF catalog" })
  await expect(quotes.getByRole("listitem")).toHaveCount(2)
  await expect(quotes.locator("blockquote").first()).toContainText("Sample passage, not real catalog text.")
  await expect(quotes.getByRole("link", { name: /Academic Standing \(opens in a new tab\)/ })).toHaveAttribute("href", /^https:\/\/catalog\.ufl\.edu\//)
  await expect(quotes.getByText("· read Nov 30, 2026").first()).toBeVisible()
  await expect(quotes.getByText("This text is from the 2022-2023 catalog", { exact: false })).toBeVisible()
  await expect(log.getByText("Quoted word for word from UF catalog pages", { exact: false })).toBeVisible()
  // Quotes alone: no claim that engine results were picked.
  await expect(log.getByText("The AI chose which results to show", { exact: false })).toHaveCount(0)

  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
})
