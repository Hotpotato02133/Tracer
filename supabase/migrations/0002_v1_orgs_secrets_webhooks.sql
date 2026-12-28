-- 0002_v1_orgs_secrets_webhooks.sql
-- Encrypted secrets vault, outbound webhooks, audit logs, org RBAC RLS, and worker/quota RPCs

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

create index idx_test_secrets_org_project on public.test_secrets(org_id, project_id);
create index idx_webhook_deliveries_pending on public.webhook_deliveries(next_attempt_at)
  where delivered_at is null and attempt_count < max_attempts;
create index idx_audit_logs_org_created on public.audit_logs(org_id, created_at desc);

-- JWT Claim Helpers (Clerk -> Supabase JWT with org_id, org_role, sub)
create or replace function public.current_actor_id()
returns text
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '');
$$;

create or replace function public.current_org_id()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'org_id', '')::uuid;
$$;

create or replace function public.current_org_role()
returns text
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'org_role', '');
$$;

create or replace function public.is_org_member(target_org_id uuid, allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select (
    target_org_id = public.current_org_id()
    and public.current_org_role() = any(allowed_roles)
  )
  or exists (
    select 1
    from public.org_members om
    where om.org_id = target_org_id
      and om.user_id = public.current_actor_id()
      and om.role = any(allowed_roles)
  );
$$;

-- Enable RLS across all tables
alter table public.organizations enable row level security;
alter table public.org_members enable row level security;
alter table public.projects enable row level security;
alter table public.test_secrets enable row level security;
alter table public.test_suites enable row level security;
alter table public.test_runs enable row level security;
alter table public.run_steps enable row level security;
alter table public.webhook_deliveries enable row level security;
alter table public.audit_logs enable row level security;

-- Organizations policies
create policy "orgs_select_member" on public.organizations
  for select using (public.is_org_member(id, array['owner','admin','member','viewer']));

create policy "orgs_update_admin" on public.organizations
  for update using (public.is_org_member(id, array['owner','admin']));

-- Org Members policies
create policy "org_members_select" on public.org_members
  for select using (public.is_org_member(org_id, array['owner','admin','member','viewer']));

create policy "org_members_manage_admin" on public.org_members
  for all using (public.is_org_member(org_id, array['owner','admin']));

-- Projects policies
create policy "projects_select" on public.projects
  for select using (public.is_org_member(org_id, array['owner','admin','member','viewer']));

create policy "projects_write_member" on public.projects
  for insert with check (public.is_org_member(org_id, array['owner','admin','member']));

create policy "projects_update_member" on public.projects
  for update using (public.is_org_member(org_id, array['owner','admin','member']));

create policy "projects_delete_admin" on public.projects
  for delete using (public.is_org_member(org_id, array['owner','admin']));

-- Test Secrets policies (admin/owner only for writes; viewers cannot read secrets)
create policy "test_secrets_select_member" on public.test_secrets
  for select using (public.is_org_member(org_id, array['owner','admin','member']));

create policy "test_secrets_manage_admin" on public.test_secrets
  for all using (public.is_org_member(org_id, array['owner','admin']));

-- Test Suites policies (includes zero-login public demo read access)
create policy "test_suites_select" on public.test_suites
  for select using (
    is_public_demo = true
    or exists (
      select 1 from public.projects p
      where p.id = test_suites.project_id
        and public.is_org_member(p.org_id, array['owner','admin','member','viewer'])
    )
  );

create policy "test_suites_write" on public.test_suites
  for all using (
    exists (
      select 1 from public.projects p
      where p.id = test_suites.project_id
        and public.is_org_member(p.org_id, array['owner','admin','member'])
    )
  );

-- Test Runs policies
create policy "test_runs_select" on public.test_runs
  for select using (
    exists (
      select 1
      from public.test_suites s
      join public.projects p on p.id = s.project_id
      where s.id = test_runs.suite_id
        and (s.is_public_demo = true or public.is_org_member(p.org_id, array['owner','admin','member','viewer']))
    )
  );

create policy "test_runs_insert" on public.test_runs
  for insert with check (
    exists (
      select 1
      from public.test_suites s
      join public.projects p on p.id = s.project_id
      where s.id = test_runs.suite_id
        and public.is_org_member(p.org_id, array['owner','admin','member'])
    )
  );

-- Run Steps policies
create policy "run_steps_select" on public.run_steps
  for select using (
    exists (
      select 1
      from public.test_runs r
      join public.test_suites s on s.id = r.suite_id
      join public.projects p on p.id = s.project_id
      where r.id = run_steps.run_id
        and (s.is_public_demo = true or public.is_org_member(p.org_id, array['owner','admin','member','viewer']))
    )
  );

-- Webhook Deliveries & Audit Logs policies
create policy "webhook_deliveries_select" on public.webhook_deliveries
  for select using (public.is_org_member(org_id, array['owner','admin','member','viewer']));

create policy "audit_logs_select_admin" on public.audit_logs
  for select using (public.is_org_member(org_id, array['owner','admin']));

-- Worker RPC: Atomically claim next queued run respecting org max_concurrent_runs
create or replace function public.claim_next_queued_run(
  p_worker_id text,
  p_lease_seconds int default 60
)
returns setof public.test_runs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_run_id uuid;
begin
  select r.id into v_run_id
  from public.test_runs r
  join public.test_suites s on s.id = r.suite_id
  join public.projects p on p.id = s.project_id
  join public.organizations o on o.id = p.org_id
  where r.status = 'queued'
    and (
      select count(*)
      from public.test_runs r2
      join public.test_suites s2 on s2.id = r2.suite_id
      join public.projects p2 on p2.id = s2.project_id
      where p2.org_id = o.id
        and r2.status = 'running'
    ) < o.max_concurrent_runs
  order by r.created_at asc
  for update of r skip locked
  limit 1;

  if v_run_id is null then
    return;
  end if;

  return query
  update public.test_runs
  set
    status = 'running',
    worker_id = p_worker_id,
    started_at = coalesce(started_at, now()),
    lease_expires_at = now() + make_interval(secs => p_lease_seconds)
  where id = v_run_id
  returning *;
end;
$$;

-- Worker RPC: Reap stalled runs whose lease has expired
create or replace function public.reap_stalled_runs()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reaped int;
begin
  update public.test_runs
  set
    status = 'queued',
    worker_id = null,
    lease_expires_at = null
  where status = 'running'
    and lease_expires_at is not null
    and lease_expires_at < now();

  get diagnostics v_reaped = row_count;
  return v_reaped;
end;
$$;

-- Quota RPC: Check if org has remaining monthly run quota
create or replace function public.check_org_quota(p_org_id uuid)
returns table (
  allowed boolean,
  used_this_month bigint,
  monthly_limit int
)
language sql
stable
security definer
set search_path = public
as $$
  with usage as (
    select count(*) as cnt
    from public.test_runs r
    join public.test_suites s on s.id = r.suite_id
    join public.projects p on p.id = s.project_id
    where p.org_id = p_org_id
      and r.created_at >= date_trunc('month', now())
  )
  select
    (usage.cnt < o.monthly_run_quota) as allowed,
    usage.cnt as used_this_month,
    o.monthly_run_quota as monthly_limit
  from public.organizations o, usage
  where o.id = p_org_id;
$$;
