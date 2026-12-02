import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { CrashMessage } from "./crash-message"

describe("CrashMessage", () => {
  it("offers a retry and a way out, and shows the code that matches the server log", () => {
    const html = renderToStaticMarkup(<CrashMessage error={Object.assign(new Error("boom"), { digest: "1234567" })} retry={() => {}} />)
    expect(html).toContain("Something went wrong on this page")
    expect(html).toContain("Try again")
    expect(html).toContain('href="/dashboard"')
    expect(html).toContain("1234567")
    expect(html).not.toContain("boom")
  })

  it("leaves the code out when there isn't one", () => {
    const html = renderToStaticMarkup(<CrashMessage error={new Error("x")} retry={() => {}} />)
    expect(html).not.toContain("Error code")
    expect(html).not.toContain("code below")
  })
})
