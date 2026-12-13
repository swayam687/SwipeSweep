import type { CompressionSettings, PhotoItem } from '../../types/photo';
import { loadFullResBlob } from '../import/importPhotos';
import { updatePhotoCompressionInDb } from '../storage/photoDb';
import { compressImageBlob } from './compressCore';
import type { WorkerCompressRequest, WorkerCompressResponse } from './compressWorker';

const MAX_WORKERS = 4;
const MAX_BITMAPS_IN_MEMORY = 2;

class AsyncSemaphore {
  private active = 0;
  private queue: Array<() => void> = [];

  constructor(private readonly maxPermits: number) {}

  async acquire(): Promise<void> {
    if (this.active < this.maxPermits) {
      this.active += 1;
      return;
    }
    await new Promise<void>((resolve) => {
      this.queue.push(resolve);
    });
    this.active += 1;
  }

  release(): void {
    this.active = Math.max(0, this.active - 1);
    const next = this.queue.shift();
    if (next) {
      next();
    }
  }
}

export interface CompressionRunSummary {
  results: Array<{
    id: string;
    compressedSize: number;
    compressedMimeType: string;
  }>;
  beforeBytes: number;
  afterBytes: number;
}

export async function compressKeptPhotos(
  photos: PhotoItem[],
  settings: CompressionSettings,
  onProgress: (completed: number, total: number, currentAfterBytes: number) => void,
): Promise<CompressionRunSummary> {
  const kept = photos.filter((photo) => photo.decision === 'keep');
  if (kept.length === 0) {
    return { results: [], beforeBytes: 0, afterBytes: 0 };
  }

  const hardwareThreads =
    typeof navigator !== 'undefined' && navigator.hardwareConcurrency
      ? navigator.hardwareConcurrency
      : 2;
  const workerCount = Math.min(Math.max(1, hardwareThreads), MAX_WORKERS, kept.length);
  const canUseWorkers =
    typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined';

  // Cap active ImageBitmaps in memory across the whole pool at 2.
  const bitmapSemaphore = new AsyncSemaphore(MAX_BITMAPS_IN_MEMORY);

  let completed = 0;
  let runningAfterBytes = 0;
  const beforeBytes = kept.reduce((acc, p) => acc + p.originalSize, 0);
  const results: CompressionRunSummary['results'] = [];

  const workers: Worker[] = canUseWorkers
    ? Array.from({ length: workerCount }, () => {
        return new Worker(new URL('./compressWorker.ts', import.meta.url), { type: 'module' });
      })
    : [];

  const runOnWorker = (worker: Worker, blob: Blob, taskId: string) =>
    new Promise<{ blob: Blob; mimeType: string }>((resolve, reject) => {
      const onMessage = (event: MessageEvent<WorkerCompressResponse>) => {
        if (event.data.taskId !== taskId) {
          return;
        }
        worker.removeEventListener('message', onMessage);
        worker.removeEventListener('error', onError);
        if (event.data.ok && event.data.blob && event.data.mimeType) {
          resolve({ blob: event.data.blob, mimeType: event.data.mimeType });
        } else {
          reject(new Error(event.data.error ?? 'Worker compression failed'));
        }
      };
      const onError = (err: ErrorEvent) => {
        worker.removeEventListener('message', onMessage);
        worker.removeEventListener('error', onError);
        reject(new Error(err.message || 'Worker crashed'));
      };
      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);

      const payload: WorkerCompressRequest = { taskId, blob, settings };
      worker.postMessage(payload);
    });

  let nextCursor = 0;

  const processItem = async (photo: PhotoItem, slotIndex: number) => {
    if (photo.isMock) {
      const ratio =
        settings.preset === 'lossless' ? 0.92 : settings.preset === 'low' ? 0.42 : 0.2;
      const simulatedSize = Math.max(85_000, Math.round(photo.originalSize * ratio));
      const mockBlob = new Blob([new Uint8Array(Math.min(simulatedSize, 1024))], {
        type: settings.preset === 'lossless' ? photo.mimeType : 'image/webp',
      });
      await new Promise((r) => window.setTimeout(r, 90));
      runningAfterBytes += simulatedSize;
      completed += 1;
      results.push({
        id: photo.id,
        compressedSize: simulatedSize,
        compressedMimeType: mockBlob.type,
      });
      onProgress(completed, kept.length, runningAfterBytes);
      return;
    }

    const sourceBlob = await loadFullResBlob(photo.id);
    if (!sourceBlob) {
      throw new Error(`Missing source blob for ${photo.name}`);
    }

    await bitmapSemaphore.acquire();
    try {
      const worker = workers[slotIndex % workers.length];
      const compressed = worker
        ? await runOnWorker(worker, sourceBlob, photo.id)
        : await compressImageBlob(sourceBlob, settings);

      await updatePhotoCompressionInDb(photo.id, compressed.blob, compressed.mimeType);
      runningAfterBytes += compressed.blob.size;
      completed += 1;
      results.push({
        id: photo.id,
        compressedSize: compressed.blob.size,
        compressedMimeType: compressed.mimeType,
      });
      onProgress(completed, kept.length, runningAfterBytes);
    } finally {
      bitmapSemaphore.release();
    }
  };

  try {
    const runners = Array.from({ length: Math.min(MAX_BITMAPS_IN_MEMORY, kept.length) }, async (_, slot) => {
      while (nextCursor < kept.length) {
        const index = nextCursor;
        nextCursor += 1;
        const item = kept[index];
        if (item) {
          await processItem(item, slot);
        }
      }
    });
    await Promise.all(runners);
  } finally {
    workers.forEach((w) => w.terminate());
  }

  return {
    results,
    beforeBytes,
    afterBytes: runningAfterBytes,
  };
}
