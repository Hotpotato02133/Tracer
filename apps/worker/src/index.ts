import crypto from 'node:crypto';
import pino from 'pino';
import { createGeminiClient } from './ai.js';
import { loadWorkerConfig } from './config.js';
import { createWorkerConvexClient } from './convexClient.js';
import { startMetricsServer, type WorkerMetricsState } from './metrics.js';
import { claimNextQueuedRun, reapStalledRuns } from './queue.js';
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
  const convex = createWorkerConvexClient(config.CONVEX_URL);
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
    'Tracer worker started (Convex backend)',
  );

  // Backup stalled-run reaper alongside Convex cron
  const reapTimer = setInterval(() => {
    if (state.shuttingDown) return;
    void reapStalledRuns(convex, config.WORKER_SHARED_SECRET)
      .then((reaped) => {
        if (reaped > 0) {
          logger.warn({ reaped }, 'Reaped stalled runs back to queued');
        }
      })
      .catch((err: unknown) => logger.error({ err }, 'Reaping stalled runs failed'));
  }, 30_000);

  // Periodically dispatch outbound webhook deliveries with exponential backoff
  let dispatchingWebhooks = false;
  const webhookTimer = setInterval(() => {
    if (state.shuttingDown || dispatchingWebhooks) return;
    dispatchingWebhooks = true;
    void dispatchPendingWebhooks(convex, config.WORKER_SHARED_SECRET, logger)
      .then(({ delivered, retried, deadLettered }) => {
        if (delivered > 0 || retried > 0 || deadLettered > 0) {
          logger.info({ delivered, retried, deadLettered }, 'Processed outbound webhooks');
        }
      })
      .catch((err: unknown) => logger.error({ err }, 'Webhook dispatch failed'))
      .finally(() => {
        dispatchingWebhooks = false;
      });
  }, 15_000);

  const shutdown = async (signal: string) => {
    if (state.shuttingDown) return;
    logger.info({ signal, activeRuns: state.activeRuns }, 'Graceful shutdown requested');
    state.shuttingDown = true;
    clearInterval(reapTimer);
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
        convex,
        config.WORKER_SHARED_SECRET,
        workerId,
        config.WORKER_LEASE_SECONDS,
      ).catch((err: unknown) => {
        logger.error({ err }, 'Claiming next run failed');
        return null;
      });
      if (claimed) {
        state.activeRuns += 1;
        const jobPromise = executeTestRun(claimed, {
          convex,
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
