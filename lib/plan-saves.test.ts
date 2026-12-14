import { describe, expect, it } from "vitest"
import { drainSaves } from "./plan-saves"
import type { ApiResult } from "@/lib/api/types"

const ok = (data: string): ApiResult<string> => ({ ok: true, data })
const failed: ApiResult<string> = { ok: false, error: { code: "SERVER", message: "no" } }

/** Runs a queue of saves against the given answers and notes what happened. */
async function run(requests: string[], answers: ApiResult<string>[]) {
  const seen: string[] = []
  await drainSaves<string, string>({
    take: () => requests.shift() ?? null,
    send: async () => answers.shift()!,
    confirm: (request, saved) => seen.push(`confirm ${request} ${saved}`),
    done: (saved) => seen.push(`done ${saved}`),
    fail: (request) => seen.push(`fail ${request}`),
  })
  return seen
}

describe("plan save queue", () => {
  it("confirms a save that has another behind it, so a failure falls back to it", async () => {
    expect(await run(["a", "b"], [ok("plan a"), failed])).toEqual(["confirm a plan a", "fail b"])
  })

  it("shows only the last plan once the queue is empty", async () => {
    expect(await run(["a", "b"], [ok("plan a"), ok("plan b")])).toEqual(["confirm a plan a", "confirm b plan b", "done plan b"])
  })
})
