import { deleteConversation, MAX_TITLE, renameConversation } from "@/lib/server/conversations"
import { fail, ok } from "@/lib/server/responses"
import { dbError, readJson, requireUser } from "@/lib/server/route"

type Context = RouteContext<"/api/conversations/[id]">

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const missing = () => fail("NOT_FOUND", "That conversation doesn't exist.")

export async function PATCH(request: Request, ctx: Context) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const { id } = await ctx.params
  if (!UUID.test(id)) return missing()
  const body = (await readJson(request)) as { title?: unknown } | null
  const title = typeof body?.title === "string" ? body.title.trim() : ""
  if (!title || title.length > MAX_TITLE) return fail("VALIDATION_ERROR", "Check the name.", { title: [`Write between 1 and ${MAX_TITLE} characters.`] })
  const result = await renameConversation(user.userId, id, title)
  if (!result) return missing()
  return "error" in result ? dbError(result.error, "We couldn't rename this conversation.") : ok(result.conversation)
}

export async function DELETE(_request: Request, ctx: Context) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const { id } = await ctx.params
  if (!UUID.test(id)) return missing()
  const result = await deleteConversation(user.userId, id)
  if (!result) return missing()
  return "error" in result ? dbError(result.error, "We couldn't delete this conversation.") : ok(null)
}
