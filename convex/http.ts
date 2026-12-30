import { httpRouter } from 'convex/server';
import { httpAction } from './_generated/server';
import { internal } from './_generated/api';
import { timingSafeEqualStr, verifyGithubHmac } from './lib/crypto';

const TRIGGER_ACTIONS = {
  github: new Set(['opened', 'synchronize', 'reopened']),
  gitlab: new Set(['open', 'reopen', 'update']),
};

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

interface ParsedWebhook {
  repoFullName: string;
  gitSha: string;
  prNumber: number | undefined;
  action: string;
  hasNewCommits: boolean;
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
      hasNewCommits: true,
    };
  }

  const project = payload.project as { path_with_namespace?: unknown } | undefined;
  const attrs = payload.object_attributes as
    | { action?: unknown; iid?: unknown; oldrev?: unknown; last_commit?: { id?: unknown } }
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
    // GitLab also sends 'update' for label/title edits; only pushes carry oldrev
    hasNewCommits: attrs.action !== 'update' || typeof attrs.oldrev === 'string',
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
      return json(400, { error: 'Unsupported webhook provider' });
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

    const { runIds, quotaSkipped } = await ctx.runMutation(internal.runs.enqueueFromWebhook, {
      repo_full_name: parsed.repoFullName,
      git_sha: parsed.gitSha,
      pr_number: parsed.prNumber,
    });

    return json(202, {
      enqueued: runIds.length,
      run_ids: runIds,
      quota_skipped: quotaSkipped,
    });
  }),
});

export default http;
