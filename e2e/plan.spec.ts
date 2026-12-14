import AxeBuilder from "@axe-core/playwright"
import { expect, test, type Page } from "@playwright/test"
import { choose } from "./choose"

test.beforeEach(async ({ page }) => {
  // These tests change settings, which show while editing.
  await page.addInitScript(() => localStorage.setItem("plan-editing", "true"))
  await page.goto("/plan?mock=off")
  await expect(saved(page)).toBeVisible()
})

const saved = (page: Page) => page.getByText("Saved", { exact: true })
const headline = (page: Page) => page.getByRole("heading", { level: 2, name: /^(Graduate in|Doesn't fit by) / })
const term = (page: Page, name: string) => page.locator("ol > li > ul > li", { has: page.getByRole("heading", { level: 4, name }) })
const graduate = (page: Page) => page.getByLabel("Graduate", { exact: true })

/** On phones later terms are folded; open one before using what's inside it. */
async function open(page: Page, name: string) {
  const toggle = term(page, name).getByRole("button", { name, exact: true })
  if ((await toggle.isVisible()) && (await toggle.getAttribute("aria-expanded")) === "false") await toggle.click()
}
const creditsIn = async (page: Page, name: string) => Number((await term(page, name).getByText(/^\d+ credits$/).first().textContent())!.split(" ")[0])

async function showBreakdown(page: Page) {
  await page.getByRole("button", { name: "Breakdown" }).click()
  await expect(page).toHaveURL(/view=breakdown/)
}

async function courseMenu(page: Page, code: string, item: string, inTerm?: string) {
  if (inTerm) await open(page, inTerm)
  await page.getByRole("button", { name: `Change ${code}` }).click()
  await page.getByRole("menuitem", { name: item }).click()
}

test("a first visit builds and saves a plan that graduates as soon as the load allows", async ({ page }) => {
  await expect(headline(page)).toHaveText(/^Graduate in (Spring|Fall) \d{4}$/)
  await expect(graduate(page)).toHaveText("As soon as possible")
  await expect(page.getByText(/more fall or spring terms at about \d+ credits each/)).toBeVisible()
})

test("a Critical Tracking course has a flag by its credits that explains itself on focus", async ({ page }) => {
  const flag = page.getByRole("img", { name: "Critical Tracking: finish by Fall 2027" })
  await flag.focus()
  await expect(flag).toBeFocused()
  await expect(flag.getByText("Critical Tracking: finish by Fall 2027")).toBeVisible()
})

test("fewer credits per term moves graduation later, and terms stay even", async ({ page }) => {
  const before = await headline(page).textContent()
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Fewer credits per term" }).click()
  await expect(saved(page)).toBeVisible()
  await expect(headline(page)).not.toHaveText(before!)
  for (const name of ["Spring 2027", "Fall 2027", "Spring 2028"]) expect(await creditsIn(page, name)).toBeLessThanOrEqual(12)
})

test("a summer you pick stays light, about 6 credits, and the others stay off", async ({ page }) => {
  const summers = page.getByRole("group", { name: "Summers" })
  await summers.getByRole("button", { name: "Summer 2027" }).click()
  await expect(summers.getByRole("button", { name: "Summer 2027" })).toHaveAttribute("aria-pressed", "true")
  await expect(term(page, "Summer 2027")).toBeVisible()
  await expect(saved(page)).toBeVisible()
  expect(await creditsIn(page, "Summer 2027")).toBeLessThanOrEqual(6)
  await expect(term(page, "Summer 2028")).toHaveCount(0)
})

/** The note after a move, swap or fix, with its Undo. */
const note = (page: Page, text: string) => page.locator("div[role=status] p", { hasText: text })

async function startMoving(page: Page, code: string, inTerm: string) {
  await courseMenu(page, code, "Move…", inTerm)
  await expect(page.getByText(`Moving ${code}.`, { exact: true })).toBeVisible()
  await expect(page.getByText(/Outlined spots break nothing/)).toBeVisible()
}

test("Move… turns the plan into a picker: safe spots are outlined and apply at once, others ask first", async ({ page }) => {
  await startMoving(page, "PHI 3681", "Fall 2027")
  const safe = page.getByRole("button", { name: "Add here in Spring 2028", exact: true })
  await expect(safe).toHaveClass(/outline-dashed/)
  const full = page.getByRole("button", { name: "Add here in Spring 2027", exact: true })
  await expect(full).toHaveAccessibleDescription(/16 credits there, over your 15-credit limit/)
  await expect(full).not.toHaveClass(/outline-dashed/)
  // The menus are out of the way while moving.
  await expect(page.getByRole("button", { name: /^Change / })).toHaveCount(0)

  await full.click()
  const confirm = page.getByRole("dialog", { name: "Move PHI 3681 to Spring 2027?" })
  await expect(confirm.getByText("16 credits there, over your 15-credit limit.")).toBeVisible()
  await confirm.getByRole("button", { name: "Cancel" }).click()
  await expect(confirm).toBeHidden()
  await expect(page.getByText("Moving PHI 3681.", { exact: true })).toBeVisible()

  const swap = page.getByRole("button", { name: /^Swap with MAS 3114 .* in Spring 2027$/ })
  await expect(swap).toHaveClass(/outline-dashed/)
  await swap.click()
  await expect(page.getByText("Moving PHI 3681.", { exact: true })).toBeHidden()
  await expect(note(page, "PHI 3681 and MAS 3114 swapped.")).toBeVisible()
  await expect(term(page, "Spring 2027").getByRole("link", { name: "PHI 3681" })).toBeVisible()
  await open(page, "Fall 2027")
  await expect(term(page, "Fall 2027").getByRole("link", { name: "MAS 3114" })).toBeVisible()
  await expect(saved(page)).toBeVisible()
  // Nothing else moved.
  await expect(term(page, "Fall 2027").getByRole("link", { name: "EEL 3701C" })).toBeVisible()
  await open(page, "Spring 2028")
  await expect(term(page, "Spring 2028").getByRole("link", { name: "CEN 3031" })).toBeVisible()

  await page.getByRole("button", { name: "Undo" }).click()
  await expect(saved(page)).toBeVisible()
  await expect(term(page, "Spring 2027").getByRole("link", { name: "MAS 3114" })).toBeVisible()
  await expect(page.getByRole("img", { name: /You placed this here|You added this/ })).toHaveCount(0)
})

test("Esc or Cancel leaves move mode without changing anything", async ({ page }) => {
  await startMoving(page, "PHI 3681", "Fall 2027")
  await page.keyboard.press("Escape")
  await expect(page.getByText("Moving PHI 3681.", { exact: true })).toBeHidden()
  await startMoving(page, "PHI 3681", "Fall 2027")
  await page.getByRole("button", { name: "Cancel" }).click()
  await expect(page.getByText("Moving PHI 3681.", { exact: true })).toBeHidden()
  await expect(page.getByRole("button", { name: "Change PHI 3681" })).toBeVisible()
})

test("a move that breaks the plan can still be made, and Fix plan sorts it out with an undo", async ({ page }) => {
  await expect(page.getByRole("button", { name: "Fix plan" })).toHaveCount(0)
  await startMoving(page, "COP 3530", "Fall 2027")
  await page.getByRole("button", { name: "Add here in Spring 2027", exact: true }).click()
  const confirm = page.getByRole("dialog", { name: "Move COP 3530 to Spring 2027?" })
  await expect(confirm.getByText("Its prerequisites won't be done by then: COT 3100.")).toBeVisible()
  await confirm.getByRole("button", { name: "Move anyway" }).click()
  await expect(saved(page)).toBeVisible()
  await expect(term(page, "Spring 2027").getByRole("link", { name: "COP 3530" })).toBeVisible()

  await page.getByRole("button", { name: "Fix plan" }).click()
  await expect(note(page, "Fixed: COP 3530 placed again.")).toBeVisible()
  await expect(saved(page)).toBeVisible()
  await expect(page.getByRole("button", { name: "Fix plan" })).toHaveCount(0)
  await open(page, "Fall 2027")
  await expect(term(page, "Fall 2027").getByRole("link", { name: "COP 3530" })).toBeVisible()

  await page.getByRole("button", { name: "Undo" }).click()
  await expect(saved(page)).toBeVisible()
  await expect(term(page, "Spring 2027").getByRole("link", { name: "COP 3530" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Fix plan" })).toBeVisible()
})

test("a moved course shows in its new term while the plan saves, and goes back if the save fails", async ({ page }) => {
  const scenario = (name: string) => page.evaluate((n) => localStorage.setItem("api-mock-scenario", n), name)
  await startMoving(page, "PHI 3681", "Fall 2027")
  await scenario("slow")
  await page.getByRole("button", { name: "Add here in Spring 2028", exact: true }).click()
  await open(page, "Spring 2028")
  await expect(term(page, "Spring 2028").getByRole("link", { name: "PHI 3681" })).toBeVisible()
  await expect(saved(page)).toBeHidden()
  await expect(saved(page)).toBeVisible({ timeout: 10_000 })

  await page.evaluate(() => localStorage.removeItem("api-mock-scenario"))
  await startMoving(page, "PHI 3681", "Spring 2028")
  await scenario("server")
  await page.getByRole("button", { name: "Add here in Fall 2028", exact: true }).click()
  await expect(page.getByRole("button", { name: "Try saving again" })).toBeVisible()
  await expect(term(page, "Spring 2028").getByRole("link", { name: "PHI 3681" })).toBeVisible()
  await expect(term(page, "Fall 2028").getByRole("link", { name: "PHI 3681" })).toHaveCount(0)
  await page.evaluate(() => localStorage.removeItem("api-mock-scenario"))
})

test("a course with a choice can be swapped for another that fills the same requirement", async ({ page }) => {
  await courseMenu(page, "ENC 3246", "Replace with another course…", "Fall 2027")
  await page.getByRole("dialog", { name: "Replace ENC 3246" }).getByRole("button", { name: /ENC 2210/ }).click()
  await expect(saved(page)).toBeVisible()
  await expect(page.getByRole("link", { name: "ENC 2210" })).toBeVisible()
  await expect(page.getByRole("link", { name: "ENC 3246" })).toHaveCount(0)
})

test("a course you're registered for can be removed from the plan, which says to change it in ONE.UF", async ({ page }) => {
  await courseMenu(page, "COT 3100", "Remove from plan", "Spring 2027")
  await expect(saved(page)).toBeVisible()
  await expect(page.getByText(/You're still registered for it in Spring 2027: drop it in ONE.UF/)).toBeVisible()
  await expect(page.getByRole("link", { name: "Import page" })).toBeVisible()
  await expect(page.getByRole("link", { name: "COT 3100" })).toHaveCount(0)
  await page.getByRole("button", { name: "Put it back" }).click()
  await expect(saved(page)).toBeVisible()
  await open(page, "Spring 2027")
  await expect(term(page, "Spring 2027").getByRole("link", { name: "COT 3100" })).toBeVisible()
})

test("a link to a plan that's been deleted opens the main plan instead of an error", async ({ page }) => {
  await page.goto("/plan?plan=00000000-0000-4000-8000-000000000999")
  await expect(saved(page)).toBeVisible()
  await expect(page.getByRole("button", { name: /^Plans and options, open plan: My plan/ })).toBeVisible()
  await expect(page.getByText("Not found")).toHaveCount(0)
})

test("a course you add is checked first and can be removed", async ({ page }) => {
  await open(page, "Spring 2028")
  await page.getByRole("button", { name: "Add a course to Spring 2028" }).click()
  const dialog = page.getByRole("dialog", { name: "Add a course to Spring 2028" })
  await dialog.getByLabel("Course code or title").fill("COP4600")
  await dialog.getByRole("button", { name: "Search" }).click()
  await dialog.getByRole("button", { name: /COP 4600/ }).click()
  await expect(dialog.getByText(/COP 4600 is already in/)).toBeVisible()

  await dialog.getByLabel("Course code or title").fill("COP3275")
  await dialog.getByRole("button", { name: "Search" }).click()
  await dialog.getByRole("button", { name: /COP 3275/ }).click()
  await expect(dialog).toBeHidden()
  await expect(saved(page)).toBeVisible()
  await expect(term(page, "Spring 2028").getByText("Your pick")).toBeVisible()

  await courseMenu(page, "COP 3275", "Remove from plan")
  await expect(saved(page)).toBeVisible()
  await expect(page.getByRole("link", { name: "COP 3275" })).toHaveCount(0)
})

test("removing a required course leaves a gap, marks the courses that need it, and can be put back", async ({ page }) => {
  await courseMenu(page, "COP 3530", "Remove from plan", "Fall 2027")
  await expect(saved(page)).toBeVisible()
  await expect(page.getByText(/later courses need it first; they're marked in red\./)).toBeVisible()
  await expect(page.getByRole("link", { name: "COP 3530" })).toHaveCount(0)
  await open(page, "Spring 2028")
  const blocked = term(page, "Spring 2028").getByText("Needs COP 3530 first, which you removed.")
  await expect(blocked.first()).toBeVisible()

  await showBreakdown(page)
  const core = page.locator("details", { hasText: "Computing core" })
  await expect(core.locator("summary")).toContainText("3 credits not planned")
  await core.getByRole("button", { name: "Put back COP 3530" }).click()
  await expect(saved(page)).toBeVisible()
  await expect(core.locator("summary")).toContainText("In your plan")
  await expect(page.getByRole("heading", { name: "Courses you removed" })).toHaveCount(0)
})

test("the breakdown shows each requirement's credits, Gen Ed and a Critical Tracking map", async ({ page, isMobile }) => {
  await showBreakdown(page)
  await expect(page.getByRole("heading", { name: "Computer Science", level: 2 })).toBeVisible()
  await expect(page.locator("details", { hasText: "Programming" }).locator("summary")).toContainText("Done")
  await expect(page.getByRole("heading", { name: "Gen Ed" })).toBeVisible()
  await expect(page.locator("details", { hasText: "Social and behavioral sciences" }).locator("summary")).toContainText("6 credits not planned")
  const map = page.getByRole("region", { name: "Critical Tracking" })
  if (isMobile) {
    await expect(map.getByText("Complete MAC 2313, and PHY 2048/2048L or PHY 2053/2053L").filter({ visible: true })).toBeVisible()
  } else {
    await expect(map.getByRole("button", { name: /Semester 3/ })).toHaveAttribute("aria-pressed", "true")
    await map.getByRole("button", { name: /Semester 4/ }).click()
    await expect(map.getByText("Complete MAC 2313, and PHY 2048/2048L or PHY 2053/2053L").filter({ visible: true })).toBeVisible()
  }
  await page.reload()
  await expect(page.getByRole("button", { name: "Breakdown" })).toHaveAttribute("aria-pressed", "true")
})

test("a course can be chosen for credits described in words, and takes their place", async ({ page }) => {
  await open(page, "Spring 2029")
  const spring = term(page, "Spring 2029")
  const before = Number((await spring.getByText(/^\d+ credits to choose$/).textContent())!.split(" ")[0])
  await spring.getByRole("button", { name: "Choose a course for Interdisciplinary electives in Spring 2029" }).click()
  const dialog = page.getByRole("dialog", { name: "Choose a course for Interdisciplinary electives" })
  await dialog.getByLabel("Course code or title").fill("COP3275")
  await dialog.getByRole("button", { name: "Search" }).click()
  await dialog.getByRole("button", { name: /COP 3275/ }).click()
  await expect(saved(page)).toBeVisible()
  await open(page, "Spring 2029")
  await expect(spring.getByRole("link", { name: "COP 3275" })).toBeVisible()
  // The 3 credits it takes come off the hours to choose, wherever they sit.
  const left = await page.getByText(/^\d+ credits to choose$/).allTextContents()
  expect(left.reduce((n, t) => n + Number(t.split(" ")[0]), 0)).toBeLessThan(before + 9)
})

test("a minor becomes its own plan; plans can be switched, renamed and deleted from the plan menu", async ({ page }) => {
  await showBreakdown(page)
  await choose(page.getByLabel("Minor", { exact: true }), "Mathematics")
  await page.getByRole("button", { name: "Check" }).click()
  await page.getByRole("button", { name: "Make a plan with Mathematics" }).click()
  const menu = page.getByRole("button", { name: /^Plans and options/ })
  await expect(menu).toHaveAccessibleName(/^Plans and options, open plan: Computer Science \+ Mathematics( \d+ credits)?$/)
  await expect(page.getByText(/This plan adds\s+Mathematics \(minor\)\s+to your major\./)).toBeVisible()

  await menu.click()
  await page.getByRole("group", { name: "Your plans" }).getByRole("menuitem", { name: /My plan/ }).click()
  await expect(menu).toHaveAccessibleName(/open plan: My plan/)
  await expect(page.getByText(/This plan adds/)).toHaveCount(0)

  await menu.click()
  await page.getByRole("menuitem", { name: "Computer Science + Mathematics" }).click()
  await expect(menu).toHaveAccessibleName(/open plan: Computer Science \+ Mathematics/)
  await menu.click()
  await page.getByRole("menuitem", { name: "Rename…" }).click()
  await page.getByLabel("Name", { exact: true }).fill("Math minor")
  await page.getByRole("button", { name: "Save name" }).click()
  await expect(menu).toHaveAccessibleName(/^Plans and options, open plan: Math minor( \d+ credits)?$/)

  await menu.click()
  await page.getByRole("menuitem", { name: "Delete this plan" }).click()
  await expect(menu).toHaveAccessibleName(/open plan: My plan/)
  await menu.click()
  await expect(page.getByRole("group", { name: "Your plans" })).toHaveCount(0)
  await page.keyboard.press("Escape")
})

test("a graduation term that's too soon says so and offers a fix", async ({ page }) => {
  await choose(graduate(page), "Spring 2028")
  await expect(headline(page)).toHaveText("Doesn't fit by Spring 2028")
  await expect(page.getByText("What doesn't fit")).toBeVisible()
  await page.getByRole("button", { name: /^Graduate in .+ instead$/ }).click()
  await expect(headline(page)).toHaveText(/^Graduate in /)
})

test("things to know are grouped: background starts closed", async ({ page }) => {
  await showBreakdown(page)
  const how = page.locator("details", { hasText: "How this plan was made" })
  await expect(how).not.toHaveAttribute("open")
  await how.locator("summary").click()
  await expect(how.getByText(/Not covered: Class times, seats/)).toBeVisible()
})

test("a minor's fit is checked against this plan's load and graduation term", async ({ page }) => {
  await showBreakdown(page)
  await choose(page.getByLabel("Minor", { exact: true }), "Mathematics")
  await page.getByRole("button", { name: "Check" }).click()
  const result = page.getByRole("status").filter({ hasText: "Mathematics minor" })
  await expect(result).toContainText(/A Mathematics minor (fits|doesn't fit) by (Spring|Fall) \d{4}\./)
  await expect(result).toContainText(/It adds \d+ credits to your plan, and you have room for \d+ at 15 a term\./)
  await expect(result).toContainText(/\d+ of its credits also count as your interdisciplinary electives, so they aren't planned twice\./)
})

test("the plan's primary button keeps its contrast on hover in dark mode", async ({ page, isMobile }) => {
  test.skip(isMobile, "touch has no hover")
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" })
  await choose(graduate(page), "Spring 2028")
  const fix = page.getByRole("button", { name: /^Graduate in .+ instead$/ })
  await fix.hover()
  await page.waitForTimeout(300)
  const { violations } = await new AxeBuilder({ page }).include("main").withRules(["color-contrast"]).analyze()
  expect(violations).toEqual([])
})

test("a plan fits a phone screen, with later terms folded", async ({ page, isMobile }) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  test.skip(!isMobile, "terms fold only on phones")
  const later = page.getByRole("button", { name: "Spring 2028", exact: true })
  await expect(later).toHaveAttribute("aria-expanded", "false")
  await later.click()
  await expect(later).toHaveAttribute("aria-expanded", "true")
  await expect(term(page, "Spring 2028").getByRole("link", { name: "CIS 4301" })).toBeVisible()
})

test("the plan shows its UF credits against 120", async ({ page }) => {
  await page.goto("/plan?mock=off")
  const uf = page.getByRole("region", { name: "UF credits" })
  await expect(uf.getByText(/(\d+ (under|over) 120|Right at 120)/)).toBeVisible()
  await expect(uf.getByText("9 AP and transfer credits aren't counted.")).toBeVisible()
})

for (const scheme of ["light", "dark"] as const)
  test(`move mode and its confirm dialog have no axe violations (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" })
    await startMoving(page, "PHI 3681", "Fall 2027")
    expect((await new AxeBuilder({ page }).include("main").analyze()).violations).toEqual([])
    await page.getByRole("button", { name: "Add here in Spring 2027", exact: true }).click()
    await expect(page.getByRole("dialog", { name: "Move PHI 3681 to Spring 2027?" })).toBeVisible()
    // Checked once the dialog has faded in: mid-fade its text reads as low contrast.
    await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished)))
    expect((await new AxeBuilder({ page }).include("[role=dialog]").analyze()).violations).toEqual([])
  })

test("a class in a later term opens what the course is and why it's there", async ({ page }) => {
  await open(page, "Fall 2027")
  await term(page, "Fall 2027").getByRole("button", { name: "About COP 3530" }).click()
  const dialog = page.getByRole("dialog", { name: /COP 3530/ })
  await expect(dialog.getByText(/^Algorithm development/)).toBeVisible()
  await expect(dialog.getByText("Why it's in Fall 2027")).toBeVisible()
  await expect(dialog.getByRole("link", { name: /COP 3530/ })).toBeVisible()
})

test("a finished class shows its grade, which changes with one pick, and opens to add the teacher and times", async ({ page }) => {
  await open(page, "Fall 2025")
  const fall = term(page, "Fall 2025")
  const row = fall.getByRole("listitem").filter({ hasText: "MAC 2311" })
  await expect(row.getByText("B+", { exact: true })).toBeVisible()
  await expect(fall.getByText("In progress")).toHaveCount(0)

  await row.getByRole("button", { name: "MAC 2311 teacher, times and grade" }).click()
  const dialog = page.getByRole("dialog", { name: /MAC 2311/ })
  const grade = dialog.getByRole("combobox", { name: "Grade" })
  await expect(grade).toHaveText("B+")
  await choose(grade, "A-")
  await expect(grade).toHaveText("A-")
  await page.keyboard.press("Escape")
  await expect(row.getByText("A-", { exact: true })).toBeVisible()

  await row.getByRole("button", { name: "MAC 2311 teacher, times and grade" }).click()
  await dialog.getByRole("button", { name: "Edit" }).click()
  // Fall 2025 is over, so the teacher is typed (any name works).
  await dialog.getByRole("combobox", { name: "Teacher" }).fill("Kevin Knudson")
  await dialog.getByRole("button", { name: "Save" }).click()
  await expect(dialog).toBeHidden()
  await expect(row.getByText("Knudson", { exact: true })).toBeVisible()
})

test("a class is found by teacher or class number in one field, and can be cleared", async ({ page }) => {
  await page.getByRole("button", { name: "Change MAS 3114" }).click()
  await page.getByRole("menuitem", { name: "Class and times…" }).click()
  const dialog = page.getByRole("dialog", { name: /MAS 3114/ })
  const pick = dialog.getByRole("combobox", { name: "Class" })
  await pick.click()
  const list = page.getByRole("listbox")
  const first = list.getByRole("option").first()
  const number = (await first.textContent())!.match(/\d{5}/)![0]
  await pick.fill(number)
  await expect(list.getByRole("option")).toHaveCount(1)
  await list.getByRole("option").click()
  await expect(pick).toHaveValue(new RegExp(`^${number}`))
  await pick.fill("zzzz")
  await expect(page.getByText("No teacher or class number matches.")).toBeVisible()
  await page.keyboard.press("Escape")
  await dialog.getByRole("button", { name: "Clear the class" }).click()
  await expect(pick).toHaveValue("")
})

test("a past class's teacher can be picked from UF's list, which brings their rating", async ({ page }) => {
  await open(page, "Fall 2025")
  await term(page, "Fall 2025").getByRole("button", { name: "MAC 2311 teacher, times and grade" }).click()
  const dialog = page.getByRole("dialog", { name: /MAC 2311/ })
  await dialog.getByRole("button", { name: "Edit" }).click()
  const teacher = dialog.getByRole("combobox", { name: "Teacher" })
  await teacher.click()
  const list = page.getByRole("listbox")
  await expect(list.getByRole("group", { name: "Taught it in other terms" })).toBeVisible()
  await teacher.fill("shab")
  await expect(list.getByRole("option")).toHaveCount(1)
  await list.getByRole("option", { name: "Missy Shabazz rated 3.5" }).click()
  await expect(teacher).toHaveValue("Missy Shabazz")
  await dialog.getByRole("button", { name: "Save" }).click()
  await expect(dialog).toBeHidden()

  await term(page, "Fall 2025").getByRole("button", { name: "MAC 2311 teacher, times and grade" }).click()
  await expect(dialog.getByText("261 ratings on RateMyProfessors")).toBeVisible()
})

test("a grade picked for this term's class shows beside In progress, and can be taken back", async ({ page }) => {
  const now = term(page, "Fall 2026")
  const row = now.getByRole("listitem").filter({ has: page.getByRole("button", { name: "PHY 2048 teacher, times and grade", exact: true }) })
  await row.getByRole("button", { name: "PHY 2048 teacher, times and grade" }).click()
  const dialog = page.getByRole("dialog", { name: /PHY 2048 Physics/ })
  await choose(dialog.getByRole("combobox", { name: "Grade" }), "B+")
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(row.getByText("In progress")).toBeVisible()
  await expect(row.getByText("B+", { exact: true })).toBeVisible()

  await row.getByRole("button", { name: "PHY 2048 teacher, times and grade" }).click()
  await choose(dialog.getByRole("combobox", { name: "Grade" }), "No grade yet")
  await page.keyboard.press("Escape")
  await expect(row.getByText("B+", { exact: true })).toHaveCount(0)
})

for (const scheme of ["light", "dark"] as const)
  test(`a finished class's popup has no axe violations (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    await open(page, "Fall 2025")
    await term(page, "Fall 2025").getByRole("button", { name: "MAC 2311 teacher, times and grade" }).click()
    await page.getByRole("dialog").getByRole("button", { name: "Edit" }).click()
    // With the teacher suggestions open, so they're checked too.
    await page.getByRole("combobox", { name: "Teacher" }).click()
    await expect(page.getByRole("listbox").getByRole("option").first()).toBeVisible()
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([])
  })
