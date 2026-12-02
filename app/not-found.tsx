import type { Metadata } from "next"
import Link from "next/link"
import { EmptyState } from "@/components/feedback/empty-state"
import { buttonVariants } from "@/components/ui/button"

export const metadata: Metadata = { title: "Page not found · GatorAdvisor AI" }

/* Any address that matches no page. Signed-out visitors reach it too, so it needs no session. */
export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-6 px-4 py-16">
      <h1 className="text-xl font-semibold text-brand-blue lg:text-[28px]">Page not found</h1>
      <EmptyState
        size="lg"
        title="We couldn't find that page"
        description="The address may be mistyped, or the page may have moved."
      />
      <div>
        <Link href="/dashboard" className={buttonVariants()}>
          Go to your dashboard
        </Link>
      </div>
    </main>
  )
}
