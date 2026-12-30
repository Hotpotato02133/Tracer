import type {
  AuditLog,
  Project,
  RunStep,
  TestRun,
  TestSuite,
} from '../../packages/shared/src/types/database';
import type { Doc } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';

// Convex leaves unset optional fields out of documents. Clients expect the shared types, where
// they are null, so every document sent to the browser or worker goes through these.

export function toProject(doc: Doc<'projects'>): Project {
  return {
    id: doc._id,
    org_id: doc.org_id,
    name: doc.name,
    base_url: doc.base_url,
    repo_full_name: doc.repo_full_name ?? null,
    viewport_width: doc.viewport_width,
    viewport_height: doc.viewport_height,
    created_at: doc.created_at,
  };
}

export function toSuite(doc: Doc<'test_suites'>): TestSuite {
  return {
    id: doc._id,
    project_id: doc.project_id,
    title: doc.title,
    natural_language_prompt: doc.natural_language_prompt,
    expected_outcome: doc.expected_outcome,
    max_steps: doc.max_steps,
    timeout_ms: doc.timeout_ms,
    is_public_demo: doc.is_public_demo,
    created_at: doc.created_at,
  };
}

export function toRun(doc: Doc<'test_runs'>): TestRun {
  return {
    id: doc._id,
    suite_id: doc.suite_id,
    status: doc.status,
    trigger_source: doc.trigger_source,
    git_sha: doc.git_sha ?? null,
    pr_number: doc.pr_number ?? null,
    overall_eval_score: doc.overall_eval_score ?? null,
    ai_summary: doc.ai_summary ?? null,
    duration_ms: doc.duration_ms ?? null,
    started_at: doc.started_at ?? null,
    completed_at: doc.completed_at ?? null,
    created_at: doc.created_at,
  };
}

/** Resolves file URLs at read time: callers must have authorized access to the run first. */
export async function toStep(
  ctx: Pick<QueryCtx, 'storage'>,
  doc: Doc<'run_steps'>,
): Promise<RunStep> {
  const urlOf = async (id: typeof doc.screenshot_storage_id) =>
    id ? await ctx.storage.getUrl(id) : null;
  return {
    id: doc._id,
    run_id: doc.run_id,
    step_index: doc.step_index,
    action_type: doc.action_type,
    target_description: doc.target_description,
    resolved_selector: doc.resolved_selector ?? null,
    status: doc.status,
    eval_reasoning: doc.eval_reasoning ?? null,
    screenshot_url: await urlOf(doc.screenshot_storage_id),
    baseline_screenshot_url: await urlOf(doc.baseline_storage_id),
    pixel_diff_ratio: doc.pixel_diff_ratio ?? null,
    console_errors: doc.console_errors,
    network_failures: doc.network_failures,
    dom_diff_snippet: doc.dom_diff_snippet ?? null,
    duration_ms: doc.duration_ms ?? null,
    created_at: doc.created_at,
  };
}

export function toAuditLog(doc: Doc<'audit_logs'>): AuditLog {
  return {
    id: doc._id,
    org_id: doc.org_id,
    actor_id: doc.actor_id,
    action: doc.action,
    resource_type: doc.resource_type,
    resource_id: doc.resource_id,
    metadata: doc.metadata,
    created_at: doc.created_at,
  };
}
