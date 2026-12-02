"use client";

// Shared page frame: sidebar on desktop, collapsible menu on mobile, skip link for keyboard users.
// The layouts decide WHAT goes in it (nav items, org switcher) based on the user's role.
import { useState } from "react";
import type { NavItem } from "@/lib/navigation";
import { LogoutButton } from "./LogoutButton";
import { RoleNav } from "./RoleNav";

interface AppShellProps {
  userName: string;
  /** e.g. "Project manager · Acme Corp" or "Platform administrator" */
  contextLabel: string;
  navItems: NavItem[];
  sidebarTop?: React.ReactNode;
  children: React.ReactNode;
}

export function AppShell({ userName, contextLabel, navItems, sidebarTop, children }: AppShellProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="min-h-screen md:flex">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2"
      >
        Skip to main content
      </a>

      {/* Mobile top bar */}
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 md:hidden">
        <span className="text-lg font-bold text-indigo-700">WorkSphere</span>
        <button
          type="button"
          onClick={() => setMenuOpen((open) => !open)}
          aria-expanded={menuOpen}
          aria-controls="sidebar"
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium"
        >
          {menuOpen ? "Close" : "Menu"}
        </button>
      </header>

      <aside
        id="sidebar"
        className={`${menuOpen ? "block" : "hidden"} border-b border-slate-200 bg-white md:flex md:min-h-screen md:w-64 md:shrink-0 md:flex-col md:border-b-0 md:border-r`}
      >
        <div className="flex h-full flex-col gap-6 p-4">
          <span className="hidden text-lg font-bold text-indigo-700 md:block">WorkSphere</span>
          {sidebarTop}
          <nav aria-label="Main navigation" className="flex-1">
            <RoleNav items={navItems} onNavigate={() => setMenuOpen(false)} />
          </nav>
          <div className="space-y-3 border-t border-slate-200 pt-4">
            <div>
              <p className="text-sm font-medium">{userName}</p>
              <p className="text-xs text-slate-500">{contextLabel}</p>
            </div>
            <LogoutButton />
          </div>
        </div>
      </aside>

      <main id="main" className="flex-1 p-4 sm:p-6 lg:p-8">
        {children}
      </main>
    </div>
  );
}
