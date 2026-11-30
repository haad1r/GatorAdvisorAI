import { beforeEach, describe, expect, it, vi } from "vitest"

/* The reader is faked so a load can hang or fail on cue; the real one is tested in pdf.test.ts. */
const reader = vi.hoisted(() => ({
  promise: Promise.resolve({}) as Promise<unknown>,
  destroy: vi.fn(async () => {}),
}))
vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
  VerbosityLevel: { ERRORS: 0 },
  getDocument: () => ({ promise: reader.promise, destroy: reader.destroy }),
}))

const { pdfLines } = await import("./pdf")
const pdf = new TextEncoder().encode("%PDF-1.4 fake")
const doc = (numPages: number) => ({
  numPages,
  getPage: async () => ({ getTextContent: async () => ({ items: [{ str: "Hello", transform: [1, 0, 0, 1, 40, 700] }] }) }),
})

beforeEach(() => {
  reader.destroy.mockClear()
})

describe("pdfLines limits and cleanup", () => {
  it("gives up after the time limit, and frees the reader", async () => {
    reader.promise = new Promise(() => {})
    await expect(pdfLines(pdf, { timeLimitMs: 30 })).rejects.toThrow("took too long")
    expect(reader.destroy).toHaveBeenCalledTimes(1)
  })

  it("frees the reader after a successful read", async () => {
    reader.promise = Promise.resolve(doc(1))
    expect(await pdfLines(pdf)).toEqual([["Hello"]])
    expect(reader.destroy).toHaveBeenCalledTimes(1)
  })

  it("frees the reader when there are too many pages", async () => {
    reader.promise = Promise.resolve(doc(61))
    await expect(pdfLines(pdf)).rejects.toThrow("too many pages")
    expect(reader.destroy).toHaveBeenCalledTimes(1)
  })

  it("frees the reader when the file can't be opened", async () => {
    reader.promise = Promise.reject(new Error("bad xref"))
    await expect(pdfLines(pdf)).rejects.toThrow("couldn't open that PDF")
    expect(reader.destroy).toHaveBeenCalledTimes(1)
  })

  it("never starts the reader for a file that isn't a PDF or is too big", async () => {
    await expect(pdfLines(new TextEncoder().encode("hello"))).rejects.toThrow("isn't a PDF")
    await expect(pdfLines(new Uint8Array(5 * 1024 * 1024 + 1))).rejects.toThrow("too big")
    expect(reader.destroy).not.toHaveBeenCalled()
  })
})
