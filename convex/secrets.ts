import { action, internalMutation, query } from './_generated/server';
import { internal } from './_generated/api';
import { ConvexError, v } from 'convex/values';
import { normalizeRole, requireOrgMember } from './lib/auth';
import { encryptAesGcm } from './lib/crypto';

/**
 * Returns secret metadata only — NEVER exposes ciphertext, iv, or auth_tag to the browser.
 */
export const listMetadata = query({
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

    await requireOrgMember(ctx as never, targetOrgId, ['owner', 'admin', 'member']);

    const rows = await ctx.db
      .query('test_secrets')
      .withIndex('by_org_id', (q) => q.eq('org_id', targetOrgId!))
      .collect();

    return rows
      .map((s) => ({
        _id: s._id,
        id: s._id,
        key_name: s.key_name,
        key_version: s.key_version,
        updated_at: s.updated_at,
      }))
      .sort((a, b) => a.key_name.localeCompare(b.key_name));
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
  handler: async (ctx, args) => {
    const candidates = await ctx.db
      .query('test_secrets')
      .withIndex('by_org_and_key', (q) =>
        q.eq('org_id', args.org_id).eq('key_name', args.key_name),
      )
      .collect();

    const existing = candidates.find((c) => c.project_id === args.project_id);
    const nextVersion = existing ? existing.key_version + 1 : 1;
    const nowIso = new Date().toISOString();

    if (existing) {
      await ctx.db.patch(existing._id, {
        ciphertext: args.ciphertext,
        iv: args.iv,
        auth_tag: args.auth_tag,
        key_version: nextVersion,
        updated_at: nowIso,
      });
    } else {
      await ctx.db.insert('test_secrets', {
        org_id: args.org_id,
        project_id: args.project_id,
        key_name: args.key_name,
        ciphertext: args.ciphertext,
        iv: args.iv,
        auth_tag: args.auth_tag,
        key_version: nextVersion,
        created_by: args.actor_id,
        created_at: nowIso,
        updated_at: nowIso,
      });
    }

    await ctx.db.insert('audit_logs', {
      org_id: args.org_id,
      actor_id: args.actor_id,
      action: existing ? 'secret.rotated' : 'secret.created',
      resource_type: 'test_secret',
      resource_id: args.key_name,
      metadata: { key_version: nextVersion, project_id: args.project_id ?? null },
      created_at: nowIso,
      created_at_ms: Date.now(),
    });

    return { ok: true, key_name: args.key_name, key_version: nextVersion };
  },
});

export const upsert = action({
  args: {
    key_name: v.string(),
    value: v.string(),
    project_id: v.optional(v.id('projects')),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{ ok: boolean; key_name: string; key_version: number }> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new ConvexError('Authentication required');
    }

    const orgId = (identity as Record<string, unknown>).org_id;
    const role = normalizeRole((identity as Record<string, unknown>).org_role);
    if (typeof orgId !== 'string' || !orgId) {
      throw new ConvexError('Missing org_id claim in JWT');
    }
    if (role !== 'owner' && role !== 'admin') {
      throw new ConvexError('Forbidden: owner or admin role required');
    }

    const encryptionKeyHex = process.env.SECRETS_ENCRYPTION_KEY_HEX;
    if (!encryptionKeyHex) {
      throw new ConvexError('Server encryption key not configured');
    }

    const keyName = args.key_name.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    if (!keyName || !args.value) {
      throw new ConvexError('key_name and value are required');
    }

    const encrypted = await encryptAesGcm(args.value, encryptionKeyHex, orgId);

    return await ctx.runMutation(internal.secrets.storeEncrypted, {
      org_id: orgId as never,
      project_id: args.project_id,
      key_name: keyName,
      ciphertext: encrypted.ciphertext,
      iv: encrypted.iv,
      auth_tag: encrypted.auth_tag,
      actor_id: identity.subject,
    });
  },
});
