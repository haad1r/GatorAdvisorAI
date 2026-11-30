import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { SignInPanel } from "./sign-in-panel"

const clerk = vi.hoisted(() => ({ isLoaded: true, isSignedIn: false as boolean | undefined }))
vi.mock("@clerk/nextjs", () => ({
  useAuth: () => clerk,
  SignIn: () => <div>clerk-sign-in</div>,
  SignOutButton: ({ children }: { children: ReactNode }) => children,
}))

const render = () => renderToStaticMarkup(<SignInPanel />)

beforeEach(() => {
  clerk.isLoaded = true
  clerk.isSignedIn = false
})

describe("SignInPanel", () => {
  it("shows Clerk's sign-in to a signed-out visitor", () => {
    expect(render()).toContain("clerk-sign-in")
  })

  it("offers Continue and Sign out to a signed-in visitor, without mounting Clerk's sign-in", () => {
    clerk.isSignedIn = true
    const html = render()
    expect(html).toContain("already signed in")
    expect(html).toContain('href="/"')
    expect(html).toContain("Sign out")
    expect(html).not.toContain("clerk-sign-in")
  })

  it("is not blank while Clerk loads", () => {
    clerk.isLoaded = false
    clerk.isSignedIn = undefined
    expect(render()).toContain("Loading sign-in")
  })
})
