"use client"

import * as React from "react"
import { SignIn, SignOutButton, useAuth } from "@clerk/nextjs"
import { Button } from "@/components/ui/button"

/* How long a sign-in made on this page may take to leave it before we offer a way out. */
const LEAVE_MS = 4_000

/*
 * Clerk's <SignIn/> renders nothing for someone already signed in. They can still
 * be here: the browser has a session that the server refused, so proxy.ts sent
 * them back. Show that state instead of an empty column. The card never navigates
 * on its own, so it can't loop.
 */
export function SignInPanel() {
  const { isLoaded, isSignedIn } = useAuth()
  const [arrivedSignedIn, setArrivedSignedIn] = React.useState<boolean | null>(null)
  const [stalled, setStalled] = React.useState(false)

  if (isLoaded && !isSignedIn) {
    if (arrivedSignedIn !== false) setArrivedSignedIn(false)
    if (stalled) setStalled(false)
  } else if (isLoaded && arrivedSignedIn === null) {
    setArrivedSignedIn(true)
  }

  /* Signing in here: <SignIn/> is left alone while Clerk moves on. */
  const finishing = isSignedIn === true && arrivedSignedIn === false

  React.useEffect(() => {
    if (!finishing) return
    const timer = setTimeout(() => setStalled(true), LEAVE_MS)
    return () => clearTimeout(timer)
  }, [finishing])

  if (!isLoaded) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading sign-in…
      </p>
    )
  }

  if (isSignedIn && (arrivedSignedIn || stalled)) {
    return (
      <section className="w-full max-w-[25rem] rounded-2xl border border-border bg-card p-6 sm:p-8">
        <h1 className="text-lg font-semibold">You&apos;re already signed in</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Continue to GatorAdvisor. If that brings you back here, sign out and sign in again.
        </p>
        {/* A full page load, not <Link/>, so the server reads the session afresh. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <Button className="mt-5 h-11 w-full" nativeButton={false} render={<a href="/" />}>
          Continue
        </Button>
        <SignOutButton redirectUrl="/sign-in">
          <Button variant="outline" className="mt-3 h-11 w-full">
            Sign out
          </Button>
        </SignOutButton>
      </section>
    )
  }

  /*
   * Sign-in only. Accounts are made on /sign-up (the @ufl.edu form), so neither
   * the combined sign-in-or-up flow nor a social sign-in may create one here.
   */
  return <SignIn withSignUp={false} transferable={false} signUpUrl="/sign-up" />
}
