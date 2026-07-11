import { SignOutButton } from "./SignOutButton";
import { NavLinks } from "./NavLinks";
import type { Employee, UserRole } from "@/types/models";

const ROLE_LABEL: Record<Employee["role"], string> = {
  employee: "Employee",
  manager: "Manager",
  admin: "Admin / HR",
  superadmin: "Superadmin",
};

const NAV: Record<UserRole, { href: string; label: string }[]> = {
  employee: [
    { href: "/dashboard", label: "Dashboard" },
    { href: "/calendar", label: "Calendar" },
    { href: "/backdate", label: "Log past entry" },
    { href: "/flexi", label: "Book flexi" },
    { href: "/corrections", label: "Corrections" },
    { href: "/notifications", label: "Notifications" },
  ],
  manager: [
    { href: "/dashboard", label: "My dashboard" },
    { href: "/team", label: "Team" },
    { href: "/approvals", label: "Approvals" },
    { href: "/notifications", label: "Notifications" },
  ],
  admin: [
    { href: "/dashboard", label: "My dashboard" },
    { href: "/team", label: "Team" },
    { href: "/approvals", label: "Approvals" },
    { href: "/admin", label: "Admin" },
  ],
  superadmin: [
    { href: "/superadmin", label: "Organizations" },
  ],
};

function initials(name: string): string {
  return name
    .split(" ")
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

/** Shared authenticated page frame: sticky header (brand + nav + identity). */
export function RoleShell({
  employee,
  children,
}: {
  employee: Employee;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen">
      {/* Deep-purple header — Birmingham City Council's signature bar. */}
      <header className="sticky top-0 z-20 bg-brand-strong text-white shadow-card">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden
              className="grid h-8 w-8 place-items-center rounded bg-white text-sm font-bold text-brand-strong"
            >
              C
            </span>
            <span className="hidden text-sm font-semibold tracking-tight sm:block">
              CoreTime
            </span>
          </div>

          <div className="hidden md:block">
            <NavLinks items={NAV[employee.role]} />
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden items-center gap-2 sm:flex">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-accent text-xs font-bold text-accent-fg">
                {initials(employee.name)}
              </span>
              <div className="leading-tight">
                <p className="text-sm font-medium">{employee.name}</p>
                <p className="text-[11px] text-white/70">{ROLE_LABEL[employee.role]}</p>
              </div>
            </div>
            <SignOutButton />
          </div>
        </div>

        {/* Nav on small screens moves below the bar */}
        <div className="border-t border-white/15 px-4 py-1.5 md:hidden">
          <NavLinks items={NAV[employee.role]} />
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">{children}</main>
    </div>
  );
}
