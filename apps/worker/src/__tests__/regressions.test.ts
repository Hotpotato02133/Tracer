import type { SupabaseClient } from '@supabase/supabase-js';
import { encryptSecret, type TestSecret } from '@tracer/shared';
import pino from 'pino';
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { compressToWebp, computePixelDiffRatio, decodeToPng } from '../media.js';
import { claimNextQueuedRun, finalizeRun } from '../queue.js';
import { cleanupExpiredArtifacts } from '../retention.js';
import { resolveSecretsInMemory } from '../secrets.js';
import { dispatchPendingWebhooks } from '../webhooks.js';

const logger = pino({ level: 'silent' });

type Call = { table: string; ops: Array<[string, ...unknown[]]> };

/** Records query-builder calls and answers each query with respond(call). */
function fakeSupabase(respond: (call: Call) => { data?: unknown; error?: { message: string } | null }) {
  const calls: Call[] = [];
  const removed: string[] = [];
  const client = {
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      const builder: unknown = new Proxy(
        {},
        {
          get(_target, prop: string) {
            if (prop === 'then') {
              return (resolve: (v: unknown) => void) =>
                resolve({ data: null, error: null, ...respond(call) });
            }
            return (...args: unknown[]) => {
              call.ops.push([prop, ...args]);
              return builder;
            };
          },
        },
      );
      return builder;
    },
    rpc: async () => ({ data: null, error: { message: 'permission denied' } }),
    storage: {
      from: () => ({
        remove: async (paths: string[]) => {
          removed.push(...paths);
          return { error: null };
        },
      }),
    },
  };
  return { client: client as unknown as SupabaseClient, calls, removed };
}

function updatePayload(calls: Call[]): Record<string, unknown> {
  const op = calls.flatMap((c) => c.ops).find(([name]) => name === 'update');
  return op?.[1] as Record<string, unknown>;
}

describe('Outbound webhook dispatch', () => {
  // An IP literal avoids a real DNS lookup in the SSRF check
  const delivery = {
    id: 'd1',
    target_url: 'https://1.1.1.1/hook',
    event_type: 'run.completed',
    payload: {},
    attempt_count: 4,
    max_attempts: 5,
  };

  it('dead-letters exhausted deliveries and excludes them from the queue', async () => {
    const { client, calls } = fakeSupabase((c) =>
      c.ops[0]?.[0] === 'select' ? { data: [delivery] } : {},
    );
    const result = await dispatchPendingWebhooks(client, logger, async () => new Response('', { status: 500 }));

    expect(result.deadLettered).toBe(1);
    expect(updatePayload(calls).dead_lettered_at).toEqual(expect.any(String));
    expect(calls[0]!.ops).toContainEqual(['is', 'dead_lettered_at', null]);
  });

  it('does not follow redirects, which would bypass the SSRF check', async () => {
    const { client } = fakeSupabase((c) =>
      c.ops[0]?.[0] === 'select' ? { data: [{ ...delivery, attempt_count: 0 }] } : {},
    );
    const fetchFn = vi.fn<typeof fetch>(async () => new Response(null, { status: 302 }));
    const result = await dispatchPendingWebhooks(client, logger, fetchFn);

    expect(fetchFn.mock.calls[0]![1]).toMatchObject({ redirect: 'manual' });
    expect(result).toEqual({ delivered: 0, retried: 1, deadLettered: 0 });
  });
});

describe('Run leases', () => {
  it('only saves a result while the worker still holds the run', async () => {
    const held = fakeSupabase(() => ({ data: [{ id: 'r1' }] }));
    await finalizeRun(held.client, 'r1', 'w1', { status: 'passed' });
    expect(held.calls[0]!.ops).toContainEqual(['eq', 'worker_id', 'w1']);
    expect(held.calls[0]!.ops).toContainEqual(['eq', 'status', 'running']);

    const lost = fakeSupabase(() => ({ data: [] }));
    await expect(finalizeRun(lost.client, 'r1', 'w1', { status: 'passed' })).rejects.toThrow(
      'no longer leased',
    );
  });

  it('reports claim failures instead of looking idle', async () => {
    const { client } = fakeSupabase(() => ({}));
    await expect(claimNextQueuedRun(client, 'w1', 60)).rejects.toThrow('permission denied');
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

describe('Artifact retention', () => {
  it('removes screenshots of errored runs that never produced a trace', async () => {
    const { client, removed } = fakeSupabase((c) => {
      const columns = String(c.ops[0]?.[1] ?? '');
      if (c.table === 'organizations') return { data: [{ id: 'o1', retention_days: 7 }] };
      if (c.table === 'test_runs' && columns.includes('run_steps!inner')) {
        return { data: [{ id: 'r1', trace_archive_url: null }] };
      }
      if (c.table === 'run_steps' && c.ops[0]?.[0] === 'select') {
        return {
          data: [{ id: 's1', screenshot_url: 'https://x/tracer-artifacts/o1/p1/r1/step-0.webp' }],
        };
      }
      return { data: [] };
    });

    const result = await cleanupExpiredArtifacts(client, logger);
    expect(removed).toEqual(['o1/p1/r1/step-0.webp']);
    expect(result.prunedRuns).toBe(1);
  });
});
