export async function waitForOnline(signal?: AbortSignal): Promise<void> {
  if (typeof navigator === 'undefined' || navigator.onLine) {
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const onOnline = () => {
      cleanup();
      resolve();
    };
    const onAbort = () => {
      cleanup();
      reject(new DOMException('Upload aborted while offline', 'AbortError'));
    };
    const cleanup = () => {
      window.removeEventListener('online', onOnline);
      signal?.removeEventListener('abort', onAbort);
    };

    window.addEventListener('online', onOnline);
    signal?.addEventListener('abort', onAbort);
  });
}

export function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) {
    return null;
  }
  const numericSeconds = Number(headerValue);
  if (Number.isFinite(numericSeconds) && numericSeconds >= 0) {
    return Math.min(numericSeconds * 1000, 120_000);
  }
  const dateMs = Date.parse(headerValue);
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, Math.min(dateMs - Date.now(), 120_000));
  }
  return null;
}

async function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  options: { maxAttempts?: number; signal?: AbortSignal } = {},
): Promise<Response> {
  const maxAttempts = options.maxAttempts ?? 4;
  let lastError: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    await waitForOnline(options.signal);

    try {
      const response = await fetch(url, { ...init, signal: options.signal });
      if (response.status === 429) {
        const retryMs = parseRetryAfterMs(response.headers.get('Retry-After')) ?? 2000 * (attempt + 1);
        await sleepWithSignal(retryMs, options.signal);
        continue;
      }
      if (response.status >= 500 && attempt < maxAttempts - 1) {
        await sleepWithSignal(1000 * Math.pow(2, attempt), options.signal);
        continue;
      }
      return response;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      lastError = error;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await waitForOnline(options.signal);
        continue;
      }
      if (attempt < maxAttempts - 1) {
        await sleepWithSignal(1000 * Math.pow(2, attempt), options.signal);
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Network request failed after retries');
}

export async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  task: (item: T) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const workerCount = Math.min(Math.max(1, concurrency), items.length);
  const runners = Array.from({ length: workerCount }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      const item = items[index];
      if (item !== undefined) {
        await task(item);
      }
    }
  });
  await Promise.all(runners);
}
