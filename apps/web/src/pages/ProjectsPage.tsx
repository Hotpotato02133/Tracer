import { ExternalLink, FolderKanban, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useProjects, useTestSuites } from '../hooks/useTracerData';

function validatePublicHttpUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return 'URL must use http:// or https://';
    }
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
      return 'Internal/localhost URLs are blocked by SSRF policy';
    }
    return null;
  } catch {
    return 'Please enter a valid URL (e.g. https://app.example.com)';
  }
}

export function ProjectsPage() {
  const { data: projects, error: projectsError } = useProjects();
  const [selectedProjectId, setSelectedProjectId] = useState<string | undefined>(undefined);
  // Falls back when the selected project is not in the list, e.g. after switching organization
  const activeProjectId = (projects.find((p) => p.id === selectedProjectId) ?? projects[0])?.id;
  const { data: suites, error: suitesError } = useTestSuites(activeProjectId);

  const error = projectsError ?? suitesError;

  const [newUrl, setNewUrl] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleValidateSubmit = (e: FormEvent) => {
    e.preventDefault();
    const err = validatePublicHttpUrl(newUrl);
    setUrlError(err);
    if (!err) {
      setNotice(`Target URL "${newUrl}" passed client-side SSRF preflight.`);
      setNewUrl('');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Projects &amp; Test Suites</h1>
        <p className="text-sm text-slate-400 mt-1">
          Organization-scoped applications, viewport targets, and natural-language QA suites.
        </p>
      </div>

      {error && (
        <p className="text-sm text-rose-400">Could not load your projects. {error}</p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {projects.map((project) => (
          <button
            key={project.id}
            type="button"
            onClick={() => setSelectedProjectId(project.id)}
            className={`text-left rounded-lg border p-4 transition-colors ${
              project.id === activeProjectId
                ? 'border-emerald-500/50 bg-slate-900'
                : 'border-slate-800 bg-slate-900/40 hover:bg-slate-900/70'
            }`}
          >
            <div className="flex items-center gap-2 text-emerald-400 font-medium text-sm">
              <FolderKanban className="h-4 w-4" />
              <span>{project.name}</span>
            </div>
            <div className="mt-2 text-xs text-slate-400 flex items-center gap-1 truncate">
              <ExternalLink className="h-3 w-3 shrink-0" />
              <span className="truncate">{project.base_url}</span>
            </div>
            <div className="mt-2 text-[11px] font-mono text-slate-500">
              {project.viewport_width}×{project.viewport_height}
              {project.repo_full_name ? ` · ${project.repo_full_name}` : ''}
            </div>
          </button>
        ))}
      </div>

      <form
        onSubmit={handleValidateSubmit}
        className="rounded-lg border border-slate-800 bg-slate-900/40 p-4 space-y-3"
      >
        <div className="text-sm font-medium">Target URL SSRF Preflight Check</div>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="url"
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
            placeholder="https://staging.your-app.com"
            required
            className="flex-1 rounded-md bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-md text-sm font-medium bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors"
          >
            <Plus className="h-4 w-4" />
            <span>Validate Target</span>
          </button>
        </div>
        {urlError && <p className="text-xs text-rose-400">{urlError}</p>}
        {notice && !urlError && <p className="text-xs text-emerald-400">{notice}</p>}
      </form>

      <section className="space-y-3">
        <h2 className="text-base font-semibold">Test Suites</h2>
        <div className="space-y-2">
          {suites.map((suite) => (
            <div
              key={suite.id}
              className="rounded-lg border border-slate-800 bg-slate-900/50 p-4 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-medium text-sm">{suite.title}</h3>
                {suite.is_public_demo && (
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                    Public Demo
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400">{suite.natural_language_prompt}</p>
              <div className="text-[11px] font-mono text-slate-500 pt-1">
                max_steps={suite.max_steps} · timeout={suite.timeout_ms / 1000}s
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
