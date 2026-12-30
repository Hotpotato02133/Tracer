export function timingSafeEqualStr(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i]! ^ bb[i]!;
  }
  return diff === 0;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const trimmed = hex.trim();
  if (!/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    throw new Error('SECRETS_ENCRYPTION_KEY_HEX must be a 64-character hex string');
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    out[i] = Number.parseInt(trimmed.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Encrypts plaintext with AES-256-GCM (12-byte IV, 16-byte tag split)
 * matching packages/shared/src/security/crypto.ts.
 */
export async function encryptAesGcm(
  plaintext: string,
  keyHex: string,
  aad: string,
): Promise<{ ciphertext: string; iv: string; auth_tag: string }> {
  const keyBytes = hexToBytes(keyHex);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cryptoKey = await crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, [
    'encrypt',
  ]);

  const encoded = new TextEncoder().encode(plaintext);
  const aadBytes = new TextEncoder().encode(aad);
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: aadBytes },
      cryptoKey,
      encoded,
    ),
  );

  const tagStart = sealed.length - 16;
  return {
    ciphertext: bytesToBase64(sealed.slice(0, tagStart)),
    iv: bytesToBase64(iv),
    auth_tag: bytesToBase64(sealed.slice(tagStart)),
  };
}

export async function verifyGithubHmac(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
): Promise<boolean> {
  if (!signatureHeader || !signatureHeader.startsWith('sha256=') || !secret) {
    return false;
  }
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sigBytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(rawBody)));
  const expectedHex = Array.from(sigBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return timingSafeEqualStr(signatureHeader, `sha256=${expectedHex}`);
}
