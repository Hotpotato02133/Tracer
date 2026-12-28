---

### 6. `ROADMAP.md` (Save in repository root `/ROADMAP.md`)

```markdown
# ROADMAP.md — Tracer v1.0 Fullstack Release & Hardening Checklist

## Milestone 1: Core Platform & Multi-Tenant Foundation
- [ ] `pnpm` monorepo (`@tracer/shared`, `apps/web`, `apps/worker`) with strict TypeScript, SSRF/DNS validator, and `0001` + `0002` Supabase migrations.
- [ ] Clerk/JWT organization RBAC (`owner`, `admin`, `member`, `viewer`) and org-scoped RLS policies.
- [ ] AES-256-GCM `test_secrets` vault with secret redaction in logs and `trace.zip`.

## Milestone 2: Scalable Execution Plane
- [ ] Dockerized `apps/worker` with `FOR UPDATE SKIP LOCKED` leasing, lease heartbeats, and `reap_stalled_runs()`.
- [ ] Per-org concurrency limits, monthly run quotas, and graceful shutdown drain.
- [ ] Planner Agent, pruned accessibility-tree self-healing (`status = 'healed'`), and Playwright trace export.

## Milestone 3: CI/CD Webhooks & Hybrid Visual Regression
- [ ] HMAC-verified GitHub/GitLab PR webhook ingress enqueuing runs with `git_sha` and `pr_number`.
- [ ] Outbound `webhook_deliveries` retry queue with exponential backoff and dead-letter tracking.
- [ ] Baseline `pixelmatch` diffing + side-by-side Time-Travel Replay diff inspector.

## Milestone 4: Observability, Retention & Recruiter Sandbox
- [ ] `/metrics` endpoint + structured `pino` logs + `audit_logs` for mutations and secret access.
- [ ] Scheduled artifact retention/cleanup job enforcing `organizations.retention_days`.
- [ ] Zero-login `is_public_demo` sandbox + rate-limited live demo re-run + architecture README.