import { decryptSecret, redactSecrets, redactValue, type TestSecret } from '@tracer/shared';

/** What decryption needs from a test_secrets row. */
export type SecretRecord = Pick<
  TestSecret,
  'org_id' | 'project_id' | 'key_name' | 'ciphertext' | 'iv' | 'auth_tag'
>;

export interface ResolvedSecrets {
  byKey: Map<string, string>;
  values: string[];
}

export function resolveSecretsInMemory(
  records: readonly SecretRecord[],
  encryptionKeyHex: string,
): ResolvedSecrets {
  const byKey = new Map<string, string>();
  const values: string[] = [];

  // Org-wide secrets first, so a project-level secret with the same key overrides them
  const ordered = [...records].sort(
    (a, b) => Number(a.project_id !== null) - Number(b.project_id !== null),
  );

  for (const record of ordered) {
    let plaintext: string;
    try {
      plaintext = decryptSecret(record, encryptionKeyHex, record.org_id);
    } catch {
      // Fallback for records encrypted without AAD
      plaintext = decryptSecret(record, encryptionKeyHex);
    }
    byKey.set(record.key_name, plaintext);
    if (plaintext.length > 0) {
      values.push(plaintext);
    }
  }

  return { byKey, values };
}

export function sanitizeText(text: string, secretValues: readonly string[]): string {
  return redactSecrets(text, secretValues);
}

export function sanitizePayload<T>(payload: T, secretValues: readonly string[]): T {
  return redactValue(payload, secretValues);
}
