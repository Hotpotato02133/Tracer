---

### 2. `ARCHITECTURE.md` (Save in repository root `/ARCHITECTURE.md`)

```markdown
# ARCHITECTURE.md — Production System Topology & Execution Lifecycle (v1.0)

## 1. Multi-Plane Topology

Tracer separates **Control Plane**, **Ingress/Webhooks**, **Data/Storage**, and **Execution Plane** to support team workspaces, CI/CD triggers, horizontal worker scaling, and auditability:

```text
+---------------------------------------------------------------------------------------+
|                           CONTROL PLANE (apps/web)                                    |
|  React 19 + Vite + Tailwind + shadcn/ui + Clerk/JWT Org Context                       |
|  - Org/RBAC Management, Encrypted Credential Vault UI, Webhook Config                  |
|  - Suite Authoring, 1-Click Recruiter Sandbox, Time-Travel Replay, Diff Inspector       |
+------------------------------------+--------------------------------------------------+
                                     | REST / RPC / Realtime WebSocket
     GitHub/GitLab PR Webhooks       v
     (HMAC Verified) -----> [Ingress / Edge Handler] ----+
                                                         |
+---------------------------------------------------------+-----------------------------+
|                        DATA, AUTH & STORAGE (Supabase)                                |
|  [PostgreSQL + Org RBAC RLS]               [Storage: tracer-artifacts]                |
|   - organizations, org_members              - /{org_id}/{project_id}/{run_id}/        |
|   - projects, test_secrets (ciphertext)       ├── step-{i}.webp (current)             |
|   - test_suites, webhook_deliveries           ├── baseline-step-{i}.webp              |
|   - test_runs, run_steps, audit_logs          └── trace.zip (retention-managed)       |
|   - RPCs: claim_next_queued_run(), reap_stalled_runs(), check_org_quota()             |
+------------------------------------+--------------------------------------------------+
                                     ^
        Atomic Row Lock (SKIP LOCKED)| Service Role Writes, Artifacts & Metrics
                                     |
+------------------------------------+--------------------------------------------------+
|                       EXECUTION PLANE (apps/worker — N Replicas)                      |
|  Node.js 22+ Docker Daemon (Configurable Concurrency, Graceful Shutdown)              |
|  1. Lease & Heartbeat Manager (prevents duplicate claims on slow runs)                |
|  2. Secret Resolver (AES-256-GCM decrypt in memory + log/trace redaction)             |
|  3. Planner Agent (Gemini Structured Outputs + SSRF URL validation)                   |
|  4. Isolated Chromium Runner (DNS/IP guard, console/network/HAR capture, pixel diff)  |
|  5. Self-Healing Resolver (Pruned A11y Snapshot -> Resilient Locator)                 |
|  6. Multimodal Evaluator & Status Callback (PR check status / webhook dispatch)         |
+---------------------------------------------------------------------------------------+