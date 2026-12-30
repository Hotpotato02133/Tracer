import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { verifyWorkerAuth } from './lib/auth';

export const listPendingForWorker = query({
  args: { worker_secret: v.string() },
  handler: async (ctx, args) => {
    verifyWorkerAuth(args.worker_secret);
    // Settled deliveries have no next_attempt_at_ms; gte(0) skips them so they cannot pile up
    // at the front of the queue
    const due = await ctx.db
      .query('webhook_deliveries')
      .withIndex('by_next_attempt', (q) =>
        q.gte('next_attempt_at_ms', 0).lte('next_attempt_at_ms', Date.now()),
      )
      .take(20);
    return due.map((d) => ({
      id: d._id,
      target_url: d.target_url,
      event_type: d.event_type,
      payload: d.payload,
      attempt_count: d.attempt_count,
      max_attempts: d.max_attempts,
    }));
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
      next_attempt_at_ms: undefined,
      delivered_at: new Date().toISOString(),
      last_error: undefined,
    });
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
      last_error: args.last_error.slice(0, 500),
      ...(args.dead_letter
        ? { next_attempt_at_ms: undefined, dead_lettered_at: new Date().toISOString() }
        : { next_attempt_at_ms: args.next_attempt_at_ms }),
    });
  },
});
