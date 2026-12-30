import { OrganizationSwitcher, SignInButton, SignedIn, SignedOut, UserButton } from '@clerk/clerk-react';
import { FolderKanban, KeyRound, Play, ScrollText, ShieldAlert, Terminal } from 'lucide-react';
import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { useConvexAuthState } from '../lib/ConvexAuthProvider';
import { hasClerkConfig, hasConvexConfig } from '../lib/env';

const NAV_ITEMS = [
  { to: '/sandbox', label: 'Recruiter Sandbox', icon: Play },
  { to: '/projects', label: 'Projects & Suites', icon: FolderKanban },
  { to: '/vault', label: 'Secrets Vault', icon: KeyRound },
  { to: '/audit', label: 'Audit Log', icon: ScrollText },
] as const;

export function Layout({ children }: { children: ReactNode }) {
  const { workspaceNotice } = useConvexAuthState();

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex">
      <aside className="w-64 border-r border-slate-800 bg-slate-900/40 flex flex-col">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center gap-2.5">
          <Terminal className="h-5 w-5 text-emerald-400" />
          <span className="font-semibold tracking-tight text-base">Tracer</span>
          <span className="ml-auto text-[11px] px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            v1.0
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex items-center gap-2.5 px-3 py-2 rounded-md text-sm transition-colors ${
                  isActive
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-2 text-xs text-slate-400">
          <div className="flex items-center justify-between">
            <span>Convex</span>
            <span className={hasConvexConfig ? 'text-emerald-400' : 'text-amber-400'}>
              {hasConvexConfig ? 'Connected' : 'Demo Mode'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>Clerk Auth</span>
            <span className={hasClerkConfig ? 'text-emerald-400' : 'text-amber-400'}>
              {hasClerkConfig ? 'Active' : 'Sandbox'}
            </span>
          </div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 border-b border-slate-800 px-6 flex items-center justify-between bg-slate-950/80 backdrop-blur">
          <div className="text-sm text-slate-400">
            Multi-Agent QA &amp; Regression Control Plane
          </div>

          <div className="flex items-center gap-3">
            {hasClerkConfig ? (
              <>
                <SignedIn>
                  <OrganizationSwitcher
                    hidePersonal
                    appearance={{
                      elements: {
                        organizationSwitcherTrigger: 'text-slate-200 border border-slate-700 rounded-md px-2 py-1',
                      },
                    }}
                  />
                  <UserButton />
                </SignedIn>
                <SignedOut>
                  <SignInButton mode="modal">
                    <button
                      type="button"
                      className="px-3 py-1.5 rounded-md text-xs font-medium bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors"
                    >
                      Sign In
                    </button>
                  </SignInButton>
                </SignedOut>
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/20">
                <ShieldAlert className="h-3.5 w-3.5" />
                Zero-Login Sandbox Mode
              </span>
            )}
          </div>
        </header>

        <main className="flex-1 p-6 max-w-6xl w-full mx-auto">
          {workspaceNotice && (
            <p
              role="status"
              className="mb-6 rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-200"
            >
              {workspaceNotice}
            </p>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
