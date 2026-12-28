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
  eval_reasoning: z.string(),
});