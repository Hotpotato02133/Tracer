import { decryptSecret, redactSecrets, redactValue, type TestSecret } from '@tracer/shared';

export interface ResolvedSecrets {
  byKey: Map<string, string>;
  values: string[];
}

export function resolveSecretsInMemory(
  records: readonly TestSecret[],
  encryptionKeyHex: string,
): ResolvedSecrets {
  const byKey = new Map<string, string>();
  const values: string[] = [];

  for (const record of records) {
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
