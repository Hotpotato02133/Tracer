import { ConvexHttpClient } from 'convex/browser';
import { makeFunctionReference } from 'convex/server';

export interface WorkerConvexClient {
  query: (name: unknown, args: Record<string, unknown>) => Promise<unknown>;
  mutation: (name: unknown, args: Record<string, unknown>) => Promise<unknown>;
}

export function createWorkerConvexClient(convexUrl: string): WorkerConvexClient {
  const client = new ConvexHttpClient(convexUrl);
  return {
    query: (name, args) => client.query(name as never, args as never),
    mutation: (name, args) => client.mutation(name as never, args as never),
  };
}

export const convexFns = {
  runs: {
    claimNextQueuedRun: makeFunctionReference<'mutation'>('runs:claimNextQueuedRun'),
    renewLease: makeFunctionReference<'mutation'>('runs:renewLease'),
    finalize: makeFunctionReference<'mutation'>('runs:finalize'),
    reapStalledRunsForWorker: makeFunctionReference<'mutation'>('runs:reapStalledRunsForWorker'),
    getContextForWorker: makeFunctionReference<'query'>('runs:getContextForWorker'),
    recordStep: makeFunctionReference<'mutation'>('runs:recordStep'),
  },
  storage: {
    generateUploadUrlForWorker: makeFunctionReference<'mutation'>(
      'storage:generateUploadUrlForWorker',
    ),
    getUrlForWorker: makeFunctionReference<'query'>('storage:getUrlForWorker'),
  },
  webhooks: {
    listPendingForWorker: makeFunctionReference<'query'>('webhooks:listPendingForWorker'),
    markDeliveredForWorker: makeFunctionReference<'mutation'>('webhooks:markDeliveredForWorker'),
    markFailedForWorker: makeFunctionReference<'mutation'>('webhooks:markFailedForWorker'),
  },
};
