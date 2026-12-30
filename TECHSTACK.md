---

### 3. `TECHSTACK.md` (Save in repository root `/TECHSTACK.md`)

```markdown
# TECHSTACK.md — Approved Dependencies, Versions & \$0 Infrastructure (v1.0)

> **Budget Policy:** **\$0/month strictly enforced.** Every dependency, API, and hosting option listed below must work on a free tier or locally with no credit card or paid subscription required.

---

## 1. Monorepo & Tooling
* **Package Manager:** `pnpm` `9.x` (`pnpm-workspace.yaml`)
* **Language:** TypeScript `5.7+` (`strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`)
* **Runtime:** Node.js `22 LTS`
* **Quality & Tests:** ESLint `9.x`, Prettier `3.x`, Vitest `2.x`, Playwright Test (for E2E smoke checks)

---

## 2. Control Plane (`/apps/web`)
* **UI:** React `19.x`, Vite `6.x`, Tailwind CSS `3.4+`, `shadcn/ui`, `lucide-react`
* **State & Data:** `convex/react` + `convex/react-clerk` (real-time reactive queries, zero React Query boilerplate)
* **Auth & Orgs:** Clerk **Free Tier** (`@clerk/clerk-react`, up to 10k MAU, \$0/mo) with organization claims (`org_id`, `org_role`) synced via Clerk's `convex` JWT template, plus zero-login Sandbox Mode fallback
* **Hosting:** Vercel Hobby / Netlify Free / Cloudflare Pages Free (\$0/mo SPA)

---

## 3. Execution Plane (`/apps/worker`)
* **Base Image:** `mcr.microsoft.com/playwright:v1.49.0-noble` (open-source, \$0)
* **Automation & AI:** `playwright` `1.49+` (local Chromium, no paid cloud browsers), `@google/genai` (**Gemini API Free Tier** via Google AI Studio, `gemini-2.5-flash`, \$0/mo)
* **Media & Diffing:** `sharp` (`WebP` Q80, max `1280x720`), `pixelmatch` + `pngjs` (deterministic local pixel-diff ratio alongside Gemini visual critique)
* **Security & Telemetry:** Node `crypto` (AES-256-GCM envelope decryption), `pino` `9.x` (stdout JSON logs), self-hosted Prometheus `/metrics` + `/healthz` endpoint (no paid APM SaaS)
* **Hosting:** Local Docker, **GitHub Actions Free Tier**, or always-free/free-tier container host (Render Free / Oracle Cloud Always Free) — **no paid autoscaling**

---

## 4. Database, Queue, Storage & Webhooks (\$0 Tier)
* **Provider:** **Convex Free Tier** (\$0/mo — typed database, real-time queries, built-in file storage, HTTP Actions, and Crons; replaces Supabase Free Tier to avoid the 2-project account limit)
* **Queue:** Built-in Convex serializable ACID mutations (zero paid Redis/SQS/brokers)
* **CI/CD:** GitHub Actions Free Tier (\$0/mo for public repos; 2,000 mins/mo private)

---

## 4. Shared Package (`/packages/shared`)
* **Validation & Crypto Helpers:** `zod` `3.24+`, SSRF/IPv6 CIDR validators, redaction helpers, `tsup` dual ESM/CJS build

---

## 5. Environment Variables (`.env.example`)

```bash
# Control Plane (apps/web)
VITE_SUPABASE_URL=[https://your-project.supabase.co](https://your-project.supabase.co)
VITE_SUPABASE_ANON_KEY=your-anon-key
VITE_CLERK_PUBLISHABLE_KEY=pk_test_...

# Webhook Ingress (Serverless / Edge)
GITHUB_WEBHOOK_SECRET=whsec_...
SUPABASE_URL=[https://your-project.supabase.co](https://your-project.supabase.co)
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key

# Execution Plane (apps/worker)
GEMINI_API_KEY=your-gemini-api-key
SECRETS_ENCRYPTION_KEY_HEX=64-hex-char-256-bit-key
WORKER_POLL_INTERVAL_MS=1500
WORKER_MAX_CONCURRENCY=2
WORKER_LEASE_SECONDS=60
METRICS_PORT=9090