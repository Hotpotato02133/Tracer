# AGENTS.md — Autonomous Coding Agent Specification (v1.0 Final)

> **Project:** Tracer — Multi-Agent QA & Regression Sandbox  
> **Scope:** Operational guardrails, monorepo boundaries, multi-tenant security invariants, secret-handling rules, and CI verification loops for AI coding agents.

---

## 1. Repository Topology & Workspace Boundaries

This repository is a strict `pnpm` monorepo. Respect package boundaries at all times:

```text
tracer/
├── apps/
│   ├── web/                 # Control Plane: React 19, Vite, TypeScript, Tailwind CSS, shadcn/ui
│   └── worker/              # Execution Plane: Node.js 22+, TypeScript, Playwright, @google/genai
├── packages/
│   └── shared/              # Shared Zod schemas, DB types, SSRF/DNS validators, envelope crypto
├── supabase/
│   ├── migrations/          # Ordered PostgreSQL DDL, org RBAC RLS, RPCs, audit triggers
│   └── seed.sql             # Pre-seeded 1-click recruiter demo org & runs
├── AGENTS.md
├── ARCHITECTURE.md
├── TECHSTACK.md
├── DATABASE.md
├── AI_PIPELINE.md
└── ROADMAP.md
```

---

## 2. Strict \$0 / Free-Tier-Only Constraint

> **HARD RULE:** Tracer **must** be built, tested, and deployed for **\$0/month only** — zero paid SaaS plans, zero credit-card-required services, and zero paid API tiers.

Agents **MUST** enforce these invariants on every change:
- **No paid infrastructure or brokers:** Do **not** add Redis/Upstash paid tiers, SQS, RabbitMQ hosts, paid Browserbase/managed Playwright clouds, paid NAT gateways, or paid autoscaling configs. Use the PostgreSQL `FOR UPDATE SKIP LOCKED` queue inside Supabase Free Tier.
- **No paid AI tiers:** Use Google AI Studio's **Gemini API Free Tier** (`gemini-2.5-flash`) with strict token/step caps and graceful HTTP `429` backoff. Never default to paid-only models or enable pay-as-you-go assumptions.
- **No paid observability SaaS:** Rely on the built-in `/metrics` Prometheus endpoint and `pino` JSON logs to stdout. Do **not** add Datadog, New Relic, or paid APM SDKs.
- **Free-tier resource discipline:**
  - Keep database usage within **Supabase Free Tier** (500 MB Postgres, 1 GB Storage).
  - Keep default `retention_days = 7`, compress screenshots to WebP Q80 (`max 1280×720`), and clean up expired artifacts.
  - Keep `WORKER_MAX_CONCURRENCY` bounded (`1`–`2`) for single free-tier container / GitHub Actions / local Docker execution.
- **Zero-login local & recruiter fallback:** Always preserve the credential-free Sandbox Mode (`apps/web`) so the app runs and demos at \$0 with zero external billing accounts.