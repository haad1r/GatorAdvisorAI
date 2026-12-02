"use client"

import { CrashMessage } from "@/components/feedback/crash-message"

/* A page outside the app's shell (sign-in, onboarding, public pages) crashed. */
export default function RootError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-6 px-4 py-16">
      <h1 className="text-xl font-semibold text-brand-blue lg:text-[28px]">This page couldn&apos;t load</h1>
      <CrashMessage error={error} retry={retry} />
    </main>
  )
}
