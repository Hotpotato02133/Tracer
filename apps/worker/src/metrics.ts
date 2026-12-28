import http from 'node:http';
import type { Logger } from 'pino';

export interface WorkerMetricsState {
  activeRuns: number;
  completedRuns: number;
  failedRuns: number;
  shuttingDown: boolean;
}

export function startMetricsServer(
  port: number,
  state: WorkerMetricsState,
  logger: Logger,
): http.Server {
  const server = http.createServer((req, res) => {
    if (req.url === '/healthz') {
      res.writeHead(state.shuttingDown ? 503 : 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: !state.shuttingDown, activeRuns: state.activeRuns }));
      return;
    }

    if (req.url === '/metrics') {
      const body = [
        '# HELP tracer_worker_active_runs Currently leased runs',
        '# TYPE tracer_worker_active_runs gauge',
        `tracer_worker_active_runs ${state.activeRuns}`,
        '# HELP tracer_worker_completed_runs Total completed runs',
        '# TYPE tracer_worker_completed_runs counter',
        `tracer_worker_completed_runs ${state.completedRuns}`,
        '# HELP tracer_worker_failed_runs Total failed runs',
        '# TYPE tracer_worker_failed_runs counter',
        `tracer_worker_failed_runs ${state.failedRuns}`,
      ].join('\n');
      res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4' });
      res.end(`${body}\n`);
      return;
    }

    res.writeHead(404);
    res.end('Not Found');
  });

  server.listen(port, () => {
    logger.info({ port }, 'Metrics server listening');
  });

  return server;
}
