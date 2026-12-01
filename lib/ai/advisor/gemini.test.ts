import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { geminiClient, MAX_PROVIDER_REQUEST_BYTES, MAX_PROVIDER_RESPONSE_BYTES, type GeminiRequest } from "./gemini"
const request: GeminiRequest = { system_instruction: "Synthetic test instructions", input: [{ type: "user_input", content: [{ type: "text", text: "Synthetic question" }] }], generation_config: { max_output_tokens: 10, thinking_level: "low" } }
beforeEach(() => { vi.stubEnv("GEMINI_API_KEY", "synthetic-not-a-key") })
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
describe("bounded provider transport", () => {
  it.each([undefined, {}, { total_tokens: -1 }, { total_tokens: 1.5 }])("rejects absent or invalid usage %j without reporting zero", async usage => {
    const fetch = vi.fn(async () => Response.json({ status: "completed", steps: [], usage }))
    vi.stubGlobal("fetch", fetch)
    await expect(geminiClient()!(request)).rejects.toMatchObject({ kind: "provider_error" })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it("preserves zero as a valid explicitly reported meter reading", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ status: "completed", steps: [], usage: { total_tokens: 0 } })))
    expect((await geminiClient()!(request)).totalTokens).toBe(0)
  })
  it("rejects oversized input before contacting the provider", async () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch)
    const huge = { ...request, system_instruction: "x".repeat(MAX_PROVIDER_REQUEST_BYTES + 1) }
    await expect(geminiClient()!(huge)).rejects.toMatchObject({ kind: "provider_error" })
    expect(fetch).not.toHaveBeenCalled()
  })
  it("caps streamed output even without a Content-Length header", async () => {
    const fetch = vi.fn(async () => new Response("x".repeat(MAX_PROVIDER_RESPONSE_BYTES + 1)))
    vi.stubGlobal("fetch", fetch)
    await expect(geminiClient()!(request)).rejects.toMatchObject({ kind: "provider_error" })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it("reads valid structured output using the existing contract", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: '{"cannotAnswer":true,"factIds":[]}' }] }], usage: { total_tokens: 42 } })))
    expect(await geminiClient()!(request)).toMatchObject({ status: "completed", calls: [], totalTokens: 42, text: '{"cannotAnswer":true,"factIds":[]}' })
  })
})
