import pino from 'pino';
import { loadWorkerConfig } from './config.js';
import { startMetricsServer, type WorkerMetricsState } from './metrics.js';

const logger = pino({
  name: 'tracer-worker',
  level: process.env.LOG_LEVEL ?? 'info',
});

async function main(): Promise<void> {
  const config = loadWorkerConfig();
  const state: WorkerMetricsState = {
    activeRuns: 0,
    completedRuns: 0,
    failedRuns: 0,
    shuttingDown: false,
  };

  const metricsServer = startMetricsServer(config.METRICS_PORT, state, logger);

  logger.info(
    {
      pollIntervalMs: config.WORKER_POLL_INTERVAL_MS,
      maxConcurrency: config.WORKER_MAX_CONCURRENCY,
      leaseSeconds: config.WORKER_LEASE_SECONDS,
    },
    'Tracer worker initialized (Milestone 1 skeleton)',
  );

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'Graceful shutdown requested');
    state.shuttingDown = true;
    metricsServer.close(() => {
      logger.info('Metrics server closed');
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err: unknown) => {
  logger.error({ err }, 'Worker failed to start');
  process.exit(1);
});
