import { internal } from './_generated/api';
import { internalMutation } from './_generated/server';
import { deleteFile } from './lib/files';

// 20 runs x (30 screenshots + 1 trace) stays well inside one transaction's limits
const RUNS_PER_BATCH = 20;

export const cleanupExpiredArtifacts = internalMutation({
  args: {},
  handler: async (ctx) => {
    // Runs without artifacts have no expiry; gte(0) skips them
    const expired = await ctx.db
      .query('test_runs')
      .withIndex('by_artifacts_expiry', (q) =>
        q.gte('artifacts_expire_at_ms', 0).lte('artifacts_expire_at_ms', Date.now()),
      )
      .take(RUNS_PER_BATCH);

    let deletedFiles = 0;
    for (const run of expired) {
      const steps = await ctx.db
        .query('run_steps')
        .withIndex('by_run_id', (q) => q.eq('run_id', run._id))
        .collect();
      for (const step of steps) {
        if (await deleteFile(ctx, step.screenshot_storage_id)) deletedFiles += 1;
        await ctx.db.patch(step._id, {
          screenshot_storage_id: undefined,
          baseline_storage_id: undefined,
        });
      }
      if (await deleteFile(ctx, run.trace_storage_id)) deletedFiles += 1;
      await ctx.db.patch(run._id, {
        trace_storage_id: undefined,
        artifacts_expire_at_ms: undefined,
      });
    }

    if (expired.length === RUNS_PER_BATCH) {
      await ctx.scheduler.runAfter(0, internal.retention.cleanupExpiredArtifacts, {});
    }
    return { deletedFiles, prunedRuns: expired.length };
  },
});
