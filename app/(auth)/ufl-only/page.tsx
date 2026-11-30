import type { Metadata } from "next"
import { UflOnly } from "@/components/auth/ufl-only"

export const metadata: Metadata = { title: "UF accounts only · GatorAdvisor AI" }

/* Public: proxy.ts sends accounts without a verified @ufl.edu primary email here. */
export default function UflOnlyPage() {
  return <UflOnly />
}
