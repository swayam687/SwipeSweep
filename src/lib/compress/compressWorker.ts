import type { CompressionSettings } from '../../types/photo';
import { compressImageBlob } from './compressCore';

export interface WorkerCompressRequest {
  taskId: string;
  blob: Blob;
  settings: CompressionSettings;
}

export interface WorkerCompressResponse {
  taskId: string;
  ok: boolean;
  blob?: Blob;
  mimeType?: string;
  width?: number;
  height?: number;
  error?: string;
}

// Serial queue inside each worker ensures at most one bitmap is decoded at a time per worker.
let serialChain: Promise<void> = Promise.resolve();

self.onmessage = (event: MessageEvent<WorkerCompressRequest>) => {
  const { taskId, blob, settings } = event.data;

  serialChain = serialChain.then(async () => {
    try {
      const result = await compressImageBlob(blob, settings);
      const response: WorkerCompressResponse = {
        taskId,
        ok: true,
        blob: result.blob,
        mimeType: result.mimeType,
        width: result.width,
        height: result.height,
      };
      self.postMessage(response);
    } catch (error) {
      const response: WorkerCompressResponse = {
        taskId,
        ok: false,
        error: error instanceof Error ? error.message : 'Compression failed',
      };
      self.postMessage(response);
    }
  });
};
