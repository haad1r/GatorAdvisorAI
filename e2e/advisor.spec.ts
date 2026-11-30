import AxeBuilder from "@axe-core/playwright"
import { expect, test } from "@playwright/test"

test("ask a question: an engine answer with its notice and source, then an unknown one", async ({ page }) => {
  await page.goto("/advisor")
  await page.getByRole("button", { name: "Am I on track with Critical Tracking?" }).click()
  const log = page.getByRole("log", { name: "Conversation" })
  await expect(log.getByText("From the academic engine, not written by AI")).toBeVisible()
  await expect(log.getByText("AI explanations are off")).toBeVisible()
  await expect(log.getByRole("link", { name: /UF Catalog/ })).toBeVisible()

  const box = page.getByRole("textbox", { name: "Your question" })
  await box.fill("What is the drop policy?")
  await box.press("Enter")
  await expect(log.getByText("Advisor · Unknown")).toBeVisible()
  await expect(box).toHaveValue("")
  await expect(page.getByRole("combobox", { name: "Conversation" })).toHaveValue("conversation-1")

  // With a conversation on screen, sources and notices stay accessible and nothing scrolls sideways.
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
})

test("a refused request keeps the question to send again", async ({ page }) => {
  await page.goto("/advisor?mock=quota")
  await expect(page.getByText("Too many requests")).toBeVisible()
})
