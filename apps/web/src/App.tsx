import { Activity, ShieldCheck, Terminal } from 'lucide-react';

export function App() {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <header className="border-b border-slate-800 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Terminal className="h-6 w-6 text-emerald-400" />
          <span className="font-semibold tracking-tight text-lg">Tracer</span>
          <span className="text-xs px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            v1.0 Control Plane
          </span>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-6 py-12 space-y-8">
        <section className="space-y-3">
          <h1 className="text-3xl font-bold tracking-tight">
            Multi-Agent QA &amp; Regression Sandbox
          </h1>
          <p className="text-slate-400 max-w-2xl">
            Autonomous browser verification with Gemini structured planning, accessibility-tree
            self-healing, deterministic pixel-diffing, and AES-256-GCM credential isolation.
          </p>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-5 space-y-2">
            <div className="flex items-center gap-2 text-emerald-400 font-medium">
              <ShieldCheck className="h-5 w-5" />
              <span>Multi-Tenant RBAC &amp; Vault</span>
            </div>
            <p className="text-sm text-slate-400">
              Organization-scoped RLS policies, SSRF/DNS egress protection, and secret redaction.
            </p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-5 space-y-2">
            <div className="flex items-center gap-2 text-sky-400 font-medium">
              <Activity className="h-5 w-5" />
              <span>Execution Plane Ready</span>
            </div>
            <p className="text-sm text-slate-400">
              Leased worker queue with Playwright trace capture and Time-Travel Replay.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
