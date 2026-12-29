import type { SupabaseClient } from '@supabase/supabase-js';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import sharp from 'sharp';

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
  supabase: SupabaseClient,
  storagePath: string,
  body: Buffer,
  contentType: string,
): Promise<string | null> {
  const { error } = await supabase.storage
    .from('tracer-artifacts')
    .upload(storagePath, body, { contentType, upsert: true });

  if (error) {
    return null;
  }

  const { data } = supabase.storage.from('tracer-artifacts').getPublicUrl(storagePath);
  return data.publicUrl;
}
