import { useAuditLogs } from '../hooks/useTracerData';

export function AuditLogPage() {
  const { data: logs = [], isError } = useAuditLogs();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Immutable Audit Log</h1>
        <p className="text-sm text-slate-400 mt-1">
          Append-only record of organization mutations, run triggers, and secret rotations.
        </p>
      </div>

      {isError && (
        <p className="text-sm text-rose-400">Could not load the audit log. Try again in a moment.</p>
      )}

      <div className="rounded-lg border border-slate-800 overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-900/80 text-xs text-slate-400 border-b border-slate-800">
            <tr>
              <th className="px-4 py-3 font-medium">Action</th>
              <th className="px-4 py-3 font-medium">Resource</th>
              <th className="px-4 py-3 font-medium">Actor</th>
              <th className="px-4 py-3 font-medium">Timestamp</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800 bg-slate-950/40">
            {logs.map((log) => (
              <tr key={log.id}>
                <td className="px-4 py-3 font-mono text-xs text-sky-300">{log.action}</td>
                <td className="px-4 py-3 text-xs text-slate-300">
                  {log.resource_type}: <span className="font-mono">{log.resource_id}</span>
                </td>
                <td className="px-4 py-3 font-mono text-xs text-slate-400">{log.actor_id}</td>
                <td className="px-4 py-3 text-xs text-slate-400">
                  {new Date(log.created_at).toLocaleString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
