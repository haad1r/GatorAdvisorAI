import "server-only"
import { db } from "@/lib/server/db"
import type { ChatMessage, ChatRole, Conversation } from "@/lib/api/types"

/*
 * Advisor history (#10). The advisor's own server route writes assistant and
 * tool messages with appendMessage(); the browser can only add the student's.
 * Every query filters by the student, and the database refuses a message on
 * another student's conversation.
 */

export const MAX_CONTENT = 8000
export const MAX_TITLE = 120
/** Newest messages returned for a conversation. */
export const MESSAGE_LIMIT = 50

type ConversationRow = { id: string; title: string | null; created_at: string; updated_at: string }
type MessageRow = { id: string; role: ChatRole; content: string; sources: unknown; created_at: string }

const toConversation = (r: ConversationRow): Conversation => ({ id: r.id, title: r.title ?? "", createdAt: r.created_at, updatedAt: r.updated_at })
const toMessage = (r: MessageRow): ChatMessage => ({ id: r.id, role: r.role, content: r.content, sources: r.sources ?? null, createdAt: r.created_at })

export async function listConversations(userId: string) {
  const { data, error } = await db()
    .from("chat_conversations")
    .select("id, title, created_at, updated_at")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(100)
  return error ? { error } : { conversations: ((data ?? []) as ConversationRow[]).map(toConversation) }
}

export async function createConversation(userId: string, title: string) {
  const { data, error } = await db()
    .from("chat_conversations")
    .insert({ user_id: userId, ...(title && { title }) })
    .select("id, title, created_at, updated_at")
    .single()
  return error ? { error } : { conversation: toConversation(data as ConversationRow) }
}

/** null when the conversation isn't this student's. */
async function owned(userId: string, conversationId: string) {
  return db().from("chat_conversations").select("id").eq("user_id", userId).eq("id", conversationId).maybeSingle()
}

export async function listMessages(userId: string, conversationId: string) {
  const conversation = await owned(userId, conversationId)
  if (conversation.error) return { error: conversation.error }
  if (!conversation.data) return null
  const { data, error } = await db()
    .from("chat_messages")
    .select("id, role, content, sources, created_at")
    .eq("user_id", userId)
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(MESSAGE_LIMIT)
  return error ? { error } : { messages: ((data ?? []) as MessageRow[]).reverse().map(toMessage) }
}

/** How many questions this student has sent since a time, across their conversations. */
export async function countQuestionsSince(userId: string, since: string) {
  const { count, error } = await db()
    .from("chat_messages")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("role", "user")
    .gte("created_at", since)
  return error ? { error } : { count: count ?? 0 }
}

export async function appendMessage(userId: string, conversationId: string, message: { role: ChatRole; content: string; sources?: unknown }) {
  const conversation = await owned(userId, conversationId)
  if (conversation.error) return { error: conversation.error }
  if (!conversation.data) return null
  const { data, error } = await db()
    .from("chat_messages")
    .insert({ conversation_id: conversationId, user_id: userId, role: message.role, content: message.content, sources: message.sources ?? null })
    .select("id, role, content, sources, created_at")
    .single()
  if (error) return { error }
  // Moves the conversation to the top of the list (the table's trigger sets the time).
  await db().from("chat_conversations").update({ updated_at: new Date().toISOString() }).eq("user_id", userId).eq("id", conversationId)
  return { message: toMessage(data as MessageRow) }
}

/** null when the conversation isn't this student's. */
export async function renameConversation(userId: string, conversationId: string, title: string) {
  const { data, error } = await db()
    .from("chat_conversations")
    .update({ title })
    .eq("user_id", userId)
    .eq("id", conversationId)
    .select("id, title, created_at, updated_at")
    .maybeSingle()
  if (error) return { error }
  return data ? { conversation: toConversation(data as ConversationRow) } : null
}

/** Its messages go with it (on delete cascade). null when it isn't this student's. */
export async function deleteConversation(userId: string, conversationId: string) {
  const { data, error } = await db().from("chat_conversations").delete().eq("user_id", userId).eq("id", conversationId).select("id")
  if (error) return { error }
  return (data ?? []).length ? { deleted: true } : null
}
