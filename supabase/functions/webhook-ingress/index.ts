// Supabase Edge Function: webhook-ingress
// Receives GitHub PR / GitLab MR webhooks, verifies HMAC-SHA256 / token using timing-safe
// comparison, checks org monthly quota, and enqueues test_runs with git_sha & pr_number.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.47.10';

const TRIGGER_ACTIONS = {
  github: new Set(['opened', 'synchronize', 'reopened']),
  gitlab: new Set(['open', 'reopen', 'update']),
} as const;

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i]! ^ bb[i]!;
  }
  return diff === 0;
}

async function verifyGithubHmac(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
): Promise<boolean> {
  if (!signatureHeader || !signatureHeader.startsWith('sha256=') || !secret) {
    return false;
  }
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sigBytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(rawBody)));
  const expectedHex = Array.from(sigBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return timingSafeEqualStr(signatureHeader, `sha256=${expectedHex}`);
}

interface ParsedWebhook {
  repoFullName: string;
  gitSha: string;
  prNumber: number | null;
  action: string;
  hasNewCommits: boolean;
}

function parseWebhook(provider: 'github' | 'gitlab', payload: Record<string, unknown>): ParsedWebhook | null {
  if (provider === 'github') {
    const repo = payload.repository as { full_name?: unknown } | undefined;
    const pr = payload.pull_request as { number?: unknown; head?: { sha?: unknown } } | undefined;
    if (!repo || typeof repo.full_name !== 'string' || !pr || typeof pr.head?.sha !== 'string') {
      return null;
    }
    return {
      repoFullName: repo.full_name,
      gitSha: pr.head.sha,
      prNumber: typeof pr.number === 'number' ? pr.number : null,
      action: typeof payload.action === 'string' ? payload.action : '',
      hasNewCommits: true,
    };
  }

  const project = payload.project as { path_with_namespace?: unknown } | undefined;
  const attrs = payload.object_attributes as
    | { action?: unknown; iid?: unknown; oldrev?: unknown; last_commit?: { id?: unknown } }
    | undefined;
  if (!project || typeof project.path_with_namespace !== 'string' || !attrs || typeof attrs.last_commit?.id !== 'string') {
    return null;
  }
  return {
    repoFullName: project.path_with_namespace,
    gitSha: attrs.last_commit.id,
    prNumber: typeof attrs.iid === 'number' ? attrs.iid : null,
    action: typeof attrs.action === 'string' ? attrs.action : '',
    // GitLab also sends 'update' for label/title edits; only pushes carry oldrev
    hasNewCommits: attrs.action !== 'update' || typeof attrs.oldrev === 'string',
  };
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return json(405, { error: 'Method not allowed' });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const githubSecret = Deno.env.get('GITHUB_WEBHOOK_SECRET') ?? '';
  const gitlabSecret = Deno.env.get('GITLAB_WEBHOOK_SECRET') ?? '';

  if (!supabaseUrl || !serviceRoleKey) {
    return json(500, { error: 'Supabase configuration missing' });
  }

  const rawBody = await req.text();
  const isGithub = req.headers.has('x-hub-signature-256') || req.headers.has('x-github-event');
  const isGitlab = req.headers.has('x-gitlab-token') || req.headers.has('x-gitlab-event');

  if (!isGithub && !isGitlab) {
    return json(400, { error: 'Unsupported webhook provider' });
  }

  const provider: 'github' | 'gitlab' = isGithub ? 'github' : 'gitlab';
  const verified =
    provider === 'github'
      ? await verifyGithubHmac(rawBody, req.headers.get('x-hub-signature-256'), githubSecret)
      : timingSafeEqualStr(req.headers.get('x-gitlab-token') ?? '', gitlabSecret) && gitlabSecret.length > 0;

  if (!verified) {
    return json(401, { error: 'Invalid webhook signature' });
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return json(400, { error: 'Invalid JSON payload' });
  }

  const parsed = parseWebhook(provider, payload);
  if (!parsed || !TRIGGER_ACTIONS[provider].has(parsed.action) || !parsed.hasNewCommits) {
    return json(202, { ignored: true });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
  const { data: projects, error: projectsErr } = await supabase
    .from('projects')
    .select('id, org_id')
    .eq('repo_full_name', parsed.repoFullName);

  if (projectsErr) {
    console.error('project lookup failed', projectsErr.message);
    return json(500, { error: 'Failed to enqueue runs' });
  }

  const runIds: string[] = [];
  let quotaSkipped = 0;
  let failed = 0;

  for (const project of (projects ?? []) as Array<{ id: string; org_id: string }>) {
    const { data: suites, error: suitesErr } = await supabase
      .from('test_suites')
      .select('id')
      .eq('project_id', project.id);

    if (suitesErr) {
      console.error('suite lookup failed', suitesErr.message);
      failed += 1;
      continue;
    }

    for (const suite of suites as Array<{ id: string }>) {
      // Checked per run: a project with many suites could otherwise overshoot its quota
      const { data: quotaRows, error: quotaErr } = await supabase.rpc('check_org_quota', {
        p_org_id: project.org_id,
      });
      if (quotaErr) {
        console.error('quota check failed', quotaErr.message);
        failed += 1;
        continue;
      }
      if (!quotaRows?.[0]?.allowed) {
        quotaSkipped += 1;
        continue;
      }

      const { data: inserted, error: insertErr } = await supabase
        .from('test_runs')
        .insert({
          suite_id: suite.id,
          status: 'queued',
          trigger_source: 'webhook',
          git_sha: parsed.gitSha,
          pr_number: parsed.prNumber,
        })
        .select('id')
        .single();

      if (insertErr || !inserted) {
        console.error('run insert failed', insertErr?.message);
        failed += 1;
        continue;
      }
      runIds.push(inserted.id as string);
    }
  }

  return json(failed > 0 ? 500 : 202, {
    enqueued: runIds.length,
    run_ids: runIds,
    quota_skipped: quotaSkipped,
    failed,
  });
});
