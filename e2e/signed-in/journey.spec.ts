import { expect, test } from "@playwright/test"
import { clerk } from "@clerk/testing/playwright"
import { auditPdf } from "./pdf"
import { database, loadTestUser } from "./test-user"

/*
 * One new student, start to finish, on the real APIs and database:
 * onboarding, settings, import, audit, plan, schedule builder, then account
 * deletion. Steps share the session, so they run as one test.
 */
test("a new student sets up, imports, plans, builds a schedule and deletes their account", async ({ page, request }) => {
  const user = loadTestUser()
  if (!user) throw new Error("No test user: global setup didn't run.")
  // DEMO_SHOTS=<folder> saves a screenshot per step for docs/demo.md.
  const shot = async (name: string) => {
    if (process.env.DEMO_SHOTS) await page.screenshot({ path: `${process.env.DEMO_SHOTS}/${name}.png`, fullPage: true })
  }

  await test.step("signed out, the API and pages refuse", async () => {
    expect((await request.get("/api/profile")).status()).toBe(401)
    await page.goto("/dashboard")
    await expect(page).toHaveURL(/\/sign-in/)
  })

  await test.step("sign in; with no profile, onboarding opens", async () => {
    await page.goto("/sign-in")
    await expect(page.getByRole("heading", { name: "Sign in to GatorAdvisor AI" })).toBeVisible({ timeout: 60_000 })
    await clerk.loaded({ page })
    await clerk.signIn({ page, emailAddress: user.email })
    await page.goto("/dashboard")
    await expect(page).toHaveURL(/\/onboarding/)
  })

  await test.step("onboarding saves the profile and the interest survey", async () => {
    await page.getByLabel("Preferred name").fill("E2E Student")
    await page.getByLabel("Class standing").selectOption("sophomore")
    await page.getByRole("button", { name: "Continue" }).click()
    await page.getByLabel("Major").selectOption("ugeng-cps_bscs")
    await page.getByLabel("Catalog year").selectOption("2026-2027")
    await page.getByLabel("First term at UF").selectOption("Fall 2025")
    await page.getByLabel("Expected graduation").selectOption("Spring 2029")
    await page.getByRole("button", { name: "Continue" }).click()
    await page.getByRole("button", { name: "Save and continue" }).click()
    await expect(page.getByRole("heading", { name: "Interests" })).toBeFocused()
    await page.locator("#interests").getByRole("checkbox", { name: "Programming & Software", exact: true }).check()
    await page.getByRole("button", { name: "Save and finish" }).click()
    await expect(page.getByText("You're all set, E2E Student.")).toBeVisible()
    await shot("01-onboarding")
  })

  await test.step("settings saves a change", async () => {
    await page.goto("/settings")
    await expect(page.getByLabel("Major")).toHaveValue("ugeng-cps_bscs")
    await page.getByLabel("Class standing").selectOption("junior")
    await page.getByRole("button", { name: "Save profile" }).click()
    await expect(page.getByText("Profile saved.")).toBeVisible()
    await shot("02-settings")
  })

  await test.step("import reads a degree audit and saves the courses", async () => {
    await page.goto("/import")
    await page.getByLabel("PDF file").setInputFiles({ name: "audit.pdf", mimeType: "application/pdf", buffer: auditPdf })
    await page.getByRole("button", { name: "Read courses" }).click()
    await expect(page.getByText("3 added, 0 updated, 0 already listed. Check them, then save.")).toBeVisible()
    const transfer = page.locator("li > fieldset").filter({ hasText: "ENC 1101" })
    await expect(transfer.getByLabel("School")).toHaveAttribute("placeholder", "Not listed on the degree audit")
    await shot("03-import-review")
    await transfer.getByLabel("School").fill("Santa Fe College")
    await transfer.getByLabel("School").blur()
    await expect(page.getByText("Needs review", { exact: true })).toHaveCount(0)
    await page.getByRole("button", { name: "Review and save" }).click()
    await page.getByRole("dialog").getByRole("button", { name: "Save courses" }).click()
    await expect(page.getByText("Saved.", { exact: true })).toBeVisible()
  })

  await test.step("the audit uses the saved courses", async () => {
    await page.goto("/audit")
    await expect(page.getByRole("heading", { name: /Computer Science/ })).toBeVisible()
    // Counted courses sit inside the collapsed requirement cards.
    await expect(page.getByText("COP 3502C")).not.toHaveCount(0)
    await shot("04-audit")
  })

  await test.step("a plan builds and saves", async () => {
    await page.goto("/plan")
    await page.getByRole("button", { name: "Build my plan" }).click()
    await expect(page.getByRole("heading", { name: /Your terms|No workable plan with these choices/ })).toBeVisible({ timeout: 30_000 })
    // A made-up student with two courses usually gets "No workable plan"; it still saves.
    await page.getByRole("button", { name: "Save plan" }).click()
    await expect(page.getByText("Saved", { exact: true })).toBeVisible()
    await shot("05-plan")
  })

  await test.step("the dashboard agrees with the audit", async () => {
    await page.goto("/dashboard")
    await expect(page.getByText(/\d+ of \d+ requirement credits done/)).toBeVisible()
    await expect(page.getByRole("region", { name: "Continue planning" }).getByRole("link", { name: "Open plan" })).toBeVisible()
    await shot("06-dashboard")
  })

  await test.step("the schedule builder saves a class", async () => {
    await page.goto("/schedule/build")
    await page.getByRole("button", { name: "New schedule" }).click()
    await page.getByLabel("Course code or title").fill("cop3503")
    await page.getByRole("button", { name: "Search" }).click()
    await page.getByRole("button", { name: /COP 3503C/ }).first().click()
    await page.getByRole("button", { name: /^Add section/ }).first().click()
    await page.getByRole("button", { name: "Save schedule" }).click()
    await expect(page.getByText("Saved.", { exact: true })).toBeVisible()
    await expect(page.getByRole("button", { name: /Schedule 1.*1 class/ })).toBeVisible()

    // The real schedule engine on the saved schedule and the student's record. No times entered, so it can't pass.
    const check = page.getByRole("region", { name: "Registration check" })
    await check.getByRole("button", { name: "Check this schedule" }).click()
    await expect(check.getByText(/Some things couldn't be checked|Problems found/)).toBeVisible()
    await expect(check.getByText("Overlaps can't be ruled out: some meeting times are missing.")).toBeVisible()
    await expect(check.getByRole("row", { name: /COP 3503C/ })).toBeVisible()
    await shot("07-schedule-check")
  })

  await test.step("deleting the account removes everything", async () => {
    await page.goto("/settings")
    await page.getByRole("button", { name: "Delete account" }).click()
    await page.getByLabel('Type "delete" to confirm').fill("delete")
    await page.getByRole("dialog").getByRole("button", { name: "Delete account" }).click()
    await expect(page).toHaveURL(/\/account-deleted/, { timeout: 30_000 })
    await expect(page.getByRole("heading", { name: "Your account was deleted" })).toBeVisible()
    await shot("08-deleted")
    const db = database()
    for (const table of ["profiles", "coursework", "schedules", "plans"]) {
      const { count, error } = await db.from(table).select("*", { count: "exact", head: true }).eq("user_id", user.id)
      expect(error).toBeNull()
      expect(count, `${table} rows left`).toBe(0)
    }
  })
})
