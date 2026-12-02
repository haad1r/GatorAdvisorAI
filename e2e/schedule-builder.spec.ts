import { expect, test } from "@playwright/test"

test.beforeEach(async ({ page }) => {
  await page.goto("/schedule/build?mock=off")
})

test("the week calendar links to the builder", async ({ page }) => {
  await page.goto("/schedule?mock=off")
  await page.getByRole("link", { name: "Build schedules" }).click()
  await expect(page.getByRole("heading", { name: "Build and compare schedules" })).toBeVisible()
})

test("a new schedule gets a class, a meeting time and a blocked time, and saves", async ({ page }) => {
  await expect(page.getByText("No schedules for Spring 2027 yet")).toBeVisible()
  await page.getByRole("button", { name: "New schedule" }).click()
  await expect(page.getByLabel("Schedule name")).toHaveValue("Schedule 1")
  await expect(page.getByText("Primary: shown on your week calendar")).toBeVisible()

  await page.getByLabel("Course code or title").fill("cop3502")
  await page.getByRole("button", { name: "Search" }).click()
  await page.getByRole("button", { name: /COP 3502C Programming Fundamentals 1/ }).click()
  await expect(page.getByText("Ratings are from RateMyProfessors, about the professor.")).toBeVisible()
  await expect(page.getByRole("list", { name: "COP 3502C sections in Spring 2027" }).getByText(/on RateMyProfessors|No RateMyProfessors match/).first()).toBeVisible()
  await page.getByRole("button", { name: /Add section 128O/ }).click()
  const card = page.getByRole("group", { name: "COP 3502C section 128O" })
  await expect(card).toBeVisible()
  await expect(card.getByRole("link", { name: /RateMyProfessors for/ }).first()).toBeVisible()
  await expect(page.getByRole("button", { name: /Added: section 128O/ })).toBeDisabled()

  await page.getByRole("button", { name: "Add meeting time for COP 3502C" }).click()
  await page.locator("#sections\\.0\\.meetings\\.0\\.day").selectOption("MON")
  await page.locator("#sections\\.0\\.meetings\\.0\\.start").fill("11:30")
  await page.locator("#sections\\.0\\.meetings\\.0\\.end").fill("10:40")
  await page.getByRole("button", { name: "Save schedule" }).click()
  await expect(page.getByRole("link", { name: /COP 3502C lecture 1 end: End after the start time/ })).toBeVisible()

  await page.locator("#sections\\.0\\.meetings\\.0\\.start").fill("10:40")
  await page.locator("#sections\\.0\\.meetings\\.0\\.end").fill("11:30")
  await page.getByRole("button", { name: "Add blocked time" }).click()
  await page.getByLabel("What").fill("Work")
  await page.getByLabel("From").fill("13:00")
  await page.getByLabel("Until").fill("17:00")
  await expect(page.getByText("Unsaved changes", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Save schedule" }).click()
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: /Schedule 1.*1 class · 4 credits/ })).toBeVisible()
})

test("duplicating, comparing and changing the primary schedule", async ({ page }) => {
  await page.getByLabel("Term").selectOption("2268")
  await expect(page.getByRole("button", { name: /My schedule \(primary\)/ })).toBeVisible()
  await expect(page.getByRole("group", { name: "PHY 2048 section 2468" })).toBeVisible()

  await page.getByRole("button", { name: "Duplicate" }).click()
  await expect(page.getByLabel("Schedule name")).toHaveValue("Copy of My schedule")
  await page.getByRole("button", { name: "Remove PHI 1680" }).click()
  await page.getByRole("button", { name: "Save schedule" }).click()
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible()

  const compare = page.getByRole("region", { name: "Compare schedules" })
  await expect(compare.getByRole("row", { name: /Classes only in this one/ })).toContainText("PHI 1680")
  await expect(compare.getByRole("row", { name: /Instructors \(RateMyProfessors quality\)/ })).toContainText("COT 3100: Alireza Entezari")

  await page.getByRole("button", { name: "Make primary" }).click()
  await expect(page.getByRole("button", { name: /Copy of My schedule \(primary\)/ })).toBeVisible()
  await expect(page.getByRole("button", { name: /^My schedule\b(?!.*primary)/ })).toBeVisible()

  await page.getByRole("button", { name: "Delete" }).click()
  await page.getByRole("dialog").getByRole("button", { name: "Delete schedule" }).click()
  await expect(page.getByRole("button", { name: /My schedule \(primary\)/ })).toBeVisible()
  await expect(compare).toBeHidden()
})

test("switching schedules waits for unsaved changes", async ({ page }) => {
  await page.getByLabel("Term").selectOption("2268")
  await page.getByLabel("Schedule name").fill("Renamed")
  await expect(page.getByText("Save or discard your changes to switch schedules.")).toBeVisible()
  await expect(page.getByLabel("Term")).toBeDisabled()
  await page.getByRole("button", { name: "Discard changes" }).click()
  await expect(page.getByLabel("Term")).toBeEnabled()
})

test("the builder fits a phone screen", async ({ page }) => {
  await page.getByLabel("Term").selectOption("2268")
  await expect(page.getByRole("group", { name: "COT 3100 section 1096" })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test("the registration check finds an overlap the student entered, and needs a save first", async ({ page }) => {
  await page.getByLabel("Term").selectOption("2268")
  const check = page.getByRole("region", { name: "Registration check" })
  await check.getByRole("button", { name: "Check this schedule" }).click()
  await expect(check.getByText("Some things couldn't be checked")).toBeVisible()
  await expect(check.getByText("Overlaps can't be ruled out: some meeting times are missing.")).toBeVisible()
  await expect(check.getByRole("heading", { name: "Never checked" })).toBeVisible()

  // Move COT 3100's Monday lecture onto PHY 2048's.
  await page.locator("#sections\\.0\\.meetings\\.0\\.start").fill("09:35")
  await page.locator("#sections\\.0\\.meetings\\.0\\.end").fill("10:25")
  await expect(check.getByText("Save your changes first: the check uses the saved schedule.")).toBeVisible()
  await expect(check.getByRole("button", { name: /Check/ })).toBeDisabled()
  await page.getByRole("button", { name: "Save schedule" }).click()
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible()
  await check.getByRole("button", { name: "Check this schedule" }).click()
  await expect(check.getByText("Problems found")).toBeVisible()
  await expect(check.getByText("COT3100 and PHY2048 meet at the same time.")).toBeVisible()
})

test("the plan's courses for the term are offered first, and one tap opens their sections", async ({ page }) => {
  // The mock keeps plans in memory, so build one on /plan and come here without a reload.
  await page.goto("/plan?mock=off")
  await expect(page.getByText("Saved", { exact: true })).toBeVisible()
  await page.getByRole("link", { name: "Schedule", exact: true }).filter({ visible: true }).first().click()
  await page.getByRole("link", { name: "Build schedules" }).click()

  await page.getByRole("button", { name: "New schedule" }).click()
  const fromPlan = page.getByRole("list", { name: "Courses your plan has in Spring 2027" })
  await expect(fromPlan.getByRole("button", { name: /MAS 3114/ })).toBeVisible()
  await fromPlan.getByRole("button", { name: /MAS 3114/ }).click()
  await page.getByRole("list", { name: "MAS 3114 sections in Spring 2027" }).getByRole("button", { name: /^Add section/ }).first().click()
  await page.getByRole("button", { name: "Back to results" }).click()
  await expect(fromPlan.getByText("in this schedule")).toBeVisible()
  await expect(fromPlan.getByRole("button", { name: "Add MAS 3114" })).toHaveCount(0)
})

test("class periods fill in meeting times, and times can still be typed", async ({ page }) => {
  await page.getByRole("button", { name: "New schedule" }).click()
  await page.getByLabel("Course code or title").fill("cop3502")
  await page.getByRole("button", { name: "Search" }).click()
  await page.getByRole("button", { name: /COP 3502C Programming Fundamentals 1/ }).click()
  await page.getByRole("button", { name: /Add section 128O/ }).click()

  const fill = page.getByRole("group", { name: "Add times by class period" })
  await fill.getByRole("button", { name: /Add meeting times/ }).click()
  await expect(fill.getByRole("alert")).toHaveText("Choose at least one day.")

  await fill.getByLabel("Monday").check()
  await fill.getByLabel("Wednesday").check()
  await fill.getByLabel("Period").selectOption("4")
  await fill.getByLabel("Through").selectOption("5")
  await fill.getByRole("button", { name: /Add meeting times/ }).click()
  await expect(fill.getByRole("status")).toHaveText("Added 2 meeting times to COP 3502C.")
  await expect(page.locator("[id='sections.0.meetings.0.start']")).toHaveValue("10:40")
  await expect(page.locator("[id='sections.0.meetings.1.day']")).toHaveValue("WED")
  await expect(page.locator("[id='sections.0.meetings.1.end']")).toHaveValue("12:35")

  await page.locator("[id='sections.0.meetings.0.start']").fill("10:45")
  await page.getByRole("button", { name: "Save schedule" }).click()
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible()
})

test("a class entered on the plan shows in the builder, and one tap adds it with its times", async ({ page }) => {
  await page.goto("/plan?mock=off")
  await expect(page.getByText("Saved", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Change MAS 3114" }).click()
  await page.getByRole("menuitem", { name: "Section and times…" }).click()
  const dialog = page.getByRole("dialog", { name: /MAS 3114/ })
  await dialog.getByRole("button", { name: /^Section / }).first().click()
  await dialog.getByRole("button", { name: "Add meeting time for MAS 3114" }).click()
  await dialog.locator("[id='class.meetings.0.day']").selectOption("MON")
  await dialog.locator("[id='class.meetings.0.start']").fill("10:40")
  await dialog.locator("[id='class.meetings.0.end']").fill("11:30")
  await dialog.locator("[id='class.meetings.0.location']").fill("CSE E119")
  await dialog.getByRole("button", { name: "Save", exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText("M 10:40–11:30 AM")).toBeVisible()
  await expect(page.getByText("CSE E119")).toBeVisible()

  await page.getByRole("link", { name: "Schedule", exact: true }).filter({ visible: true }).first().click()
  await page.getByRole("link", { name: "Build schedules" }).click()
  await page.getByRole("button", { name: "New schedule" }).click()
  const fromPlan = page.getByRole("list", { name: "Courses your plan has in Spring 2027" })
  await expect(fromPlan.getByText("CSE E119")).toBeVisible()
  await fromPlan.getByRole("button", { name: "Add MAS 3114" }).click()
  await expect(page.locator("[id='sections.0.meetings.0.start']")).toHaveValue("10:40")
  await expect(page.locator("[id='sections.0.meetings.0.location']")).toHaveValue("CSE E119")
})
