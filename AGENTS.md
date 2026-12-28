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