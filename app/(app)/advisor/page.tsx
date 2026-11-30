import type { Metadata } from "next";
import { AdvisorChat } from "@/components/advisor/advisor-chat";

export const metadata: Metadata = { title: "Advisor · GatorAdvisor" };

export default function AdvisorPage() {
  return <AdvisorChat />;
}
