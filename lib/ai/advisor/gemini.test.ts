import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { geminiClient, MAX_PROVIDER_REQUEST_BYTES, MAX_PROVIDER_RESPONSE_BYTES, type GeminiRequest } from "./gemini"
const request: GeminiRequest = { system_instruction: "Synthetic test instructions", input: [{ type: "user_input", content: [{ type: "text", text: "Synthetic question" }] }], generation_config: { max_output_tokens: 10, thinking_level: "low" } }
beforeEach(() => { vi.stubEnv("GEMINI_API_KEY", "synthetic-not-a-key") })
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
describe("bounded provider transport", () => {
  it.each([{ total_tokens: -1 }, { total_tokens: 1.5 }, { total_tokens: "7" }, { total_tokens: null }])("rejects a usage count that is present but invalid %j", async usage => {
    const fetch = vi.fn(async () => Response.json({ status: "completed", steps: [], usage }))
    vi.stubGlobal("fetch", fetch)
    await expect(geminiClient()!(request)).rejects.toMatchObject({ kind: "provider_error" })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it.each([undefined, {}])("estimates tokens from size when usage is absent (%j) and says so without content", async usage => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const body = { status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: "SECRET-ANSWER" }] }], usage }
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(body)))
    const result = await geminiClient()!(request)
    const sent = Buffer.byteLength(JSON.stringify({ model: "gemini-3.8-flash", store: false, ...request }))
    expect(result.estimated).toBe(true)
    expect(result.totalTokens).toBeGreaterThanOrEqual(Math.ceil((sent + JSON.stringify(body).length) / 2))
    expect(result.totalTokens).toBeGreaterThan(0)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/SECRET|Synthetic|synthetic-not-a-key/)
  })
  it("grows the estimate with the size of the answer, and never marks a reported count as estimated", async () => {
    const small = Response.json({ status: "completed", steps: [] })
    const big = Response.json({ status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: "x".repeat(5000) }] }] })
    vi.spyOn(console, "warn").mockImplementation(() => {})
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(small).mockResolvedValueOnce(big))
    const a = await geminiClient()!(request)
    const b = await geminiClient()!(request)
    expect(b.totalTokens - a.totalTokens).toBeGreaterThanOrEqual(2500)
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ status: "completed", steps: [], usage: { total_tokens: 9 } })))
    expect(await geminiClient()!(request)).toEqual({ status: "completed", calls: [], text: "", totalTokens: 9 })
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
