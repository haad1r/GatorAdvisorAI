import { appendMessage, listMessages, MAX_CONTENT } from "@/lib/server/conversations"
import { fail, ok } from "@/lib/server/responses"
import { dbError, readJson, requireUser } from "@/lib/server/route"

type Context = RouteContext<"/api/conversations/[id]/messages">

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const missing = () => fail("NOT_FOUND", "That conversation doesn't exist.")

export async function GET(_request: Request, ctx: Context) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const { id } = await ctx.params
  if (!UUID.test(id)) return missing()
  const result = await listMessages(user.userId, id)
  if (!result) return missing()
  return "error" in result ? dbError(result.error, "We couldn't load this conversation.") : ok(result.messages)
}

/** Adds the student's own message. Advisor replies are written by the advisor's server code, never by the browser. */
export async function POST(request: Request, ctx: Context) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const { id } = await ctx.params
  if (!UUID.test(id)) return missing()
  const body = (await readJson(request)) as { content?: unknown } | null
  const content = typeof body?.content === "string" ? body.content.trim() : ""
  if (!content || content.length > MAX_CONTENT)
    return fail("VALIDATION_ERROR", "Check your message.", { content: [`Write between 1 and ${MAX_CONTENT} characters.`] })
  const result = await appendMessage(user.userId, id, { role: "user", content })
  if (!result) return missing()
  return "error" in result ? dbError(result.error, "We couldn't save your message.") : ok(result.message, 201)
}
