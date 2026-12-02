"use client"

import { CrashMessage } from "@/components/feedback/crash-message"

/* A page inside the app crashed: the sidebar and tab bar stay, so the student can go elsewhere. */
export default function AppError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <section aria-labelledby="crash-heading" className="flex max-w-xl flex-col gap-4">
      <h2 id="crash-heading" className="text-lg font-semibold">
        This page couldn&apos;t load
      </h2>
      <CrashMessage error={error} retry={retry} />
    </section>
  )
}
