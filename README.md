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
1. **Convex Free Tier:** Run `npx convex dev` to provision a deployment and generate `convex/_generated/`. Then set env vars in Convex:
   ```bash
   npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-clerk-instance.clerk.accounts.dev
   npx convex env set WORKER_SHARED_SECRET <64-hex-char-secret>
   npx convex env set SECRETS_ENCRYPTION_KEY_HEX <64-hex-char-key>
   npx convex env set GITHUB_WEBHOOK_SECRET <whsec>
   npx convex run seed:seedDemo
   ```
2. **Clerk Free Tier:** Create an app, enable Organizations, and add a `convex` JWT template.
3. **Google AI Studio (Gemini Free Tier):** Generate a free API key for `gemini-2.5-flash`.
4. **Worker:** Start locally with `pnpm --filter @tracer/worker dev` or Docker:
   ```bash
   docker build -f apps/worker/Dockerfile -t tracer-worker .
   docker run --env-file .env -p 9090:9090 tracer-worker
   ```

## Security & \$0 Invariants
- **Strict \$0/month:** No paid Redis/SQS, no paid cloud browsers, no paid APM SaaS, no paid AI tiers.
- **Free-Tier Defaults:** `plan_tier = 'free'`, `max_concurrent_runs = 1`, `monthly_run_quota = 100`, `retention_days = 7`.
- **Multi-Tenant Isolation:** Server-side `requireOrgMember` guards on every browser query/action, with `is_public_demo` read-only access for the recruiter sandbox.
- **Worker Auth:** Worker-facing Convex functions validate `WORKER_SHARED_SECRET` with constant-time comparison.
- **SSRF Protection:** IPv4/IPv6 CIDR and DNS-rebinding checks on target URLs, browser requests, and outbound webhooks (`redirect: 'manual'`).
- **Secrets Safety:** Plaintext credentials are never sent to Gemini prompts or stored unencrypted; all secret values are redacted from logs, errors, and AI reasoning.
- **Webhook Integrity:** Timing-safe HMAC-SHA256 verification for GitHub and token verification for GitLab at `POST /webhooks/pr`.
