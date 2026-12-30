import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export default defineSchema({
  organizations: defineTable({
    /** Clerk's 'org_...' ID. Unset only for the seeded demo organization. */
    clerk_org_id: v.optional(v.string()),
    name: v.string(),
    slug: v.string(),
    plan_tier: v.union(
      v.literal('free'),
      v.literal('pro'),
      v.literal('team'),
      v.literal('enterprise'),
    ),
    max_concurrent_runs: v.number(),
    monthly_run_quota: v.number(),
    retention_days: v.number(),
    created_at: v.string(),
  })
    .index('by_slug', ['slug'])
    .index('by_clerk_org_id', ['clerk_org_id']),

  projects: defineTable({
    org_id: v.id('organizations'),
    name: v.string(),
    base_url: v.string(),
    repo_full_name: v.optional(v.string()),
    /** Receives a run.completed POST after every run. */
    webhook_url: v.optional(v.string()),
    viewport_width: v.number(),
    viewport_height: v.number(),
    created_at: v.string(),
  })
    .index('by_org_id', ['org_id'])
    .index('by_repo_full_name', ['repo_full_name']),

  test_secrets: defineTable({
    org_id: v.id('organizations'),
    project_id: v.optional(v.id('projects')),
    key_name: v.string(),
    ciphertext: v.string(),
    iv: v.string(),
    auth_tag: v.string(),
    key_version: v.number(),
    created_by: v.string(),
    created_at: v.string(),
    updated_at: v.string(),
  })
    .index('by_org_and_key', ['org_id', 'key_name']),

  test_suites: defineTable({
    project_id: v.id('projects'),
    title: v.string(),
    natural_language_prompt: v.string(),
    expected_outcome: v.string(),
    max_steps: v.number(),
    timeout_ms: v.number(),
    is_public_demo: v.boolean(),
    created_at: v.string(),
  })
    .index('by_project_id', ['project_id'])
    .index('by_public_demo', ['is_public_demo']),

  test_runs: defineTable({
    /** Copied from the suite's project, so quota and concurrency checks can use an index. */
    org_id: v.id('organizations'),
    suite_id: v.id('test_suites'),
    status: v.union(
      v.literal('queued'),
      v.literal('running'),
      v.literal('passed'),
      v.literal('failed'),
      v.literal('error'),
      v.literal('cancelled'),
    ),
    trigger_source: v.union(
      v.literal('manual'),
      v.literal('webhook'),
      v.literal('schedule'),
      v.literal('api'),
      v.literal('demo'),
    ),
    git_sha: v.optional(v.string()),
    pr_number: v.optional(v.number()),
    worker_id: v.optional(v.string()),
    lease_expires_at: v.optional(v.number()),
    attempts: v.optional(v.number()),
    overall_eval_score: v.optional(v.number()),
    ai_summary: v.optional(v.string()),
    duration_ms: v.optional(v.number()),
    trace_storage_id: v.optional(v.id('_storage')),
    /** When to delete the run's files; unset once they are gone. */
    artifacts_expire_at_ms: v.optional(v.number()),
    started_at: v.optional(v.string()),
    completed_at: v.optional(v.string()),
    created_at: v.string(),
    created_at_ms: v.number(),
  })
    .index('by_status_created', ['status', 'created_at_ms'])
    .index('by_suite_id', ['suite_id', 'created_at_ms'])
    .index('by_suite_status', ['suite_id', 'status', 'created_at_ms'])
    .index('by_org_created', ['org_id', 'created_at_ms'])
    .index('by_org_status', ['org_id', 'status'])
    .index('by_artifacts_expiry', ['artifacts_expire_at_ms']),

  run_steps: defineTable({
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
    baseline_storage_id: v.optional(v.id('_storage')),
    pixel_diff_ratio: v.optional(v.number()),
    console_errors: v.array(v.any()),
    network_failures: v.array(v.any()),
    dom_diff_snippet: v.optional(v.string()),
    duration_ms: v.optional(v.number()),
    created_at: v.string(),
  }).index('by_run_id', ['run_id', 'step_index']),

  webhook_deliveries: defineTable({
    org_id: v.id('organizations'),
    run_id: v.optional(v.id('test_runs')),
    target_url: v.string(),
    event_type: v.string(),
    payload: v.any(),
    attempt_count: v.number(),
    max_attempts: v.number(),
    /** Unset once the delivery succeeded or was dead-lettered. */
    next_attempt_at_ms: v.optional(v.number()),
    delivered_at: v.optional(v.string()),
    dead_lettered_at: v.optional(v.string()),
    last_error: v.optional(v.string()),
    created_at: v.string(),
  }).index('by_next_attempt', ['next_attempt_at_ms']),

  audit_logs: defineTable({
    org_id: v.id('organizations'),
    actor_id: v.string(),
    action: v.string(),
    resource_type: v.string(),
    resource_id: v.string(),
    metadata: v.any(),
    created_at: v.string(),
    created_at_ms: v.number(),
  }).index('by_org_created', ['org_id', 'created_at_ms']),
});
