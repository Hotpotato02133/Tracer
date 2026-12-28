import { Play, RefreshCw, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { StepTimeline } from '../components/StepTimeline';
import { useDemoSandbox } from '../hooks/useTracerData';

export function SandboxPage() {
  const { data, isLoading, refetch, isFetching } = useDemoSandbox();
  const [replayNotice, setReplayNotice] = useState<string | null>(null);

  const handleDemoRerun = () => {
    setReplayNotice(
      data?.isLiveBackend
        ? 'Demo run refresh requested from Supabase.'
        : 'Sandbox preview refreshed (connect Supabase & Worker to enqueue live Playwright runs).',
    );
    void refetch();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs text-emerald-400 font-medium mb-1">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>1-Click Recruiter Sandbox (is_public_demo)</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">
            {data?.suite.title ?? 'Loading Demo Suite...'}
          </h1>
          <p className="text-sm text-slate-400 mt-1">{data?.suite.natural_language_prompt}</p>
        </div>

        <button
          type="button"
          onClick={handleDemoRerun}
          disabled={isFetching}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors shrink-0"
        >
          {isFetching ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
          <span>Inspect Latest Run</span>
        </button>
      </div>

      {replayNotice && (
        <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          {replayNotice}
        </div>
      )}

      {data && (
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
              {data.run.overall_eval_score ?? '—'}%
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
      )}

      {data?.run.ai_summary && (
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
          <StepTimeline steps={data?.steps ?? []} />
        )}
      </section>
    </div>
  );
}
