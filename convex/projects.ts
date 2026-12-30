import { query } from './_generated/server';
import { v } from 'convex/values';
import { normalizeRole, requireOrgMember } from './lib/auth';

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

    if (targetOrgId) {
      await requireOrgMember(ctx as never, targetOrgId, ['owner', 'admin', 'member', 'viewer']);
      return await ctx.db
        .query('projects')
        .withIndex('by_org_id', (q) => q.eq('org_id', targetOrgId!))
        .collect();
    }

    // Fallback: look up memberships by user_id
    const memberships = await ctx.db
      .query('org_members')
      .withIndex('by_user_id', (q) => q.eq('user_id', identity.subject))
      .collect();

    const results = [];
    for (const m of memberships) {
      if (!normalizeRole(m.role)) continue;
      const orgProjects = await ctx.db
        .query('projects')
        .withIndex('by_org_id', (q) => q.eq('org_id', m.org_id))
        .collect();
      results.push(...orgProjects);
    }
    return results;
  },
});

export const listByProject = query({
  args: { project_id: v.id('projects') },
  handler: async (ctx, args) => {
    const project = await ctx.db.get(args.project_id);
    if (!project) return [];
    await requireOrgMember(ctx as never, project.org_id, ['owner', 'admin', 'member', 'viewer']);
    return await ctx.db
      .query('test_suites')
      .withIndex('by_project_id', (q) => q.eq('project_id', args.project_id))
      .collect();
  },
});
