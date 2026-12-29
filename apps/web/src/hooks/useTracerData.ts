import { useQuery } from '@tanstack/react-query';
import type { AuditLog, Project, RunStep, TestRun, TestSecret, TestSuite } from '@tracer/shared';
import {
  DEMO_AUDIT_LOGS,
  DEMO_PROJECT,
  DEMO_RUN,
  DEMO_SECRETS,
  DEMO_STEPS,
  DEMO_SUITE,
} from '../lib/demoData';
import { useSupabaseAuth } from '../lib/SupabaseAuthProvider';

export interface DemoSandboxBundle {
  suite: TestSuite;
  run: TestRun;
  steps: RunStep[];
  isLiveBackend: boolean;
}

export function useDemoSandbox() {
  const { client: supabase, isAuthed, orgId } = useSupabaseAuth();

  return useQuery<DemoSandboxBundle>({
    queryKey: ['demo-sandbox', Boolean(supabase), isAuthed, orgId],
    queryFn: async () => {
      if (!supabase) {
        return {
          suite: DEMO_SUITE,
          run: DEMO_RUN,
          steps: DEMO_STEPS,
          isLiveBackend: false,
        };
      }

      const { data: suites, error: suiteErr } = await supabase
        .from('test_suites')
        .select('*')
        .eq('is_public_demo', true)
        .limit(1);

      if (suiteErr || !suites || suites.length === 0) {
        return {
          suite: DEMO_SUITE,
          run: DEMO_RUN,
          steps: DEMO_STEPS,
          isLiveBackend: false,
        };
      }

      const suite = suites[0] as TestSuite;
      const { data: runs } = await supabase
        .from('test_runs')
        .select('*')
        .eq('suite_id', suite.id)
        .order('created_at', { ascending: false })
        .limit(1);

      const run = (runs?.[0] as TestRun | undefined) ?? DEMO_RUN;
      const { data: steps } = await supabase
        .from('run_steps')
        .select('*')
        .eq('run_id', run.id)
        .order('step_index', { ascending: true });

      return {
        suite,
        run,
        steps: (steps as RunStep[] | null) ?? DEMO_STEPS,
        isLiveBackend: true,
      };
    },
  });
}

// Demo data is for visitors only. Signed-in users get their real rows, or a visible error.

export function useProjects() {
  const { client: supabase, isAuthed, orgId } = useSupabaseAuth();

  return useQuery<Project[]>({
    queryKey: ['projects', Boolean(supabase), isAuthed, orgId],
    queryFn: async () => {
      if (!supabase || !isAuthed) return [DEMO_PROJECT];
      const { data, error } = await supabase
        .from('projects')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data as Project[];
    },
  });
}

export function useTestSuites(projectId: string | undefined) {
  const { client: supabase, isAuthed, orgId } = useSupabaseAuth();

  return useQuery<TestSuite[]>({
    queryKey: ['test-suites', projectId, Boolean(supabase), isAuthed, orgId],
    enabled: Boolean(projectId),
    queryFn: async () => {
      if (!supabase || !isAuthed) return [DEMO_SUITE];
      const { data, error } = await supabase
        .from('test_suites')
        .select('*')
        .eq('project_id', projectId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data as TestSuite[];
    },
  });
}

export function useSecretMetadata() {
  const { client: supabase, isAuthed, orgId } = useSupabaseAuth();

  return useQuery<Array<Pick<TestSecret, 'id' | 'key_name' | 'key_version' | 'updated_at'>>>({
    queryKey: ['test-secrets-meta', Boolean(supabase), isAuthed, orgId],
    queryFn: async () => {
      if (!supabase || !isAuthed) return DEMO_SECRETS;
      // Never select ciphertext, iv, or auth_tag in the browser
      const { data, error } = await supabase
        .from('test_secrets')
        .select('id, key_name, key_version, updated_at')
        .order('key_name', { ascending: true });
      if (error) throw error;
      return data as Array<Pick<TestSecret, 'id' | 'key_name' | 'key_version' | 'updated_at'>>;
    },
  });
}

export function useAuditLogs() {
  const { client: supabase, isAuthed, orgId } = useSupabaseAuth();

  return useQuery<AuditLog[]>({
    queryKey: ['audit-logs', Boolean(supabase), isAuthed, orgId],
    queryFn: async () => {
      if (!supabase || !isAuthed) return DEMO_AUDIT_LOGS;
      const { data, error } = await supabase
        .from('audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return data as AuditLog[];
    },
  });
}
