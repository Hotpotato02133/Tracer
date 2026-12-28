# ROADMAP.md — Tracer v1.0 Fullstack Release & Hardening Checklist (\$0 Only)

> **Strict \$0 Budget Rule:** Every milestone, dependency, API, and deployment target must stay at **\$0/month** (free tiers, open-source software, local Docker / GitHub Actions Free Tier — zero paid subscriptions or credit-card-only services).

## Milestone 1: Core Platform & Multi-Tenant Foundation (\$0 Tier)
- [x] `pnpm` monorepo (`@tracer/shared`, `apps/web`, `apps/worker`) with strict TypeScript, SSRF/DNS validator, and `0001` + `0002` Supabase migrations.
- [x] Clerk Free Tier / JWT organization RBAC (`owner`, `admin`, `member`, `viewer`) wired into `SupabaseAuthProvider` and org-scoped RLS policies on Supabase Free Tier.
- [x] AES-256-GCM `test_secrets` vault (`secrets-upsert` Edge Function + worker decryption + redaction in logs and telemetry).

## Milestone 2: Execution Plane (\$0 Worker Hosting)
- [x] Dockerized `apps/worker` with `FOR UPDATE SKIP LOCKED` leasing (no paid Redis/SQS), lease heartbeats, and `reap_stalled_runs()`.
- [x] Per-org concurrency limits (`max_concurrent_runs = 1`), monthly run quotas (`check_org_quota`), and graceful shutdown drain on a single free-tier container / GitHub Actions runner / local Docker.
- [x] Planner Agent (Gemini API Free Tier `gemini-2.5-flash` with `429` exponential backoff), pruned accessibility-tree self-healing (`status = 'healed'`), and Playwright trace export.

## Milestone 3: CI/CD Webhooks & Hybrid Visual Regression (\$0 Tier)
- [x] HMAC-verified GitHub/GitLab PR webhook ingress (`webhook-ingress` Edge Function) enqueuing runs with `git_sha` and `pr_number`.
- [x] Outbound `webhook_deliveries` retry queue in Postgres with exponential backoff and dead-letter tracking.
- [x] Baseline local `pixelmatch` diffing (\$0) + side-by-side Time-Travel Replay diff inspector.

## Milestone 4: Observability, Retention & Recruiter Sandbox (\$0 Tier)
- [x] Self-hosted `/metrics` endpoint + structured `pino` stdout logs (no paid APM SaaS) + `audit_logs` UI.
- [x] Scheduled artifact retention/cleanup job enforcing `organizations.retention_days` (default `7` days to stay under Supabase Free Tier 1 GB Storage).
- [x] Zero-login `is_public_demo` sandbox + CI workflow (`.github/workflows/ci.yml`) + architecture `README.md`.
