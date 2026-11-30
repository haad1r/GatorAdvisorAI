import { loadEnv, loadTestUser, removeTestUser } from "./test-user"

export default async function globalTeardown() {
  loadEnv()
  const user = loadTestUser()
  if (user) await removeTestUser(user)
}
