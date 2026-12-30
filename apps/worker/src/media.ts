import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import sharp from 'sharp';
import { convexFns, type WorkerConvexClient } from './convexClient.js';

export async function compressToWebp(pngBuffer: Buffer): Promise<Buffer> {
  return sharp(pngBuffer)
    .resize({ width: 1280, height: 720, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer();
}

/** Decodes a stored screenshot so current and baseline images are compared at the same size. */
export async function decodeToPng(image: Buffer): Promise<Buffer> {
  return sharp(image).png().toBuffer();
}

export async function fetchBaselineAsPng(url: string): Promise<Buffer | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    return await decodeToPng(Buffer.from(await res.arrayBuffer()));
  } catch {
    return null;
  }
}

export function computePixelDiffRatio(currentPng: Buffer, baselinePng: Buffer): number {
  const img1 = PNG.sync.read(currentPng);
  const img2 = PNG.sync.read(baselinePng);

  if (img1.width !== img2.width || img1.height !== img2.height) {
    return 1;
  }

  const totalPixels = img1.width * img1.height;
  if (totalPixels === 0) {
    return 0;
  }

  const diffPixels = pixelmatch(img1.data, img2.data, undefined, img1.width, img1.height, {
    threshold: 0.1,
  });

  return Number((diffPixels / totalPixels).toFixed(5));
}

export async function uploadArtifact(
  convex: WorkerConvexClient,
  workerSecret: string,
  body: Buffer,
  contentType: string,
): Promise<{ storageId: string; url: string | null } | null> {
  try {
    const uploadUrl = (await convex.mutation(convexFns.storage.generateUploadUrlForWorker, {
      worker_secret: workerSecret,
    })) as string;

    const uploadRes = await fetch(uploadUrl, {
      method: 'POST',
      headers: { 'Content-Type': contentType },
      body,
      signal: AbortSignal.timeout(30_000),
    });

    if (!uploadRes.ok) {
      return null;
    }

    const { storageId } = (await uploadRes.json()) as { storageId?: string };
    if (!storageId) {
      return null;
    }

    const url = (await convex.query(convexFns.storage.getUrlForWorker, {
      worker_secret: workerSecret,
      storage_id: storageId,
    })) as string | null;

    return { storageId, url };
  } catch {
    return null;
  }
}
