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

const UNIQUE_VIOLATION = '23505';

interface OrgContext {
  actor_id: string | null;
  org_id: string | null;
  org_role: string | null;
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

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return json(405, { error: 'Method not allowed' });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const encryptionKeyHex = Deno.env.get('SECRETS_ENCRYPTION_KEY_HEX');

  if (!supabaseUrl || !anonKey || !serviceRoleKey || !encryptionKeyHex) {
    return json(500, { error: 'Server secret configuration missing' });
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return json(401, { error: 'Unauthorized' });
  }

  // Never trust claims decoded here: PostgREST verifies the JWT signature before running the RPC,
  // and the RPC maps the Clerk organization to its Tracer org uuid.
  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: contextRows, error: contextErr } = await callerClient.rpc('current_org_context');
  if (contextErr) {
    return json(401, { error: 'Unauthorized' });
  }
  const context = (contextRows as OrgContext[] | null)?.[0];
  const actorId = context?.actor_id;
  const orgId = context?.org_id;

  if (!actorId) {
    return json(401, { error: 'Unauthorized' });
  }
  if (!orgId) {
    return json(403, { error: 'Your organization is not linked to a Tracer workspace' });
  }
  if (context.org_role !== 'owner' && context.org_role !== 'admin') {
    return json(403, { error: 'Forbidden: owner or admin role required' });
  }

  let body: { key_name?: unknown; value?: unknown; project_id?: unknown } | null;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'Invalid JSON body' });
  }

  const rawKeyName = typeof body?.key_name === 'string' ? body.key_name : '';
  const keyName = rawKeyName.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
  const secretValue = typeof body?.value === 'string' ? body.value : '';
  const projectId =
    typeof body?.project_id === 'string' && body.project_id.length > 0 ? body.project_id : null;

  if (!keyName || !secretValue) {
    return json(400, { error: 'key_name and value are required' });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

  // The service role bypasses RLS, so project ownership has to be checked explicitly
  if (projectId) {
    const { data: project } = await supabase
      .from('projects')
      .select('id')
      .eq('id', projectId)
      .eq('org_id', orgId)
      .maybeSingle();
    if (!project) {
      return json(404, { error: 'Project not found' });
    }
  }

  // Check existing version for rotation tracking
  const existingQuery = supabase
    .from('test_secrets')
    .select('id, key_version')
    .eq('org_id', orgId)
    .eq('key_name', keyName);

  const { data: existing, error: existingErr } = await (projectId
    ? existingQuery.eq('project_id', projectId)
    : existingQuery.is('project_id', null)
  ).maybeSingle();

  if (existingErr) {
    console.error('secret lookup failed', existingErr.message);
    return json(500, { error: 'Failed to store secret' });
  }

  const nextVersion = existing ? Number(existing.key_version) + 1 : 1;
  const encrypted = await encryptAesGcm(secretValue, encryptionKeyHex, orgId);

  if (existing) {
    // Matching on key_version makes concurrent rotations conflict instead of overwriting each other
    const { data: updated, error: updateErr } = await supabase
      .from('test_secrets')
      .update({ ...encrypted, key_version: nextVersion, updated_at: new Date().toISOString() })
      .eq('id', existing.id)
      .eq('key_version', existing.key_version)
      .select('id');

    if (updateErr) {
      console.error('secret update failed', updateErr.message);
      return json(500, { error: 'Failed to store secret' });
    }
    if (!updated || updated.length === 0) {
      return json(409, { error: 'Secret was changed by someone else; try again' });
    }
  } else {
    const { error: insertErr } = await supabase.from('test_secrets').insert({
      ...encrypted,
      org_id: orgId,
      project_id: projectId,
      key_name: keyName,
      key_version: nextVersion,
      created_by: actorId,
    });

    if (insertErr?.code === UNIQUE_VIOLATION) {
      return json(409, { error: 'Secret was changed by someone else; try again' });
    }
    if (insertErr) {
      console.error('secret insert failed', insertErr.message);
      return json(500, { error: 'Failed to store secret' });
    }
  }

  const { error: auditErr } = await supabase.from('audit_logs').insert({
    org_id: orgId,
    actor_id: actorId,
    action: existing ? 'secret.rotated' : 'secret.created',
    resource_type: 'test_secret',
    resource_id: keyName,
    metadata: { key_version: nextVersion, project_id: projectId },
  });
  if (auditErr) {
    console.error('audit log insert failed', auditErr.message);
  }

  return json(200, { ok: true, key_name: keyName, key_version: nextVersion });
});
