import { v } from 'convex/values';
import { mutation } from './_generated/server';
import { verifyWorkerAuth } from './lib/auth';

export const generateUploadUrlForWorker = mutation({
  args: { worker_secret: v.string() },
  handler: async (ctx, args) => {
    verifyWorkerAuth(args.worker_secret);
    return await ctx.storage.generateUploadUrl();
  },
});
