import { ConvexError, v } from 'convex/values';
import type { WithoutSystemFields } from 'convex/server';
import type { Doc, Id } from './_generated/dataModel';
import { internalMutation, mutation, query, type MutationCtx } from './_generated/server';
import { verifyWorkerAuth } from './lib/auth';
import { deleteFile } from './lib/files';
import { getQuota } from './lib/quota';
import { toProject, toRun, toStep, toSuite } from './lib/views';
import schema from './schema';

const DAY_MS = 86_400_000;
/** A run whose worker keeps dying is given up on, rather than retried forever. */
const MAX_ATTEMPTS = 3;

type FinalStatus = 'passed' | 'failed' | 'error' | 'cancelled';

export const getPublicDemoSandbox = query({
  args: {},
  handler: async (ctx) => {
    const suite = await ctx.db
      .query('test_suites')
      .withIndex('by_public_demo', (q) => q.eq('is_public_demo', true))
      .first();
    if (!suite) return null;

    const run = await ctx.db
      .query('test_runs')
      .withIndex('by_suite_id', (q) => q.eq('suite_id', suite._id))
      .order('desc')
      .first();
    const steps = run
      ? await ctx.db
          .query('run_steps')
          .withIndex('by_run_id', (q) => q.eq('run_id', run._id))
          .collect()
      : [];

    return {
      suite: toSuite(suite),
      run: run ? toRun(run) : null,
      steps: await Promise.all(steps.map((step) => toStep(ctx, step))),
    };
  },
});

/** Loads a run, but only while the given worker still holds its lease. */
async function getLeasedRun(
  ctx: Pick<MutationCtx, 'db'>,
  runId: Id<'test_runs'>,
  workerId: string,
): Promise<Doc<'test_runs'>> {
  const run = await ctx.db.get(runId);
  if (!run || run.status !== 'running' || run.worker_id !== workerId) {
    throw new ConvexError(`Run ${runId} is no longer leased by worker ${workerId}`);
  }
  return run;
}

/** Saves a run's final state and queues the project's outbound webhook, if it has one. */
async function completeRun(
  ctx: MutationCtx,
  run: Doc<'test_runs'>,
  result: Partial<WithoutSystemFields<Doc<'test_runs'>>> & { status: FinalStatus },
): Promise<void> {
  const now = Date.now();
  const completedAt = new Date(now).toISOString();
  await ctx.db.patch(run._id, {
    ...result,
    lease_expires_at: undefined,
    completed_at: completedAt,
  });

  const suite = await ctx.db.get(run.suite_id);
  const project = suite && (await ctx.db.get(suite.project_id));
  if (!project?.webhook_url) return;

  await ctx.db.insert('webhook_deliveries', {
    org_id: run.org_id,
    run_id: run._id,
    target_url: project.webhook_url,
    event_type: 'run.completed',
    payload: {
      run_id: run._id,
      suite_id: run.suite_id,
      project_id: project._id,
      status: result.status,
      overall_eval_score: result.overall_eval_score ?? null,
      git_sha: run.git_sha ?? null,
      pr_number: run.pr_number ?? null,
      completed_at: completedAt,
    },
    attempt_count: 0,
    max_attempts: 5,
    next_attempt_at_ms: now,
    created_at: completedAt,
  });
}

export const claimNextQueuedRun = mutation({
  args: {
    worker_secret: v.string(),
    worker_id: v.string(),
    lease_seconds: v.number(),
  },
  handler: async (ctx, args) => {
    verifyWorkerAuth(args.worker_secret);

    // Skip whole organizations that are at their limit, so they cannot block others' runs
    const orgCanRun = new Map<Id<'organizations'>, boolean>();
    const queued = ctx.db
      .query('test_runs')
      .withIndex('by_status_created', (q) => q.eq('status', 'queued'));

    for await (const run of queued) {
      let canRun = orgCanRun.get(run.org_id);
      const org = canRun === false ? null : await ctx.db.get(run.org_id);
      if (org && canRun === undefined) {
        const running = await ctx.db
          .query('test_runs')
          .withIndex('by_org_status', (q) => q.eq('org_id', org._id).eq('status', 'running'))
          .take(org.max_concurrent_runs);
        canRun = running.length < org.max_concurrent_runs;
      }
      orgCanRun.set(run.org_id, canRun ?? false);
      if (!org || !canRun) continue;

      // Discard what a previous worker left behind before its lease expired
      const staleSteps = await ctx.db
        .query('run_steps')
        .withIndex('by_run_id', (q) => q.eq('run_id', run._id))
        .collect();
      for (const step of staleSteps) {
        await deleteFile(ctx, step.screenshot_storage_id);
        await ctx.db.delete(step._id);
      }

      const now = Date.now();
      await ctx.db.patch(run._id, {
        status: 'running',
        worker_id: args.worker_id,
        attempts: (run.attempts ?? 0) + 1,
        started_at: new Date(now).toISOString(),
        lease_expires_at: now + args.lease_seconds * 1000,
        artifacts_expire_at_ms: now + Math.max(1, org.retention_days) * DAY_MS,
      });
      return { id: run._id };
    }

    return null;
  },
});

export const renewLease = mutation({
  args: {
    worker_secret: v.string(),
    run_id: v.id('test_runs'),
    worker_id: v.string(),
    lease_seconds: v.number(),
  },
  handler: async (ctx, args) => {
    verifyWorkerAuth(args.worker_secret);
    const run = await getLeasedRun(ctx, args.run_id, args.worker_id);
    await ctx.db.patch(run._id, { lease_expires_at: Date.now() + args.lease_seconds * 1000 });
  },
});

export const finalize = mutation({
  args: {
    worker_secret: v.string(),
    run_id: v.id('test_runs'),
    worker_id: v.string(),
    status: v.union(
      v.literal('passed'),
      v.literal('failed'),
      v.literal('error'),
      v.literal('cancelled'),
    ),
    overall_eval_score: v.optional(v.number()),
    ai_summary: v.optional(v.string()),
    duration_ms: v.optional(v.number()),
    trace_storage_id: v.optional(v.id('_storage')),
  },
  handler: async (ctx, { worker_secret, run_id, worker_id, ...result }) => {
    verifyWorkerAuth(worker_secret);
    await completeRun(ctx, await getLeasedRun(ctx, run_id, worker_id), result);
  },
});

export const getContextForWorker = query({
  args: {
    worker_secret: v.string(),
    run_id: v.id('test_runs'),
  },
  handler: async (ctx, args) => {
    verifyWorkerAuth(args.worker_secret);
    const run = await ctx.db.get(args.run_id);
    const suite = run && (await ctx.db.get(run.suite_id));
    const project = suite && (await ctx.db.get(suite.project_id));
    const org = run && (await ctx.db.get(run.org_id));
    if (!run || !suite || !project || !org) {
      throw new ConvexError(`Run ${args.run_id} or its project no longer exists`);
    }

    const secrets = await ctx.db
      .query('test_secrets')
      .withIndex('by_org_and_key', (q) => q.eq('org_id', org._id))
      .collect();

    const quota = await getQuota(ctx, org, run);

    const baselineRun = await ctx.db
      .query('test_runs')
      .withIndex('by_suite_status', (q) => q.eq('suite_id', suite._id).eq('status', 'passed'))
      .order('desc')
      .first();
    const baselineSteps = baselineRun
      ? await ctx.db
          .query('run_steps')
          .withIndex('by_run_id', (q) => q.eq('run_id', baselineRun._id))
          .collect()
      : [];
    const baselines = [];
    for (const step of baselineSteps) {
      if (!step.screenshot_storage_id) continue;
      const url = await ctx.storage.getUrl(step.screenshot_storage_id);
      if (url) {
        baselines.push({ step_index: step.step_index, storage_id: step.screenshot_storage_id, url });
      }
    }

    return {
      suite: toSuite(suite),
      project: toProject(project),
      secrets: secrets
        .filter((s) => s.project_id === undefined || s.project_id === project._id)
        .map((s) => ({
          org_id: s.org_id,
          project_id: s.project_id ?? null,
          key_name: s.key_name,
          ciphertext: s.ciphertext,
          iv: s.iv,
          auth_tag: s.auth_tag,
        })),
      quota: {
        allowed: quota.remaining > 0,
        used: quota.used,
        limit: org.monthly_run_quota,
      },
      baselines,
    };
  },
});

const stepFields = schema.tables.run_steps.validator.fields;

export const recordStep = mutation({
  args: {
    worker_secret: v.string(),
    worker_id: v.string(),
    run_id: stepFields.run_id,
    step_index: stepFields.step_index,
    action_type: stepFields.action_type,
    target_description: stepFields.target_description,
    resolved_selector: stepFields.resolved_selector,
    status: stepFields.status,
    eval_reasoning: stepFields.eval_reasoning,
    screenshot_storage_id: stepFields.screenshot_storage_id,
    baseline_storage_id: stepFields.baseline_storage_id,
    pixel_diff_ratio: stepFields.pixel_diff_ratio,
    console_errors: stepFields.console_errors,
    network_failures: stepFields.network_failures,
    duration_ms: stepFields.duration_ms,
  },
  handler: async (ctx, { worker_secret, worker_id, ...step }) => {
    verifyWorkerAuth(worker_secret);
    await getLeasedRun(ctx, step.run_id, worker_id);
    await ctx.db.insert('run_steps', { ...step, created_at: new Date().toISOString() });
  },
});

export const reapStalledRuns = internalMutation({
  args: {},
  handler: async (ctx) => {
    const running = await ctx.db
      .query('test_runs')
      .withIndex('by_status_created', (q) => q.eq('status', 'running'))
      .collect();

    let reaped = 0;
    for (const run of running) {
      if (run.lease_expires_at !== undefined && run.lease_expires_at >= Date.now()) continue;
      if ((run.attempts ?? 0) >= MAX_ATTEMPTS) {
        await completeRun(ctx, run, {
          status: 'error',
          ai_summary: `Gave up after ${MAX_ATTEMPTS} attempts: the worker stopped responding each time.`,
        });
      } else {
        await ctx.db.patch(run._id, {
          status: 'queued',
          worker_id: undefined,
          lease_expires_at: undefined,
        });
      }
      reaped += 1;
    }
    return reaped;
  },
});

export const enqueueFromWebhook = internalMutation({
  args: {
    repo_full_name: v.string(),
    git_sha: v.string(),
    pr_number: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const projects = await ctx.db
      .query('projects')
      .withIndex('by_repo_full_name', (q) => q.eq('repo_full_name', args.repo_full_name))
      .collect();

    const runIds: Id<'test_runs'>[] = [];
    let quotaSkipped = 0;

    for (const project of projects) {
      const org = await ctx.db.get(project.org_id);
      if (!org) continue;
      const suites = await ctx.db
        .query('test_suites')
        .withIndex('by_project_id', (q) => q.eq('project_id', project._id))
        .collect();

      const { remaining } = await getQuota(ctx, org);
      quotaSkipped += Math.max(0, suites.length - remaining);

      const now = Date.now();
      for (const suite of suites.slice(0, remaining)) {
        runIds.push(
          await ctx.db.insert('test_runs', {
            org_id: org._id,
            suite_id: suite._id,
            status: 'queued',
            trigger_source: 'webhook',
            git_sha: args.git_sha,
            pr_number: args.pr_number,
            created_at: new Date(now).toISOString(),
            created_at_ms: now,
          }),
        );
      }
    }

    return { runIds, quotaSkipped };
  },
});
