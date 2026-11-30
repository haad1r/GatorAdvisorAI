import { AccountButton } from "./account-button"
import { LogoLink } from "./logo-link"
import { NavList } from "./nav-links"

/** Logo, main pages, then Settings and account. Shared by the desktop sidebar and the mobile menu. */
export function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <>
      <LogoLink className="self-start px-1" />
      <nav aria-label="Primary" className="-m-1 min-h-0 flex-1 overflow-y-auto p-1">
        <NavList list="main" onNavigate={onNavigate} />
      </nav>
      <div className="flex flex-col gap-3">
        <NavList list="settings" onNavigate={onNavigate} />
        <AccountButton showName />
      </div>
    </>
  )
}
