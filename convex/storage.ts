import { mutation, query } from './_generated/server';
import { v } from 'convex/values';
import { verifyWorkerAuth } from './lib/auth';

export const generateUploadUrlForWorker = mutation({
  args: { worker_secret: v.string() },
  handler: async (ctx, args) => {
    verifyWorkerAuth(args.worker_secret);
    return await ctx.storage.generateUploadUrl();
  },
});

export const getUrlForWorker = query({
  args: {
    worker_secret: v.string(),
    storage_id: v.id('_storage'),
  },
  handler: async (ctx, args) => {
    verifyWorkerAuth(args.worker_secret);
    return await ctx.storage.getUrl(args.storage_id);
  },
});
