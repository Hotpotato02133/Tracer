import type { RunStep, StepStatus } from '@tracer/shared';
import { AlertTriangle, CheckCircle2, Clock, Sparkles, XCircle } from 'lucide-react';
import { useState } from 'react';

const STATUS_STYLE: Record<StepStatus, { label: string; badge: string; icon: typeof CheckCircle2 }> = {
  passed: {
    label: 'Passed',
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    icon: CheckCircle2,
  },
  healed: {
    label: 'Self-Healed',
    badge: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    icon: Sparkles,
  },
  failed: {
    label: 'Failed',
    badge: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    icon: XCircle,
  },
  skipped: {
    label: 'Skipped',
    badge: 'bg-slate-700/40 text-slate-300 border-slate-600',
    icon: AlertTriangle,
  },
};

export function StepTimeline({ steps }: { steps: RunStep[] }) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const activeStep = steps[selectedIndex] ?? steps[0];

  if (!activeStep) {
    return (
      <div className="rounded-lg border border-slate-800 bg-slate-900/40 p-6 text-sm text-slate-400">
        No execution steps recorded yet.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <div className="lg:col-span-5 space-y-2">
        {steps.map((step, idx) => {
          const style = STATUS_STYLE[step.status];
          const Icon = style.icon;
          const isSelected = idx === selectedIndex;

          return (
            <button
              key={step.id}
              type="button"
              onClick={() => setSelectedIndex(idx)}
              className={`w-full text-left rounded-lg border p-3.5 transition-colors ${
                isSelected
                  ? 'border-emerald-500/50 bg-slate-900'
                  : 'border-slate-800 bg-slate-900/40 hover:bg-slate-900/70'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs font-mono text-slate-500">#{step.step_index + 1}</span>
                  <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                    {step.action_type}
                  </span>
                  <span className="text-sm font-medium truncate">{step.target_description}</span>
                </div>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border shrink-0 ${style.badge}`}
                >
                  <Icon className="h-3 w-3" />
                  {style.label}
                </span>
              </div>
              {step.duration_ms !== null && (
                <div className="mt-1.5 flex items-center gap-1 text-xs text-slate-500">
                  <Clock className="h-3 w-3" />
                  <span>{step.duration_ms} ms</span>
                  {step.pixel_diff_ratio !== null && (
                    <span className="ml-2">
                      · diff {(step.pixel_diff_ratio * 100).toFixed(2)}%
                    </span>
                  )}
                </div>
              )}
            </button>
          );
        })}
      </div>

      <div className="lg:col-span-7 rounded-lg border border-slate-800 bg-slate-900/60 p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <div className="text-xs font-mono text-slate-400">
              STEP {activeStep.step_index + 1} · {activeStep.action_type.toUpperCase()}
            </div>
            <h3 className="text-base font-semibold mt-0.5">{activeStep.target_description}</h3>
          </div>
          <span
            className={`text-xs px-2.5 py-1 rounded-full border ${STATUS_STYLE[activeStep.status].badge}`}
          >
            {STATUS_STYLE[activeStep.status].label}
          </span>
        </div>

        <div className="space-y-3 text-sm">
          <div>
            <div className="text-xs font-medium text-slate-400 mb-1">Resolved Selector / Target</div>
            <code className="block rounded bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-emerald-300 font-mono overflow-x-auto">
              {activeStep.resolved_selector ?? 'N/A (visual assertion)'}
            </code>
          </div>

          <div>
            <div className="text-xs font-medium text-slate-400 mb-1">Multimodal Evaluator Reasoning</div>
            <p className="text-slate-300 bg-slate-950/60 border border-slate-800 rounded p-3">
              {activeStep.eval_reasoning ?? 'No reasoning recorded.'}
            </p>
          </div>

          {activeStep.dom_diff_snippet && (
            <div>
              <div className="text-xs font-medium text-slate-400 mb-1">Healed DOM Snapshot</div>
              <pre className="rounded bg-slate-950 border border-slate-800 p-3 text-xs text-sky-300 font-mono overflow-x-auto">
                {activeStep.dom_diff_snippet}
              </pre>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="rounded border border-slate-800 bg-slate-950/60 p-3">
              <div className="text-xs text-slate-400">Console Errors</div>
              <div className="text-lg font-semibold mt-0.5">
                {activeStep.console_errors.length}
              </div>
            </div>
            <div className="rounded border border-slate-800 bg-slate-950/60 p-3">
              <div className="text-xs text-slate-400">Network Failures</div>
              <div className="text-lg font-semibold mt-0.5">
                {activeStep.network_failures.length}
              </div>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-800">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400">
                Visual Diff Inspector (Baseline vs. Current)
              </span>
              {activeStep.pixel_diff_ratio !== null && (
                <span
                  className={`text-[11px] font-mono px-2 py-0.5 rounded-full border ${
                    activeStep.pixel_diff_ratio > 0.05
                      ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                      : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  }`}
                >
                  pixel diff: {(activeStep.pixel_diff_ratio * 100).toFixed(2)}%
                </span>
              )}
            </div>

            {activeStep.baseline_screenshot_url || activeStep.screenshot_url ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded border border-slate-800 bg-slate-950 p-2 space-y-1">
                  <div className="text-[11px] text-slate-400">Baseline</div>
                  {activeStep.baseline_screenshot_url ? (
                    <img
                      src={activeStep.baseline_screenshot_url}
                      alt={`Baseline for step ${activeStep.step_index + 1}`}
                      className="w-full rounded border border-slate-800 object-contain"
                    />
                  ) : (
                    <div className="h-28 flex items-center justify-center text-xs text-slate-500">
                      No baseline yet
                    </div>
                  )}
                </div>
                <div className="rounded border border-slate-800 bg-slate-950 p-2 space-y-1">
                  <div className="text-[11px] text-slate-400">Current</div>
                  {activeStep.screenshot_url ? (
                    <img
                      src={activeStep.screenshot_url}
                      alt={`Current screenshot for step ${activeStep.step_index + 1}`}
                      className="w-full rounded border border-slate-800 object-contain"
                    />
                  ) : (
                    <div className="h-28 flex items-center justify-center text-xs text-slate-500">
                      Not captured
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded border border-dashed border-slate-800 bg-slate-950/40 p-3 text-xs text-slate-500">
                WebP screenshots appear here when a live worker executes this step and uploads to{' '}
                <code className="font-mono">tracer-artifacts</code>.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
