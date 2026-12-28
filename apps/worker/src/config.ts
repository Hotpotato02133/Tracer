import { z } from 'zod';

const WorkerEnvSchema = z.object({
  SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  GEMINI_API_KEY: z.string().min(1),
  SECRETS_ENCRYPTION_KEY_HEX: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'Must be a 64-char hex-encoded 256-bit key'),
  WORKER_POLL_INTERVAL_MS: z.coerce.number().int().min(250).default(1500),
  WORKER_MAX_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
  WORKER_LEASE_SECONDS: z.coerce.number().int().min(15).max(300).default(60),
  METRICS_PORT: z.coerce.number().int().min(1).max(65535).default(9090),
});

export type WorkerConfig = z.infer<typeof WorkerEnvSchema>;

export function loadWorkerConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  return WorkerEnvSchema.parse(env);
}
