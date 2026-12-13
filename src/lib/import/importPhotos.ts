import type { PhotoItem } from '../../types/photo';
import {
  getPhotoRecord,
  isIOSSafari,
  requestStoragePersistence,
  savePhotoRecord,
  type StoredPhotoRecord,
} from '../storage/photoDb';

const THUMB_MAX_EDGE = 400;

const SUPPORTED_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'avif', 'heic', 'heif']);
const SUPPORTED_MIME_PREFIXES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/heic',
  'image/heif',
];

// On iOS Safari, full-resolution blobs stay in memory only to respect strict IndexedDB quotas.
const memoryFullBlobCache = new Map<string, Blob>();
const activeObjectUrls = new Map<string, string>();

export function deduplicateFilename(filename: string, existingNames: Set<string>): string {
  if (!existingNames.has(filename)) {
    existingNames.add(filename);
    return filename;
  }

  const lastDot = filename.lastIndexOf('.');
  const hasExtension = lastDot > 0;
  const stem = hasExtension ? filename.slice(0, lastDot) : filename;
  const ext = hasExtension ? filename.slice(lastDot) : '';

  let counter = 1;
  while (existingNames.has(`${stem}-${counter}${ext}`)) {
    counter += 1;
  }
  const uniqueName = `${stem}-${counter}${ext}`;
  existingNames.add(uniqueName);
  return uniqueName;
}

export function isSupportedImageFile(file: File): boolean {
  const type = file.type.toLowerCase();
  if (SUPPORTED_MIME_PREFIXES.includes(type)) {
    return true;
  }
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return SUPPORTED_EXTENSIONS.has(ext);
}

function isHeicFile(file: File): boolean {
  const type = file.type.toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return type === 'image/heic' || type === 'image/heif' || ext === 'heic' || ext === 'heif';
}

async function decodeToBitmapAndBlob(file: File): Promise<{
  bitmap: ImageBitmap;
  normalizedBlob: Blob;
}> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { bitmap, normalizedBlob: file };
  } catch {
    if (!isHeicFile(file)) {
      throw new Error(`Unsupported or corrupt image: ${file.name}`);
    }
    const { heicTo } = await import('heic-to');
    const converted = await heicTo({
      blob: file,
      type: 'image/jpeg',
      quality: 0.92,
    });
    const convertedBlob = Array.isArray(converted) ? converted[0] : converted;
    if (!convertedBlob) {
      throw new Error(`Unable to decode HEIC image: ${file.name}`);
    }
    const bitmap = await createImageBitmap(convertedBlob, { imageOrientation: 'from-image' });
    return { bitmap, normalizedBlob: convertedBlob };
  }
}

async function createThumbnailBlob(bitmap: ImageBitmap): Promise<Blob> {
  const maxDim = Math.max(bitmap.width, bitmap.height, 1);
  const scale = Math.min(1, THUMB_MAX_EDGE / maxDim);
  const targetWidth = Math.max(1, Math.round(bitmap.width * scale));
  const targetHeight = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to initialize 2D canvas context');
  }
  ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);

  const webpBlob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((blob) => resolve(blob), 'image/webp', 0.78),
  );
  if (webpBlob && webpBlob.type === 'image/webp') {
    return webpBlob;
  }

  const jpegBlob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.8),
  );
  if (!jpegBlob) {
    throw new Error('Failed to encode thumbnail');
  }
  return jpegBlob;
}

export interface ImportBatchResult {
  imported: PhotoItem[];
  skippedFiles: string[];
  persistedStorage: boolean;
  thumbsOnlyMode: boolean;
}

export async function importPhotoFiles(
  files: File[],
  existingNames: Set<string>,
  onProgress?: (processed: number, total: number) => void,
): Promise<ImportBatchResult> {
  const persistedStorage = await requestStoragePersistence();
  const thumbsOnlyMode = isIOSSafari();

  const imported: PhotoItem[] = [];
  const skippedFiles: string[] = [];

  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    if (!file) {
      continue;
    }

    if (!isSupportedImageFile(file)) {
      skippedFiles.push(file.name);
      onProgress?.(index + 1, files.length);
      continue;
    }

    let bitmap: ImageBitmap | null = null;
    try {
      const decoded = await decodeToBitmapAndBlob(file);
      bitmap = decoded.bitmap;
      const thumbBlob = await createThumbnailBlob(bitmap);

      const id =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      const uniqueName = deduplicateFilename(file.name, existingNames);
      const createdAt = file.lastModified || Date.now();

      const record: StoredPhotoRecord = {
        id,
        name: uniqueName,
        originalSize: file.size,
        mimeType: decoded.normalizedBlob.type || file.type || 'image/jpeg',
        width: bitmap.width,
        height: bitmap.height,
        createdAt,
        decision: 'pending',
        thumbBlob,
        ...(thumbsOnlyMode ? {} : { fullBlob: decoded.normalizedBlob }),
      };

      await savePhotoRecord(record);

      if (thumbsOnlyMode) {
        memoryFullBlobCache.set(id, decoded.normalizedBlob);
      }

      const thumbnailUrl = URL.createObjectURL(thumbBlob);
      activeObjectUrls.set(`thumb:${id}`, thumbnailUrl);

      imported.push({
        id,
        name: uniqueName,
        originalSize: file.size,
        mimeType: record.mimeType,
        width: bitmap.width,
        height: bitmap.height,
        createdAt,
        decision: 'pending',
        thumbnailUrl,
        isMock: false,
      });
    } catch {
      skippedFiles.push(file.name);
    } finally {
      bitmap?.close();
      onProgress?.(index + 1, files.length);
    }
  }

  return {
    imported,
    skippedFiles,
    persistedStorage,
    thumbsOnlyMode,
  };
}

export async function loadFullResBlob(photoId: string): Promise<Blob | null> {
  const cached = memoryFullBlobCache.get(photoId);
  if (cached) {
    return cached;
  }
  const record = await getPhotoRecord(photoId);
  return record?.fullBlob ?? record?.thumbBlob ?? null;
}

export async function resolvePhotoFullResUrl(photoId: string): Promise<string | null> {
  const key = `full:${photoId}`;
  const existingUrl = activeObjectUrls.get(key);
  if (existingUrl) {
    return existingUrl;
  }
  const blob = await loadFullResBlob(photoId);
  if (!blob) {
    return null;
  }
  const url = URL.createObjectURL(blob);
  activeObjectUrls.set(key, url);
  return url;
}

export function hydrateStoredPhotoItem(record: StoredPhotoRecord): PhotoItem {
  const key = `thumb:${record.id}`;
  let thumbnailUrl = activeObjectUrls.get(key);
  if (!thumbnailUrl) {
    thumbnailUrl = URL.createObjectURL(record.thumbBlob);
    activeObjectUrls.set(key, thumbnailUrl);
  }
  return {
    id: record.id,
    name: record.name,
    originalSize: record.originalSize,
    mimeType: record.mimeType,
    width: record.width,
    height: record.height,
    createdAt: record.createdAt,
    decision: record.decision,
    thumbnailUrl,
    isMock: false,
    compressedSize: record.compressedSize,
    compressedMimeType: record.compressedMimeType,
    uploadStatus: record.uploadStatus,
    uploadError: record.uploadError,
  };
}

export function revokeAllPhotoUrls(): void {
  for (const url of activeObjectUrls.values()) {
    URL.revokeObjectURL(url);
  }
  activeObjectUrls.clear();
  memoryFullBlobCache.clear();
}
