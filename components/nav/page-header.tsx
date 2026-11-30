import { ThemeToggle } from "@/components/theme/theme-toggle"

export const subtitleClass = "hidden truncate text-sm text-muted-foreground sm:block lg:mt-1"
export const titleClass = "truncate text-xl font-semibold tracking-tight text-brand-blue lg:text-[28px] lg:leading-tight"

/*
 * The top of every signed-in page: title, the student's program and catalog
 * year, and the theme toggle. The app passes the page's <h1> as the title.
 */
export function PageHeader({ title, subtitle, leading }: { title: React.ReactNode; subtitle: React.ReactNode; leading?: React.ReactNode }) {
  return (
    <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-3 px-4 sm:px-6 lg:h-auto lg:px-12 lg:pt-10 lg:pb-2">
      {leading}
      <div className="min-w-0 flex-1">
        {title}
        {subtitle}
      </div>
      <ThemeToggle
        className="size-10 rounded-full border-transparent bg-muted hover:bg-accent dark:border-transparent dark:bg-muted"
        iconClassName="size-[18px]"
      />
    </div>
  )
}
