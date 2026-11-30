import type { Metadata } from "next";
import { PlanView } from "@/components/plan/plan-view";

export const metadata: Metadata = { title: "Plan · GatorAdvisor" };

export default function PlanPage() {
  return <PlanView />;
}
