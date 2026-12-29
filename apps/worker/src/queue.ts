import type { SupabaseClient } from '@supabase/supabase-js';
import type { Organization, Project, TestRun, TestSecret, TestSuite } from '@tracer/shared';

export interface RunExecutionContext {
  run: TestRun;
  suite: TestSuite;
  project: Project;
  organization: Organization;
  secrets: TestSecret[];
}

export async function claimNextQueuedRun(
  supabase: SupabaseClient,
  workerId: string,
  leaseSeconds: number,
): Promise<TestRun | null> {
  const { data, error } = await supabase.rpc('claim_next_queued_run', {
    p_worker_id: workerId,
    p_lease_seconds: leaseSeconds,
  });

  if (error) {
    throw new Error(`Failed to claim next run: ${error.message}`);
  }
  if (!Array.isArray(data) || data.length === 0) {
    return null;
  }

  return data[0] as TestRun;
}

export async function renewRunLease(
  supabase: SupabaseClient,
  runId: string,
  workerId: string,
  leaseSeconds: number,
): Promise<void> {
  const nextExpiry = new Date(Date.now() + leaseSeconds * 1000).toISOString();
  await supabase
    .from('test_runs')
    .update({ lease_expires_at: nextExpiry })
    .eq('id', runId)
    .eq('worker_id', workerId)
    .eq('status', 'running');
}

/**
 * Writes a run's final state, but only while this worker still holds it. If the lease expired and
 * the run was reclaimed, the other worker's result must not be overwritten.
 */
export async function finalizeRun(
  supabase: SupabaseClient,
  runId: string,
  workerId: string,
  result: Partial<TestRun> & Pick<TestRun, 'status'>,
): Promise<void> {
  const { data, error } = await supabase
    .from('test_runs')
    .update({ ...result, lease_expires_at: null, completed_at: new Date().toISOString() })
    .eq('id', runId)
    .eq('worker_id', workerId)
    .eq('status', 'running')
    .select('id');

  if (error) {
    throw new Error(`Failed to save run result: ${error.message}`);
  }
  if (!data || data.length === 0) {
    throw new Error('Run is no longer leased by this worker; result discarded');
  }
}

export async function reapStalledRuns(supabase: SupabaseClient): Promise<number> {
  const { data, error } = await supabase.rpc('reap_stalled_runs');
  if (error || typeof data !== 'number') {
    return 0;
  }
  return data;
}

export interface OrgQuotaStatus {
  allowed: boolean;
  usedThisMonth: number;
  monthlyLimit: number;
}

export async function checkOrgQuota(
  supabase: SupabaseClient,
  orgId: string,
  runId: string,
): Promise<OrgQuotaStatus | null> {
  const { data, error } = await supabase.rpc('check_org_quota', {
    p_org_id: orgId,
    p_run_id: runId,
  });
  if (error || !Array.isArray(data) || data.length === 0) {
    return null;
  }
  const row = data[0] as {
    allowed: boolean;
    used_this_month: number;
    monthly_limit: number;
  };
  return {
    allowed: Boolean(row.allowed),
    usedThisMonth: Number(row.used_this_month),
    monthlyLimit: Number(row.monthly_limit),
  };
}

export async function fetchRunContext(
  supabase: SupabaseClient,
  run: TestRun,
): Promise<RunExecutionContext> {
  const { data: suite, error: suiteErr } = await supabase
    .from('test_suites')
    .select('*')
    .eq('id', run.suite_id)
    .single();

  if (suiteErr || !suite) {
    throw new Error(`Failed to load suite ${run.suite_id}: ${suiteErr?.message ?? 'not found'}`);
  }

  const typedSuite = suite as TestSuite;

  const { data: project, error: projectErr } = await supabase
    .from('projects')
    .select('*')
    .eq('id', typedSuite.project_id)
    .single();

  if (projectErr || !project) {
    throw new Error(
      `Failed to load project ${typedSuite.project_id}: ${projectErr?.message ?? 'not found'}`,
    );
  }

  const typedProject = project as Project;

  const { data: org, error: orgErr } = await supabase
    .from('organizations')
    .select('*')
    .eq('id', typedProject.org_id)
    .single();

  if (orgErr || !org) {
    throw new Error(
      `Failed to load organization ${typedProject.org_id}: ${orgErr?.message ?? 'not found'}`,
    );
  }

  const { data: secrets, error: secretsErr } = await supabase
    .from('test_secrets')
    .select('*')
    .eq('org_id', typedProject.org_id)
    .or(`project_id.is.null,project_id.eq.${typedProject.id}`);

  if (secretsErr) {
    throw new Error(`Failed to load secrets: ${secretsErr.message}`);
  }

  return {
    run,
    suite: typedSuite,
    project: typedProject,
    organization: org as Organization,
    secrets: (secrets as TestSecret[] | null) ?? [],
  };
}
