import { answerQuestion, MAX_QUESTION } from "@/lib/ai/advisor/run"
import { appendMessage, listMessages } from "@/lib/server/conversations"
import { fail, ok } from "@/lib/server/responses"
import { dbError, readJson, requireUser } from "@/lib/server/route"

export const runtime = "nodejs"
/* Two provider calls with their own timeouts, plus the engines. */
export const maxDuration = 60

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const missing = () => fail("NOT_FOUND", "That conversation doesn't exist.")

/** Saves the student's question, answers it for them only, and saves the answer (#10). */
export async function POST(request: Request, ctx: RouteContext<"/api/conversations/[id]/reply">) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const { id } = await ctx.params
  if (!UUID.test(id)) return missing()
  const body = (await readJson(request)) as { content?: unknown } | null
  const content = typeof body?.content === "string" ? body.content.trim() : ""
  if (!content || content.length > MAX_QUESTION)
    return fail("VALIDATION_ERROR", "Check your message.", { content: [`Write between 1 and ${MAX_QUESTION} characters.`] })

  // Both calls check that the conversation is this student's, before anything is read or spent.
  const history = await listMessages(user.userId, id)
  if (!history) return missing()
  if ("error" in history) return dbError(history.error, "We couldn't load this conversation.")
  const question = await appendMessage(user.userId, id, { role: "user", content })
  if (!question) return missing()
  if ("error" in question) return dbError(question.error, "We couldn't save your message.")

  let reply
  try {
    reply = await answerQuestion(user.userId, content, history.messages.filter((m) => m.role === "user").map((m) => m.content))
  } catch {
    return fail("SERVER", "Your question was saved, but we couldn't answer it. Try asking again.")
  }
  const answer = await appendMessage(user.userId, id, { role: "assistant", content: reply.content, sources: reply.meta })
  if (!answer) return missing()
  if ("error" in answer) return dbError(answer.error, "Your question was saved, but we couldn't save the answer.")
  return ok({ question: question.message, answer: answer.message }, 201)
}
