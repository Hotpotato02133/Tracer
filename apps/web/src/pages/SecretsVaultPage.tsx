import { KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useSecretMetadata } from '../hooks/useTracerData';

export function SecretsVaultPage() {
  const { data: secrets = [] } = useSecretMetadata();
  const [keyName, setKeyName] = useState('');
  const [secretValue, setSecretValue] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const normalizedKey = keyName.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    if (!normalizedKey || !secretValue) return;
    setStatusMessage(
      `Ready to encrypt "${normalizedKey}" via server-side AES-256-GCM endpoint (plaintext cleared from form).`,
    );
    setKeyName('');
    setSecretValue('');
  };

  return (
    <div className="space-y-6">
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
          className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors"
        >
          <Lock className="h-4 w-4" />
          <span>Encrypt &amp; Store</span>
        </button>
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
