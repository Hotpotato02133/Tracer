import dns from 'node:dns/promises';
import net from 'node:net';

export class SsrfValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SsrfValidationError';
  }
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
]);

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.');
  if (parts.length !== 4) {
    throw new SsrfValidationError(`Invalid IPv4 address: ${ip}`);
  }
  let result = 0;
  for (const part of parts) {
    const num = Number(part);
    if (!Number.isInteger(num) || num < 0 || num > 255) {
      throw new SsrfValidationError(`Invalid IPv4 octet in: ${ip}`);
    }
    result = ((result << 8) | num) >>> 0;
  }
  return result;
}

function inIpv4Cidr(ipInt: number, baseIp: string, prefixLen: number): boolean {
  const baseInt = ipv4ToInt(baseIp);
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

const BLOCKED_IPV4_CIDRS: ReadonlyArray<readonly [string, number]> = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const version = net.isIP(normalized);

  if (version === 4) {
    const ipInt = ipv4ToInt(normalized);
    return BLOCKED_IPV4_CIDRS.some(([base, prefix]) => inIpv4Cidr(ipInt, base, prefix));
  }

  if (version === 6) {
    // Strip zone index if present (e.g. fe80::1%eth0)
    const noZone = normalized.split('%')[0] ?? normalized;

    // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1 or ::ffff:7f00:1
    if (noZone.startsWith('::ffff:')) {
      const tail = noZone.slice(7);
      if (net.isIP(tail) === 4) {
        return isPrivateOrReservedIp(tail);
      }
      const hexParts = tail.split(':');
      if (hexParts.length === 2) {
        const hi = Number.parseInt(hexParts[0] ?? '', 16);
        const lo = Number.parseInt(hexParts[1] ?? '', 16);
        if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
          const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
          return isPrivateOrReservedIp(ipv4);
        }
      }
    }

    if (noZone === '0:0:0:0:0:0:0:1') return true;
    // ::/96 (unspecified, loopback, IPv4-compatible) and 64:ff9b::/96 (NAT64) can reach IPv4 hosts
    if (noZone.startsWith('::') || noZone.startsWith('64:ff9b:')) return true;

    // Parse first hextet for prefix checks: fc00::/7 (ULA), fe80::/10 (link-local), ff00::/8 (multicast)
    const firstHextet = Number.parseInt(noZone.split(':')[0] || '0', 16);
    if ((firstHextet & 0xfe00) === 0xfc00) return true; // fc00::/7
    if ((firstHextet & 0xffc0) === 0xfe80) return true; // fe80::/10
    if ((firstHextet & 0xff00) === 0xff00) return true; // ff00::/8
    return false;
  }

  return true;
}

export function validateExternalUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SsrfValidationError(`Invalid URL: ${rawUrl}`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SsrfValidationError(`Disallowed URL protocol: ${parsed.protocol}`);
  }

  if (parsed.username !== '' || parsed.password !== '') {
    throw new SsrfValidationError('URLs containing embedded credentials are not allowed');
  }

  // Strip the root dot too: 'localhost.' resolves the same as 'localhost'
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!hostname) {
    throw new SsrfValidationError('URL hostname is required');
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new SsrfValidationError(`Blocked internal hostname: ${hostname}`);
  }

  if (net.isIP(hostname) !== 0 && isPrivateOrReservedIp(hostname)) {
    throw new SsrfValidationError(`Blocked private or reserved IP address: ${hostname}`);
  }

  return parsed;
}

export async function validateExternalUrlWithDns(
  rawUrl: string,
  lookupFn: typeof dns.lookup = dns.lookup,
): Promise<{ url: URL; resolvedAddresses: string[] }> {
  const url = validateExternalUrl(rawUrl);
  const hostname = url.hostname.replace(/^\[|\]$/g, '');

  if (net.isIP(hostname) !== 0) {
    return { url, resolvedAddresses: [hostname] };
  }

  const records = await lookupFn(hostname, { all: true });
  if (records.length === 0) {
    throw new SsrfValidationError(`DNS resolution returned no records for ${hostname}`);
  }

  const resolvedAddresses: string[] = [];
  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new SsrfValidationError(
        `DNS resolution for ${hostname} pointed to blocked IP: ${record.address}`,
      );
    }
    resolvedAddresses.push(record.address);
  }

  return { url, resolvedAddresses };
}
