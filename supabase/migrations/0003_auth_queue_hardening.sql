-- 0003_auth_queue_hardening.sql
-- Maps Clerk organizations to Tracer orgs, locks down privileged RPCs/columns, and fixes quota,
-- concurrency, secret-uniqueness, and webhook dead-letter handling.

-- Clerk organization IDs look like 'org_2abc...', while organizations.id is a uuid.
-- Link the two by setting organizations.clerk_org_id.
alter table public.organizations add column clerk_org_id text unique;

-- JWT Claim Helpers
create or replace function public.jwt_claim(claim_name text)
returns text
language sql
stable
as $$
  select nullif(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> claim_name,
    ''
  );
$$;

create or replace function public.current_actor_id()
returns text
language sql
stable
as $$
  select public.jwt_claim('sub');
$$;

-- security definer: must read organizations without re-entering its RLS policies
create or replace function public.current_org_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select o.id
  from public.organizations o
  where o.clerk_org_id = public.jwt_claim('org_id')
     or o.id::text = public.jwt_claim('org_id')
  limit 1;
$$;

-- Clerk emits roles as 'org:admin'; Tracer stores 'admin'
create or replace function public.current_org_role()
returns text
language sql
stable
as $$
  select regexp_replace(public.jwt_claim('org_role'), '^org:', '');
$$;

-- Lets Edge Functions resolve the caller through PostgREST, which verifies the JWT signature
create or replace function public.current_org_context()
returns table (actor_id text, org_id uuid, org_role text)
language sql
stable
as $$
  select public.current_actor_id(), public.current_org_id(), public.current_org_role();
$$;

-- Org admins may rename their org, but not change its plan, quotas, retention, or Clerk link
revoke update on public.organizations from anon, authenticated;
grant update (name, slug) on public.organizations to authenticated;

-- Browsers only ever need secret metadata; writes go through the secrets-upsert Edge Function
revoke select, insert, update on public.test_secrets from anon, authenticated;
grant select (id, org_id, project_id, key_name, key_version, created_by, created_at, updated_at)
  on public.test_secrets to authenticated;

-- Treat NULL project_id (org-wide secrets) as equal, so an org cannot hold duplicate keys.
-- Fails if duplicates already exist: remove the stale rows first, then re-run.
alter table public.test_secrets
  drop constraint test_secrets_org_id_project_id_key_name_key;
alter table public.test_secrets
  add constraint test_secrets_org_project_key_unique
  unique nulls not distinct (org_id, project_id, key_name);

-- Dead-lettered deliveries must leave the pending queue, or they starve newer ones
alter table public.webhook_deliveries add column dead_lettered_at timestamptz;
update public.webhook_deliveries
set dead_lettered_at = now()
where delivered_at is null and attempt_count >= max_attempts;

drop index public.idx_webhook_deliveries_pending;
create index idx_webhook_deliveries_pending on public.webhook_deliveries(next_attempt_at)
  where delivered_at is null and dead_lettered_at is null;

-- Worker RPC: claims are serialized so parallel workers cannot exceed max_concurrent_runs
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
  perform pg_advisory_xact_lock(hashtext('tracer.claim_next_queued_run'));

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

-- Quota RPC: without p_run_id, asks "may another run be queued?". With p_run_id, asks "is this
-- existing run within quota?" by counting only runs created before it. Cancelled runs are free.
drop function public.check_org_quota(uuid);
create function public.check_org_quota(p_org_id uuid, p_run_id uuid default null)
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
    left join public.test_runs target on target.id = p_run_id
    where p.org_id = p_org_id
      and r.status <> 'cancelled'
      and r.created_at >= date_trunc('month', now())
      and (p_run_id is null or (r.created_at, r.id) < (target.created_at, target.id))
  )
  select
    (usage.cnt < o.monthly_run_quota) as allowed,
    usage.cnt as used_this_month,
    o.monthly_run_quota as monthly_limit
  from public.organizations o, usage
  where o.id = p_org_id;
$$;

-- Functions are executable by everyone by default; these are for the service role only
revoke execute on function public.claim_next_queued_run(text, int) from public, anon, authenticated;
revoke execute on function public.reap_stalled_runs() from public, anon, authenticated;
revoke execute on function public.check_org_quota(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_next_queued_run(text, int) to service_role;
grant execute on function public.reap_stalled_runs() to service_role;
grant execute on function public.check_org_quota(uuid, uuid) to service_role;
