export type PlanTier = 'free' | 'pro' | 'team' | 'enterprise';
export type OrgRole = 'owner' | 'admin' | 'member' | 'viewer';
export type RunStatus = 'queued' | 'running' | 'passed' | 'failed' | 'error' | 'cancelled';
export type TriggerSource = 'manual' | 'webhook' | 'schedule' | 'api' | 'demo';
export type ActionType = 'goto' | 'click' | 'fill' | 'wait_for' | 'assert_visual';
export type StepStatus = 'passed' | 'failed' | 'healed' | 'skipped';

export interface Organization {
  id: string;
  name: string;
  slug: string;
  clerk_org_id: string | null;
  plan_tier: PlanTier;
  max_concurrent_runs: number;
  monthly_run_quota: number;
  retention_days: number;
  created_at: string;
}

export interface OrgMember {
  org_id: string;
  user_id: string;
  role: OrgRole;
  created_at: string;
}

export interface Project {
  id: string;
  org_id: string;
  name: string;
  base_url: string;
  repo_full_name: string | null;
  viewport_width: number;
  viewport_height: number;
  created_at: string;
}

export interface TestSecret {
  id: string;
  org_id: string;
  project_id: string | null;
  key_name: string;
  ciphertext: string;
  iv: string;
  auth_tag: string;
  key_version: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface TestSuite {
  id: string;
  project_id: string;
  title: string;
  natural_language_prompt: string;
  expected_outcome: string;
  max_steps: number;
  timeout_ms: number;
  is_public_demo: boolean;
  created_at: string;
}

export interface TestRun {
  id: string;
  suite_id: string;
  status: RunStatus;
  trigger_source: TriggerSource;
  git_sha: string | null;
  pr_number: number | null;
  worker_id: string | null;
  lease_expires_at: string | null;
  overall_eval_score: number | null;
  ai_summary: string | null;
  duration_ms: number | null;
  trace_archive_url: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface RunStep {
  id: string;
  run_id: string;
  step_index: number;
  action_type: ActionType;
  target_description: string;
  resolved_selector: string | null;
  status: StepStatus;
  eval_reasoning: string | null;
  screenshot_url: string | null;
  baseline_screenshot_url: string | null;
  pixel_diff_ratio: number | null;
  console_errors: unknown[];
  network_failures: unknown[];
  dom_diff_snippet: string | null;
  duration_ms: number | null;
  created_at: string;
}

export interface WebhookDelivery {
  id: string;
  org_id: string;
  run_id: string | null;
  target_url: string;
  event_type: string;
  payload: Record<string, unknown>;
  attempt_count: number;
  max_attempts: number;
  next_attempt_at: string;
  delivered_at: string | null;
  dead_lettered_at: string | null;
  last_error: string | null;
  created_at: string;
}

export interface AuditLog {
  id: string;
  org_id: string;
  actor_id: string;
  action: string;
  resource_type: string;
  resource_id: string;
  metadata: Record<string, unknown>;
  created_at: string;
}
