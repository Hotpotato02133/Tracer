import { mutation, query, internalMutation } from './_generated/server';
import { ConvexError, v } from 'convex/values';
import { verifyWorkerAuth } from './lib/auth';
import { startOfCurrentMonthMs } from './organizations';

export const getPublicDemoSandbox = query({
  args: {},
  handler: async (ctx) => {
    const suite = await ctx.db
      .query('test_suites')
      .withIndex('by_public_demo', (q) => q.eq('is_public_demo', true))
      .first();

    if (!suite) return null;

    const runs = await ctx.db
      .query('test_runs')
      .withIndex('by_suite_id', (q) => q.eq('suite_id', suite._id))
      .order('desc')
      .take(1);

    const run = runs[0] ?? null;
    const steps = run
      ? await ctx.db
          .query('run_steps')
          .withIndex('by_run_id', (q) => q.eq('run_id', run._id))
          .order('asc')
          .collect()
      : [];

    return { suite, run, steps };
  },
});

export const claimNextQueuedRun = mutation({
  args: {
    worker_secret: v.string(),
    worker_id: v.string(),
    lease_seconds: v.number(),
  },
  handler: async (ctx, args) => {
    verifyWorkerAuth(args.worker_secret);

    const queuedRuns = await ctx.db
      .query('test_runs')
      .withIndex('by_status_created', (q) => q.eq('status', 'queued'))
      .order('asc')
      .take(25);

    for (const run of queuedRuns) {
      const suite = await ctx.db.get(run.suite_id);
      if (!suite) continue;
      const project = await ctx.db.get(suite.project_id);
      if (!project) continue;
      const org = await ctx.db.get(project.org_id);
      if (!org) continue;

      // Count currently running runs for this org
      const runningRuns = await ctx.db
        .query('test_runs')
        .withIndex('by_status_created', (q) => q.eq('status', 'running'))
        .collect();

      let orgRunningCount = 0;
      for (const r of runningRuns) {
        const s = await ctx.db.get(r.suite_id);
        if (!s) continue;
        const p = await ctx.db.get(s.project_id);
        if (p && p.org_id === org._id) {
          orgRunningCount += 1;
        }
      }

      if (orgRunningCount >= org.max_concurrent_runs) {
        continue;
      }

      const nowIso = new Date().toISOString();
      const leaseExpiresAt = Date.now() + Math.max(15, args.lease_seconds) * 1000;

      await ctx.db.patch(run._id, {
        status: 'running',
        worker_id: args.worker_id,
        started_at: run.started_at ?? nowIso,
        lease_expires_at: leaseExpiresAt,
      });

      return await ctx.db.get(run._id);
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
    const run = await ctx.db.get(args.run_id);
    if (!run || run.status !== 'running' || run.worker_id !== args.worker_id) {
      return { renewed: false };
    }
    await ctx.db.patch(run._id, {
      lease_expires_at: Date.now() + Math.max(15, args.lease_seconds) * 1000,
    });
    return { renewed: true };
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
    trace_archive_url: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    verifyWorkerAuth(args.worker_secret);
    const run = await ctx.db.get(args.run_id);
    if (!run || run.status !== 'running' || run.worker_id !== args.worker_id) {
      throw new ConvexError(`Run ${args.run_id} is no longer leased by worker ${args.worker_id}`);
    }

    await ctx.db.patch(run._id, {
      status: args.status,
      overall_eval_score: args.overall_eval_score,
      ai_summary: args.ai_summary,
      duration_ms: args.duration_ms,
      trace_storage_id: args.trace_storage_id,
      trace_archive_url: args.trace_archive_url,
      lease_expires_at: undefined,
      completed_at: new Date().toISOString(),
    });
    return { ok: true };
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
    if (!run) throw new ConvexError(`Run ${args.run_id} not found`);

    const suite = await ctx.db.get(run.suite_id);
    if (!suite) throw new ConvexError(`Suite ${run.suite_id} not found`);

    const project = await ctx.db.get(suite.project_id);
    if (!project) throw new ConvexError(`Project ${suite.project_id} not found`);

    const organization = await ctx.db.get(project.org_id);
    if (!organization) throw new ConvexError(`Organization ${project.org_id} not found`);

    const orgSecrets = await ctx.db
      .query('test_secrets')
      .withIndex('by_org_id', (q) => q.eq('org_id', organization._id))
      .collect();

    const secrets = orgSecrets.filter(
      (s) => s.project_id === undefined || s.project_id === project._id,
    );

    // Check monthly quota
    const projects = await ctx.db
      .query('projects')
      .withIndex('by_org_id', (q) => q.eq('org_id', organization._id))
      .collect();
    const monthStart = startOfCurrentMonthMs();
    let usedThisMonth = 0;
    for (const p of projects) {
      const suites = await ctx.db
        .query('test_suites')
        .withIndex('by_project_id', (q) => q.eq('project_id', p._id))
        .collect();
      for (const s of suites) {
        const rs = await ctx.db
          .query('test_runs')
          .withIndex('by_suite_id', (q) =>
            q.eq('suite_id', s._id).gte('created_at_ms', monthStart),
          )
          .collect();
        usedThisMonth += rs.length;
      }
    }

    // Fetch latest passing run baseline screenshot URLs
    const passedRuns = await ctx.db
      .query('test_runs')
      .withIndex('by_suite_id', (q) => q.eq('suite_id', suite._id))
      .order('desc')
      .take(10);
    const baselineRun = passedRuns.find((r) => r.status === 'passed' && r._id !== run._id);
    const baselineSteps = baselineRun
      ? await ctx.db
          .query('run_steps')
          .withIndex('by_run_id', (q) => q.eq('run_id', baselineRun._id))
          .collect()
      : [];

    const baselineByStep: Record<number, string> = {};
    for (const s of baselineSteps) {
      if (s.screenshot_url) {
        baselineByStep[s.step_index] = s.screenshot_url;
      }
    }

    return {
      run,
      suite,
      project,
      organization,
      secrets,
      quota: {
        allowed: usedThisMonth <= organization.monthly_run_quota,
        used_this_month: usedThisMonth,
        monthly_limit: organization.monthly_run_quota,
      },
      baselineByStep,
    };
  },
});

export const recordStep = mutation({
  args: {
    worker_secret: v.string(),
    run_id: v.id('test_runs'),
    step_index: v.number(),
    action_type: v.union(
      v.literal('goto'),
      v.literal('click'),
      v.literal('fill'),
      v.literal('wait_for'),
      v.literal('assert_visual'),
    ),
    target_description: v.string(),
    resolved_selector: v.optional(v.string()),
    status: v.union(
      v.literal('passed'),
      v.literal('failed'),
      v.literal('healed'),
      v.literal('skipped'),
    ),
    eval_reasoning: v.optional(v.string()),
    screenshot_storage_id: v.optional(v.id('_storage')),
    screenshot_url: v.optional(v.string()),
    baseline_screenshot_url: v.optional(v.string()),
    pixel_diff_ratio: v.optional(v.number()),
    console_errors: v.array(v.any()),
    network_failures: v.array(v.any()),
    dom_diff_snippet: v.optional(v.string()),
    duration_ms: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    verifyWorkerAuth(args.worker_secret);
    const { worker_secret: _secret, ...fields } = args;
    return await ctx.db.insert('run_steps', {
      ...fields,
      created_at: new Date().toISOString(),
    });
  },
});

export const reapStalledRunsInternal = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const running = await ctx.db
      .query('test_runs')
      .withIndex('by_status_created', (q) => q.eq('status', 'running'))
      .collect();

    let reaped = 0;
    for (const run of running) {
      if (run.lease_expires_at !== undefined && run.lease_expires_at < now) {
        await ctx.db.patch(run._id, {
          status: 'queued',
          worker_id: undefined,
          lease_expires_at: undefined,
        });
        reaped += 1;
      }
    }
    return reaped;
  },
});

export const reapStalledRunsForWorker = mutation({
  args: { worker_secret: v.string() },
  handler: async (ctx, args) => {
    verifyWorkerAuth(args.worker_secret);
    const now = Date.now();
    const running = await ctx.db
      .query('test_runs')
      .withIndex('by_status_created', (q) => q.eq('status', 'running'))
      .collect();

    let reaped = 0;
    for (const run of running) {
      if (run.lease_expires_at !== undefined && run.lease_expires_at < now) {
        await ctx.db.patch(run._id, {
          status: 'queued',
          worker_id: undefined,
          lease_expires_at: undefined,
        });
        reaped += 1;
      }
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

    const runIds: string[] = [];
    const monthStart = startOfCurrentMonthMs();

    for (const project of projects) {
      const org = await ctx.db.get(project.org_id);
      if (!org) continue;

      const orgProjects = await ctx.db
        .query('projects')
        .withIndex('by_org_id', (q) => q.eq('org_id', org._id))
        .collect();
      let used = 0;
      for (const p of orgProjects) {
        const suites = await ctx.db
          .query('test_suites')
          .withIndex('by_project_id', (q) => q.eq('project_id', p._id))
          .collect();
        for (const s of suites) {
          const rs = await ctx.db
            .query('test_runs')
            .withIndex('by_suite_id', (q) =>
              q.eq('suite_id', s._id).gte('created_at_ms', monthStart),
            )
            .collect();
          used += rs.length;
        }
      }
      if (used >= org.monthly_run_quota) continue;

      const suites = await ctx.db
        .query('test_suites')
        .withIndex('by_project_id', (q) => q.eq('project_id', project._id))
        .collect();

      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();

      for (const suite of suites) {
        const runId = await ctx.db.insert('test_runs', {
          suite_id: suite._id,
          status: 'queued',
          trigger_source: 'webhook',
          git_sha: args.git_sha,
          pr_number: args.pr_number,
          created_at: nowIso,
          created_at_ms: nowMs,
        });
        runIds.push(runId);
      }
    }

    return runIds;
  },
});
