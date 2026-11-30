import { createConversation, listConversations, MAX_TITLE } from "@/lib/server/conversations"
import { fail, ok } from "@/lib/server/responses"
import { dbError, readJson, requireUser } from "@/lib/server/route"

export async function GET() {
  const user = await requireUser()
  if ("response" in user) return user.response
  const result = await listConversations(user.userId)
  return "error" in result ? dbError(result.error, "We couldn't load your conversations.") : ok(result.conversations)
}

export async function POST(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const body = (await readJson(request)) as { title?: unknown } | null
  const title = typeof body?.title === "string" ? body.title.trim() : ""
  if (title.length > MAX_TITLE) return fail("VALIDATION_ERROR", "That title is too long.", { title: [`Keep it under ${MAX_TITLE} characters.`] })
  const result = await createConversation(user.userId, title)
  return "error" in result ? dbError(result.error, "We couldn't start a conversation.") : ok(result.conversation, 201)
}
