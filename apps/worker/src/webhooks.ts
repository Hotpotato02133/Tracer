import crypto from 'node:crypto';
import { validateExternalUrlWithDns } from '@tracer/shared';
import type { Logger } from 'pino';
import { convexFns, type WorkerConvexClient } from './convexClient.js';

export interface ParsedPrWebhook {
  repoFullName: string;
  gitSha: string;
  prNumber: number | null;
  action: string;
}

export interface PendingWebhookDelivery {
  _id?: string;
  id?: string;
  target_url: string;
  event_type: string;
  payload: Record<string, unknown>;
  attempt_count: number;
  max_attempts: number;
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
  convex: WorkerConvexClient,
  workerSecret: string,
  logger: Logger,
  fetchFn: typeof fetch = fetch,
): Promise<{ delivered: number; retried: number; deadLettered: number }> {
  let delivered = 0;
  let retried = 0;
  let deadLettered = 0;

  const pending = (await convex.query(convexFns.webhooks.listPendingForWorker, {
    worker_secret: workerSecret,
  })) as PendingWebhookDelivery[];

  if (!Array.isArray(pending) || pending.length === 0) {
    return { delivered, retried, deadLettered };
  }

  for (const row of pending) {
    const deliveryId = row.id ?? row._id ?? '';
    if (!deliveryId || row.attempt_count >= row.max_attempts) {
      continue;
    }

    const nextAttemptCount = row.attempt_count + 1;
    try {
      await validateExternalUrlWithDns(row.target_url);

      const res = await fetchFn(row.target_url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Tracer-Event': row.event_type,
          'X-Tracer-Delivery-Id': deliveryId,
        },
        body: JSON.stringify(row.payload),
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
      });

      if (res.ok) {
        await convex.mutation(convexFns.webhooks.markDeliveredForWorker, {
          worker_secret: workerSecret,
          delivery_id: deliveryId,
          attempt_count: nextAttemptCount,
        });
        delivered += 1;
        continue;
      }

      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Unknown delivery error';
      const isDeadLetter = nextAttemptCount >= row.max_attempts;
      const nextAttemptAtMs = Date.now() + computeWebhookBackoffMs(nextAttemptCount);

      await convex.mutation(convexFns.webhooks.markFailedForWorker, {
        worker_secret: workerSecret,
        delivery_id: deliveryId,
        attempt_count: nextAttemptCount,
        next_attempt_at_ms: nextAttemptAtMs,
        last_error: errMsg.slice(0, 500),
        dead_letter: isDeadLetter,
      });

      if (isDeadLetter) {
        deadLettered += 1;
        logger.error({ deliveryId, err: errMsg }, 'Webhook delivery dead-lettered');
      } else {
        retried += 1;
      }
    }
  }

  return { delivered, retried, deadLettered };
}
