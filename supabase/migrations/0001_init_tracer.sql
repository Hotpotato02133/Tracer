-- 0001_init_tracer.sql
-- Core schema: organizations, org_members, projects, test_suites, test_runs, run_steps

create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";

-- Organizations & Membership (RBAC)
create table public.organizations (
  id uuid primary key default uuid_generate_v4(),
  name text not null check (char_length(name) between 1 and 120),
  slug text not null unique,
  plan_tier text not null default 'pro' check (plan_tier in ('free', 'pro', 'team', 'enterprise')),
  max_concurrent_runs int not null default 3,
  monthly_run_quota int not null default 1000,
  retention_days int not null default 30,
  created_at timestamptz not null default now()
);

create table public.org_members (
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id text not null,
  role text not null check (role in ('owner', 'admin', 'member', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);

-- Projects (Scoped to Organization)
create table public.projects (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  base_url text not null,
  repo_full_name text,
  viewport_width int not null default 1280 check (viewport_width between 320 and 3840),
  viewport_height int not null default 720 check (viewport_height between 480 and 2160),
  created_at timestamptz not null default now()
);

-- Test Suites
create table public.test_suites (
  id uuid primary key default uuid_generate_v4(),
  project_id uuid not null references public.projects(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  natural_language_prompt text not null,
  expected_outcome text not null,
  max_steps int not null default 15 check (max_steps between 1 and 30),
  timeout_ms int not null default 120000 check (timeout_ms between 15000 and 300000),
  is_public_demo boolean not null default false,
  created_at timestamptz not null default now()
);

-- Test Runs (With Lease & CI Metadata)
create table public.test_runs (
  id uuid primary key default uuid_generate_v4(),
  suite_id uuid not null references public.test_suites(id) on delete cascade,
  status text not null default 'queued'
    check (status in ('queued', 'running', 'passed', 'failed', 'error', 'cancelled')),
  trigger_source text not null default 'manual'
    check (trigger_source in ('manual', 'webhook', 'schedule', 'api', 'demo')),
  git_sha text,
  pr_number int,
  worker_id text,
  lease_expires_at timestamptz,
  overall_eval_score numeric(5,2) check (overall_eval_score between 0 and 100),
  ai_summary text,
  duration_ms int,
  trace_archive_url text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

-- Run Steps (With Baseline & Pixel-Diff Telemetry)
create table public.run_steps (
  id uuid primary key default uuid_generate_v4(),
  run_id uuid not null references public.test_runs(id) on delete cascade,
  step_index int not null check (step_index >= 0),
  action_type text not null
    check (action_type in ('goto', 'click', 'fill', 'wait_for', 'assert_visual')),
  target_description text not null,
  resolved_selector text,
  status text not null check (status in ('passed', 'failed', 'healed', 'skipped')),
  eval_reasoning text,
  screenshot_url text,
  baseline_screenshot_url text,
  pixel_diff_ratio numeric(6,5) check (pixel_diff_ratio between 0 and 1),
  console_errors jsonb not null default '[]'::jsonb,
  network_failures jsonb not null default '[]'::jsonb,
  dom_diff_snippet text,
  duration_ms int,
  created_at timestamptz not null default now(),
  unique (run_id, step_index)
);

-- Performance indexes
create index idx_org_members_user_id on public.org_members(user_id);
create index idx_projects_org_id on public.projects(org_id);
create index idx_test_suites_project_id on public.test_suites(project_id);
create index idx_test_runs_status_created_at on public.test_runs(status, created_at);
create index idx_test_runs_suite_id on public.test_runs(suite_id);
create index idx_test_runs_lease_expires on public.test_runs(lease_expires_at) where status = 'running';
create index idx_run_steps_run_id on public.run_steps(run_id, step_index);
