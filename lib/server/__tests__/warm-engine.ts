import { beforeAll } from "vitest"

/**
 * Loads and validates the catalog once, in a hook, so the first test in a file
 * that reaches `getEngine()` is not charged for it. The load reads about 3.5 MB
 * of CSV and takes 1 to 2 s alone, 5 to 15 s when a full `vitest run` has every
 * core busy; hooks get their own generous timeout, tests keep vitest's 5 s
 * default so a genuinely slow test still fails. Vitest isolates module state
 * per file, so each file that needs the engine pays this once.
 */
export function warmEngine(extra?: () => Promise<unknown>): void {
  beforeAll(async () => {
    const { getEngine } = await import("@/lib/server/engine")
    getEngine()
    await extra?.()
  }, 60_000)
}
