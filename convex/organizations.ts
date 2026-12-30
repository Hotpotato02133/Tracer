import { query } from './_generated/server';
import { v } from 'convex/values';
import { requireOrgMember } from './lib/auth';

export function startOfCurrentMonthMs(): number {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
}

export const getBySlug = query({
  args: { slug: v.string() },
  handler: async (ctx, args) => {
    const org = await ctx.db
      .query('organizations')
      .withIndex('by_slug', (q) => q.eq('slug', args.slug))
      .unique();
    if (!org) return null;
    await requireOrgMember(ctx as never, org._id, ['owner', 'admin', 'member', 'viewer']);
    return org;
  },
});

export const getQuota = query({
  args: { org_id: v.id('organizations') },
  handler: async (ctx, args) => {
    await requireOrgMember(ctx as never, args.org_id, ['owner', 'admin', 'member', 'viewer']);
    const org = await ctx.db.get(args.org_id);
    if (!org) return null;

    const projects = await ctx.db
      .query('projects')
      .withIndex('by_org_id', (q) => q.eq('org_id', args.org_id))
      .collect();

    const monthStart = startOfCurrentMonthMs();
    let usedThisMonth = 0;

    for (const project of projects) {
      const suites = await ctx.db
        .query('test_suites')
        .withIndex('by_project_id', (q) => q.eq('project_id', project._id))
        .collect();

      for (const suite of suites) {
        const runs = await ctx.db
          .query('test_runs')
          .withIndex('by_suite_id', (q) =>
            q.eq('suite_id', suite._id).gte('created_at_ms', monthStart),
          )
          .collect();
        usedThisMonth += runs.length;
      }
    }

    return {
      allowed: usedThisMonth < org.monthly_run_quota,
      used_this_month: usedThisMonth,
      monthly_limit: org.monthly_run_quota,
    };
  },
});
