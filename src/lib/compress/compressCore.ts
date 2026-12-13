import type { CompressionPreset, CompressionSettings } from '../../types/photo';
import {
  chooseOutputMime,
  computeTargetDimensions,
  extractJpegExifSegment,
  hasAlphaTransparency,
  injectJpegExifSegment,
  stripJpegExifBytes,
} from './imageMath';

export const COMPRESSION_PRESETS: Record<
  CompressionPreset,
  {
    label: string;
    description: string;
    maxLongEdge: number;
    quality: number;
  }
> = {
  lossless: {
    label: 'Lossless (Default)',
    description: '100% original pixel quality · full resolution',
    maxLongEdge: 0,
    quality: 1,
  },
  low: {
    label: 'Low Compression',
    description: 'Slight quality reduction · up to 3072px · 90%',
    maxLongEdge: 3072,
    quality: 0.9,
  },
  high: {
    label: 'High Compression',
    description: 'Smallest file size · reduces quality · 1600px · 62%',
    maxLongEdge: 1600,
    quality: 0.62,
  },
};

export interface CompressedOutput {
  blob: Blob;
  mimeType: string;
  width: number;
  height: number;
}

async function encodeOffscreen(
  canvas: OffscreenCanvas,
  mimeType: string,
  quality: number,
): Promise<Blob> {
  if (mimeType === 'image/png') {
    return canvas.convertToBlob({ type: 'image/png' });
  }
  try {
    const blob = await canvas.convertToBlob({ type: mimeType, quality });
    if (blob.type === mimeType) {
      return blob;
    }
  } catch {
    // Fallback to JPEG below
  }
  return canvas.convertToBlob({ type: 'image/jpeg', quality });
}

async function encodeHtmlCanvas(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob> {
  const attempt = (type: string) =>
    new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), type, type === 'image/png' ? undefined : quality),
    );

  const primary = await attempt(mimeType);
  if (primary && (primary.type === mimeType || mimeType === 'image/jpeg')) {
    return primary;
  }
  const fallback = await attempt('image/jpeg');
  if (!fallback) {
    throw new Error('Canvas encoding failed');
  }
  return fallback;
}

function detectCanvasTransparency(
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  width: number,
  height: number,
  sourceMime: string,
): boolean {
  if (sourceMime === 'image/jpeg') {
    return false;
  }
  // Sample up to 256px region proportionally to keep detection fast
  const sampleW = Math.min(width, 256);
  const sampleH = Math.min(height, 256);
  const imageData = ctx.getImageData(0, 0, sampleW, sampleH);
  return hasAlphaTransparency(imageData.data);
}

export async function compressImageBlob(
  sourceBlob: Blob,
  settings: CompressionSettings,
): Promise<CompressedOutput> {
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(sourceBlob, { imageOrientation: 'from-image' });

    if (settings.preset === 'lossless') {
      // For JPEG, preserve exact DCT pixels losslessly and only strip EXIF APP1 bytes if requested.
      if (sourceBlob.type === 'image/jpeg') {
        let finalBlob = sourceBlob;
        if (settings.stripExif) {
          const bytes = new Uint8Array(await sourceBlob.arrayBuffer());
          const stripped = stripJpegExifBytes(bytes);
          if (stripped && stripped.byteLength < sourceBlob.size) {
            const safeCopy = new Uint8Array(stripped.byteLength);
            safeCopy.set(stripped);
            finalBlob = new Blob([safeCopy.buffer], { type: 'image/jpeg' });
          }
        }
        return {
          blob: finalBlob,
          mimeType: 'image/jpeg',
          width: bitmap.width,
          height: bitmap.height,
        };
      }

      // For PNG / other formats, re-encode losslessly as PNG and keep original if PNG is larger.
      let pngBlob: Blob;
      if (typeof OffscreenCanvas !== 'undefined') {
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Failed to create OffscreenCanvas 2D context');
        }
        ctx.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height);
        pngBlob = await encodeOffscreen(canvas, 'image/png', 1);
      } else {
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Failed to create HTMLCanvasElement 2D context');
        }
        ctx.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height);
        pngBlob = await encodeHtmlCanvas(canvas, 'image/png', 1);
      }

      const bestBlob = pngBlob.size < sourceBlob.size ? pngBlob : sourceBlob;
      return {
        blob: bestBlob,
        mimeType: bestBlob.type || sourceBlob.type || 'image/png',
        width: bitmap.width,
        height: bitmap.height,
      };
    }

    const target = computeTargetDimensions(bitmap.width, bitmap.height, settings.maxLongEdge);

    let encodedBlob: Blob;
    let outputMime: string;

    if (typeof OffscreenCanvas !== 'undefined') {
      const canvas = new OffscreenCanvas(target.width, target.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Failed to create OffscreenCanvas 2D context');
      }
      ctx.drawImage(bitmap, 0, 0, target.width, target.height);
      const hasTransparency = detectCanvasTransparency(
        ctx,
        target.width,
        target.height,
        sourceBlob.type,
      );
      outputMime = chooseOutputMime({
        hasTransparency,
        supportsWebp: true,
        keepExif: !settings.stripExif,
        sourceMime: sourceBlob.type,
      });
      encodedBlob = await encodeOffscreen(canvas, outputMime, settings.quality);
      outputMime = encodedBlob.type || outputMime;
    } else {
      const canvas = document.createElement('canvas');
      canvas.width = target.width;
      canvas.height = target.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Failed to create HTMLCanvasElement 2D context');
      }
      ctx.drawImage(bitmap, 0, 0, target.width, target.height);
      const hasTransparency = detectCanvasTransparency(
        ctx,
        target.width,
        target.height,
        sourceBlob.type,
      );
      outputMime = chooseOutputMime({
        hasTransparency,
        supportsWebp: true,
        keepExif: !settings.stripExif,
        sourceMime: sourceBlob.type,
      });
      encodedBlob = await encodeHtmlCanvas(canvas, outputMime, settings.quality);
      outputMime = encodedBlob.type || outputMime;
    }

    if (!settings.stripExif && outputMime === 'image/jpeg' && sourceBlob.type === 'image/jpeg') {
      const sourceBytes = new Uint8Array(await sourceBlob.arrayBuffer());
      const exifSegment = extractJpegExifSegment(sourceBytes);
      if (exifSegment) {
        const encodedBytes = new Uint8Array(await encodedBlob.arrayBuffer());
        const withExif = injectJpegExifSegment(encodedBytes, exifSegment);
        const safeCopy = new Uint8Array(withExif.byteLength);
        safeCopy.set(withExif);
        encodedBlob = new Blob([safeCopy.buffer], { type: 'image/jpeg' });
      }
    }

    return {
      blob: encodedBlob,
      mimeType: outputMime,
      width: target.width,
      height: target.height,
    };
  } finally {
    bitmap?.close();
  }
}
