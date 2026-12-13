export interface Dimensions {
  width: number;
  height: number;
}

export function computeTargetDimensions(
  width: number,
  height: number,
  maxLongEdge: number,
): Dimensions {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const longEdge = Math.max(safeW, safeH);

  if (longEdge <= maxLongEdge || maxLongEdge <= 0) {
    return { width: safeW, height: safeH };
  }

  const scale = maxLongEdge / longEdge;
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
  };
}

export function hasAlphaTransparency(rgbaData: Uint8ClampedArray): boolean {
  for (let i = 3; i < rgbaData.length; i += 4) {
    const alpha = rgbaData[i];
    if (alpha !== undefined && alpha < 252) {
      return true;
    }
  }
  return false;
}

export function chooseOutputMime(options: {
  hasTransparency: boolean;
  supportsWebp: boolean;
  keepExif: boolean;
  sourceMime: string;
}): 'image/png' | 'image/webp' | 'image/jpeg' {
  if (options.hasTransparency) {
    return 'image/png';
  }
  // When preserving EXIF from a JPEG source, JPEG output lets us splice the APP1 EXIF segment back cleanly.
  if (options.keepExif && options.sourceMime === 'image/jpeg') {
    return 'image/jpeg';
  }
  return options.supportsWebp ? 'image/webp' : 'image/jpeg';
}

export function extractJpegExifSegment(jpegBytes: Uint8Array): Uint8Array | null {
  if (jpegBytes.length < 4 || jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) {
    return null;
  }
  let offset = 2;
  while (offset + 4 <= jpegBytes.length) {
    if (jpegBytes[offset] !== 0xff) {
      break;
    }
    const marker = jpegBytes[offset + 1];
    if (marker === undefined || marker === 0xda || marker === 0xd9) {
      break;
    }
    const high = jpegBytes[offset + 2] ?? 0;
    const low = jpegBytes[offset + 3] ?? 0;
    const length = (high << 8) | low;
    if (length < 2 || offset + 2 + length > jpegBytes.length) {
      break;
    }
    if (marker === 0xe1) {
      // Check for "Exif\0\0" header
      const isExif =
        jpegBytes[offset + 4] === 0x45 &&
        jpegBytes[offset + 5] === 0x78 &&
        jpegBytes[offset + 6] === 0x69 &&
        jpegBytes[offset + 7] === 0x66;
      if (isExif) {
        return jpegBytes.slice(offset, offset + 2 + length);
      }
    }
    offset += 2 + length;
  }
  return null;
}

export function stripJpegExifBytes(jpegBytes: Uint8Array): Uint8Array | null {
  if (jpegBytes.length < 4 || jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) {
    return null;
  }
  const chunks: Uint8Array[] = [jpegBytes.subarray(0, 2)];
  let offset = 2;
  let strippedAny = false;

  while (offset + 2 <= jpegBytes.length) {
    if (jpegBytes[offset] !== 0xff) {
      chunks.push(jpegBytes.subarray(offset));
      break;
    }
    const marker = jpegBytes[offset + 1];
    if (marker === undefined) {
      chunks.push(jpegBytes.subarray(offset));
      break;
    }
    if (marker === 0xda || marker === 0xd9) {
      chunks.push(jpegBytes.subarray(offset));
      break;
    }
    if (offset + 4 > jpegBytes.length) {
      chunks.push(jpegBytes.subarray(offset));
      break;
    }
    const high = jpegBytes[offset + 2] ?? 0;
    const low = jpegBytes[offset + 3] ?? 0;
    const length = (high << 8) | low;
    if (length < 2 || offset + 2 + length > jpegBytes.length) {
      chunks.push(jpegBytes.subarray(offset));
      break;
    }
    if (marker === 0xe1) {
      const isExif =
        jpegBytes[offset + 4] === 0x45 &&
        jpegBytes[offset + 5] === 0x78 &&
        jpegBytes[offset + 6] === 0x69 &&
        jpegBytes[offset + 7] === 0x66;
      if (isExif) {
        strippedAny = true;
        offset += 2 + length;
        continue;
      }
    }
    chunks.push(jpegBytes.subarray(offset, offset + 2 + length));
    offset += 2 + length;
  }

  if (!strippedAny) {
    return null;
  }

  const totalLength = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(totalLength);
  let writePos = 0;
  for (const chunk of chunks) {
    out.set(chunk, writePos);
    writePos += chunk.length;
  }
  return out;
}

export function injectJpegExifSegment(targetJpeg: Uint8Array, exifApp1: Uint8Array): Uint8Array {
  if (targetJpeg.length < 2 || targetJpeg[0] !== 0xff || targetJpeg[1] !== 0xd8) {
    return targetJpeg;
  }
  const merged = new Uint8Array(targetJpeg.length + exifApp1.length);
  merged.set(targetJpeg.subarray(0, 2), 0);
  merged.set(exifApp1, 2);
  merged.set(targetJpeg.subarray(2), 2 + exifApp1.length);
  return merged;
}

export function replaceFilenameExtension(filename: string, mimeType: string): string {
  const extMap: Record<string, string> = {
    'image/webp': '.webp',
    'image/jpeg': '.jpg',
    'image/png': '.png',
  };
  const nextExt = extMap[mimeType];
  if (!nextExt) {
    return filename;
  }
  const dot = filename.lastIndexOf('.');
  const stem = dot > 0 ? filename.slice(0, dot) : filename;
  return `${stem}${nextExt}`;
}
