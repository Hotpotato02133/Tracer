import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { validateExternalUrlWithDns, type WebhookDelivery } from '@tracer/shared';
import type { Logger } from 'pino';

export interface ParsedPrWebhook {
  repoFullName: string;
  gitSha: string;
  prNumber: number | null;
  action: string;
}

export function verifyGithubSignature(
  rawBody: string | Buffer,
  signatureHeader: string | undefined | null,
  secret: string,
): boolean {
  if (!signatureHeader || !secret || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const expected = `sha256=${crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex')}`;
  const sigBuf = Buffer.from(signatureHeader, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export function verifyGitlabToken(
  tokenHeader: string | undefined | null,
  secret: string,
): boolean {
  if (!tokenHeader || !secret) {
    return false;
  }
  const tokBuf = Buffer.from(tokenHeader, 'utf8');
  const secBuf = Buffer.from(secret, 'utf8');
  if (tokBuf.length !== secBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(tokBuf, secBuf);
}

export function parsePrWebhookPayload(
  provider: 'github' | 'gitlab',
  payload: Record<string, unknown>,
): ParsedPrWebhook | null {
  if (provider === 'github') {
    const action = typeof payload.action === 'string' ? payload.action : '';
    const repo = payload.repository as { full_name?: unknown } | undefined;
    const pr = payload.pull_request as
      | { number?: unknown; head?: { sha?: unknown } }
      | undefined;

    if (
      !repo ||
      typeof repo.full_name !== 'string' ||
      !pr ||
      typeof pr.head?.sha !== 'string'
    ) {
      return null;
    }

    return {
      repoFullName: repo.full_name,
      gitSha: pr.head.sha,
      prNumber: typeof pr.number === 'number' ? pr.number : null,
      action,
    };
  }

  // GitLab Merge Request Hook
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
    prNumber: typeof attrs.iid === 'number' ? attrs.iid : null,
    action: typeof attrs.action === 'string' ? attrs.action : '',
  };
}

export function computeWebhookBackoffMs(attemptCount: number): number {
  const baseMs = 30_000; // 30s
  const maxMs = 3_600_000; // 1h
  return Math.min(maxMs, baseMs * 2 ** Math.max(0, attemptCount - 1));
}

export async function dispatchPendingWebhooks(
  supabase: SupabaseClient,
  logger: Logger,
  fetchFn: typeof fetch = fetch,
): Promise<{ delivered: number; retried: number; deadLettered: number }> {
  let delivered = 0;
  let retried = 0;
  let deadLettered = 0;

  const nowIso = new Date().toISOString();
  const { data: pending, error } = await supabase
    .from('webhook_deliveries')
    .select('*')
    .is('delivered_at', null)
    .is('dead_lettered_at', null)
    .lte('next_attempt_at', nowIso)
    .order('next_attempt_at', { ascending: true })
    .limit(20);

  if (error || !pending || pending.length === 0) {
    return { delivered, retried, deadLettered };
  }

  for (const row of pending as WebhookDelivery[]) {
    const nextAttemptCount = row.attempt_count + 1;
    try {
      await validateExternalUrlWithDns(row.target_url);

      const res = await fetchFn(row.target_url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Tracer-Event': row.event_type,
          'X-Tracer-Delivery-Id': row.id,
        },
        body: JSON.stringify(row.payload),
        // Redirects could point at internal hosts that skipped the SSRF check above
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
      });

      if (res.ok) {
        await supabase
          .from('webhook_deliveries')
          .update({
            attempt_count: nextAttemptCount,
            delivered_at: new Date().toISOString(),
            last_error: null,
          })
          .eq('id', row.id);
        delivered += 1;
        continue;
      }

      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Unknown delivery error';
      const isDeadLetter = nextAttemptCount >= row.max_attempts;
      const nextAttemptAt = new Date(
        Date.now() + computeWebhookBackoffMs(nextAttemptCount),
      ).toISOString();

      await supabase
        .from('webhook_deliveries')
        .update({
          attempt_count: nextAttemptCount,
          next_attempt_at: nextAttemptAt,
          dead_lettered_at: isDeadLetter ? new Date().toISOString() : null,
          last_error: errMsg.slice(0, 500),
        })
        .eq('id', row.id);

      if (isDeadLetter) {
        deadLettered += 1;
        logger.error({ deliveryId: row.id, err: errMsg }, 'Webhook delivery dead-lettered');
      } else {
        retried += 1;
      }
    }
  }

  return { delivered, retried, deadLettered };
}
