import { httpRouter } from 'convex/server';
import { httpAction } from './_generated/server';
import { internal } from './_generated/api';
import { timingSafeEqualStr, verifyGithubHmac } from './lib/crypto';

const ALLOWED_ACTIONS = new Set(['opened', 'synchronize', 'reopened', 'update']);

interface ParsedWebhook {
  repoFullName: string;
  gitSha: string;
  prNumber: number | undefined;
  action: string;
}

function parseWebhook(
  provider: 'github' | 'gitlab',
  payload: Record<string, unknown>,
): ParsedWebhook | null {
  if (provider === 'github') {
    const repo = payload.repository as { full_name?: unknown } | undefined;
    const pr = payload.pull_request as { number?: unknown; head?: { sha?: unknown } } | undefined;
    if (!repo || typeof repo.full_name !== 'string' || !pr || typeof pr.head?.sha !== 'string') {
      return null;
    }
    return {
      repoFullName: repo.full_name,
      gitSha: pr.head.sha,
      prNumber: typeof pr.number === 'number' ? pr.number : undefined,
      action: typeof payload.action === 'string' ? payload.action : '',
    };
  }

  const project = payload.project as { path_with_namespace?: unknown } | undefined;
  const attrs = payload.object_attributes as
    | { action?: unknown; iid?: unknown; last_commit?: { id?: unknown } }
    | undefined;
  if (
    !project ||
    typeof project.path_with_namespace !== 'string' ||
    !attrs ||
    typeof attrs.last_commit?.id !== 'string'
  ) {
    return null;
  }
  return {
    repoFullName: project.path_with_namespace,
    gitSha: attrs.last_commit.id,
    prNumber: typeof attrs.iid === 'number' ? attrs.iid : undefined,
    action: typeof attrs.action === 'string' ? attrs.action : '',
  };
}

const http = httpRouter();

http.route({
  path: '/webhooks/pr',
  method: 'POST',
  handler: httpAction(async (ctx, req) => {
    const rawBody = await req.text();
    const isGithub = req.headers.has('x-hub-signature-256') || req.headers.has('x-github-event');
    const isGitlab = req.headers.has('x-gitlab-token') || req.headers.has('x-gitlab-event');

    if (!isGithub && !isGitlab) {
      return new Response(JSON.stringify({ error: 'Unsupported webhook provider' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const githubSecret = process.env.GITHUB_WEBHOOK_SECRET ?? '';
    const gitlabSecret = process.env.GITLAB_WEBHOOK_SECRET ?? '';
    const provider: 'github' | 'gitlab' = isGithub ? 'github' : 'gitlab';

    const verified =
      provider === 'github'
        ? await verifyGithubHmac(rawBody, req.headers.get('x-hub-signature-256'), githubSecret)
        : gitlabSecret.length > 0 &&
          timingSafeEqualStr(req.headers.get('x-gitlab-token') ?? '', gitlabSecret);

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

    const runIds = await ctx.runMutation(internal.runs.enqueueFromWebhook, {
      repo_full_name: parsed.repoFullName,
      git_sha: parsed.gitSha,
      pr_number: parsed.prNumber,
    });

    return new Response(JSON.stringify({ enqueued: runIds.length, run_ids: runIds }), {
      status: 202,
      headers: { 'Content-Type': 'application/json' },
    });
  }),
});

export default http;
