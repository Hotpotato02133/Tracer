import { internalMutation } from './_generated/server';

export const seedDemo = internalMutation({
  args: {},
  handler: async (ctx) => {
    const existingOrg = await ctx.db
      .query('organizations')
      .withIndex('by_slug', (q) => q.eq('slug', 'tracer-demo'))
      .unique();

    if (existingOrg) {
      return { seeded: false, orgId: existingOrg._id };
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const orgId = await ctx.db.insert('organizations', {
      name: 'Tracer Demo Workspace',
      slug: 'tracer-demo',
      plan_tier: 'free',
      max_concurrent_runs: 1,
      monthly_run_quota: 100,
      retention_days: 7,
      created_at: nowIso,
    });

    const projectId = await ctx.db.insert('projects', {
      org_id: orgId,
      name: 'Acme Commerce Sandbox',
      base_url: 'https://example.com',
      repo_full_name: 'tracer-demo/acme-commerce',
      viewport_width: 1280,
      viewport_height: 720,
      created_at: nowIso,
    });

    const suiteId = await ctx.db.insert('test_suites', {
      project_id: projectId,
      title: 'Public Demo: Landing & Primary Navigation Smoke Check',
      natural_language_prompt:
        'Open the homepage, verify the main hero heading is visible, and click the primary call-to-action link.',
      expected_outcome:
        'Page loads with HTTP 200, zero console errors, and primary navigation target renders cleanly.',
      max_steps: 10,
      timeout_ms: 60000,
      is_public_demo: true,
      created_at: nowIso,
    });

    const runId = await ctx.db.insert('test_runs', {
      org_id: orgId,
      suite_id: suiteId,
      status: 'passed',
      trigger_source: 'demo',
      git_sha: 'demo-baseline-sha',
      overall_eval_score: 98.5,
      ai_summary:
        'All planned steps completed cleanly. Primary CTA selector was self-healed via accessibility tree fallback.',
      duration_ms: 3420,
      started_at: new Date(nowMs - 300_000).toISOString(),
      completed_at: new Date(nowMs - 240_000).toISOString(),
      created_at: new Date(nowMs - 300_000).toISOString(),
      created_at_ms: nowMs - 300_000,
    });

    await ctx.db.insert('run_steps', {
      run_id: runId,
      step_index: 0,
      action_type: 'goto',
      target_description: 'Navigate to Acme Commerce homepage',
      resolved_selector: 'https://example.com',
      status: 'passed',
      eval_reasoning: 'Initial navigation succeeded with zero network failures.',
      pixel_diff_ratio: 0,
      console_errors: [],
      network_failures: [],
      duration_ms: 1120,
      created_at: nowIso,
    });

    await ctx.db.insert('run_steps', {
      run_id: runId,
      step_index: 1,
      action_type: 'click',
      target_description: 'Click primary More information link',
      resolved_selector: 'a[href*="iana.org"]',
      status: 'healed',
      eval_reasoning:
        'Original hint missed; self-healed using pruned accessibility tree role=link.',
      pixel_diff_ratio: 0.0021,
      console_errors: [],
      network_failures: [],
      dom_diff_snippet: '<a href="https://www.iana.org/domains/example">More information...</a>',
      duration_ms: 980,
      created_at: nowIso,
    });

    await ctx.db.insert('run_steps', {
      run_id: runId,
      step_index: 2,
      action_type: 'assert_visual',
      target_description: 'Verify destination page renders cleanly',
      status: 'passed',
      eval_reasoning: 'Destination content visible and within visual regression threshold.',
      pixel_diff_ratio: 0.0012,
      console_errors: [],
      network_failures: [],
      duration_ms: 1320,
      created_at: nowIso,
    });

    return { seeded: true, orgId, projectId, suiteId, runId };
  },
});
