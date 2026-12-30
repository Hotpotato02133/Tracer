import { ConvexError } from 'convex/values';
import type { UserIdentity } from 'convex/server';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { timingSafeEqualStr } from './crypto';

export type OrgRole = 'owner' | 'admin' | 'member' | 'viewer';

export const ANY_ROLE: readonly OrgRole[] = ['owner', 'admin', 'member', 'viewer'];

export interface Caller {
  userId: string;
  /** Clerk's organization ID ('org_...'), not a Convex document ID. */
  clerkOrgId: string | null;
  orgSlug: string | null;
  role: OrgRole | null;
}

export interface ActiveOrg {
  org: Doc<'organizations'>;
  userId: string;
  role: OrgRole;
}

export function normalizeRole(rawRole: unknown): OrgRole | null {
  if (typeof rawRole !== 'string') return null;
  const cleaned = rawRole.replace(/^org:/, '').toLowerCase();
  return ANY_ROLE.find((role) => role === cleaned) ?? null;
}

/**
 * Reads the active organization from either a `convex` JWT template (org_id, org_role, org_slug)
 * or Clerk's session token v2, which nests it as o: { id, rol, slg }.
 */
export function readCaller(identity: UserIdentity): Caller {
  const claims = identity as unknown as Record<string, unknown>;
  const nested = (claims.o ?? {}) as Record<string, unknown>;
  const claim = (flat: string, short: string): string | null => {
    const value = claims[flat] ?? nested[short] ?? claims[`o.${short}`];
    return typeof value === 'string' && value.length > 0 ? value : null;
  };
  return {
    userId: identity.subject,
    clerkOrgId: claim('org_id', 'id'),
    orgSlug: claim('org_slug', 'slg'),
    role: normalizeRole(claim('org_role', 'rol')),
  };
}

export async function getOrgByClerkId(
  ctx: Pick<QueryCtx, 'db'>,
  clerkOrgId: string,
): Promise<Doc<'organizations'> | null> {
  return await ctx.db
    .query('organizations')
    .withIndex('by_clerk_org_id', (q) => q.eq('clerk_org_id', clerkOrgId))
    .unique();
}

/**
 * Resolves the caller's active organization. Returns null while there is nothing to show yet
 * (no organization selected, or not linked yet), and throws if the role is not allowed.
 */
export async function getActiveOrg(
  ctx: Pick<QueryCtx, 'auth' | 'db'>,
  allowedRoles: readonly OrgRole[],
): Promise<ActiveOrg | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new ConvexError('Authentication required');
  }
  const caller = readCaller(identity);
  if (!caller.clerkOrgId) return null;
  if (!caller.role || !allowedRoles.includes(caller.role)) {
    throw new ConvexError(`This page needs one of these roles: ${allowedRoles.join(', ')}`);
  }
  const org = await getOrgByClerkId(ctx, caller.clerkOrgId);
  return org ? { org, userId: caller.userId, role: caller.role } : null;
}

/** Loads a project only if it belongs to the given organization. */
export async function getOrgProject(
  ctx: Pick<QueryCtx, 'db'>,
  orgId: Id<'organizations'>,
  projectId: Id<'projects'>,
): Promise<Doc<'projects'>> {
  const project = await ctx.db.get(projectId);
  if (!project || project.org_id !== orgId) {
    throw new ConvexError('Project not found');
  }
  return project;
}

export function verifyWorkerAuth(providedSecret: string): void {
  const expected = process.env.WORKER_SHARED_SECRET ?? '';
  if (!expected || !timingSafeEqualStr(providedSecret, expected)) {
    throw new ConvexError('Unauthorized worker request');
  }
}
