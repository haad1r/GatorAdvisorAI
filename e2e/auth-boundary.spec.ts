import { expect, test } from "@playwright/test"

/*
 * Signed-out states only. Signing in needs a Clerk test user from Maria
 * (TEAM-01); until then these check the boundary the frontend owns.
 * Frontend redirects are not access control: the backend checks the token.
 */

test("signed out, the shell offers a sign-in link that opens Clerk", async ({ page, isMobile }) => {
  await page.goto("/dashboard")
  if (isMobile) await page.getByRole("button", { name: "Open menu" }).click()
  const scope = isMobile ? page.getByRole("dialog") : page.locator("aside")
  await scope.getByRole("link", { name: "Sign in" }).click()
  await expect(page).toHaveURL(/\/sign-in/)
  await expect(page.locator(".cl-signIn-root")).toBeVisible({ timeout: 20_000 })
})

test("the sign-up form turns away a non-UF address before sending it", async ({ page }) => {
  await page.goto("/sign-up")
  const sent: string[] = []
  page.on("request", (r) => {
    if (r.postData()?.includes("gmail.com")) sent.push(r.url())
  })
  const email = page.getByLabel("UF email")
  // Retried: a click before hydration would submit nothing.
  await expect(async () => {
    await email.fill("student@gmail.com")
    await page.getByLabel("Password").fill("not-a-real-password")
    await page.getByRole("button", { name: "Create account" }).click()
    await expect(page.getByText("Use your @ufl.edu email address.", { exact: true })).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 20_000 })
  await expect(email).toHaveAttribute("aria-invalid", "true")
  expect(sent).toEqual([])
})

test("the UF-only page offers a signed-out visitor sign-in", async ({ page }) => {
  await page.goto("/ufl-only")
  await expect(page.getByRole("heading", { name: "GatorAdvisor is for UF students" })).toBeVisible()
  await expect(page.getByRole("main").getByRole("link", { name: "Sign in" })).toBeVisible({ timeout: 20_000 })
})

test("an expired session shows a sign-in-again message, not a blank page", async ({ page }) => {
  await page.goto("/schedule?mock=expired")
  await expect(page.getByText("Your session expired")).toBeVisible()
  await expect(page.getByText("Sign in again to continue.")).toBeVisible()
})

test("a forbidden response says so", async ({ page }) => {
  await page.goto("/schedule?mock=forbidden")
  await expect(page.getByText("You don't have access")).toBeVisible()
})

for (const [path, title] of [
  ["/sign-in", "Sign in to GatorAdvisor AI"],
  ["/sign-up", "Create your account"],
  ["/onboarding", "Plan your UF degree with confidence."],
  ["/account-deleted", "Plan your UF degree with confidence."],
  ["/ufl-only", "Plan your UF degree with confidence."],
] as const) {
  test(`${path} has exactly one h1`, async ({ page }) => {
    await page.goto(path)
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title, { timeout: 20_000 })
  })
}
