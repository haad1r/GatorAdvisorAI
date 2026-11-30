import { ApiStatesDemo } from "@/components/feedback/api-states-demo";
import { EmptyState } from "@/components/feedback/empty-state";
import { ErrorPanel } from "@/components/feedback/error-panel";
import { LoadingBlock } from "@/components/feedback/loading-block";
import { StatusBadge } from "@/components/feedback/status-badge";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { CalendarDemo } from "./calendar-demo";
import { ComponentsDemo } from "./components-demo";
import { DialogDemo } from "./dialog-demo";

export default function PreviewPage() {
  return (
    /* The app's content sits on --background, not the canvas. */
    <div className="min-h-dvh w-full bg-background">
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 p-4 sm:p-8">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-xl font-semibold">Component preview</h1>
          <ThemeToggle />
        </div>
        <p className="text-sm text-muted-foreground">
          Shared components from the #21 list with their loading, empty, error and
          status states, on the mock data. Not wired to sign-in.
        </p>

        <ApiStatesDemo />

        <DialogDemo />

        <CalendarDemo />

        <ComponentsDemo />

        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-medium">Status</h2>
          <div className="flex flex-wrap gap-2">
            <StatusBadge kind="idle" label="Not started" />
            <StatusBadge kind="loading" label="Loading" />
            <StatusBadge kind="success" label="Saved" />
            <StatusBadge kind="error" label="Failed" />
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-medium">Loading</h2>
          <LoadingBlock />
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-medium">Empty</h2>
          <EmptyState
            title="No items yet"
            description="There is nothing to show in this list."
          />
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-medium">Error</h2>
          <ErrorPanel
            title="Could not load"
            description="The request failed. Try again in a moment."
          />
        </section>
      </main>
    </div>
  );
}