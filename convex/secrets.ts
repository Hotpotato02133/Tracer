import { ConvexError, v } from 'convex/values';
import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { action, internalMutation, internalQuery, query } from './_generated/server';
import { getActiveOrg, getOrgProject } from './lib/auth';
import { encryptAesGcm } from './lib/crypto';

/** Returns metadata only: ciphertext, iv, and auth_tag never reach the browser. */
export const listMetadata = query({
  args: {},
  handler: async (ctx) => {
    const active = await getActiveOrg(ctx, ['owner', 'admin', 'member']);
    if (!active) return [];
    const rows = await ctx.db
      .query('test_secrets')
      .withIndex('by_org_and_key', (q) => q.eq('org_id', active.org._id))
      .collect();
    return rows.map((s) => ({
      id: s._id,
      key_name: s.key_name,
      key_version: s.key_version,
      updated_at: s.updated_at,
    }));
  },
});

export const authorizeWrite = internalQuery({
  args: { project_id: v.optional(v.id('projects')) },
  handler: async (ctx, args) => {
    const active = await getActiveOrg(ctx, ['owner', 'admin']);
    if (!active) {
      throw new ConvexError('Your organization is not set up yet');
    }
    if (args.project_id) {
      await getOrgProject(ctx, active.org._id, args.project_id);
    }
    return { orgId: active.org._id, userId: active.userId };
  },
});

export const storeEncrypted = internalMutation({
  args: {
    org_id: v.id('organizations'),
    project_id: v.optional(v.id('projects')),
    key_name: v.string(),
    ciphertext: v.string(),
    iv: v.string(),
    auth_tag: v.string(),
    actor_id: v.string(),
  },
  handler: async (ctx, { actor_id, ...secret }) => {
    const candidates = await ctx.db
      .query('test_secrets')
      .withIndex('by_org_and_key', (q) =>
        q.eq('org_id', secret.org_id).eq('key_name', secret.key_name),
      )
      .collect();
    const existing = candidates.find((c) => c.project_id === secret.project_id);
    const key_version = (existing?.key_version ?? 0) + 1;
    const now = Date.now();
    const nowIso = new Date(now).toISOString();

    if (existing) {
      await ctx.db.patch(existing._id, { ...secret, key_version, updated_at: nowIso });
    } else {
      await ctx.db.insert('test_secrets', {
        ...secret,
        key_version,
        created_by: actor_id,
        created_at: nowIso,
        updated_at: nowIso,
      });
    }

    await ctx.db.insert('audit_logs', {
      org_id: secret.org_id,
      actor_id,
      action: existing ? 'secret.rotated' : 'secret.created',
      resource_type: 'test_secret',
      resource_id: secret.key_name,
      metadata: { key_version, project_id: secret.project_id ?? null },
      created_at: nowIso,
      created_at_ms: now,
    });

    return { key_name: secret.key_name, key_version };
  },
});

// An action, because encryption needs real randomness and mutations use a seeded generator
export const upsert = action({
  args: {
    key_name: v.string(),
    value: v.string(),
    project_id: v.optional(v.id('projects')),
  },
  handler: async (ctx, args): Promise<{ key_name: string; key_version: number }> => {
    const { orgId, userId }: { orgId: Id<'organizations'>; userId: string } = await ctx.runQuery(
      internal.secrets.authorizeWrite,
      { project_id: args.project_id },
    );

    const keyName = args.key_name.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    if (!keyName || !args.value) {
      throw new ConvexError('Both a key name and a value are required');
    }
    const encryptionKeyHex = process.env.SECRETS_ENCRYPTION_KEY_HEX;
    if (!encryptionKeyHex) {
      throw new ConvexError('Server encryption key not configured');
    }

    const encrypted = await encryptAesGcm(args.value, encryptionKeyHex, orgId);
    return await ctx.runMutation(internal.secrets.storeEncrypted, {
      ...encrypted,
      org_id: orgId,
      project_id: args.project_id,
      key_name: keyName,
      actor_id: userId,
    });
  },
});
