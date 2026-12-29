import type {
  AuditLog,
  Organization,
  Project,
  RunStep,
  TestRun,
  TestSecret,
  TestSuite,
} from '@tracer/shared';

export const DEMO_ORG: Organization = {
  id: '00000000-0000-0000-0000-000000000001',
  name: 'Tracer Demo Workspace',
  slug: 'tracer-demo',
  clerk_org_id: null,
  plan_tier: 'free',
  max_concurrent_runs: 1,
  monthly_run_quota: 100,
  retention_days: 7,
  created_at: new Date().toISOString(),
};

export const DEMO_PROJECT: Project = {
  id: '00000000-0000-0000-0000-000000000010',
  org_id: DEMO_ORG.id,
  name: 'Acme Commerce Sandbox',
  base_url: 'https://example.com',
  repo_full_name: 'tracer-demo/acme-commerce',
  viewport_width: 1280,
  viewport_height: 720,
  created_at: new Date().toISOString(),
};

export const DEMO_SUITE: TestSuite = {
  id: '00000000-0000-0000-0000-000000000100',
  project_id: DEMO_PROJECT.id,
  title: 'Public Demo: Landing & Primary Navigation Smoke Check',
  natural_language_prompt:
    'Open the homepage, verify the main hero heading is visible, and click the primary call-to-action link.',
  expected_outcome:
    'Page loads with HTTP 200, zero console errors, and primary navigation target renders cleanly.',
  max_steps: 10,
  timeout_ms: 60000,
  is_public_demo: true,
  created_at: new Date().toISOString(),
};

export const DEMO_RUN: TestRun = {
  id: '00000000-0000-0000-0000-000000001000',
  suite_id: DEMO_SUITE.id,
  status: 'passed',
  trigger_source: 'demo',
  git_sha: 'demo-baseline-sha',
  pr_number: 42,
  worker_id: 'worker-sandbox-01',
  lease_expires_at: null,
  overall_eval_score: 98.5,
  ai_summary:
    'All planned steps completed cleanly. Primary CTA selector was self-healed via accessibility tree fallback.',
  duration_ms: 3420,
  trace_archive_url: null,
  started_at: new Date(Date.now() - 300_000).toISOString(),
  completed_at: new Date(Date.now() - 240_000).toISOString(),
  created_at: new Date(Date.now() - 300_000).toISOString(),
};

export const DEMO_STEPS: RunStep[] = [
  {
    id: 'step-0',
    run_id: DEMO_RUN.id,
    step_index: 0,
    action_type: 'goto',
    target_description: 'Navigate to Acme Commerce homepage',
    resolved_selector: 'https://example.com',
    status: 'passed',
    eval_reasoning: 'Initial navigation succeeded with zero network failures.',
    screenshot_url: null,
    baseline_screenshot_url: null,
    pixel_diff_ratio: 0,
    console_errors: [],
    network_failures: [],
    dom_diff_snippet: null,
    duration_ms: 1120,
    created_at: new Date().toISOString(),
  },
  {
    id: 'step-1',
    run_id: DEMO_RUN.id,
    step_index: 1,
    action_type: 'click',
    target_description: 'Click primary More information link',
    resolved_selector: 'a[href*="iana.org"]',
    status: 'healed',
    eval_reasoning:
      'Original hint missed; self-healed using pruned accessibility tree role=link.',
    screenshot_url: null,
    baseline_screenshot_url: null,
    pixel_diff_ratio: 0.0021,
    console_errors: [],
    network_failures: [],
    dom_diff_snippet: '<a href="https://www.iana.org/domains/example">More information...</a>',
    duration_ms: 980,
    created_at: new Date().toISOString(),
  },
  {
    id: 'step-2',
    run_id: DEMO_RUN.id,
    step_index: 2,
    action_type: 'assert_visual',
    target_description: 'Verify destination page renders cleanly',
    resolved_selector: null,
    status: 'passed',
    eval_reasoning: 'Destination content visible and within visual regression threshold.',
    screenshot_url: null,
    baseline_screenshot_url: null,
    pixel_diff_ratio: 0.0012,
    console_errors: [],
    network_failures: [],
    dom_diff_snippet: null,
    duration_ms: 1320,
    created_at: new Date().toISOString(),
  },
];

export const DEMO_SECRETS: Array<Pick<TestSecret, 'id' | 'key_name' | 'key_version' | 'updated_at'>> = [
  {
    id: 'sec-1',
    key_name: 'DEMO_USER_EMAIL',
    key_version: 1,
    updated_at: new Date(Date.now() - 86_400_000).toISOString(),
  },
  {
    id: 'sec-2',
    key_name: 'DEMO_USER_PASSWORD',
    key_version: 2,
    updated_at: new Date(Date.now() - 3_600_000).toISOString(),
  },
];

export const DEMO_AUDIT_LOGS: AuditLog[] = [
  {
    id: 'audit-1',
    org_id: DEMO_ORG.id,
    actor_id: 'user_demo_admin',
    action: 'secret.rotated',
    resource_type: 'test_secret',
    resource_id: 'DEMO_USER_PASSWORD',
    metadata: { key_version: 2 },
    created_at: new Date(Date.now() - 3_600_000).toISOString(),
  },
  {
    id: 'audit-2',
    org_id: DEMO_ORG.id,
    actor_id: 'user_demo_member',
    action: 'run.triggered',
    resource_type: 'test_run',
    resource_id: DEMO_RUN.id,
    metadata: { trigger_source: 'demo', git_sha: 'demo-baseline-sha' },
    created_at: new Date(Date.now() - 300_000).toISOString(),
  },
];
