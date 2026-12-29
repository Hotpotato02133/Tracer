import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { GoogleGenAI } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  validateExternalUrlWithDns,
  type PlannedAction,
  type StepStatus,
} from '@tracer/shared';
import type { Logger } from 'pino';
import { chromium, type Locator, type Page } from 'playwright';
import { evaluateStep, planTestSteps, selfHealLocator } from './ai.js';
import {
  compressToWebp,
  computePixelDiffRatio,
  decodeToPng,
  fetchBaselineAsPng,
  uploadArtifact,
} from './media.js';
import { checkOrgQuota, fetchRunContext, finalizeRun, renewRunLease } from './queue.js';
import { resolveSecretsInMemory, sanitizePayload, sanitizeText } from './secrets.js';
import type { WorkerConfig } from './config.js';
import type { TestRun } from '@tracer/shared';

const HEALABLE_ACTIONS: ReadonlySet<PlannedAction['action_type']> = new Set([
  'click',
  'fill',
  'wait_for',
]);

async function getPrunedA11ySnapshot(page: Page): Promise<string> {
  try {
    return await page.locator('body').ariaSnapshot();
  } catch {
    return await page.content().then((html) => html.slice(0, 8000));
  }
}

async function performAction(
  page: Page,
  action: PlannedAction,
  selector: string | null,
  fillValue: string,
  baseUrl: string,
): Promise<void> {
  switch (action.action_type) {
    case 'goto': {
      const target = action.value ? new URL(action.value, baseUrl).toString() : baseUrl;
      await validateExternalUrlWithDns(target);
      await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      return;
    }
    case 'click': {
      if (!selector) throw new Error('Missing locator for click action');
      await page.locator(selector).first().click({ timeout: 10_000 });
      return;
    }
    case 'fill': {
      if (!selector) throw new Error('Missing locator for fill action');
      await page.locator(selector).first().fill(fillValue, { timeout: 10_000 });
      return;
    }
    case 'wait_for': {
      if (selector) {
        await page.locator(selector).first().waitFor({ state: 'visible', timeout: 10_000 });
      } else {
        await page.waitForTimeout(1000);
      }
      return;
    }
    case 'assert_visual': {
      await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
    }
  }
}

export async function executeTestRun(
  run: TestRun,
  deps: {
    supabase: SupabaseClient;
    ai: GoogleGenAI;
    config: WorkerConfig;
    workerId: string;
    logger: Logger;
  },
): Promise<'passed' | 'failed' | 'error'> {
  const { supabase, ai, config, workerId, logger } = deps;
  const startedAtMs = Date.now();
  const artifactPrefix = `${run.id}`;

  const heartbeat = setInterval(() => {
    void renewRunLease(supabase, run.id, workerId, config.WORKER_LEASE_SECONDS);
  }, Math.max(5_000, Math.floor((config.WORKER_LEASE_SECONDS * 1000) / 3)));

  const tracePath = path.join(os.tmpdir(), `tracer-trace-${run.id}.zip`);
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  let secretValues: string[] = [];

  try {
    const ctx = await fetchRunContext(supabase, run);
    const quota = await checkOrgQuota(supabase, ctx.organization.id, run.id);
    if (quota && !quota.allowed) {
      const msg = `Monthly free-tier run quota exceeded (${quota.usedThisMonth}/${quota.monthlyLimit}).`;
      logger.warn({ runId: run.id, orgId: ctx.organization.id }, msg);
      await finalizeRun(supabase, run.id, workerId, {
        status: 'cancelled',
        ai_summary: msg,
        duration_ms: Date.now() - startedAtMs,
      });
      return 'error';
    }

    // A reclaimed run may have steps from the worker that died; (run_id, step_index) is unique
    const { error: clearErr } = await supabase.from('run_steps').delete().eq('run_id', run.id);
    if (clearErr) {
      throw new Error(`Failed to clear previous steps: ${clearErr.message}`);
    }

    await validateExternalUrlWithDns(ctx.project.base_url);

    const resolvedSecrets = resolveSecretsInMemory(ctx.secrets, config.SECRETS_ENCRYPTION_KEY_HEX);
    secretValues = resolvedSecrets.values;

    const plan = await planTestSteps(ai, {
      baseUrl: ctx.project.base_url,
      prompt: ctx.suite.natural_language_prompt,
      expectedOutcome: ctx.suite.expected_outcome,
      maxSteps: ctx.suite.max_steps,
      availableSecretKeys: Array.from(resolvedSecrets.byKey.keys()),
    });

    for (const { secret_ref: ref } of plan.steps) {
      if (ref && !resolvedSecrets.byKey.has(ref)) {
        throw new Error(`Plan needs secret "${ref}", which is not in the vault`);
      }
    }
    // Traces record typed values, DOM snapshots, and request bodies, none of which can be redacted
    const recordTrace = !plan.steps.some((step) => step.secret_ref);

    browser = await chromium.launch({ headless: true });
    const browserContext = await browser.newContext({
      viewport: {
        width: ctx.project.viewport_width,
        height: ctx.project.viewport_height,
      },
      // Requests made by service workers would bypass the SSRF route below
      serviceWorkers: 'block',
    });

    // Enforce SSRF protection on every browser network request, resolving each host once per run
    const hostChecks = new Map<string, Promise<unknown>>();
    await browserContext.route('**/*', async (route) => {
      // Settling a route rejects if the browser closed meanwhile, which is safe to ignore
      const proceed = () => route.continue().catch(() => undefined);
      const reqUrl = route.request().url();
      if (reqUrl.startsWith('data:') || reqUrl.startsWith('blob:')) {
        return proceed();
      }
      try {
        const { origin } = new URL(reqUrl);
        const check = hostChecks.get(origin) ?? validateExternalUrlWithDns(origin);
        hostChecks.set(origin, check);
        await check;
      } catch {
        return route.abort('blockedbyclient').catch(() => undefined);
      }
      return proceed();
    });

    if (recordTrace) {
      await browserContext.tracing.start({ screenshots: true, snapshots: true });
    }
    const page = await browserContext.newPage();

    let consoleErrors: string[] = [];
    let networkFailures: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(sanitizeText(msg.text(), secretValues));
      }
    });
    page.on('requestfailed', (req) => {
      networkFailures.push(sanitizeText(`${req.method()} ${req.url()}`, secretValues));
    });

    // Load baseline screenshots from the most recent passing run of this suite
    const baselineByStep = new Map<number, string>();
    const { data: prevRuns } = await supabase
      .from('test_runs')
      .select('id')
      .eq('suite_id', ctx.suite.id)
      .eq('status', 'passed')
      .neq('id', run.id)
      .order('completed_at', { ascending: false })
      .limit(1);

    const prevRunId = (prevRuns as Array<{ id: string }> | null)?.[0]?.id;
    if (prevRunId) {
      const { data: prevSteps } = await supabase
        .from('run_steps')
        .select('step_index, screenshot_url')
        .eq('run_id', prevRunId)
        .not('screenshot_url', 'is', null);

      for (const s of (prevSteps as Array<{ step_index: number; screenshot_url: string | null }> | null) ?? []) {
        if (s.screenshot_url) {
          baselineByStep.set(s.step_index, s.screenshot_url);
        }
      }
    }

    let allPassed = true;
    let totalConfidence = 0;
    const secretFields: Locator[] = [];
    const deadlineMs = Date.now() + ctx.suite.timeout_ms;

    for (let i = 0; i < plan.steps.length; i++) {
      if (Date.now() > deadlineMs) {
        throw new Error(
          `Run exceeded its ${ctx.suite.timeout_ms / 1000}s timeout after ${i} of ${plan.steps.length} steps`,
        );
      }

      const action = plan.steps[i]!;
      const stepStart = Date.now();
      consoleErrors = [];
      networkFailures = [];

      const fillValue =
        (action.secret_ref ? resolvedSecrets.byKey.get(action.secret_ref) : action.value) ?? '';

      let resolvedSelector = action.locator_hint;
      let stepStatus: StepStatus = 'passed';

      try {
        await performAction(page, action, resolvedSelector, fillValue, ctx.project.base_url);
      } catch {
        // Attempt self-healing via pruned accessibility snapshot. The snapshot includes the values
        // of filled inputs, so redact it before it reaches Gemini.
        const healed = HEALABLE_ACTIONS.has(action.action_type)
          ? await selfHealLocator(ai, {
              targetDescription: action.target_description,
              originalHint: action.locator_hint,
              a11ySnapshot: sanitizeText(await getPrunedA11ySnapshot(page), secretValues),
            })
          : null;

        if (healed?.found && healed.resolved_selector) {
          try {
            resolvedSelector = healed.resolved_selector;
            await performAction(page, action, resolvedSelector, fillValue, ctx.project.base_url);
            stepStatus = 'healed';
          } catch {
            stepStatus = 'failed';
            allPassed = false;
          }
        } else {
          stepStatus = 'failed';
          allPassed = false;
        }
      }

      if (
        action.action_type === 'fill' &&
        action.secret_ref &&
        resolvedSelector &&
        stepStatus !== 'failed'
      ) {
        secretFields.push(page.locator(resolvedSelector).first());
      }

      // Screenshots are stored and sent to Gemini, so cover fields that hold secrets
      const screenshotPng = await page.screenshot({ type: 'png', mask: secretFields });
      const webpBuffer = await compressToWebp(screenshotPng);
      const storagePath = `${ctx.organization.id}/${ctx.project.id}/${artifactPrefix}/step-${i}.webp`;
      const screenshotUrl = await uploadArtifact(supabase, storagePath, webpBuffer, 'image/webp');

      const baselineScreenshotUrl = baselineByStep.get(i) ?? null;
      let pixelDiffRatio: number | null = null;
      if (baselineScreenshotUrl) {
        const baselinePng = await fetchBaselineAsPng(baselineScreenshotUrl);
        if (baselinePng) {
          try {
            pixelDiffRatio = computePixelDiffRatio(await decodeToPng(webpBuffer), baselinePng);
          } catch {
            pixelDiffRatio = null;
          }
        }
      }

      const evaluation = await evaluateStep(ai, {
        action,
        expectedOutcome: ctx.suite.expected_outcome,
        screenshotPng,
        consoleErrors,
        networkFailures,
        pixelDiffRatio,
      });

      if (!evaluation.passed) {
        stepStatus = 'failed';
        allPassed = false;
      }
      totalConfidence += evaluation.confidence;

      const { error: stepErr } = await supabase.from('run_steps').insert({
        run_id: run.id,
        step_index: i,
        action_type: action.action_type,
        target_description: sanitizeText(action.target_description, secretValues),
        resolved_selector: resolvedSelector ? sanitizeText(resolvedSelector, secretValues) : null,
        status: stepStatus,
        eval_reasoning: sanitizeText(evaluation.eval_reasoning, secretValues),
        screenshot_url: screenshotUrl,
        baseline_screenshot_url: baselineScreenshotUrl,
        pixel_diff_ratio: pixelDiffRatio,
        console_errors: sanitizePayload(consoleErrors, secretValues),
        network_failures: sanitizePayload(networkFailures, secretValues),
        duration_ms: Date.now() - stepStart,
      });
      if (stepErr) {
        throw new Error(`Failed to save step ${i + 1}: ${stepErr.message}`);
      }
    }

    let traceUrl: string | null = null;
    if (recordTrace) {
      await browserContext.tracing.stop({ path: tracePath });
      traceUrl = await uploadArtifact(
        supabase,
        `${ctx.organization.id}/${ctx.project.id}/${artifactPrefix}/trace.zip`,
        await fs.readFile(tracePath),
        'application/zip',
      );
    }

    const finalStatus = allPassed ? 'passed' : 'failed';
    const avgScore =
      plan.steps.length > 0 ? Number((totalConfidence / plan.steps.length).toFixed(2)) : 0;

    await finalizeRun(supabase, run.id, workerId, {
      status: finalStatus,
      overall_eval_score: avgScore,
      ai_summary: `Executed ${plan.steps.length} steps with status=${finalStatus} (avg confidence ${avgScore}%).`,
      duration_ms: Date.now() - startedAtMs,
      trace_archive_url: traceUrl,
    });

    return finalStatus;
  } catch (err) {
    const safeMsg = sanitizeText(
      err instanceof Error ? err.message : 'Unknown worker execution error',
      secretValues,
    );
    logger.error({ runId: run.id, err: safeMsg }, 'Test run failed with worker error');

    await finalizeRun(supabase, run.id, workerId, {
      status: 'error',
      ai_summary: safeMsg,
      duration_ms: Date.now() - startedAtMs,
    });

    return 'error';
  } finally {
    clearInterval(heartbeat);
    if (browser) {
      await browser.close().catch(() => undefined);
    }
    await fs.unlink(tracePath).catch(() => undefined);
  }
}
