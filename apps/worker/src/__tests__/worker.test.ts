import crypto from 'node:crypto';
import { encryptSecret, type TestSecret } from '@tracer/shared';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { withRateLimitBackoff } from '../ai.js';
import { loadWorkerConfig } from '../config.js';
import { compressToWebp, computePixelDiffRatio } from '../media.js';
import { extractStoragePath } from '../retention.js';
import { resolveSecretsInMemory, sanitizePayload, sanitizeText } from '../secrets.js';
import {
  computeWebhookBackoffMs,
  parsePrWebhookPayload,
  verifyGithubSignature,
  verifyGitlabToken,
} from '../webhooks.js';

function makeSolidPng(width: number, height: number, r: number, g: number, b: number): Buffer {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (width * y + x) << 2;
      png.data[idx] = r;
      png.data[idx + 1] = g;
      png.data[idx + 2] = b;
      png.data[idx + 3] = 255;
    }
  }
  return PNG.sync.write(png);
}

describe('Worker Config', () => {
  const validEnv = {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    GEMINI_API_KEY: 'gemini-key',
    SECRETS_ENCRYPTION_KEY_HEX: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  };

  it('parses valid worker environment variables with defaults', () => {
    const cfg = loadWorkerConfig(validEnv);
    expect(cfg.WORKER_MAX_CONCURRENCY).toBe(2);
    expect(cfg.WORKER_LEASE_SECONDS).toBe(60);
    expect(cfg.METRICS_PORT).toBe(9090);
  });

  it('rejects invalid encryption key hex', () => {
    expect(() =>
      loadWorkerConfig({ ...validEnv, SECRETS_ENCRYPTION_KEY_HEX: 'short-key' }),
    ).toThrow();
  });
});

describe('Secret Resolver & Redaction', () => {
  const keyHex = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

  it('decrypts org-scoped secrets in memory and redacts them from logs', () => {
    const encrypted = encryptSecret('my-top-secret-password', keyHex, 1, 'org-1');
    const record: TestSecret = {
      id: 'sec-1',
      org_id: 'org-1',
      project_id: null,
      key_name: 'STAGING_PASS',
      ciphertext: encrypted.ciphertext,
      iv: encrypted.iv,
      auth_tag: encrypted.auth_tag,
      key_version: 1,
      created_by: 'user-1',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const resolved = resolveSecretsInMemory([record], keyHex);
    expect(resolved.byKey.get('STAGING_PASS')).toBe('my-top-secret-password');
    expect(sanitizeText('Typed my-top-secret-password into form', resolved.values)).toBe(
      'Typed [REDACTED] into form',
    );
    expect(sanitizePayload({ err: 'my-top-secret-password leaked' }, resolved.values)).toEqual({
      err: '[REDACTED] leaked',
    });
  });
});

describe('Media & Pixelmatch Diffing', () => {
  it('compresses PNG to WebP and computes accurate pixel diff ratios', async () => {
    const pngA = makeSolidPng(32, 32, 10, 20, 30);
    const pngB = makeSolidPng(32, 32, 10, 20, 30);
    const pngC = makeSolidPng(32, 32, 240, 240, 240);

    expect(computePixelDiffRatio(pngA, pngB)).toBe(0);
    expect(computePixelDiffRatio(pngA, pngC)).toBe(1);

    const webp = await compressToWebp(pngA);
    expect(webp.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(webp.subarray(8, 12).toString('ascii')).toBe('WEBP');
  });
});

describe('Free-Tier 429 Backoff & Retention Helpers', () => {
  it('retries on 429 RESOURCE_EXHAUSTED and succeeds', async () => {
    let attempts = 0;
    const delays: number[] = [];
    const result = await withRateLimitBackoff(
      async () => {
        attempts += 1;
        if (attempts < 3) {
          const err = Object.assign(new Error('429 RESOURCE_EXHAUSTED'), { status: 429 });
          throw err;
        }
        return 'ok';
      },
      {
        maxRetries: 3,
        baseDelayMs: 100,
        sleepFn: async (ms) => {
          delays.push(ms);
        },
      },
    );

    expect(result).toBe('ok');
    expect(attempts).toBe(3);
    expect(delays).toHaveLength(2);
    expect(delays[0]!).toBeGreaterThanOrEqual(100);
    expect(delays[1]!).toBeGreaterThanOrEqual(200);
  });

  it('does not retry non-429 errors', async () => {
    let attempts = 0;
    await expect(
      withRateLimitBackoff(
        async () => {
          attempts += 1;
          throw new Error('400 Invalid request');
        },
        { maxRetries: 3, sleepFn: async () => undefined },
      ),
    ).rejects.toThrow('400 Invalid request');
    expect(attempts).toBe(1);
  });

  it('extracts storage object path from public artifact URLs', () => {
    expect(
      extractStoragePath(
        'https://xyz.supabase.co/storage/v1/object/public/tracer-artifacts/org-1/proj-1/run-1/step-0.webp?download=1',
      ),
    ).toBe('org-1/proj-1/run-1/step-0.webp');
    expect(extractStoragePath('https://example.com/other.png')).toBeNull();
    expect(extractStoragePath(null)).toBeNull();
  });
});

describe('CI/CD Webhooks (HMAC, Parsing, Backoff)', () => {
  it('verifies GitHub HMAC-SHA256 signatures with timing-safe comparison', () => {
    const secret = 'whsec_test_secret';
    const body = JSON.stringify({ action: 'opened' });
    const sig = `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;

    expect(verifyGithubSignature(body, sig, secret)).toBe(true);
    expect(verifyGithubSignature(`${body} `, sig, secret)).toBe(false);
    expect(verifyGithubSignature(body, 'sha256=deadbeef', secret)).toBe(false);
    expect(verifyGithubSignature(body, undefined, secret)).toBe(false);
  });

  it('verifies GitLab webhook tokens', () => {
    expect(verifyGitlabToken('gl-token-123', 'gl-token-123')).toBe(true);
    expect(verifyGitlabToken('gl-token-999', 'gl-token-123')).toBe(false);
    expect(verifyGitlabToken(null, 'gl-token-123')).toBe(false);
  });

  it('parses GitHub and GitLab PR/MR payloads', () => {
    expect(
      parsePrWebhookPayload('github', {
        action: 'synchronize',
        repository: { full_name: 'acme/web' },
        pull_request: { number: 12, head: { sha: 'abc123' } },
      }),
    ).toEqual({
      repoFullName: 'acme/web',
      gitSha: 'abc123',
      prNumber: 12,
      action: 'synchronize',
    });

    expect(
      parsePrWebhookPayload('gitlab', {
        project: { path_with_namespace: 'acme/web' },
        object_attributes: {
          action: 'update',
          iid: 7,
          last_commit: { id: 'def456' },
        },
      }),
    ).toEqual({
      repoFullName: 'acme/web',
      gitSha: 'def456',
      prNumber: 7,
      action: 'update',
    });

    expect(parsePrWebhookPayload('github', { action: 'ping' })).toBeNull();
  });

  it('computes capped exponential backoff for outbound webhook retries', () => {
    expect(computeWebhookBackoffMs(1)).toBe(30_000);
    expect(computeWebhookBackoffMs(2)).toBe(60_000);
    expect(computeWebhookBackoffMs(10)).toBe(3_600_000);
  });
});
