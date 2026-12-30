import type { Organization, Project, TestRun, TestSecret, TestSuite } from '@tracer/shared';
import { convexFns, type WorkerConvexClient } from './convexClient.js';

export interface OrgQuotaStatus {
  allowed: boolean;
  usedThisMonth: number;
  monthlyLimit: number;
}

export interface RunExecutionContext {
  run: TestRun;
  suite: TestSuite;
  project: Project;
  organization: Organization;
  secrets: TestSecret[];
  quota: OrgQuotaStatus;
  baselineByStep: Record<number, string>;
}

function normalizeId<T extends { _id?: string; id?: string }>(doc: T): T & { id: string } {
  return { ...doc, id: doc.id ?? doc._id ?? '' };
}

export async function claimNextQueuedRun(
  convex: WorkerConvexClient,
  workerSecret: string,
  workerId: string,
  leaseSeconds: number,
): Promise<TestRun | null> {
  const claimed = (await convex.mutation(convexFns.runs.claimNextQueuedRun, {
    worker_secret: workerSecret,
    worker_id: workerId,
    lease_seconds: leaseSeconds,
  })) as (TestRun & { _id?: string }) | null;

  return claimed ? normalizeId(claimed) : null;
}

export async function renewRunLease(
  convex: WorkerConvexClient,
  workerSecret: string,
  runId: string,
  workerId: string,
  leaseSeconds: number,
): Promise<void> {
  await convex.mutation(convexFns.runs.renewLease, {
    worker_secret: workerSecret,
    run_id: runId,
    worker_id: workerId,
    lease_seconds: leaseSeconds,
  });
}

/**
 * Writes a run's final state, but only while this worker still holds it. If the lease expired and
 * the run was reclaimed, the other worker's result must not be overwritten.
 */
export async function finalizeRun(
  convex: WorkerConvexClient,
  workerSecret: string,
  runId: string,
  workerId: string,
  result: {
    status: 'passed' | 'failed' | 'error' | 'cancelled';
    overall_eval_score?: number;
    ai_summary?: string;
    duration_ms?: number;
    trace_storage_id?: string;
    trace_archive_url?: string;
  },
): Promise<void> {
  await convex.mutation(convexFns.runs.finalize, {
    worker_secret: workerSecret,
    run_id: runId,
    worker_id: workerId,
    ...result,
  });
}

export async function reapStalledRuns(
  convex: WorkerConvexClient,
  workerSecret: string,
): Promise<number> {
  const reaped = await convex.mutation(convexFns.runs.reapStalledRunsForWorker, {
    worker_secret: workerSecret,
  });
  return typeof reaped === 'number' ? reaped : 0;
}

export async function fetchRunContext(
  convex: WorkerConvexClient,
  workerSecret: string,
  run: TestRun,
): Promise<RunExecutionContext> {
  const raw = (await convex.query(convexFns.runs.getContextForWorker, {
    worker_secret: workerSecret,
    run_id: run.id,
  })) as {
    run: TestRun & { _id?: string };
    suite: TestSuite & { _id?: string };
    project: Project & { _id?: string };
    organization: Organization & { _id?: string };
    secrets: Array<TestSecret & { _id?: string }>;
    quota: { allowed: boolean; used_this_month: number; monthly_limit: number };
    baselineByStep: Record<number, string>;
  };

  return {
    run: normalizeId(raw.run),
    suite: normalizeId(raw.suite),
    project: normalizeId(raw.project),
    organization: normalizeId(raw.organization),
    secrets: raw.secrets.map(normalizeId),
    quota: {
      allowed: Boolean(raw.quota.allowed),
      usedThisMonth: Number(raw.quota.used_this_month),
      monthlyLimit: Number(raw.quota.monthly_limit),
    },
    baselineByStep: raw.baselineByStep ?? {},
  };
}
