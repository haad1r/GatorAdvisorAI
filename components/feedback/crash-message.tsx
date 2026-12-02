"use client"

import * as React from "react"
import Link from "next/link"
import { RotateCcwIcon } from "lucide-react"
import { Button, buttonVariants } from "@/components/ui/button"
import { EmptyState } from "@/components/feedback/empty-state"

/**
 * What an error page shows: what happened, a way to try again, and the code
 * that matches the server's log (production hides the message itself).
 */
export function CrashMessage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  React.useEffect(() => {
    console.error(error)
  }, [error])
  return (
    <div className="flex flex-col gap-6">
      <EmptyState
        size="lg"
        title="Something went wrong on this page"
        description={
          error.digest
            ? "It's not something you did. Try again; if it keeps happening, tell the team the code below."
            : "It's not something you did. Try again; if it keeps happening, tell the team what you were doing."
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button className="h-10" onClick={() => retry()}>
          <RotateCcwIcon aria-hidden="true" />
          Try again
        </Button>
        <Link href="/dashboard" className={buttonVariants({ variant: "outline", className: "h-10" })}>
          Go to your dashboard
        </Link>
      </div>
      {error.digest && <p className="text-sm text-muted-foreground">Error code: <span className="font-mono">{error.digest}</span></p>}
    </div>
  )
}
