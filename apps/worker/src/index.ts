import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import pino from 'pino';
import { createGeminiClient } from './ai.js';
import { loadWorkerConfig } from './config.js';
import { startMetricsServer, type WorkerMetricsState } from './metrics.js';
import { claimNextQueuedRun, reapStalledRuns } from './queue.js';
import { cleanupExpiredArtifacts } from './retention.js';
import { executeTestRun } from './runner.js';
import { dispatchPendingWebhooks } from './webhooks.js';

const logger = pino({
  name: 'tracer-worker',
  level: process.env.LOG_LEVEL ?? 'info',
});

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  const config = loadWorkerConfig();
  const workerId = `worker-${crypto.randomUUID().slice(0, 8)}`;
  const supabase = createClient(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY);
  const ai = createGeminiClient(config.GEMINI_API_KEY);

  const state: WorkerMetricsState = {
    activeRuns: 0,
    completedRuns: 0,
    failedRuns: 0,
    shuttingDown: false,
  };

  const metricsServer = startMetricsServer(config.METRICS_PORT, state, logger);
  const activePromises = new Set<Promise<void>>();

  logger.info(
    {
      workerId,
      pollIntervalMs: config.WORKER_POLL_INTERVAL_MS,
      maxConcurrency: config.WORKER_MAX_CONCURRENCY,
      leaseSeconds: config.WORKER_LEASE_SECONDS,
    },
    'Tracer worker started',
  );

  // Periodically reap stalled runs whose worker lease expired
  const reapTimer = setInterval(() => {
    if (state.shuttingDown) return;
    void reapStalledRuns(supabase).then((reaped) => {
      if (reaped > 0) {
        logger.warn({ reaped }, 'Reaped stalled runs back to queued');
      }
    }).catch((err: unknown) => logger.error({ err }, 'Reaping stalled runs failed'));
  }, 30_000);

  // Enforce organizations.retention_days to keep Supabase Free Tier storage under 1 GB
  const runRetention = () => {
    if (state.shuttingDown) return;
    void cleanupExpiredArtifacts(supabase, logger).then(({ deletedObjects, prunedRuns }) => {
      if (prunedRuns > 0 || deletedObjects > 0) {
        logger.info({ deletedObjects, prunedRuns }, 'Pruned expired artifacts');
      }
    }).catch((err: unknown) => logger.error({ err }, 'Retention cleanup failed'));
  };
  runRetention();
  const retentionTimer = setInterval(runRetention, 6 * 60 * 60 * 1000);

  // Periodically dispatch outbound webhook deliveries with exponential backoff
  let dispatchingWebhooks = false;
  const webhookTimer = setInterval(() => {
    // A slow batch can outlast the interval; overlapping batches would deliver twice
    if (state.shuttingDown || dispatchingWebhooks) return;
    dispatchingWebhooks = true;
    void dispatchPendingWebhooks(supabase, logger).then(({ delivered, retried, deadLettered }) => {
      if (delivered > 0 || retried > 0 || deadLettered > 0) {
        logger.info({ delivered, retried, deadLettered }, 'Processed outbound webhooks');
      }
    }).catch((err: unknown) => logger.error({ err }, 'Webhook dispatch failed'))
      .finally(() => {
        dispatchingWebhooks = false;
      });
  }, 15_000);

  const shutdown = async (signal: string) => {
    if (state.shuttingDown) return;
    logger.info({ signal, activeRuns: state.activeRuns }, 'Graceful shutdown requested');
    state.shuttingDown = true;
    clearInterval(reapTimer);
    clearInterval(retentionTimer);
    clearInterval(webhookTimer);

    if (activePromises.size > 0) {
      logger.info({ pending: activePromises.size }, 'Draining active runs before exit');
      await Promise.allSettled(activePromises);
    }

    metricsServer.close(() => {
      logger.info('Metrics server closed');
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  while (!state.shuttingDown) {
    if (state.activeRuns < config.WORKER_MAX_CONCURRENCY) {
      const claimed = await claimNextQueuedRun(
        supabase,
        workerId,
        config.WORKER_LEASE_SECONDS,
      ).catch((err: unknown) => {
        logger.error({ err }, 'Claiming next run failed');
        return null;
      });
      if (claimed) {
        state.activeRuns += 1;
        const jobPromise = executeTestRun(claimed, {
          supabase,
          ai,
          config,
          workerId,
          logger,
        })
          .then((outcome) => {
            if (outcome === 'passed') {
              state.completedRuns += 1;
            } else {
              state.failedRuns += 1;
            }
          })
          .catch((err: unknown) => {
            state.failedRuns += 1;
            logger.error({ runId: claimed.id, err }, 'Run ended without a saved result');
          })
          .finally(() => {
            state.activeRuns -= 1;
            activePromises.delete(jobPromise);
          });

        activePromises.add(jobPromise);
        continue;
      }
    }

    await sleep(config.WORKER_POLL_INTERVAL_MS);
  }
}

main().catch((err: unknown) => {
  logger.error({ err }, 'Worker failed to start');
  process.exit(1);
});
