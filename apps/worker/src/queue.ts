import type { Project, TestSuite } from '@tracer/shared';
import { convexFns, type WorkerConvexClient } from './convexClient.js';
import type { SecretRecord } from './secrets.js';

export interface ClaimedRun {
  id: string;
}

export interface RunExecutionContext {
  suite: TestSuite;
  project: Project;
  secrets: SecretRecord[];
  quota: { allowed: boolean; used: number; limit: number };
  baselines: Array<{ step_index: number; storage_id: string; url: string }>;
}

export async function claimNextQueuedRun(
  convex: WorkerConvexClient,
  workerSecret: string,
  workerId: string,
  leaseSeconds: number,
): Promise<ClaimedRun | null> {
  return (await convex.mutation(convexFns.runs.claimNextQueuedRun, {
    worker_secret: workerSecret,
    worker_id: workerId,
    lease_seconds: leaseSeconds,
  })) as ClaimedRun | null;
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

/** Writes a run's final state. The backend rejects it if this worker no longer holds the run. */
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
  },
): Promise<void> {
  await convex.mutation(convexFns.runs.finalize, {
    worker_secret: workerSecret,
    run_id: runId,
    worker_id: workerId,
    ...result,
  });
}

export async function fetchRunContext(
  convex: WorkerConvexClient,
  workerSecret: string,
  runId: string,
): Promise<RunExecutionContext> {
  return (await convex.query(convexFns.runs.getContextForWorker, {
    worker_secret: workerSecret,
    run_id: runId,
  })) as RunExecutionContext;
}
