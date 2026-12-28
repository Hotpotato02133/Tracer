// Supabase Edge Function: webhook-ingress
// Receives GitHub PR / GitLab MR webhooks, verifies HMAC-SHA256 / token using timing-safe
// comparison, checks org monthly quota, and enqueues test_runs with git_sha & pr_number.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.47.10';

const ALLOWED_ACTIONS = new Set(['opened', 'synchronize', 'reopened', 'update']);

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
    };
  }

  const project = payload.project as { path_with_namespace?: unknown } | undefined;
  const attrs = payload.object_attributes as
    | { action?: unknown; iid?: unknown; last_commit?: { id?: unknown } }
    | undefined;
  if (!project || typeof project.path_with_namespace !== 'string' || !attrs || typeof attrs.last_commit?.id !== 'string') {
    return null;
  }
  return {
    repoFullName: project.path_with_namespace,
    gitSha: attrs.last_commit.id,
    prNumber: typeof attrs.iid === 'number' ? attrs.iid : null,
    action: typeof attrs.action === 'string' ? attrs.action : '',
  };
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const githubSecret = Deno.env.get('GITHUB_WEBHOOK_SECRET') ?? '';
  const gitlabSecret = Deno.env.get('GITLAB_WEBHOOK_SECRET') ?? '';

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Supabase configuration missing' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const rawBody = await req.text();
  const isGithub = req.headers.has('x-hub-signature-256') || req.headers.has('x-github-event');
  const isGitlab = req.headers.has('x-gitlab-token') || req.headers.has('x-gitlab-event');

  if (!isGithub && !isGitlab) {
    return new Response(JSON.stringify({ error: 'Unsupported webhook provider' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const provider: 'github' | 'gitlab' = isGithub ? 'github' : 'gitlab';
  const verified =
    provider === 'github'
      ? await verifyGithubHmac(rawBody, req.headers.get('x-hub-signature-256'), githubSecret)
      : timingSafeEqualStr(req.headers.get('x-gitlab-token') ?? '', gitlabSecret) && gitlabSecret.length > 0;

  if (!verified) {
    return new Response(JSON.stringify({ error: 'Invalid webhook signature' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON payload' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const parsed = parseWebhook(provider, payload);
  if (!parsed || !ALLOWED_ACTIONS.has(parsed.action)) {
    return new Response(JSON.stringify({ ignored: true }), {
      status: 202,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey);
  const { data: projects } = await supabase
    .from('projects')
    .select('id, org_id')
    .eq('repo_full_name', parsed.repoFullName);

  if (!projects || projects.length === 0) {
    return new Response(JSON.stringify({ enqueued: 0, run_ids: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const runIds: string[] = [];

  for (const project of projects as Array<{ id: string; org_id: string }>) {
    const { data: quotaRows } = await supabase.rpc('check_org_quota', { p_org_id: project.org_id });
    const allowed = Array.isArray(quotaRows) && quotaRows[0] ? Boolean(quotaRows[0].allowed) : true;
    if (!allowed) {
      continue;
    }

    const { data: suites } = await supabase
      .from('test_suites')
      .select('id')
      .eq('project_id', project.id);

    for (const suite of (suites as Array<{ id: string }> | null) ?? []) {
      const { data: inserted } = await supabase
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

      if (inserted?.id) {
        runIds.push(inserted.id as string);
      }
    }
  }

  return new Response(JSON.stringify({ enqueued: runIds.length, run_ids: runIds }), {
    status: 202,
    headers: { 'Content-Type': 'application/json' },
  });
});
