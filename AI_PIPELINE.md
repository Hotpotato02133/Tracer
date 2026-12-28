---

### 5. `AI_PIPELINE.md` (Save in repository root `/AI_PIPELINE.md`)

```markdown
# AI_PIPELINE.md — Deterministic AI Contracts, Secret Redaction & Evals (v1.0)

---

## 1. Versioned Zod Contracts (`packages/shared/src/schemas/ai.ts`)

```typescript
import { z } from 'zod';

export const PlannedActionSchema = z.object({
  action_type: z.enum(['goto', 'click', 'fill', 'wait_for', 'assert_visual']),
  target_description: z.string(),
  locator_hint: z.string().nullable(),
  value: z.string().nullable(),
  secret_ref: z.string().nullable().describe('Optional key_name from test_secrets; never literal secret'),
});

export const PlannerOutputSchema = z.object({
  steps: z.array(PlannedActionSchema).min(1).max(30),
});

export const SelfHealOutputSchema = z.object({
  found: z.boolean(),
  resolved_selector: z.string().nullable(),
  reasoning: z.string(),
});

export const StepEvalOutputSchema = z.object({
  passed: z.boolean(),
  confidence: z.number().min(0).max(100),
  regression_detected: z.boolean(),
  eval_reasoning: z.string().min(1),
});
```

---

## 2. \$0 / Free-Tier AI Guardrails & Token Budgets

* **Free-Tier Model Only:** Use **Google AI Studio Gemini API Free Tier** (`gemini-2.5-flash`) with **\$0 billing**. Do **not** require paid API tiers, Pro/Ultra models, or paid third-party vision/LLM APIs.
* **Token & Payload Caps:**
  * Keep `max_steps` bounded (`10`–`15` default; hard cap `30`).
  * Truncate pruned accessibility snapshots to `12,000` chars before calling the Self-Healing Resolver.
  * Store step screenshots as WebP Q80 (`max 1280×720`) to protect free-tier storage and egress.
* **Local-First \$0 Checks:** Run deterministic `pixelmatch` pixel-diffing, SSRF/DNS validation, and secret redaction locally in Node.js before making any LLM call.
* **Rate-Limit (`429`) Handling:** Handle free-tier RPM/RPD limits gracefully with exponential backoff and retry-after jitter — never auto-upgrade to a paid tier.
* **Secret Safety:** Never send plaintext `test_secrets` to Gemini prompts. Only pass `secret_ref` key names to the Planner Agent and redact all secret values from logs, console errors, network failures, and AI reasoning.