import { fileURLToPath } from "node:url"
import { configDefaults, defineConfig } from "vitest/config"

// Playwright specs under e2e/ run with `npm run test:e2e`, not vitest.
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL(".", import.meta.url)),
      // Its default export throws outside React Server Components; tests import server code directly.
      "server-only": fileURLToPath(new URL("./node_modules/server-only/empty.js", import.meta.url)),
    },
  },
  test: { exclude: [...configDefaults.exclude, "e2e/**"] },
})
