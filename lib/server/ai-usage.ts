import "server-only"
import { db } from "@/lib/server/db"

/*
 * Usage limits for the advisor (#10), enforced atomically in the database by
 * consume_ai_usage(). Call it before spending: a refused use counts nothing.
 * The numbers are starting points for the AI team to set (env overrides).
 */

const limit = (name: string, fallback: number) => {
  const v = Number(process.env[name])
  return Number.isInteger(v) && v >= 0 ? v : fallback
}

export function usageLimits() {
  return {
    requestsPerStudent: limit("AI_DAILY_REQUESTS_PER_STUDENT", 30),
    tokensPerStudent: limit("AI_DAILY_TOKENS_PER_STUDENT", 60_000),
    tokensOverall: limit("AI_DAILY_TOKENS_OVERALL", 1_000_000),
  }
}

export type Usage = {
  allowed: boolean
  /** Why it was refused. */
  reason: "user_requests" | "user_tokens" | "global_tokens" | null
  /** The student's totals today. */
  requests: number
  tokens: number
}

/**
 * Counts one use for today, or refuses it. Throws when the database can't
 * answer: an unchecked call must never go through.
 */
export async function consumeUsage(userId: string, { requests = 1, tokens = 0 }: { requests?: number; tokens?: number } = {}): Promise<Usage> {
  const limits = usageLimits()
  const { data, error } = await db().rpc("consume_ai_usage", {
    p_user_id: userId,
    p_requests: requests,
    p_tokens: tokens,
    p_user_request_cap: limits.requestsPerStudent,
    p_user_token_cap: limits.tokensPerStudent,
    p_global_token_cap: limits.tokensOverall,
  })
  if (error || !data) throw new Error("We couldn't check the usage limit.")
  return data as Usage
}

/**
 * Adds tokens that were already spent beyond their reservation. consume_ai_usage()
 * counts nothing when it refuses, so this passes caps that can't refuse; the next
 * consumeUsage() then sees the true total.
 */
export async function recordOverrun(userId: string, tokens: number): Promise<void> {
  const { error } = await db().rpc("consume_ai_usage", {
    p_user_id: userId,
    p_requests: 0,
    p_tokens: tokens,
    p_user_request_cap: 2_147_483_647,
    p_user_token_cap: Number.MAX_SAFE_INTEGER,
    p_global_token_cap: Number.MAX_SAFE_INTEGER,
  })
  if (error) throw new Error("We couldn't count the usage.")
}
