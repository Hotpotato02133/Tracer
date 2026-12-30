import { query } from './_generated/server';
import { v } from 'convex/values';
import { requireOrgMember } from './lib/auth';

export const list = query({
  args: { org_id: v.optional(v.id('organizations')) },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];

    let targetOrgId = args.org_id;
    if (!targetOrgId) {
      const jwtOrgId = (identity as Record<string, unknown>).org_id;
      if (typeof jwtOrgId === 'string') {
        targetOrgId = jwtOrgId as never;
      }
    }
    if (!targetOrgId) return [];

    await requireOrgMember(ctx as never, targetOrgId, ['owner', 'admin']);

    return await ctx.db
      .query('audit_logs')
      .withIndex('by_org_created', (q) => q.eq('org_id', targetOrgId!))
      .order('desc')
      .take(50);
  },
});
