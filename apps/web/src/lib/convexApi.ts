import type { AuditLog, Project, RunStep, TestRun, TestSecret, TestSuite } from '@tracer/shared';
import { ConvexError } from 'convex/values';
import { makeFunctionReference } from 'convex/server';

export type WorkspaceStatus = 'signed_out' | 'no_org' | 'needs_setup' | 'ready';
export type SecretMetadata = Pick<TestSecret, 'id' | 'key_name' | 'key_version' | 'updated_at'>;
type NoArgs = Record<string, never>;

export const convexApi = {
  workspaceStatus: makeFunctionReference<'query', NoArgs, WorkspaceStatus>(
    'organizations:workspaceStatus',
  ),
  syncCurrent: makeFunctionReference<'mutation', NoArgs, string>('organizations:syncCurrent'),
  demoSandbox: makeFunctionReference<
    'query',
    NoArgs,
    { suite: TestSuite; run: TestRun | null; steps: RunStep[] } | null
  >('runs:getPublicDemoSandbox'),
  listProjects: makeFunctionReference<'query', NoArgs, Project[]>('projects:list'),
  listSuites: makeFunctionReference<'query', { project_id: string }, TestSuite[]>(
    'projects:listSuites',
  ),
  listSecrets: makeFunctionReference<'query', NoArgs, SecretMetadata[]>('secrets:listMetadata'),
  upsertSecret: makeFunctionReference<
    'action',
    { key_name: string; value: string },
    { key_name: string; key_version: number }
  >('secrets:upsert'),
  listAuditLogs: makeFunctionReference<'query', NoArgs, AuditLog[]>('auditLogs:list'),
};

/** ConvexError messages are written for users; anything else is an internal failure. */
export function userMessage(err: unknown): string {
  return err instanceof ConvexError ? String(err.data) : 'Something went wrong. Try again in a moment.';
}
