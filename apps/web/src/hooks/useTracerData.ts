import type { AuditLog, Project, RunStep, TestRun, TestSecret, TestSuite } from '@tracer/shared';
import { makeFunctionReference } from 'convex/server';
import { useCallback, useEffect, useState } from 'react';
import { useConvexAuthState } from '../lib/ConvexAuthProvider';
import {
  DEMO_AUDIT_LOGS,
  DEMO_PROJECT,
  DEMO_RUN,
  DEMO_SECRETS,
  DEMO_STEPS,
  DEMO_SUITE,
} from '../lib/demoData';

const getPublicDemoSandboxRef = makeFunctionReference<'query'>('runs:getPublicDemoSandbox');
const listProjectsRef = makeFunctionReference<'query'>('projects:list');
const listSuitesByProjectRef = makeFunctionReference<'query'>('projects:listByProject');
const listSecretMetadataRef = makeFunctionReference<'query'>('secrets:listMetadata');
const listAuditLogsRef = makeFunctionReference<'query'>('auditLogs:list');

export interface DemoSandboxBundle {
  suite: TestSuite;
  run: TestRun;
  steps: RunStep[];
  isLiveBackend: boolean;
}

function normalizeId<T extends { _id?: string; id?: string }>(doc: T): T & { id: string } {
  return { ...doc, id: doc.id ?? doc._id ?? '' };
}

export function useDemoSandbox() {
  const { client } = useConvexAuthState();
  const [data, setData] = useState<DemoSandboxBundle>({
    suite: DEMO_SUITE,
    run: DEMO_RUN,
    steps: DEMO_STEPS,
    isLiveBackend: false,
  });
  const [isLoading, setIsLoading] = useState(Boolean(client));
  const [isFetching, setIsFetching] = useState(false);

  const load = useCallback(async () => {
    if (!client) {
      setData({ suite: DEMO_SUITE, run: DEMO_RUN, steps: DEMO_STEPS, isLiveBackend: false });
      setIsLoading(false);
      return;
    }

    setIsFetching(true);
    try {
      const result = (await client.query(getPublicDemoSandboxRef, {})) as {
        suite: TestSuite & { _id?: string };
        run: (TestRun & { _id?: string }) | null;
        steps: Array<RunStep & { _id?: string }>;
      } | null;

      if (!result || !result.suite) {
        setData({ suite: DEMO_SUITE, run: DEMO_RUN, steps: DEMO_STEPS, isLiveBackend: false });
      } else {
        setData({
          suite: normalizeId(result.suite),
          run: result.run ? normalizeId(result.run) : DEMO_RUN,
          steps: result.steps.length > 0 ? result.steps.map(normalizeId) : DEMO_STEPS,
          isLiveBackend: true,
        });
      }
    } catch {
      setData({ suite: DEMO_SUITE, run: DEMO_RUN, steps: DEMO_STEPS, isLiveBackend: false });
    } finally {
      setIsLoading(false);
      setIsFetching(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, isLoading, isFetching, refetch: load };
}

export function useProjects() {
  const { client, isAuthed, orgId } = useConvexAuthState();
  const [data, setData] = useState<Project[]>([DEMO_PROJECT]);
  const [isError, setIsError] = useState(false);

  useEffect(() => {
    if (!client || !isAuthed) {
      setData([DEMO_PROJECT]);
      setIsError(false);
      return;
    }

    let cancelled = false;
    setIsError(false);
    void client
      .query(listProjectsRef, orgId ? { org_id: orgId } : {})
      .then((rows) => {
        if (cancelled) return;
        const list = (rows as Array<Project & { _id?: string }>) ?? [];
        setData(list.map(normalizeId));
      })
      .catch(() => {
        if (!cancelled) {
          setIsError(true);
          setData([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [client, isAuthed, orgId]);

  return { data, isError };
}

export function useTestSuites(projectId: string | undefined) {
  const { client, isAuthed } = useConvexAuthState();
  const [data, setData] = useState<TestSuite[]>([DEMO_SUITE]);
  const [isError, setIsError] = useState(false);

  useEffect(() => {
    if (!client || !isAuthed || !projectId || projectId === DEMO_PROJECT.id) {
      setData([DEMO_SUITE]);
      setIsError(false);
      return;
    }

    let cancelled = false;
    setIsError(false);
    void client
      .query(listSuitesByProjectRef, { project_id: projectId })
      .then((rows) => {
        if (cancelled) return;
        const list = (rows as Array<TestSuite & { _id?: string }>) ?? [];
        setData(list.map(normalizeId));
      })
      .catch(() => {
        if (!cancelled) {
          setIsError(true);
          setData([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [client, isAuthed, projectId]);

  return { data, isError };
}

export function useSecretMetadata() {
  const { client, isAuthed, orgId } = useConvexAuthState();
  const [data, setData] = useState<
    Array<Pick<TestSecret, 'id' | 'key_name' | 'key_version' | 'updated_at'>>
  >(DEMO_SECRETS);
  const [isError, setIsError] = useState(false);

  const load = useCallback(async () => {
    if (!client || !isAuthed) {
      setData(DEMO_SECRETS);
      setIsError(false);
      return;
    }

    try {
      setIsError(false);
      const rows = (await client.query(
        listSecretMetadataRef,
        orgId ? { org_id: orgId } : {},
      )) as Array<
        Pick<TestSecret, 'id' | 'key_name' | 'key_version' | 'updated_at'> & { _id?: string }
      >;
      setData(rows.map(normalizeId));
    } catch {
      setIsError(true);
      setData([]);
    }
  }, [client, isAuthed, orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, isError, refetch: load };
}

export function useAuditLogs() {
  const { client, isAuthed, orgId } = useConvexAuthState();
  const [data, setData] = useState<AuditLog[]>(DEMO_AUDIT_LOGS);
  const [isError, setIsError] = useState(false);

  useEffect(() => {
    if (!client || !isAuthed) {
      setData(DEMO_AUDIT_LOGS);
      setIsError(false);
      return;
    }

    let cancelled = false;
    setIsError(false);
    void client
      .query(listAuditLogsRef, orgId ? { org_id: orgId } : {})
      .then((rows) => {
        if (cancelled) return;
        const list = (rows as Array<AuditLog & { _id?: string }>) ?? [];
        setData(list.map(normalizeId));
      })
      .catch(() => {
        if (!cancelled) {
          setIsError(true);
          setData([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [client, isAuthed, orgId]);

  return { data, isError };
}
