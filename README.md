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
                                | HTTPS / WebSocket
+-------------------------------v---------------------------------------+
|  Backend & Storage (Convex Free Tier — \$0/mo)                        |
|  • Typed schema (convex/schema.ts) + org RBAC guards                  |
|  • Serializable ACID job queue (no paid Redis / SQS)                  |
|  • HTTP Action: POST /webhooks/pr (GitHub HMAC-SHA256 / GitLab token) |
|  • Built-in File Storage + Crons (reap stalled runs, 7d retention)    |
+-------------------------------+---------------------------------------+
                                ^
+-------------------------------+---------------------------------------+
|  Execution Plane (apps/worker) — Node 22 + Playwright + Gemini Free   |
|  • Bounded concurrency (1–2), lease heartbeats, graceful drain        |
|  • AES-256-GCM secret decryption in memory + log/trace redaction      |
|  • SSRF/DNS egress guard on base URLs and browser requests            |
|  • Gemini 2.5 Flash free tier + HTTP 429 exponential backoff          |
|  • Local pixelmatch diffing, sharp WebP Q80, trace.zip export         |
|  • Outbound webhook retry dispatcher & self-hosted /metrics + /healthz|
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
├── convex/             # Convex schema, auth, ACID queue, secrets action, HTTP webhooks, crons, seed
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
No Convex or Clerk credentials are required to explore the UI locally:
```bash
pnpm --filter @tracer/web dev
```
Open `http://localhost:5173` to inspect the pre-seeded Recruiter Sandbox, Time-Travel Replay, Projects/Suites, Secrets Vault, and Audit Log.

### 3. Connect Free-Tier Services (Optional Full Stack)
Copy `.env.example` to `.env` and fill in your free-tier keys:
1. **Convex Free Tier:** Run `npx convex dev` to provision a deployment. The first push stops until `CLERK_JWT_ISSUER_DOMAIN` is set, so set these, then run it again:
   ```bash
   npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-clerk-instance.clerk.accounts.dev
   npx convex env set WORKER_SHARED_SECRET <64-hex-char-secret>
   npx convex env set SECRETS_ENCRYPTION_KEY_HEX <64-hex-char-key>
   npx convex env set GITHUB_WEBHOOK_SECRET <whsec>
   npx convex env set GITLAB_WEBHOOK_SECRET <token>
   npx convex run seed:seedDemo
   ```
2. **Clerk Free Tier:** Create an app, enable Organizations, and add a JWT template named `convex` with these claims:
   ```json
   {
     "aud": "convex",
     "org_id": "{{org.id}}",
     "org_role": "{{org.role}}",
     "org_slug": "{{org.slug}}"
   }
   ```
   Tracer creates its own record of an organization the first time one of its members signs in. Clerk's `admin` and `member` roles work as they are; add a custom `viewer` role for read-only access.
3. **Google AI Studio (Gemini Free Tier):** Generate a free API key for `gemini-2.5-flash`.
4. **Worker:** Start locally with `pnpm --filter @tracer/worker dev` or Docker:
   ```bash
   docker build -f apps/worker/Dockerfile -t tracer-worker .
   docker run --env-file .env -p 9090:9090 tracer-worker
   ```

### 4. Add Projects
There is no screen for this yet. Add rows to `projects` and `test_suites` in the Convex dashboard. Set `repo_full_name` to run suites on pull requests, and `webhook_url` to receive a `run.completed` POST after each run.

## Security & \$0 Invariants
- **Strict \$0/month:** No paid Redis/SQS, no paid cloud browsers, no paid APM SaaS, no paid AI tiers.
- **Free-Tier Defaults:** `plan_tier = 'free'`, `max_concurrent_runs = 1`, `monthly_run_quota = 100`, `retention_days = 7`.
- **Multi-Tenant Isolation:** Server-side `getActiveOrg` guards on every organization query/action, using the signed Clerk token, with `is_public_demo` read-only access for the recruiter sandbox.
- **Convex call budget:** The free plan includes 1M function calls a month. One idle worker polling every 5s uses about 600k, so lower `WORKER_POLL_INTERVAL_MS` with care.
- **Worker Auth:** Worker-facing Convex functions validate `WORKER_SHARED_SECRET` with constant-time comparison.
- **SSRF Protection:** The worker's browser runs behind a local proxy that only connects to public addresses, which covers redirects, WebSockets, and DNS rebinding. Target URLs and outbound webhooks are checked too.
- **Secrets Safety:** Plaintext credentials are never sent to Gemini prompts or stored unencrypted; all secret values are redacted from logs, errors, and AI reasoning.
- **Webhook Integrity:** Timing-safe HMAC-SHA256 verification for GitHub and token verification for GitLab at `POST /webhooks/pr`.
