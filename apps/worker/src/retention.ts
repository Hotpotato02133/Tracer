import type { SupabaseClient } from '@supabase/supabase-js';
import type { Logger } from 'pino';

const BUCKET_MARKER = '/tracer-artifacts/';

export function extractStoragePath(publicUrl: string | null | undefined): string | null {
  if (!publicUrl) return null;
  const idx = publicUrl.indexOf(BUCKET_MARKER);
  if (idx === -1) return null;
  const tail = publicUrl.slice(idx + BUCKET_MARKER.length).split('?')[0];
  return tail && tail.length > 0 ? decodeURIComponent(tail) : null;
}

export async function cleanupExpiredArtifacts(
  supabase: SupabaseClient,
  logger: Logger,
): Promise<{ deletedObjects: number; prunedRuns: number }> {
  let deletedObjects = 0;
  let prunedRuns = 0;

  const { data: orgs, error: orgErr } = await supabase
    .from('organizations')
    .select('id, retention_days');

  if (orgErr || !orgs) {
    logger.warn({ err: orgErr?.message }, 'Retention cleanup skipped: failed to list orgs');
    return { deletedObjects, prunedRuns };
  }

  for (const org of orgs as Array<{ id: string; retention_days: number }>) {
    const cutoffIso = new Date(
      Date.now() - Math.max(1, org.retention_days) * 86_400_000,
    ).toISOString();

    const { data: expiredRuns, error: runsErr } = await supabase
      .from('test_runs')
      .select(
        'id, trace_archive_url, test_suites!inner(project_id, projects!inner(org_id))',
      )
      .eq('test_suites.projects.org_id', org.id)
      .lt('completed_at', cutoffIso)
      .not('trace_archive_url', 'is', null)
      .limit(100);

    if (runsErr || !expiredRuns || expiredRuns.length === 0) {
      continue;
    }

    const runIds: string[] = [];
    const pathsToDelete: string[] = [];

    for (const run of expiredRuns as Array<{ id: string; trace_archive_url: string | null }>) {
      runIds.push(run.id);
      const tracePath = extractStoragePath(run.trace_archive_url);
      if (tracePath) pathsToDelete.push(tracePath);
    }

    const { data: steps } = await supabase
      .from('run_steps')
      .select('id, screenshot_url, baseline_screenshot_url')
      .in('run_id', runIds);

    if (steps) {
      for (const step of steps as Array<{
        id: string;
        screenshot_url: string | null;
        baseline_screenshot_url: string | null;
      }>) {
        const sPath = extractStoragePath(step.screenshot_url);
        if (sPath) pathsToDelete.push(sPath);
        const bPath = extractStoragePath(step.baseline_screenshot_url);
        if (bPath) pathsToDelete.push(bPath);
      }
    }

    if (pathsToDelete.length > 0) {
      const uniquePaths = Array.from(new Set(pathsToDelete));
      const { error: rmErr } = await supabase.storage
        .from('tracer-artifacts')
        .remove(uniquePaths);

      if (rmErr) {
        logger.warn({ orgId: org.id, err: rmErr.message }, 'Failed to remove expired artifacts');
        continue;
      }
      deletedObjects += uniquePaths.length;
    }

    await supabase
      .from('run_steps')
      .update({ screenshot_url: null, baseline_screenshot_url: null })
      .in('run_id', runIds);

    await supabase.from('test_runs').update({ trace_archive_url: null }).in('id', runIds);

    prunedRuns += runIds.length;
  }

  return { deletedObjects, prunedRuns };
}
