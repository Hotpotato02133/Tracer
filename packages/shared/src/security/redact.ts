const REDACTED_MARKER = '[REDACTED]';

export function redactSecrets(input: string, secrets: readonly string[]): string {
  if (!input || secrets.length === 0) {
    return input;
  }

  let output = input;
  // Sort longest-first so shorter substrings do not partially mask longer secrets
  const uniqueNonEmpty = Array.from(new Set(secrets.filter((s) => s.length > 0))).sort(
    (a, b) => b.length - a.length,
  );

  for (const secret of uniqueNonEmpty) {
    if (output.includes(secret)) {
      output = output.split(secret).join(REDACTED_MARKER);
    }
  }

  return output;
}

export function redactValue<T>(value: T, secrets: readonly string[]): T {
  if (secrets.length === 0) {
    return value;
  }

  if (typeof value === 'string') {
    return redactSecrets(value, secrets) as T;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, secrets)) as T;
  }

  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = redactValue(v, secrets);
    }
    return out as T;
  }

  return value;
}
