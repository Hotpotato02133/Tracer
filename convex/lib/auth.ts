import { ConvexError } from 'convex/values';
import type { GenericDatabaseReader } from 'convex/server';
import type { UserIdentity } from 'convex/server';
import { timingSafeEqualStr } from './crypto';

export type OrgRole = 'owner' | 'admin' | 'member' | 'viewer';

export function normalizeRole(rawRole: unknown): OrgRole | null {
  if (typeof rawRole !== 'string') return null;
  const cleaned = rawRole.replace(/^org:/, '').toLowerCase();
  if (cleaned === 'owner' || cleaned === 'admin' || cleaned === 'member' || cleaned === 'viewer') {
    return cleaned;
  }
  return null;
}

export function verifyWorkerAuth(providedSecret: string): void {
  const expected = process.env.WORKER_SHARED_SECRET ?? '';
  if (!expected || !providedSecret || !timingSafeEqualStr(providedSecret, expected)) {
    throw new ConvexError('Unauthorized worker request');
  }
}

export interface AuthContext {
  auth: {
    getUserIdentity: () => Promise<UserIdentity | null>;
  };
  db: GenericDatabaseReader<Record<string, never>>;
}

export async function requireOrgMember(
  ctx: {
    auth: { getUserIdentity: () => Promise<UserIdentity | null> };
    db: {
      query: (table: string) => {
        withIndex: (
          name: string,
          cb: (q: { eq: (field: string, value: unknown) => { eq: (f: string, v: unknown) => unknown } }) => unknown,
        ) => { first: () => Promise<{ role?: string } | null> };
      };
    };
  },
  orgId: string,
  allowedRoles: readonly OrgRole[],
): Promise<{ userId: string; role: OrgRole }> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new ConvexError('Authentication required');
  }

  const jwtOrgId = (identity as Record<string, unknown>).org_id;
  const jwtRole = normalizeRole((identity as Record<string, unknown>).org_role);
  if (jwtOrgId === orgId && jwtRole && allowedRoles.includes(jwtRole)) {
    return { userId: identity.subject, role: jwtRole };
  }

  const membership = await ctx.db
    .query('org_members')
    .withIndex('by_org_and_user', (q) => q.eq('org_id', orgId).eq('user_id', identity.subject))
    .first();

  const dbRole = normalizeRole(membership?.role);
  if (!dbRole || !allowedRoles.includes(dbRole)) {
    throw new ConvexError('Forbidden: insufficient organization role');
  }

  return { userId: identity.subject, role: dbRole };
}
