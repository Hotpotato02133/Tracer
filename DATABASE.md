---

### 4. `DATABASE.md` (Save in repository root `/DATABASE.md`)

```markdown
# DATABASE.md — Schema Reference (Migrated to Convex `convex/schema.ts`, \$0 Only)

> **Source of Truth:** `convex/schema.ts` (Convex Free Tier — replaced Supabase Free Tier due to the 2-project account limit).  
> **\$0 Free-Tier Defaults:** `plan_tier = 'free'`, `max_concurrent_runs = 1`, `monthly_run_quota = 100`, `retention_days = 7`.  
> The SQL below is retained purely as the historical relational specification. `convex/schema.ts` differs from it: there is no `org_members` table (Clerk holds membership and roles), `organizations` has `clerk_org_id`, `projects` has `webhook_url`, and `test_runs` has `org_id`, `attempts`, and `artifacts_expire_at_ms`.

---

## 1. Core & Multi-Tenant Tables

```sql
create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";

-- Organizations & Membership (RBAC)
create table public.organizations (
  id uuid primary key default uuid_generate_v4(),
  name text not null check (char_length(name) between 1 and 120),
  slug text not null unique,
  plan_tier text not null default 'free' check (plan_tier in ('free', 'pro', 'team', 'enterprise')),
  max_concurrent_runs int not null default 1,
  monthly_run_quota int not null default 100,
  retention_days int not null default 7,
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
  repo_full_name text, -- e.g. 'org/repo' for PR check integration
  viewport_width int not null default 1280 check (viewport_width between 320 and 3840),
  viewport_height int not null default 720 check (viewport_height between 480 and 2160),
  created_at timestamptz not null default now()
);

-- Encrypted Test Credentials / Tokens (Ciphertext only; decrypted in worker)
create table public.test_secrets (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  key_name text not null,
  ciphertext text not null,
  iv text not null,
  auth_tag text not null,
  key_version int not null default 1,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, project_id, key_name)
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

-- Outbound Webhook & CI Delivery Queue
create table public.webhook_deliveries (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  run_id uuid references public.test_runs(id) on delete set null,
  target_url text not null,
  event_type text not null,
  payload jsonb not null,
  attempt_count int not null default 0,
  max_attempts int not null default 5,
  next_attempt_at timestamptz not null default now(),
  delivered_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);

-- Immutable Audit Log
create table public.audit_logs (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  actor_id text not null,
  action text not null,
  resource_type text not null,
  resource_id text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);