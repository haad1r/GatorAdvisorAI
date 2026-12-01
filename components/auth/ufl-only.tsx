"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { SignOutButton, useAuth, useClerk, useUser } from "@clerk/nextjs"
import { Button, buttonVariants } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { useApi } from "@/lib/api/use-api"

/*
 * Where a signed-in account without a verified @ufl.edu primary email lands.
 * Settings is closed to it, so deleting the account is offered here.
 */
export function UflOnly() {
  const { isLoaded, isSignedIn } = useAuth()
  const { user } = useUser()
  const email = user?.primaryEmailAddress?.emailAddress

  return (
    <section className="w-full max-w-[25rem] rounded-2xl border border-border bg-card p-6 sm:p-8">
      <h2 className="text-lg font-semibold">GatorAdvisor is for UF students</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        You need an account whose primary email is a verified @ufl.edu address.
      </p>
      {!isLoaded ? null : isSignedIn ? (
        <>
          {email ? (
            <p className="mt-2 text-sm break-words text-muted-foreground">
              You&apos;re signed in as <span className="font-medium text-foreground">{email}</span>.
            </p>
          ) : null}
          <SignOutButton redirectUrl="/sign-in">
            <Button className="mt-5 h-11 w-full">Sign out</Button>
          </SignOutButton>
          <div className="mt-3 flex flex-wrap justify-between gap-2">
            <Button variant="link" className="h-11 px-0" nativeButton={false} render={<Link href="/dashboard" prefetch={false} />}>
              Try again
            </Button>
            <DeleteAccount />
          </div>
        </>
      ) : (
        <Link href="/sign-in" className={buttonVariants({ className: "mt-5 h-11 w-full" })}>
          Sign in
        </Link>
      )}
    </section>
  )
}

function DeleteAccount() {
  const api = useApi()
  const router = useRouter()
  const { signOut } = useClerk()
  const [open, setOpen] = React.useState(false)
  const [pending, setPending] = React.useState(false)
  const [failed, setFailed] = React.useState(false)

  async function remove() {
    setPending(true)
    setFailed(false)
    const result = await api.deleteAccount()
    if (!result.ok) {
      setPending(false)
      setFailed(true)
      return
    }
    await signOut({ redirectUrl: "/account-deleted" }).catch(() => {})
    router.replace("/account-deleted")
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      <DialogTrigger render={<Button variant="link" className="h-11 px-0 text-destructive" />}>
        Delete this account
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete this account?</DialogTitle>
          <DialogDescription>The account and anything saved under it will be removed. This can&apos;t be undone.</DialogDescription>
        </DialogHeader>
        {failed ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            Your account wasn&apos;t fully deleted. Try again to finish.
          </p>
        ) : null}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" disabled={pending} />}>Cancel</DialogClose>
          <Button variant="destructive" disabled={pending} onClick={remove}>
            {pending ? "Deleting…" : "Delete account"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
