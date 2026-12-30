import { v } from 'convex/values';
import { query } from './_generated/server';
import { ANY_ROLE, getActiveOrg, getOrgProject } from './lib/auth';
import { toProject, toSuite } from './lib/views';

export const list = query({
  args: {},
  handler: async (ctx) => {
    const active = await getActiveOrg(ctx, ANY_ROLE);
    if (!active) return [];
    const projects = await ctx.db
      .query('projects')
      .withIndex('by_org_id', (q) => q.eq('org_id', active.org._id))
      .order('desc')
      .collect();
    return projects.map(toProject);
  },
});

export const listSuites = query({
  args: { project_id: v.id('projects') },
  handler: async (ctx, args) => {
    const active = await getActiveOrg(ctx, ANY_ROLE);
    if (!active) return [];
    await getOrgProject(ctx, active.org._id, args.project_id);
    const suites = await ctx.db
      .query('test_suites')
      .withIndex('by_project_id', (q) => q.eq('project_id', args.project_id))
      .order('desc')
      .collect();
    return suites.map(toSuite);
  },
});
