import { Suspense } from "react";
import type { Metadata } from "next";
import { LoadingBlock } from "@/components/feedback/loading-block";
import { PlanView } from "@/components/plan/plan-view";

export const metadata: Metadata = { title: "Plan · GatorAdvisor" };

export default function PlanPage() {
  // PlanView reads ?plan= to open a tab, which needs a Suspense boundary.
  return (
    <Suspense fallback={<LoadingBlock />}>
      <PlanView />
    </Suspense>
  );
}
