# Tracer — Multi-Agent QA & Regression Sandbox

Autonomous browser QA, self-healing Playwright execution, deterministic visual regression diffing, and multi-tenant credential isolation — designed to run for **\$0/month only** using free tiers and open-source tooling.

---

## Architecture Overview

```text
+-----------------------------------------------------------------------+
|  Control Plane (apps/web) — React 19 + Vite + Tailwind + Clerk Free   |
|  • 1-Click Recruiter Sandbox (/sandbox)                               |
|  • Projects & Suites (/projects) with SSRF preflight                  |
|  • Secrets Vault (/vault) & Immutable Audit Log (/audit)              |
|  • Time-Travel Replay & Side-by-Side Visual Diff Inspector            |
+-------------------------------+---------------------------------------+
                                | REST / RPC
+-------------------------------v---------------------------------------+
|  Data & Storage (Supabase Free Tier — 500 MB DB / 1 GB Storage)       |
|  • PostgreSQL + Org RBAC RLS (owner / admin / member / viewer)        |
|  • FOR UPDATE SKIP LOCKED queue (no paid Redis / SQS)                 |
|  • RPCs: claim_next_queued_run(), reap_stalled_runs(), check_org_quota|
|  • Storage bucket: tracer-artifacts (WebP Q80, 7-day retention)       |
+-------------------------------+---------------------------------------+
                                ^
+-------------------------------+---------------------------------------+
|  Execution Plane (apps/worker) — Node 22 + Playwright + Gemini Free   |
|  • Bounded concurrency (1–2), lease heartbeats, graceful drain        |
|  • AES-256-GCM secret decryption in memory + log/trace redaction      |
|  • SSRF/DNS egress guard on base URLs and browser requests            |
|  • Gemini 2.5 Flash free tier + HTTP 429 exponential backoff          |
|  • Local pixelmatch diffing, sharp WebP Q80, trace.zip export         |
|  • Outbound webhook retry queue & 7-day artifact retention cleanup    |
|  • Self-hosted /metrics and /healthz endpoints + pino JSON logs       |
+-----------------------------------------------------------------------+
```

## Monorepo Structure

```text
tracer/
├── apps/
│   ├── web/            # Control Plane SPA (React 19, Vite 6, Tailwind 3.4)
│   └── worker/         # Execution Plane daemon (Node 22, Playwright, @google/genai)
├── packages/
│   └── shared/         # Zod AI schemas, DB types, SSRF/DNS validator, AES-256-GCM crypto, redaction
├── supabase/
│   ├── migrations/     # 0001_init, 0002_v1_orgs_secrets_webhooks, 0003_auth_queue_hardening
│   └── seed.sql        # Pre-seeded public demo org, suite, and sample run
└── .github/workflows/  # Free-tier GitHub Actions CI
```

## Local Quickstart (\$0, No Credit Card)

### Prerequisites
- Node.js `>= 22`
- `pnpm` `9.x`

### 1. Install & Verify
```bash
pnpm install
pnpm build
pnpm typecheck
pnpm test
pnpm lint
```

### 2. Run the Control Plane in Zero-Login Sandbox Mode
No Supabase or Clerk credentials are required to explore the UI locally:
```bash
pnpm --filter @tracer/web dev
```
Open `http://localhost:5173` to inspect the pre-seeded Recruiter Sandbox, Time-Travel Replay, Projects/Suites, Secrets Vault, and Audit Log.

### 3. Connect Free-Tier Services (Optional Full Stack)
Copy `.env.example` to `.env` and fill in your free-tier keys:
1. **Supabase Free Tier:** Create a project, run `supabase/migrations/0001_init_tracer.sql`, `0002_v1_orgs_secrets_webhooks.sql`, `0003_auth_queue_hardening.sql`, and `supabase/seed.sql`, then create the `tracer-artifacts` storage bucket.
2. **Clerk Free Tier:** Create an app, enable Organizations, and configure a `supabase` JWT template emitting `org_id` and `org_role`. Link each Clerk organization to its Tracer org: `update organizations set clerk_org_id = 'org_...' where slug = '...';`
3. **Google AI Studio (Gemini Free Tier):** Generate a free API key for `gemini-2.5-flash`.
4. **Encryption Key:** Generate a 32-byte hex key (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).

Start the worker locally:
```bash
pnpm --filter @tracer/worker dev
```

Or via Docker:
```bash
docker build -f apps/worker/Dockerfile -t tracer-worker .
docker run --env-file .env -p 9090:9090 tracer-worker
```

## Security & \$0 Invariants
- **Strict \$0/month:** No paid Redis/SQS, no paid cloud browsers, no paid APM SaaS, no paid AI tiers.
- **Free-Tier Defaults:** `plan_tier = 'free'`, `max_concurrent_runs = 1`, `monthly_run_quota = 100`, `retention_days = 7`.
- **Multi-Tenant Isolation:** Org-scoped RLS on every table with `is_public_demo` read-only access for the recruiter sandbox.
- **SSRF Protection:** IPv4/IPv6 CIDR and DNS-rebinding checks on target URLs, browser requests, and outbound webhooks.
- **Secrets Safety:** Plaintext credentials are never sent to Gemini prompts or stored unencrypted; all secret values are redacted from logs, errors, and AI reasoning. Fields filled from the vault are masked in screenshots, and no trace is recorded for runs that use secrets.
- **Webhook Integrity:** Timing-safe HMAC-SHA256 verification for GitHub and token verification for GitLab.

## Deployment (\$0 Stack)
- **Control Plane (`apps/web`):** Vercel Hobby, Netlify Free, or Cloudflare Pages Free (`pnpm --filter @tracer/web build`, output `apps/web/dist`).
- **Execution Plane (`apps/worker`):** Single free-tier container host (Render Free / Oracle Cloud Always Free), scheduled GitHub Actions runner, or local Docker.
- **CI:** [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs build, typecheck, unit tests, and lint on every push and pull request.
