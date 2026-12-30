import { query } from './_generated/server';
import { getActiveOrg } from './lib/auth';
import { toAuditLog } from './lib/views';

export const list = query({
  args: {},
  handler: async (ctx) => {
    const active = await getActiveOrg(ctx, ['owner', 'admin']);
    if (!active) return [];
    const logs = await ctx.db
      .query('audit_logs')
      .withIndex('by_org_created', (q) => q.eq('org_id', active.org._id))
      .order('desc')
      .take(50);
    return logs.map(toAuditLog);
  },
});
