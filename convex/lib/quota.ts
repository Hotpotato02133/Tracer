import type { Doc } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';

export function startOfCurrentMonthMs(): number {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
}

/**
 * Counts an organization's runs this month. Cancelled runs are free. With `before`, counts only
 * runs queued ahead of that one, so a run within quota is not pushed out by later ones.
 */
export async function getQuota(
  ctx: Pick<QueryCtx, 'db'>,
  org: Doc<'organizations'>,
  before?: Doc<'test_runs'>,
): Promise<{ used: number; remaining: number }> {
  let used = 0;
  // The index orders ties on created_at_ms by creation time, so the count is deterministic
  const runs = ctx.db
    .query('test_runs')
    .withIndex('by_org_created', (q) =>
      q.eq('org_id', org._id).gte('created_at_ms', startOfCurrentMonthMs()),
    );
  for await (const run of runs) {
    if (run._id === before?._id || used >= org.monthly_run_quota) break;
    if (run.status !== 'cancelled') used += 1;
  }
  return { used, remaining: Math.max(0, org.monthly_run_quota - used) };
}
