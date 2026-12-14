import { expect, type Locator } from "@playwright/test"

/** Picks an option in one of the app's dropdowns by the text it shows. */
export async function choose(dropdown: Locator, option: string) {
  await dropdown.click()
  await expect(dropdown).toHaveAttribute("aria-expanded", "true")
  // A list that just closed can still be fading out with the same options in it.
  await dropdown.page().locator("[data-slot=select-content][data-open]").getByRole("option", { name: option, exact: true }).click()
}
