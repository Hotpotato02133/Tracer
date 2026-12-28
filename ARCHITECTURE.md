---

### 2. `ARCHITECTURE.md` (Save in repository root `/ARCHITECTURE.md`)

```markdown
# ARCHITECTURE.md — Production System Topology & Execution Lifecycle (v1.0 — \$0 Only)

> **Budget Constraint:** This architecture **must** run for **\$0/month only** using free tiers, open-source tooling, and zero paid SaaS/brokers.

## 1. Multi-Plane Topology (\$0 / Free-Tier Stack)

Tracer separates **Control Plane**, **Ingress/Webhooks**, **Data/Storage**, and **Execution Plane** to support team workspaces, CI/CD triggers, reliability, and auditability — all within strict **\$0 free-tier limits**:

```text
+---------------------------------------------------------------------------------------+
|                   CONTROL PLANE (apps/web — Free Tier SPA / Local)                    |
|  React 19 + Vite + Tailwind + shadcn/ui + Clerk Free Tier / Zero-Login Sandbox        |
|  - Org/RBAC Management, Encrypted Credential Vault UI, Webhook Config                  |
|  - Suite Authoring, 1-Click Recruiter Sandbox, Time-Travel Replay, Diff Inspector       |
+------------------------------------+--------------------------------------------------+
                                     | REST / RPC / Realtime WebSocket
     GitHub/GitLab PR Webhooks       v
     (HMAC Verified) -----> [Free Serverless / Edge Handler] ----+
                                                                 |
+----------------------------------------------------------------+----------------------+
|                 DATA, AUTH & STORAGE (Supabase Free Tier — \$0/mo)                    |
|  [PostgreSQL (500 MB) + Org RBAC RLS]      [Storage (1 GB): tracer-artifacts]         |
|   - organizations, org_members              - /{org_id}/{project_id}/{run_id}/        |
|   - projects, test_secrets (ciphertext)       ├── step-{i}.webp (WebP Q80, ~30–80 KB) |
|   - test_suites, webhook_deliveries           ├── baseline-step-{i}.webp              |
|   - test_runs, run_steps, audit_logs          └── trace.zip (7-day retention cleanup) |
|   - RPCs: claim_next_queued_run(), reap_stalled_runs(), check_org_quota()             |
+------------------------------------+--------------------------------------------------+
                                     ^
        Atomic Row Lock (SKIP LOCKED)| Service Role Writes, Artifacts & Metrics
         (No Redis/SQS — \$0 queue)  |
+------------------------------------+--------------------------------------------------+
|           EXECUTION PLANE (apps/worker — Free Tier / GitHub Actions / Local)          |
|  Node.js 22+ Docker Daemon (Bounded Concurrency 1–2, Graceful Shutdown, No Paid Scale)|
|  1. Lease & Heartbeat Manager (prevents duplicate claims on slow runs)                |
|  2. Secret Resolver (AES-256-GCM decrypt in memory + log/trace redaction)             |
|  3. Planner Agent (Gemini Free Tier Structured Outputs + SSRF URL validation)         |
|  4. Isolated Chromium Runner (DNS/IP guard, console/network/HAR capture, pixel diff)  |
|  5. Self-Healing Resolver (Pruned A11y Snapshot -> Resilient Locator)                 |
|  6. Multimodal Evaluator & Status Callback (PR check status / webhook dispatch)         |
+---------------------------------------------------------------------------------------+
```

## 2. \$0 Free-Tier Design Tradeoffs
* **Queue:** Uses PostgreSQL `FOR UPDATE SKIP LOCKED` instead of paid Redis/SQS/RabbitMQ.
* **Worker Hosting:** Designed for a single free-tier container host (Render Free / Oracle Cloud Always Free), **GitHub Actions free runner minutes**, or local Docker — no paid horizontal autoscaling required.
* **Storage Protection:** WebP Q80 resizing + default `7`-day retention keeps `tracer-artifacts` well below Supabase Free Tier's 1 GB limit.
* **AI Cost Protection:** Deterministic `pixelmatch` diffs run locally at \$0; Gemini calls stay inside the Google AI Studio free tier with bounded step/snapshot limits and `429` exponential backoff.
```