import { mkdirSync } from "node:fs"
import { clerkSetup } from "@clerk/testing/playwright"
import { clerkBackend, loadEnv, saveTestUser } from "./test-user"

export default async function globalSetup() {
  loadEnv()
  await clerkSetup()
  // Clerk test addresses (+clerk_test) never get real email. @ufl.edu so the app lets it in.
  const email = `gatoradvisor-e2e-${Date.now().toString(36)}+clerk_test@ufl.edu`
  const user = await clerkBackend().users.createUser({ emailAddress: [email], firstName: "E2E", skipPasswordRequirement: true })
  mkdirSync("test-results", { recursive: true })
  saveTestUser({ id: user.id, email })
}
