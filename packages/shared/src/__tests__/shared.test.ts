import { describe, expect, it } from 'vitest';
import {
  PlannerOutputSchema,
  SelfHealOutputSchema,
  SsrfValidationError,
  StepEvalOutputSchema,
  decryptSecret,
  encryptSecret,
  isPrivateOrReservedIp,
  redactSecrets,
  redactValue,
  validateExternalUrl,
  validateExternalUrlWithDns,
} from '../index.js';

describe('AI Zod Schemas', () => {
  it('validates a valid planner output', () => {
    const parsed = PlannerOutputSchema.parse({
      steps: [
        {
          action_type: 'goto',
          target_description: 'Navigate to login page',
          locator_hint: null,
          value: 'https://example.com/login',
          secret_ref: null,
        },
        {
          action_type: 'fill',
          target_description: 'Fill password input',
          locator_hint: 'input[type="password"]',
          value: null,
          secret_ref: 'DEMO_USER_PASSWORD',
        },
      ],
    });
    expect(parsed.steps).toHaveLength(2);
  });

  it('rejects empty planner steps', () => {
    expect(() => PlannerOutputSchema.parse({ steps: [] })).toThrow();
  });

  it('validates self-heal and step-eval schemas', () => {
    expect(
      SelfHealOutputSchema.parse({
        found: true,
        resolved_selector: 'button:has-text("Sign In")',
        reasoning: 'Button label updated from Login to Sign In',
      }).found,
    ).toBe(true);

    expect(
      StepEvalOutputSchema.parse({
        passed: true,
        confidence: 96,
        regression_detected: false,
        eval_reasoning: 'Dashboard loaded cleanly without console errors.',
      }).confidence,
    ).toBe(96);
  });
});

describe('SSRF & DNS Validator', () => {
  it('allows valid public HTTPS URLs', () => {
    const url = validateExternalUrl('https://example.com/app');
    expect(url.hostname).toBe('example.com');
  });

  it.each([
    'http://localhost:3000',
    'http://sub.localhost/test',
    'http://metadata.google.internal/computeMetadata/v1/',
    'http://127.0.0.1/admin',
    'http://10.0.0.5:8080',
    'http://172.16.0.1',
    'http://192.168.1.1',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]:8080',
    'http://[::ffff:127.0.0.1]/',
    'file:///etc/passwd',
    'https://user:pass@example.com',
  ])('blocks unsafe URL: %s', (unsafeUrl) => {
    expect(() => validateExternalUrl(unsafeUrl)).toThrow(SsrfValidationError);
  });

  it('identifies private IPv6 ULA and link-local ranges', () => {
    expect(isPrivateOrReservedIp('fc00::1')).toBe(true);
    expect(isPrivateOrReservedIp('fd12:3456:789a::1')).toBe(true);
    expect(isPrivateOrReservedIp('fe80::1%eth0')).toBe(true);
    expect(isPrivateOrReservedIp('93.184.216.34')).toBe(false);
  });

  it('blocks DNS rebinding to private IPs', async () => {
    const fakeLookup = async () => [{ address: '10.20.30.40', family: 4 }];
    await expect(
      validateExternalUrlWithDns('https://rebind.example.com', fakeLookup as never),
    ).rejects.toThrow(SsrfValidationError);
  });

  it('allows DNS resolving to public IPs', async () => {
    const fakeLookup = async () => [{ address: '93.184.216.34', family: 4 }];
    const result = await validateExternalUrlWithDns('https://example.com', fakeLookup as never);
    expect(result.resolvedAddresses).toEqual(['93.184.216.34']);
  });
});

describe('AES-256-GCM Envelope Crypto', () => {
  const keyHex = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

  it('encrypts and decrypts with AAD', () => {
    const encrypted = encryptSecret('super-secret-token', keyHex, 1, 'org-123');
    const decrypted = decryptSecret(encrypted, keyHex, 'org-123');
    expect(decrypted).toBe('super-secret-token');
  });

  it('fails decryption when AAD or auth_tag is tampered', () => {
    const encrypted = encryptSecret('super-secret-token', keyHex, 1, 'org-123');
    expect(() => decryptSecret(encrypted, keyHex, 'org-999')).toThrow();
  });
});

describe('Secret Redaction', () => {
  it('redacts secrets in strings and nested objects', () => {
    const secrets = ['secret', 'secret-long-token'];
    expect(redactSecrets('auth=secret-long-token&fallback=secret', secrets)).toBe(
      'auth=[REDACTED]&fallback=[REDACTED]',
    );

    const obj = {
      message: 'Failed with secret-long-token',
      nested: ['ok', { token: 'secret' }],
    };
    expect(redactValue(obj, secrets)).toEqual({
      message: 'Failed with [REDACTED]',
      nested: ['ok', { token: '[REDACTED]' }],
    });
  });
});
