import { useQueryClient } from '@tanstack/react-query';
import { KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useSecretMetadata } from '../hooks/useTracerData';
import { useSupabaseAuth } from '../lib/SupabaseAuthProvider';

export function SecretsVaultPage() {
  const queryClient = useQueryClient();
  const { client: supabase, isAuthed, orgRole } = useSupabaseAuth();
  const { data: secrets = [], isError } = useSecretMetadata();
  const [keyName, setKeyName] = useState('');
  const [secretValue, setSecretValue] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const normalizedRole = orgRole?.replace(/^org:/, '') ?? null;
  const canWrite = !isAuthed || normalizedRole === 'owner' || normalizedRole === 'admin';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    const normalizedKey = keyName.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    if (!normalizedKey || !secretValue) return;

    const valueToSend = secretValue;
    setKeyName('');
    setSecretValue('');

    if (!supabase || !isAuthed) {
      setStatusMessage(
        `Sandbox preview: "${normalizedKey}" cleared from form. Sign in with Clerk + Supabase to encrypt via secrets-upsert Edge Function.`,
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const { data, error } = await supabase.functions.invoke('secrets-upsert', {
        body: { key_name: normalizedKey, value: valueToSend },
      });
      if (error) {
        setErrorMessage(`Failed to store secret: ${error.message}`);
        return;
      }
      const version = (data as { key_version?: number } | null)?.key_version ?? 1;
      setStatusMessage(`Encrypted and stored "${normalizedKey}" (v${version}).`);
      await queryClient.invalidateQueries({ queryKey: ['test-secrets-meta'] });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unexpected error storing secret');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {isError && (
        <p className="text-sm text-rose-400">Could not load your secrets. Try again in a moment.</p>
      )}

      <div>
        <h1 className="text-2xl font-bold tracking-tight">Encrypted Secrets Vault</h1>
        <p className="text-sm text-slate-400 mt-1">
          AES-256-GCM envelope-encrypted credentials. Ciphertext is decrypted only in worker memory
          and automatically redacted from logs and traces.
        </p>
      </div>

      <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-4 flex items-start gap-3 text-xs text-emerald-200">
        <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
        <div>
          Only <code className="font-mono">owner</code> and <code className="font-mono">admin</code>{' '}
          roles can create or rotate secrets. Browser queries never fetch{' '}
          <code className="font-mono">ciphertext</code>, <code className="font-mono">iv</code>, or{' '}
          <code className="font-mono">auth_tag</code>.
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-lg border border-slate-800 bg-slate-900/40 p-4 space-y-3"
      >
        <div className="text-sm font-medium">Add or Rotate Secret Reference</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="text"
            value={keyName}
            onChange={(e) => setKeyName(e.target.value)}
            placeholder="KEY_NAME (e.g. STAGING_PASSWORD)"
            required
            className="rounded-md bg-slate-950 border border-slate-800 px-3 py-2 text-sm font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
          />
          <input
            type="password"
            value={secretValue}
            onChange={(e) => setSecretValue(e.target.value)}
            placeholder="Secret value (never stored in plaintext)"
            required
            className="rounded-md bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
          />
        </div>
        <button
          type="submit"
          disabled={isSubmitting || !canWrite}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors"
        >
          <Lock className="h-4 w-4" />
          <span>{isSubmitting ? 'Encrypting...' : 'Encrypt & Store'}</span>
        </button>
        {!canWrite && (
          <p className="text-xs text-amber-400">
            Read-only: only organization owners and admins can add or rotate secrets.
          </p>
        )}
        {errorMessage && <p className="text-xs text-rose-400">{errorMessage}</p>}
        {statusMessage && <p className="text-xs text-emerald-400">{statusMessage}</p>}
      </form>

      <div className="rounded-lg border border-slate-800 overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-900/80 text-xs text-slate-400 border-b border-slate-800">
            <tr>
              <th className="px-4 py-3 font-medium">Key Name</th>
              <th className="px-4 py-3 font-medium">Version</th>
              <th className="px-4 py-3 font-medium">Last Updated</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800 bg-slate-950/40">
            {secrets.map((sec) => (
              <tr key={sec.id}>
                <td className="px-4 py-3 font-mono text-xs text-emerald-300 flex items-center gap-2">
                  <KeyRound className="h-3.5 w-3.5 text-slate-500" />
                  {sec.key_name}
                </td>
                <td className="px-4 py-3 text-xs text-slate-400">v{sec.key_version}</td>
                <td className="px-4 py-3 text-xs text-slate-400">
                  {new Date(sec.updated_at).toLocaleString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
