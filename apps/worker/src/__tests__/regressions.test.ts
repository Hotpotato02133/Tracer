import { encryptSecret, type TestSecret } from '@tracer/shared';
import pino from 'pino';
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import type { WorkerConvexClient } from '../convexClient.js';
import { compressToWebp, computePixelDiffRatio, decodeToPng } from '../media.js';
import { claimNextQueuedRun, finalizeRun } from '../queue.js';
import { resolveSecretsInMemory } from '../secrets.js';
import { dispatchPendingWebhooks } from '../webhooks.js';

const logger = pino({ level: 'silent' });
const WORKER_SECRET = 'test-worker-secret';

function fakeConvex(options: {
  query?: (name: unknown, args: Record<string, unknown>) => Promise<unknown>;
  mutation?: (name: unknown, args: Record<string, unknown>) => Promise<unknown>;
}) {
  const queries: Array<{ args: Record<string, unknown> }> = [];
  const mutations: Array<{ args: Record<string, unknown> }> = [];

  const client: WorkerConvexClient = {
    query: async (name, args) => {
      queries.push({ args });
      return options.query ? options.query(name, args) : null;
    },
    mutation: async (name, args) => {
      mutations.push({ args });
      return options.mutation ? options.mutation(name, args) : null;
    },
  };

  return { client, queries, mutations };
}

describe('Outbound webhook dispatch', () => {
  const delivery = {
    id: 'd1',
    target_url: 'https://1.1.1.1/hook',
    event_type: 'run.completed',
    payload: {},
    attempt_count: 4,
    max_attempts: 5,
  };

  it('dead-letters exhausted deliveries', async () => {
    const { client, mutations } = fakeConvex({
      query: async () => [delivery],
      mutation: async () => ({ ok: true }),
    });
    const result = await dispatchPendingWebhooks(
      client,
      WORKER_SECRET,
      logger,
      async () => new Response('', { status: 500 }),
    );

    expect(result.deadLettered).toBe(1);
    expect(mutations[0]?.args).toMatchObject({
      delivery_id: 'd1',
      dead_letter: true,
      attempt_count: 5,
    });
  });

  it('does not follow redirects, which would bypass the SSRF check', async () => {
    const { client } = fakeConvex({
      query: async () => [{ ...delivery, attempt_count: 0 }],
      mutation: async () => ({ ok: true }),
    });
    const fetchFn = vi.fn<typeof fetch>(async () => new Response(null, { status: 302 }));
    const result = await dispatchPendingWebhooks(client, WORKER_SECRET, logger, fetchFn);

    expect(fetchFn.mock.calls[0]![1]).toMatchObject({ redirect: 'manual' });
    expect(result).toEqual({ delivered: 0, retried: 1, deadLettered: 0 });
  });
});

describe('Run leases', () => {
  it('propagates lease loss errors from finalizeRun', async () => {
    const lost = fakeConvex({
      mutation: async () => {
        throw new Error('Run r1 is no longer leased by worker w1');
      },
    });
    await expect(
      finalizeRun(lost.client, WORKER_SECRET, 'r1', 'w1', { status: 'passed' }),
    ).rejects.toThrow('no longer leased');
  });

  it('reports claim failures instead of looking idle', async () => {
    const { client } = fakeConvex({
      mutation: async () => {
        throw new Error('Unauthorized worker request');
      },
    });
    await expect(claimNextQueuedRun(client, WORKER_SECRET, 'w1', 60)).rejects.toThrow(
      'Unauthorized worker request',
    );
  });
});

describe('Secret precedence', () => {
  it('prefers project secrets over org-wide ones regardless of row order', () => {
    const keyHex = 'ab'.repeat(32);
    const make = (value: string, projectId: string | null): TestSecret => ({
      ...encryptSecret(value, keyHex, 1, 'org-1'),
      id: value,
      org_id: 'org-1',
      project_id: projectId,
      key_name: 'PASS',
      created_by: 'u',
      created_at: '',
      updated_at: '',
    });
    const org = make('org-value', null);
    const project = make('project-value', 'p1');

    expect(resolveSecretsInMemory([project, org], keyHex).byKey.get('PASS')).toBe('project-value');
    expect(resolveSecretsInMemory([org, project], keyHex).byKey.get('PASS')).toBe('project-value');
  });
});

describe('Visual diffing', () => {
  it('reports no diff for identical screenshots larger than 1280x720', async () => {
    const screenshot = await sharp({
      create: { width: 1920, height: 1080, channels: 3, background: '#336699' },
    })
      .png()
      .toBuffer();
    const stored = await compressToWebp(screenshot);
    expect(computePixelDiffRatio(await decodeToPng(stored), await decodeToPng(stored))).toBe(0);
  });
});
