import { expect, test } from "@playwright/test"
import { choose } from "./choose"

test.beforeEach(async ({ page }) => {
  await page.goto("/import?mock=off")
  await expect(page.getByRole("heading", { name: "Courses you've taken" })).toBeVisible()
})

test("rows that need review come first, and exam credit has its own list", async ({ page }) => {
  const first = page.locator("li > fieldset").first()
  await expect(first.getByText("Needs review", { exact: true })).toBeVisible()
  const exam = page.getByRole("region", { name: "Exam credit (AP, IB, AICE, CLEP)" })
  await expect(exam.getByText("AP Psychology", { exact: true }).first()).toBeVisible()
  await expect(exam.getByText(/Score 4 · 3 credits · counts as PSY 2012/)).toBeVisible()
})

test("a course in progress has no grade", async ({ page }) => {
  const row = page.locator("fieldset").filter({ hasText: "CHM 2045" })
  await row.getByLabel(/I'm taking this now/).check()
  await expect(row.getByLabel("Grade")).toBeDisabled()
  await expect(row.getByLabel("Grade")).toHaveText("In progress")
})

test("a transfer course needs its school before saving, then saves", async ({ page }) => {
  const row = page.locator("fieldset").filter({ hasText: "CHM 2045" })
  await choose(row.getByLabel("Taken at"), "Another school (transfer)")
  await page.getByRole("button", { name: "Review and save" }).click()
  await expect(page.getByRole("link", { name: /school/i })).toBeVisible()

  await row.getByLabel("School").fill("Santa Fe College")
  await page.getByRole("button", { name: "Review and save" }).click()
  await page.getByRole("dialog").getByRole("button", { name: "Save courses" }).click()
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible()
})

test("the first school typed fills the others that have none, and each can still be changed", async ({ page }) => {
  const chm = page.locator("fieldset").filter({ hasText: "CHM 2045" })
  const rows = page.locator("li > fieldset")
  const other = rows.filter({ hasNot: page.getByText("CHM 2045") }).first()
  await choose(chm.getByLabel("Taken at"), "Another school (transfer)")
  await choose(other.getByLabel("Taken at"), "Dual enrollment")

  await chm.getByLabel("School").fill("Pasco-Hernando State College")
  await chm.getByLabel("School").blur()
  await expect(other.getByLabel("School")).toHaveValue("Pasco-Hernando State College")
  await expect(page.getByText(/as the school for 1 other course that had none/)).toBeVisible()

  await other.getByLabel("School").fill("Santa Fe College")
  await other.getByLabel("School").blur()
  await expect(chm.getByLabel("School")).toHaveValue("Pasco-Hernando State College")
})

test("schools the degree audit doesn't name fill in from the first one typed", async ({ page }) => {
  await page.getByLabel("PDF file").setInputFiles(pdf)
  await page.getByRole("button", { name: "Read courses" }).click()
  const eco = page.locator("li > fieldset").filter({ hasText: "ECO 2013" })
  const spc = page.locator("li > fieldset").filter({ hasText: "SPC 2608" })
  await expect(eco.getByLabel("School")).toHaveValue("")
  await expect(eco.getByLabel("School")).toHaveAttribute("placeholder", "Not listed on the degree audit")
  // Nothing is decided by the school, so a missing one isn't flagged.
  await expect(eco.getByText("Confirmed", { exact: true })).toBeVisible()

  await eco.getByLabel("School").fill("Pasco-Hernando State College")
  await eco.getByLabel("School").blur()
  await expect(spc.getByLabel("School")).toHaveValue("Pasco-Hernando State College")
})

test("a clean imported course needs no review, and the rest can be marked correct at once", async ({ page }) => {
  await page.getByLabel("PDF file").setInputFiles(pdf)
  await page.getByRole("button", { name: "Read courses" }).click()
  await expect(page.locator("li > fieldset").filter({ hasText: "STA 3032" }).getByText("Confirmed", { exact: true })).toBeVisible()
  await expect(page.getByText(/· 2 to review/)).toBeVisible()
  await page.getByRole("button", { name: "Mark all 2 as correct" }).click()
  await expect(page.getByText(/to review/)).toBeHidden()
  await expect(page.getByText("Needs review", { exact: true })).toHaveCount(0)
})

test("a course for a later term says it's registered, not being taken now", async ({ page }) => {
  const row = page.locator("fieldset").filter({ hasText: "CHM 2045" })
  await row.getByLabel("Term").fill("Spring 2099")
  await row.getByLabel(/I'm taking this now/).check()
  await expect(row.getByLabel(/Registered for Spring 2099/)).toBeChecked()
  await expect(row.getByText("Counts toward your audit once Spring 2099 starts.")).toBeVisible()
})

const pdf = { name: "audit.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") }

test("an upload adds only new courses, to be checked and saved", async ({ page }) => {
  await page.getByLabel("PDF file").setInputFiles(pdf)
  await page.getByRole("button", { name: "Read courses" }).click()
  await expect(page.getByText("4 added, 0 updated, 1 already listed. Check them, then save.")).toBeVisible()
  await expect(page.locator("fieldset").filter({ hasText: "STA 3032" })).toBeVisible()
  await expect(page.getByText("Unsaved changes")).toBeVisible()

  await page.getByLabel("PDF file").setInputFiles(pdf)
  await page.getByRole("button", { name: "Read courses" }).click()
  await expect(page.getByText("0 added, 0 updated, 5 already listed. Check them, then save.")).toBeVisible()
})

test("a chosen file shows its name instead of the picker, and clears after it's read", async ({ page }) => {
  await expect(page.getByRole("button", { name: "Choose PDF" })).toBeVisible()
  await page.getByLabel("PDF file").setInputFiles(pdf)
  await expect(page.getByText("audit.pdf", { exact: true }).first()).toBeVisible()
  await expect(page.getByRole("button", { name: "Choose PDF" })).toBeHidden()
  await expect(page.getByRole("button", { name: "Change file" })).toBeVisible()

  await page.getByRole("button", { name: "Remove audit.pdf" }).click()
  await expect(page.getByRole("button", { name: "Choose PDF" })).toBeVisible()
  await page.getByLabel("PDF file").setInputFiles(pdf)
  await page.getByRole("button", { name: "Read courses" }).click()
  await expect(page.getByText(/added, .* updated/)).toBeVisible()
  await expect(page.getByText("audit.pdf", { exact: true }).first()).toBeHidden()
  await expect(page.getByRole("button", { name: "Choose PDF" })).toBeVisible()
})

test("an upload that isn't a PDF explains why and keeps the list", async ({ page }) => {
  await page.getByRole("button", { name: "Read courses" }).click()
  await expect(page.locator("#import-file-error")).toHaveText("Choose a PDF to upload.")
  await page.getByLabel("PDF file").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hi") })
  await page.getByRole("button", { name: "Read courses" }).click()
  await expect(page.locator("#import-file-error")).toHaveText("That file isn't a PDF.")
})

test("a failed save keeps every edit and says nothing was saved", async ({ page }) => {
  const row = page.locator("li > fieldset").filter({ hasText: "CHM 2045" })
  await choose(row.getByLabel("Grade"), "A")
  // The next request (the save) fails on the server.
  await page.evaluate(() => localStorage.setItem("api-mock-scenario", "server"))
  await page.getByRole("button", { name: "Review and save" }).click()
  await page.getByRole("dialog").getByRole("button", { name: "Save courses" }).click()
  await expect(page.getByText("Nothing was saved. Your edits are still here.")).toBeVisible()
  await expect(row.getByLabel("Grade")).toHaveText("A")
  await expect(page.getByText("Unsaved changes. Press Review and save to keep them.")).toBeVisible()
})

test("leaving with unsaved changes asks first, and staying keeps them", async ({ page }) => {
  const row = page.locator("li > fieldset").filter({ hasText: "CHM 2045" })
  await row.getByRole("button", { name: /^Remove/ }).click()
  await expect(page.getByText("Unsaved changes. Press Review and save to keep them.")).toBeVisible()
  const plan = page.getByRole("link", { name: "Plan", exact: true }).filter({ visible: true }).first()

  page.once("dialog", (d) => d.dismiss())
  await plan.click()
  await expect(page).toHaveURL(/\/import/)
  await expect(page.locator("li > fieldset").filter({ hasText: "CHM 2045" })).toHaveCount(0)

  page.once("dialog", (d) => d.accept())
  await plan.click()
  await expect(page).toHaveURL(/\/plan/)
})

test("a stale save keeps every edit, says why, and can load the latest", async ({ page }) => {
  await page.goto("/import?mock=stale")
  const row = page.locator("li > fieldset").filter({ hasText: "CHM 2045" })
  await choose(row.getByLabel("Grade"), "A")
  await page.getByRole("button", { name: "Review and save" }).click()
  await page.getByRole("dialog").getByRole("button", { name: "Save courses" }).click()
  await expect(page.getByText(/changed somewhere else since you opened this page/)).toBeVisible()
  await expect(row.getByLabel("Grade")).toHaveText("A")

  await page.evaluate(() => localStorage.removeItem("api-mock-scenario"))
  await page.getByRole("button", { name: "Discard my edits and load the latest" }).click()
  await expect(page.locator("li > fieldset").filter({ hasText: "CHM 2045" }).getByLabel("Grade")).toHaveText("B-")
})

test("Import works by keyboard only", async ({ page }) => {
  const add = page.getByRole("button", { name: "Add course" })
  await add.focus()
  await page.keyboard.press("Enter")
  // A new course row opens with its course code focused.
  await expect(page.locator(":focus")).toHaveAttribute("id", /rows\.\d+\.courseCode/)
  await page.keyboard.type("sta 2023")
  await page.keyboard.press("Tab")
  await expect(page.locator(":focus")).toHaveAttribute("id", /rows\.\d+\.source/)
  // Taken at, then Term: a UF course needs one.
  await page.keyboard.press("Tab")
  await page.keyboard.type("Fall 2025")

  const save = page.getByRole("button", { name: "Review and save" })
  await save.focus()
  await page.keyboard.press("Enter")
  const dialog = page.getByRole("dialog")
  await expect(dialog).toBeVisible()
  await dialog.getByRole("button", { name: "Save courses" }).focus()
  await page.keyboard.press("Enter")
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible()
  await expect(page.locator("li > fieldset").filter({ hasText: "STA 2023" })).toBeVisible()
})
