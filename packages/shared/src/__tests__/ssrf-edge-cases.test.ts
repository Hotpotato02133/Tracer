import { describe, expect, it } from 'vitest';
import { isPrivateOrReservedIp, validateExternalUrl } from '../security/ssrf.js';

describe('SSRF edge cases', () => {
  it('blocks IPv6 forms that embed private IPv4 addresses', () => {
    expect(isPrivateOrReservedIp('::7f00:1')).toBe(true);
    expect(isPrivateOrReservedIp('64:ff9b::7f00:1')).toBe(true);
    expect(isPrivateOrReservedIp('::ffff:10.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('::ffff:8.8.8.8')).toBe(false);
    expect(isPrivateOrReservedIp('2606:4700:4700::1111')).toBe(false);
  });

  it('blocks internal hostnames written with a trailing dot', () => {
    expect(() => validateExternalUrl('http://localhost./')).toThrow();
    expect(() => validateExternalUrl('http://metadata.google.internal./')).toThrow();
    expect(validateExternalUrl('https://example.com./').protocol).toBe('https:');
  });
});
