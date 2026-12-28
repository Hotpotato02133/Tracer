// Supabase Edge Function: secrets-upsert
// Encrypts submitted test credentials server-side with AES-256-GCM (AAD = org_id),
// upserts into public.test_secrets, and records an immutable audit_logs entry.
// Plaintext secret values are never stored or logged.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.47.10';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function hexToBytes(hex: string): Uint8Array {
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

async function encryptAesGcm(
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
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aadBytes }, cryptoKey, encoded),
  );

  // Web Crypto appends the 16-byte authentication tag to the end of ciphertext.
  const tagStart = sealed.length - 16;
  const ciphertextBytes = sealed.slice(0, tagStart);
  const authTagBytes = sealed.slice(tagStart);

  return {
    ciphertext: bytesToBase64(ciphertextBytes),
    iv: bytesToBase64(iv),
    auth_tag: bytesToBase64(authTagBytes),
  };
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1]!.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    return JSON.parse(atob(padded)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const encryptionKeyHex = Deno.env.get('SECRETS_ENCRYPTION_KEY_HEX');

  if (!supabaseUrl || !serviceRoleKey || !encryptionKeyHex) {
    return new Response(JSON.stringify({ error: 'Server secret configuration missing' }), {
      status: 500,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  const claims = decodeJwtPayload(token);
  const actorId = typeof claims?.sub === 'string' ? claims.sub : null;
  const orgId = typeof claims?.org_id === 'string' ? claims.org_id : null;
  const rawOrgRole = typeof claims?.org_role === 'string' ? claims.org_role : null;
  const orgRole = rawOrgRole ? rawOrgRole.replace(/^org:/, '') : null;

  if (!actorId || !orgId) {
    return new Response(JSON.stringify({ error: 'Missing org_id or sub claim in JWT' }), {
      status: 401,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  if (orgRole !== 'owner' && orgRole !== 'admin') {
    return new Response(JSON.stringify({ error: 'Forbidden: owner or admin role required' }), {
      status: 403,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  let body: { key_name?: unknown; value?: unknown; project_id?: unknown };
  try {
    body = (await req.json()) as { key_name?: unknown; value?: unknown; project_id?: unknown };
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  const rawKeyName = typeof body.key_name === 'string' ? body.key_name : '';
  const keyName = rawKeyName.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
  const secretValue = typeof body.value === 'string' ? body.value : '';
  const projectId = typeof body.project_id === 'string' && body.project_id.length > 0 ? body.project_id : null;

  if (!keyName || !secretValue) {
    return new Response(JSON.stringify({ error: 'key_name and value are required' }), {
      status: 400,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey);

  // Check existing version for rotation tracking
  let existingQuery = supabase
    .from('test_secrets')
    .select('id, key_version')
    .eq('org_id', orgId)
    .eq('key_name', keyName);

  existingQuery = projectId
    ? existingQuery.eq('project_id', projectId)
    : existingQuery.is('project_id', null);

  const { data: existing } = await existingQuery.maybeSingle();
  const nextVersion = existing ? Number(existing.key_version) + 1 : 1;

  const encrypted = await encryptAesGcm(secretValue, encryptionKeyHex, orgId);

  if (existing) {
    const { error: updateErr } = await supabase
      .from('test_secrets')
      .update({
        ciphertext: encrypted.ciphertext,
        iv: encrypted.iv,
        auth_tag: encrypted.auth_tag,
        key_version: nextVersion,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existing.id);

    if (updateErr) {
      return new Response(JSON.stringify({ error: updateErr.message }), {
        status: 500,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      });
    }
  } else {
    const { error: insertErr } = await supabase.from('test_secrets').insert({
      org_id: orgId,
      project_id: projectId,
      key_name: keyName,
      ciphertext: encrypted.ciphertext,
      iv: encrypted.iv,
      auth_tag: encrypted.auth_tag,
      key_version: nextVersion,
      created_by: actorId,
    });

    if (insertErr) {
      return new Response(JSON.stringify({ error: insertErr.message }), {
        status: 500,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      });
    }
  }

  await supabase.from('audit_logs').insert({
    org_id: orgId,
    actor_id: actorId,
    action: existing ? 'secret.rotated' : 'secret.created',
    resource_type: 'test_secret',
    resource_id: keyName,
    metadata: { key_version: nextVersion, project_id: projectId },
  });

  return new Response(
    JSON.stringify({ ok: true, key_name: keyName, key_version: nextVersion }),
    {
      status: 200,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    },
  );
});
