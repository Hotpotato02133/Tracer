import crypto from 'node:crypto';
import { convexTest } from 'convex-test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decryptSecret } from '../packages/shared/src/security/crypto';
import { api, internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import schema from './schema';

declare global {
  interface ImportMeta {
    glob: (pattern: string) => Record<string, () => Promise<unknown>>;
  }
}

const modules = import.meta.glob('./**/*.*s');
const WORKER_SECRET = 'w'.repeat(32);
const KEY_HEX = 'ab'.repeat(32);
const worker = { worker_secret: WORKER_SECRET, worker_id: 'w1' };
const claimArgs = { ...worker, lease_seconds: 60 };

const setup = () => convexTest(schema, modules);
type Backend = ReturnType<typeof setup>;

function as(t: Backend, orgId: string, role = 'org:admin') {
  return t.withIdentity({ subject: `user-${orgId}`, org_id: orgId, org_role: role });
}

async function createOrg(t: Backend, clerkOrgId: string, suiteCount = 1, quota = 100) {
  const orgId = await as(t, clerkOrgId).mutation(api.organizations.syncCurrent, {});
  return await t.run(async (ctx) => {
    await ctx.db.patch(orgId, { monthly_run_quota: quota });
    const projectId = await ctx.db.insert('projects', {
      org_id: orgId,
      name: clerkOrgId,
      base_url: 'https://example.com',
      repo_full_name: `${clerkOrgId}/web`,
      viewport_width: 1280,
      viewport_height: 720,
      created_at: '',
    });
    for (let i = 0; i < suiteCount; i++) {
      await ctx.db.insert('test_suites', {
        project_id: projectId,
        title: `suite ${i}`,
        natural_language_prompt: '',
        expected_outcome: '',
        max_steps: 5,
        timeout_ms: 60_000,
        is_public_demo: false,
        created_at: '',
      });
    }
    return { orgId, projectId };
  });
}

const enqueue = (t: Backend, clerkOrgId: string) =>
  t.mutation(internal.runs.enqueueFromWebhook, { repo_full_name: `${clerkOrgId}/web`, git_sha: 'abc' });

const recordStep = (t: Backend, runId: Id<'test_runs'>, screenshot?: Id<'_storage'>) =>
  t.mutation(api.runs.recordStep, {
    ...worker,
    run_id: runId,
    step_index: 0,
    action_type: 'goto',
    target_description: 'open',
    status: 'passed',
    ...(screenshot ? { screenshot_storage_id: screenshot } : {}),
    console_errors: [],
    network_failures: [],
  });

const storeFile = (t: Backend) => t.run((ctx) => ctx.storage.store(new Blob(['image'])));

beforeEach(() => {
  vi.stubEnv('WORKER_SHARED_SECRET', WORKER_SECRET);
  vi.stubEnv('SECRETS_ENCRYPTION_KEY_HEX', KEY_HEX);
  vi.stubEnv('GITHUB_WEBHOOK_SECRET', 'gh');
  vi.stubEnv('GITLAB_WEBHOOK_SECRET', 'gl');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('Organizations', () => {
  it('links a Clerk organization once and isolates its data', async () => {
    const t = setup();
    const a = as(t, 'org_a');
    expect(await a.query(api.organizations.workspaceStatus, {})).toBe('needs_setup');
    const { orgId, projectId } = await createOrg(t, 'org_a');
    await createOrg(t, 'org_b');

    expect(await a.query(api.organizations.workspaceStatus, {})).toBe('ready');
    expect(await a.mutation(api.organizations.syncCurrent, {})).toBe(orgId);
    expect((await a.query(api.projects.list, {})).map((p) => p.name)).toEqual(['org_a']);
    await expect(
      as(t, 'org_b').query(api.projects.listSuites, { project_id: projectId }),
    ).rejects.toThrow('Project not found');
  });

  it("reads Clerk's compact session token format", async () => {
    const t = setup();
    await createOrg(t, 'org_a');
    const v2 = t.withIdentity({ subject: 'u', o: { id: 'org_a', rol: 'admin' } });
    expect(await v2.query(api.projects.list, {})).toHaveLength(1);
  });

  it('enforces roles and requires sign-in', async () => {
    const t = setup();
    await createOrg(t, 'org_a');
    await expect(as(t, 'org_a', 'org:member').query(api.auditLogs.list, {})).rejects.toThrow('roles');
    await expect(as(t, 'org_a', 'viewer').query(api.secrets.listMetadata, {})).rejects.toThrow('roles');
    await expect(t.query(api.projects.list, {})).rejects.toThrow('Authentication required');
  });
});

describe('Secrets', () => {
  it('encrypts so the worker can decrypt, rotates, and hides ciphertext', async () => {
    const t = setup();
    const { orgId } = await createOrg(t, 'org_a');
    const a = as(t, 'org_a');
    await a.action(api.secrets.upsert, { key_name: 'my pass', value: 'one' });
    const rotated = await a.action(api.secrets.upsert, { key_name: 'MY_PASS', value: 'two' });
    expect(rotated).toEqual({ key_name: 'MY_PASS', key_version: 2 });

    const listed = await a.query(api.secrets.listMetadata, {});
    expect(listed).toHaveLength(1);
    expect(Object.keys(listed[0]!).sort()).toEqual(['id', 'key_name', 'key_version', 'updated_at']);

    const stored = await t.run((ctx) => ctx.db.query('test_secrets').unique());
    expect(decryptSecret(stored!, KEY_HEX, orgId)).toBe('two');
  });

  it("rejects non-admins and other organizations' projects", async () => {
    const t = setup();
    await createOrg(t, 'org_a');
    const { projectId } = await createOrg(t, 'org_b');
    const secret = { key_name: 'K', value: 'v' };
    await expect(as(t, 'org_a', 'member').action(api.secrets.upsert, secret)).rejects.toThrow('roles');
    await expect(
      as(t, 'org_a').action(api.secrets.upsert, { ...secret, project_id: projectId }),
    ).rejects.toThrow('Project not found');
  });
});

describe('Run queue', () => {
  it('rejects a wrong worker secret', async () => {
    await expect(
      setup().mutation(api.runs.claimNextQueuedRun, { ...claimArgs, worker_secret: 'nope' }),
    ).rejects.toThrow('Unauthorized');
  });

  it('caps each organization without blocking the others', async () => {
    const t = setup();
    await createOrg(t, 'org_a', 30);
    await createOrg(t, 'org_b');
    await enqueue(t, 'org_a');
    const b = await enqueue(t, 'org_b');

    expect(await t.mutation(api.runs.claimNextQueuedRun, claimArgs)).not.toBeNull();
    expect(await t.mutation(api.runs.claimNextQueuedRun, claimArgs)).toEqual({ id: b.runIds[0] });
    expect(await t.mutation(api.runs.claimNextQueuedRun, claimArgs)).toBeNull();
  });

  it('queues only as many runs as the quota allows, and runs all of those', async () => {
    const t = setup();
    await createOrg(t, 'org_a', 5, 3);
    const { runIds, quotaSkipped } = await enqueue(t, 'org_a');
    expect([runIds.length, quotaSkipped]).toEqual([3, 2]);
    expect((await enqueue(t, 'org_a')).runIds).toHaveLength(0);

    for (const run_id of runIds) {
      const { quota } = await t.query(api.runs.getContextForWorker, {
        worker_secret: WORKER_SECRET,
        run_id,
      });
      expect(quota.allowed).toBe(true);
    }

    await t.run((ctx) => ctx.db.patch(runIds[0]!, { status: 'cancelled' }));
    expect((await enqueue(t, 'org_a')).runIds).toHaveLength(1);
  });

  it('retries stalled runs from a clean slate, then gives up', async () => {
    const t = setup();
    await createOrg(t, 'org_a');
    const runId = (await enqueue(t, 'org_a')).runIds[0]!;

    for (let attempt = 1; attempt <= 3; attempt++) {
      expect(await t.mutation(api.runs.claimNextQueuedRun, claimArgs)).toEqual({ id: runId });
      expect(await t.run((ctx) => ctx.db.query('run_steps').collect())).toHaveLength(0);
      await recordStep(t, runId);
      await t.run((ctx) => ctx.db.patch(runId, { lease_expires_at: 0 }));
      await t.mutation(internal.runs.reapStalledRuns, {});
    }
    expect((await t.run((ctx) => ctx.db.get(runId)))?.status).toBe('error');
  });

  it('rejects writes from a worker that lost the run', async () => {
    const t = setup();
    await createOrg(t, 'org_a');
    const runId = (await enqueue(t, 'org_a')).runIds[0]!;
    await t.mutation(api.runs.claimNextQueuedRun, { ...claimArgs, worker_id: 'w2' });
    await expect(recordStep(t, runId)).rejects.toThrow('no longer leased');
    await expect(
      t.mutation(api.runs.finalize, { ...worker, run_id: runId, status: 'passed' }),
    ).rejects.toThrow('no longer leased');
  });
});

describe('Outbound webhooks', () => {
  it('queues a delivery when a run completes and drops settled ones from the queue', async () => {
    const t = setup();
    const { projectId } = await createOrg(t, 'org_a');
    await t.run((ctx) => ctx.db.patch(projectId, { webhook_url: 'https://example.com/hook' }));
    const runId = (await enqueue(t, 'org_a')).runIds[0]!;
    await t.mutation(api.runs.claimNextQueuedRun, claimArgs);
    await t.mutation(api.runs.finalize, { ...worker, run_id: runId, status: 'passed' });

    const pending = () =>
      t.query(api.webhooks.listPendingForWorker, { worker_secret: WORKER_SECRET });
    const [delivery] = await pending();
    expect(delivery).toMatchObject({
      target_url: 'https://example.com/hook',
      payload: { run_id: runId, status: 'passed', git_sha: 'abc' },
    });
    await t.mutation(api.webhooks.markDeliveredForWorker, {
      worker_secret: WORKER_SECRET,
      delivery_id: delivery!.id,
      attempt_count: 1,
    });
    expect(await pending()).toEqual([]);
  });
});

describe('Artifact retention', () => {
  it('deletes files after the retention period, even for runs without a trace', async () => {
    vi.useFakeTimers();
    const t = setup();
    await createOrg(t, 'org_a');
    const runId = (await enqueue(t, 'org_a')).runIds[0]!;
    await t.mutation(api.runs.claimNextQueuedRun, claimArgs);
    const file = await storeFile(t);
    await recordStep(t, runId, file);
    await t.mutation(api.runs.finalize, { ...worker, run_id: runId, status: 'error' });

    const cleanup = () => t.mutation(internal.retention.cleanupExpiredArtifacts, {});
    expect(await cleanup()).toEqual({ deletedFiles: 0, prunedRuns: 0 });
    vi.setSystemTime(Date.now() + 8 * 86_400_000);
    expect(await cleanup()).toEqual({ deletedFiles: 1, prunedRuns: 1 });
    expect(await cleanup()).toEqual({ deletedFiles: 0, prunedRuns: 0 });
  });
});

describe('Inbound PR webhooks', () => {
  const github = {
    action: 'opened',
    repository: { full_name: 'org_a/web' },
    pull_request: { number: 1, head: { sha: 'abc' } },
  };
  const gitlab = (action: string, extra = {}) => ({
    project: { path_with_namespace: 'org_a/web' },
    object_attributes: { action, iid: 2, last_commit: { id: 'def' }, ...extra },
  });
  const post = async (t: Backend, body: unknown, headers: Record<string, string>) => {
    const res = await t.fetch('/webhooks/pr', { method: 'POST', body: JSON.stringify(body), headers });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };

  it('verifies GitHub signatures', async () => {
    const t = setup();
    await createOrg(t, 'org_a');
    const signature = crypto.createHmac('sha256', 'gh').update(JSON.stringify(github)).digest('hex');
    const ok = await post(t, github, { 'x-hub-signature-256': `sha256=${signature}` });
    expect(ok).toMatchObject({ status: 202, body: { enqueued: 1 } });
    expect((await post(t, github, { 'x-hub-signature-256': 'sha256=bad' })).status).toBe(401);
  });

  it('runs on GitLab opens and pushes but not on label edits', async () => {
    const t = setup();
    await createOrg(t, 'org_a');
    const headers = { 'x-gitlab-token': 'gl' };
    expect((await post(t, gitlab('open'), headers)).body.enqueued).toBe(1);
    expect((await post(t, gitlab('update', { oldrev: 'abc' }), headers)).body.enqueued).toBe(1);
    expect((await post(t, gitlab('update'), headers)).body).toEqual({ ignored: true });
    expect((await post(t, gitlab('open'), { 'x-gitlab-token': 'no' })).status).toBe(401);
  });
});

describe('Public demo', () => {
  it('serves the seeded run to visitors with nulls for empty fields', async () => {
    const t = setup();
    await t.mutation(internal.seed.seedDemo, {});
    const demo = await t.query(api.runs.getPublicDemoSandbox, {});
    expect(demo?.steps).toHaveLength(3);
    expect(demo?.steps[2]).toMatchObject({ resolved_selector: null, screenshot_url: null });
    expect(demo?.run).not.toHaveProperty('worker_id');
  });
});
