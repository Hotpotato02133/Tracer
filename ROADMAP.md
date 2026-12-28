---

### 6. `ROADMAP.md` (Save in repository root `/ROADMAP.md`)

```markdown
# ROADMAP.md — Tracer v1.0 Fullstack Release & Hardening Checklist (\$0 Only)

> **Strict \$0 Budget Rule:** Every milestone, dependency, API, and deployment target must stay at **\$0/month** (free tiers, open-source software, local Docker / GitHub Actions Free Tier — zero paid subscriptions or credit-card-only services).

## Milestone 1: Core Platform & Multi-Tenant Foundation (\$0 Tier)
- [x] `pnpm` monorepo (`@tracer/shared`, `apps/web`, `apps/worker`) with strict TypeScript, SSRF/DNS validator, and `0001` + `0002` Supabase migrations.
- [ ] Clerk Free Tier / JWT organization RBAC (`owner`, `admin`, `member`, `viewer`) and org-scoped RLS policies on Supabase Free Tier.
- [ ] AES-256-GCM `test_secrets` vault with secret redaction in logs and `trace.zip`.

## Milestone 2: Execution Plane (\$0 Worker Hosting)
- [x] Dockerized `apps/worker` with `FOR UPDATE SKIP LOCKED` leasing (no paid Redis/SQS), lease heartbeats, and `reap_stalled_runs()`.
- [ ] Per-org concurrency limits (`max_concurrent_runs = 1–2`), monthly run quotas, and graceful shutdown drain on a single free-tier container / GitHub Actions runner / local Docker.
- [x] Planner Agent (Gemini API Free Tier `gemini-2.5-flash`), pruned accessibility-tree self-healing (`status = 'healed'`), and Playwright trace export.

## Milestone 3: CI/CD Webhooks & Hybrid Visual Regression (\$0 Tier)
- [ ] HMAC-verified GitHub/GitLab PR webhook ingress (free serverless/edge function) enqueuing runs with `git_sha` and `pr_number`.
- [ ] Outbound `webhook_deliveries` retry queue in Postgres with exponential backoff and dead-letter tracking.
- [ ] Baseline local `pixelmatch` diffing (\$0) + side-by-side Time-Travel Replay diff inspector.

## Milestone 4: Observability, Retention & Recruiter Sandbox (\$0 Tier)
- [ ] Self-hosted `/metrics` endpoint + structured `pino` stdout logs (no paid APM SaaS) + `audit_logs` for mutations and secret access.
- [ ] Scheduled artifact retention/cleanup job enforcing `organizations.retention_days` (default `7` days to stay under Supabase Free Tier 1 GB Storage).
- [ ] Zero-login `is_public_demo` sandbox + strictly rate-limited live demo re-run (protects free Gemini/Supabase quotas) + architecture README.
```