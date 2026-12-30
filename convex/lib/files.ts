import type { Id } from '../_generated/dataModel';
import type { MutationCtx } from '../_generated/server';

/** Deletes a stored file, ignoring ones that are already gone (storage.delete would throw). */
export async function deleteFile(
  ctx: MutationCtx,
  storageId: Id<'_storage'> | undefined,
): Promise<boolean> {
  if (!storageId || !(await ctx.db.system.get(storageId))) return false;
  await ctx.storage.delete(storageId);
  return true;
}
