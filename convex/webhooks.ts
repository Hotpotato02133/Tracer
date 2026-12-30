import { mutation, query } from './_generated/server';
import { v } from 'convex/values';
import { verifyWorkerAuth } from './lib/auth';

export const listPendingForWorker = query({
  args: { worker_secret: v.string() },
  handler: async (ctx, args) => {
    verifyWorkerAuth(args.worker_secret);
    const now = Date.now();
    const candidates = await ctx.db
      .query('webhook_deliveries')
      .withIndex('by_next_attempt', (q) => q.lte('next_attempt_at_ms', now))
      .order('asc')
      .take(40);

    return candidates
      .filter(
        (d) =>
          d.delivered_at === undefined &&
          d.dead_lettered_at === undefined &&
          d.attempt_count < d.max_attempts,
      )
      .slice(0, 20);
  },
});

export const markDeliveredForWorker = mutation({
  args: {
    worker_secret: v.string(),
    delivery_id: v.id('webhook_deliveries'),
    attempt_count: v.number(),
  },
  handler: async (ctx, args) => {
    verifyWorkerAuth(args.worker_secret);
    await ctx.db.patch(args.delivery_id, {
      attempt_count: args.attempt_count,
      delivered_at: new Date().toISOString(),
      last_error: undefined,
    });
    return { ok: true };
  },
});

export const markFailedForWorker = mutation({
  args: {
    worker_secret: v.string(),
    delivery_id: v.id('webhook_deliveries'),
    attempt_count: v.number(),
    next_attempt_at_ms: v.number(),
    last_error: v.string(),
    dead_letter: v.boolean(),
  },
  handler: async (ctx, args) => {
    verifyWorkerAuth(args.worker_secret);
    await ctx.db.patch(args.delivery_id, {
      attempt_count: args.attempt_count,
      next_attempt_at_ms: args.next_attempt_at_ms,
      last_error: args.last_error.slice(0, 500),
      ...(args.dead_letter ? { dead_lettered_at: new Date().toISOString() } : {}),
    });
    return { ok: true };
  },
});
