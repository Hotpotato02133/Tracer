import { ConvexError } from 'convex/values';
import { mutation, query } from './_generated/server';
import { getOrgByClerkId, readCaller } from './lib/auth';

/** Tells the web app whether the signed-in user's Clerk organization is ready to use. */
export const workspaceStatus = query({
  args: {},
  handler: async (ctx): Promise<'signed_out' | 'no_org' | 'needs_setup' | 'ready'> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return 'signed_out';
    const { clerkOrgId } = readCaller(identity);
    if (!clerkOrgId) return 'no_org';
    return (await getOrgByClerkId(ctx, clerkOrgId)) ? 'ready' : 'needs_setup';
  },
});

/** Links the caller's active Clerk organization to a Tracer organization on the free plan. */
export const syncCurrent = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new ConvexError('Authentication required');
    }
    const caller = readCaller(identity);
    if (!caller.clerkOrgId || !caller.role) {
      throw new ConvexError('Select an organization first');
    }

    const existing = await getOrgByClerkId(ctx, caller.clerkOrgId);
    if (existing) return existing._id;

    const now = Date.now();
    const orgId = await ctx.db.insert('organizations', {
      clerk_org_id: caller.clerkOrgId,
      name: caller.orgSlug ?? caller.clerkOrgId,
      slug: caller.clerkOrgId,
      plan_tier: 'free',
      max_concurrent_runs: 1,
      monthly_run_quota: 100,
      retention_days: 7,
      created_at: new Date(now).toISOString(),
    });
    await ctx.db.insert('audit_logs', {
      org_id: orgId,
      actor_id: caller.userId,
      action: 'organization.created',
      resource_type: 'organization',
      resource_id: caller.clerkOrgId,
      metadata: {},
      created_at: new Date(now).toISOString(),
      created_at_ms: now,
    });
    return orgId;
  },
});
