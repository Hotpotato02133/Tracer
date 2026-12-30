import { internalMutation } from './_generated/server';

export const cleanupExpiredArtifacts = internalMutation({
  args: {},
  handler: async (ctx) => {
    const orgs = await ctx.db.query('organizations').collect();
    let deletedObjects = 0;
    let prunedRuns = 0;

    for (const org of orgs) {
      const cutoffMs = Date.now() - Math.max(1, org.retention_days) * 86_400_000;
      const projects = await ctx.db
        .query('projects')
        .withIndex('by_org_id', (q) => q.eq('org_id', org._id))
        .collect();

      for (const project of projects) {
        const suites = await ctx.db
          .query('test_suites')
          .withIndex('by_project_id', (q) => q.eq('project_id', project._id))
          .collect();

        for (const suite of suites) {
          const runs = await ctx.db
            .query('test_runs')
            .withIndex('by_suite_id', (q) =>
              q.eq('suite_id', suite._id).lt('created_at_ms', cutoffMs),
            )
            .collect();

          for (const run of runs) {
            let touched = false;
            if (run.trace_storage_id) {
              await ctx.storage.delete(run.trace_storage_id);
              deletedObjects += 1;
              touched = true;
            }

            const steps = await ctx.db
              .query('run_steps')
              .withIndex('by_run_id', (q) => q.eq('run_id', run._id))
              .collect();

            for (const step of steps) {
              if (step.screenshot_storage_id) {
                await ctx.storage.delete(step.screenshot_storage_id);
                deletedObjects += 1;
                touched = true;
              }
              if (step.screenshot_storage_id || step.screenshot_url || step.baseline_screenshot_url) {
                await ctx.db.patch(step._id, {
                  screenshot_storage_id: undefined,
                  screenshot_url: undefined,
                  baseline_screenshot_url: undefined,
                });
              }
            }

            if (touched || run.trace_archive_url) {
              await ctx.db.patch(run._id, {
                trace_storage_id: undefined,
                trace_archive_url: undefined,
              });
              prunedRuns += 1;
            }
          }
        }
      }
    }

    return { deletedObjects, prunedRuns };
  },
});
