import { answerQuestion, MAX_QUESTION } from "@/lib/ai/advisor/run"
import { appendMessage, countQuestionsSince, listMessages } from "@/lib/server/conversations"
import { fail, ok } from "@/lib/server/responses"
import { dbError, readJson, requireUser } from "@/lib/server/route"

export const runtime = "nodejs"
/* Two provider calls with their own timeouts, plus the engines. */
export const maxDuration = 60

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const missing = () => fail("NOT_FOUND", "That conversation doesn't exist.")

/* A per-student limit on every question: the engines cost compute even when no AI is used. */
const PER_MINUTE = 10
const tooMany = () => fail("QUOTA_EXCEEDED", "You're asking quickly. Wait a minute and try again.")
const lastMinute = (userId: string) => countQuestionsSince(userId, new Date(Date.now() - 60_000).toISOString())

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
  const before = await lastMinute(user.userId)
  if ("error" in before) return dbError(before.error, "We couldn't check your message. Try again.")
  if (before.count >= PER_MINUTE) return tooMany()
  const question = await appendMessage(user.userId, id, { role: "user", content })
  if (!question) return missing()
  if ("error" in question) return dbError(question.error, "We couldn't save your message.")

  // Counted again with this question saved, so requests sent at the same moment can't all pass.
  const after = await lastMinute(user.userId)
  if ("error" in after) return dbError(after.error, "Your question was saved, but we couldn't answer it. Try asking again.")
  if (after.count > PER_MINUTE) return tooMany()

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
