import { ShieldCheck } from 'lucide-react';
import { StepTimeline } from '../components/StepTimeline';
import { useDemoSandbox } from '../hooks/useTracerData';

export function SandboxPage() {
  const { data, isLoading } = useDemoSandbox();

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs text-emerald-400 font-medium mb-1">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>1-Click Recruiter Sandbox (is_public_demo)</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">
            {data.suite.title}
          </h1>
          <p className="text-sm text-slate-400 mt-1">{data.suite.natural_language_prompt}</p>
        </div>

        <span className="text-xs text-slate-400 shrink-0">
          {data.isLiveBackend ? 'Live: updates automatically' : 'Sample data'}
        </span>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-4">
          <div className="text-xs text-slate-400">Run Status</div>
          <div className="text-lg font-semibold capitalize text-emerald-400 mt-1">
            {data.run.status}
          </div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-4">
          <div className="text-xs text-slate-400">Eval Score</div>
          <div className="text-lg font-semibold mt-1">
            {data.run.overall_eval_score === null ? '—' : `${data.run.overall_eval_score}%`}
          </div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-4">
          <div className="text-xs text-slate-400">Duration</div>
          <div className="text-lg font-semibold mt-1">
            {data.run.duration_ms ? `${(data.run.duration_ms / 1000).toFixed(2)}s` : '—'}
          </div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-4">
          <div className="text-xs text-slate-400">Trigger Source</div>
          <div className="text-lg font-semibold capitalize mt-1">{data.run.trigger_source}</div>
        </div>
      </div>

      {data.run.ai_summary && (
        <div className="rounded-lg border border-slate-800 bg-slate-900/40 p-4 text-sm text-slate-300">
          <span className="font-semibold text-slate-100">AI Summary: </span>
          {data.run.ai_summary}
        </div>
      )}

      <section className="space-y-3">
        <h2 className="text-base font-semibold">Time-Travel Replay &amp; Self-Healing Inspector</h2>
        {isLoading ? (
          <div className="text-sm text-slate-400">Loading run steps...</div>
        ) : (
          <StepTimeline steps={data.steps} />
        )}
      </section>
    </div>
  );
}
