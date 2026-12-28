import { GoogleGenAI } from '@google/genai';
import {
  PlannerOutputSchema,
  SelfHealOutputSchema,
  StepEvalOutputSchema,
  type PlannedAction,
  type PlannerOutput,
  type SelfHealOutput,
  type StepEvalOutput,
} from '@tracer/shared';

const DEFAULT_MODEL = 'gemini-2.5-flash';

export function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({ apiKey });
}

function parseJsonResponse(text: string | undefined): unknown {
  if (!text) {
    throw new Error('Gemini returned empty response text');
  }
  const cleaned = text
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

export async function planTestSteps(
  ai: GoogleGenAI,
  input: {
    baseUrl: string;
    prompt: string;
    expectedOutcome: string;
    maxSteps: number;
    availableSecretKeys: string[];
  },
): Promise<PlannerOutput> {
  const systemPrompt = [
    'You are Tracer Planner Agent. Generate deterministic browser QA steps as strict JSON.',
    `Return an object with "steps": array of 1..${input.maxSteps} objects.`,
    'Each step must have: action_type ("goto" | "click" | "fill" | "wait_for" | "assert_visual"), target_description (string), locator_hint (string|null), value (string|null), secret_ref (string|null).',
    'Never invent literal passwords or tokens. Use secret_ref with one of the available secret key names if authentication is needed.',
    `Available secret_ref keys: ${input.availableSecretKeys.length > 0 ? input.availableSecretKeys.join(', ') : 'none'}.`,
    `Base URL: ${input.baseUrl}`,
    `Test Goal: ${input.prompt}`,
    `Expected Outcome: ${input.expectedOutcome}`,
  ].join('\n');

  const response = await ai.models.generateContent({
    model: DEFAULT_MODEL,
    contents: systemPrompt,
    config: {
      responseMimeType: 'application/json',
    },
  });

  const parsed = PlannerOutputSchema.parse(parseJsonResponse(response.text));
  return {
    steps: parsed.steps.slice(0, input.maxSteps),
  };
}

export async function selfHealLocator(
  ai: GoogleGenAI,
  input: {
    targetDescription: string;
    originalHint: string | null;
    a11ySnapshot: string;
  },
): Promise<SelfHealOutput> {
  const prompt = [
    'You are Tracer Self-Healing Resolver.',
    'A Playwright locator failed. Inspect the pruned accessibility snapshot and propose a resilient Playwright selector (CSS, text=, role=, or data-testid).',
    'Return JSON: { "found": boolean, "resolved_selector": string | null, "reasoning": string }.',
    `Target Description: ${input.targetDescription}`,
    `Failed Locator Hint: ${input.originalHint ?? 'none'}`,
    `Pruned Accessibility Snapshot:\n${input.a11ySnapshot.slice(0, 12000)}`,
  ].join('\n\n');

  const response = await ai.models.generateContent({
    model: DEFAULT_MODEL,
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
    },
  });

  return SelfHealOutputSchema.parse(parseJsonResponse(response.text));
}

export async function evaluateStep(
  ai: GoogleGenAI,
  input: {
    action: PlannedAction;
    expectedOutcome: string;
    screenshotPng: Buffer;
    consoleErrors: unknown[];
    networkFailures: unknown[];
    pixelDiffRatio: number | null;
  },
): Promise<StepEvalOutput> {
  const prompt = [
    'You are Tracer Multimodal Step Evaluator.',
    'Evaluate the attached screenshot and telemetry for this QA step.',
    'Return JSON: { "passed": boolean, "confidence": number (0-100), "regression_detected": boolean, "eval_reasoning": string }.',
    `Action: ${input.action.action_type} — ${input.action.target_description}`,
    `Overall Expected Outcome: ${input.expectedOutcome}`,
    `Console Errors: ${input.consoleErrors.length}`,
    `Network Failures: ${input.networkFailures.length}`,
    `Pixel Diff Ratio: ${input.pixelDiffRatio ?? 'N/A'}`,
  ].join('\n');

  const response = await ai.models.generateContent({
    model: DEFAULT_MODEL,
    contents: [
      { text: prompt },
      {
        inlineData: {
          mimeType: 'image/png',
          data: input.screenshotPng.toString('base64'),
        },
      },
    ],
    config: {
      responseMimeType: 'application/json',
    },
  });

  return StepEvalOutputSchema.parse(parseJsonResponse(response.text));
}
