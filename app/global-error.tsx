"use client"

import { CrashMessage } from "@/components/feedback/crash-message"
import "./globals.css"

/* The root layout itself failed, so this page brings its own document; it follows the system's light or dark setting. */
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col bg-background text-foreground">
        <title>Something went wrong · GatorAdvisor</title>
        <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-6 px-4 py-16">
          <h1 className="text-xl font-semibold text-brand-blue lg:text-[28px]">GatorAdvisor couldn&apos;t load</h1>
          <CrashMessage error={error} retry={retry} />
        </main>
      </body>
    </html>
  )
}
