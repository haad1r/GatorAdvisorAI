import type { AdvisorQuote } from "@/lib/api/types"

/* Made-up passages for the quote UI (#57). The wording says so, so nobody reads it as catalog policy. */
export const advisorQuotesFixture: AdvisorQuote[] = [
  {
    label: "Academic Progress Policies: Academic Standing",
    url: "https://catalog.ufl.edu/UGRD/academic-regulations/academic-progress-policies/",
    fetchedAt: "2026-11-30T15:00:00Z",
    catalogYear: "2026-2027",
    yearCheck: "same",
    text: "Sample passage, not real catalog text.\nA second line of the passage, to show that line breaks are kept.",
  },
  {
    label: "Academic Progress Policies: Petitions",
    url: "https://catalog.ufl.edu/UGRD/academic-regulations/academic-progress-policies/",
    fetchedAt: "2026-11-30T15:00:00Z",
    catalogYear: "2022-2023",
    yearCheck: "differs",
    text: "Sample passage, not real catalog text. A longer sentence stands in for a long quote, so wrapping can be checked on a 375px screen without any horizontal scrolling.",
  },
]
