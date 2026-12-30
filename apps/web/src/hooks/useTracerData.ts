import type { AuditLog, Project, RunStep, TestRun, TestSuite } from '@tracer/shared';
import type { FunctionReference } from 'convex/server';
import { useConvexAuthState } from '../lib/ConvexAuthProvider';
import { convexApi, type SecretMetadata } from '../lib/convexApi';
import {
  DEMO_AUDIT_LOGS,
  DEMO_PROJECT,
  DEMO_RUN,
  DEMO_SECRETS,
  DEMO_STEPS,
  DEMO_SUITE,
} from '../lib/demoData';
import { useLiveQuery } from '../lib/useLiveQuery';

export interface DemoSandboxBundle {
  suite: TestSuite;
  run: TestRun;
  steps: RunStep[];
  isLiveBackend: boolean;
}

const DEMO_BUNDLE: DemoSandboxBundle = {
  suite: DEMO_SUITE,
  run: DEMO_RUN,
  steps: DEMO_STEPS,
  isLiveBackend: false,
};

export function useDemoSandbox(): { data: DemoSandboxBundle; isLoading: boolean } {
  const { client } = useConvexAuthState();
  const { data, error } = useLiveQuery(client, convexApi.demoSandbox, {});

  if (!data?.run) {
    return { data: DEMO_BUNDLE, isLoading: Boolean(client) && data === undefined && !error };
  }
  return {
    data: { suite: data.suite, run: data.run, steps: data.steps, isLiveBackend: true },
    isLoading: false,
  };
}

/** Demo data is for visitors only. Signed-in users get their real rows, or a visible error. */
function useOrgQuery<Args extends Record<string, unknown>, T>(
  query: FunctionReference<'query', 'public', Args, T[]>,
  args: Args,
  demo: T[],
  skip = false,
): { data: T[]; error: string | null } {
  const { client, isAuthed } = useConvexAuthState();
  const { data, error } = useLiveQuery(client, isAuthed && !skip ? query : null, args);
  return isAuthed ? { data: data ?? [], error } : { data: demo, error: null };
}

const DEMO_PROJECTS: Project[] = [DEMO_PROJECT];
const DEMO_SUITES: TestSuite[] = [DEMO_SUITE];

export function useProjects() {
  return useOrgQuery(convexApi.listProjects, {}, DEMO_PROJECTS);
}

export function useTestSuites(projectId: string | undefined) {
  return useOrgQuery(convexApi.listSuites, { project_id: projectId ?? '' }, DEMO_SUITES, !projectId);
}

export function useSecretMetadata() {
  return useOrgQuery<Record<string, never>, SecretMetadata>(convexApi.listSecrets, {}, DEMO_SECRETS);
}

export function useAuditLogs() {
  return useOrgQuery<Record<string, never>, AuditLog>(convexApi.listAuditLogs, {}, DEMO_AUDIT_LOGS);
}
