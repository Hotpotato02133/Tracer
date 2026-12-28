-- seed.sql
-- Pre-seeded 1-click recruiter demo organization, project, public demo suite, and sample run

insert into public.organizations (id, name, slug, plan_tier, max_concurrent_runs, monthly_run_quota, retention_days)
values (
  '00000000-0000-0000-0000-000000000001',
  'Tracer Demo Workspace',
  'tracer-demo',
  'pro',
  3,
  1000,
  30
)
on conflict (id) do nothing;

insert into public.projects (id, org_id, name, base_url, repo_full_name, viewport_width, viewport_height)
values (
  '00000000-0000-0000-0000-000000000010',
  '00000000-0000-0000-0000-000000000001',
  'Acme Commerce Sandbox',
  'https://example.com',
  'tracer-demo/acme-commerce',
  1280,
  720
)
on conflict (id) do nothing;

insert into public.test_suites (id, project_id, title, natural_language_prompt, expected_outcome, max_steps, timeout_ms, is_public_demo)
values (
  '00000000-0000-0000-0000-000000000100',
  '00000000-0000-0000-0000-000000000010',
  'Public Demo: Landing & Primary Navigation Smoke Check',
  'Open the homepage, verify the main hero heading is visible, and click the primary call-to-action link.',
  'Page loads with HTTP 200, zero console errors, and primary navigation target renders cleanly.',
  10,
  60000,
  true
)
on conflict (id) do nothing;

insert into public.test_runs (
  id, suite_id, status, trigger_source, git_sha, overall_eval_score, ai_summary, duration_ms, started_at, completed_at
)
values (
  '00000000-0000-0000-0000-000000001000',
  '00000000-0000-0000-0000-000000000100',
  'passed',
  'demo',
  'demo-baseline-sha',
  98.50,
  'All planned steps completed cleanly. Primary CTA selector was self-healed via accessibility tree fallback.',
  3420,
  now() - interval '5 minutes',
  now() - interval '4 minutes'
)
on conflict (id) do nothing;

insert into public.run_steps (
  run_id, step_index, action_type, target_description, resolved_selector, status, eval_reasoning, pixel_diff_ratio, duration_ms
)
values
  (
    '00000000-0000-0000-0000-000000001000',
    0,
    'goto',
    'Navigate to Acme Commerce homepage',
    'https://example.com',
    'passed',
    'Initial navigation succeeded with zero network failures.',
    0.00000,
    1120
  ),
  (
    '00000000-0000-0000-0000-000000001000',
    1,
    'click',
    'Click primary More information link',
    'a[href*="iana.org"]',
    'healed',
    'Original hint missed; self-healed using pruned accessibility tree role=link.',
    0.00210,
    980
  ),
  (
    '00000000-0000-0000-0000-000000001000',
    2,
    'assert_visual',
    'Verify destination page renders cleanly',
    null,
    'passed',
    'Destination content visible and within visual regression threshold.',
    0.00120,
    1320
  )
on conflict (run_id, step_index) do nothing;
