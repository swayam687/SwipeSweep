import type { CloudProvider, CloudUploadResult } from '../../types/photo';
import { signInWithPkcePopup } from './pkce';
import { fetchWithRetry, runWithConcurrency } from './retry';

const FOUR_MB = 4 * 1024 * 1024;
const FRAGMENT_SIZE = 8 * 1024 * 1024; // 8 MiB (within 5–10 MiB range)

export const ONEDRIVE_LIMIT_BYTES = 5 * 1024 * 1024 * 1024;

export function getOneDriveClientId(): string {
  return (
    import.meta.env.VITE_ONEDRIVE_CLIENT_ID?.trim() ||
    localStorage.getItem('swipesweep:client_id:onedrive') ||
    ''
  );
}

async function uploadSimpleAppFolder(
  relativePath: string,
  blob: Blob,
  accessToken: string,
  signal?: AbortSignal,
): Promise<void> {
  const endpoint = `https://graph.microsoft.com/v1.0/me/drive/special/approot:/${encodeURI(relativePath)}:/content`;
  const res = await fetchWithRetry(
    endpoint,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': blob.type || 'application/octet-stream',
      },
      body: blob,
    },
    { signal },
  );
  if (!res.ok) {
    throw new Error(`OneDrive upload failed (${res.status})`);
  }
}

async function uploadSessionFragments(
  relativePath: string,
  blob: Blob,
  accessToken: string,
  signal?: AbortSignal,
): Promise<void> {
  const sessionUrl = `https://graph.microsoft.com/v1.0/me/drive/special/approot:/${encodeURI(relativePath)}:/createUploadSession`;
  const sessionRes = await fetchWithRetry(
    sessionUrl,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        item: { '@microsoft.graph.conflictBehavior': 'rename' },
      }),
    },
    { signal },
  );
  if (!sessionRes.ok) {
    throw new Error(`OneDrive createUploadSession failed (${sessionRes.status})`);
  }

  const { uploadUrl } = (await sessionRes.json()) as { uploadUrl: string };
  let offset = 0;
  while (offset < blob.size) {
    const end = Math.min(offset + FRAGMENT_SIZE, blob.size);
    const chunk = blob.slice(offset, end);
    const fragmentRes = await fetchWithRetry(
      uploadUrl,
      {
        method: 'PUT',
        headers: {
          'Content-Range': `bytes ${offset}-${end - 1}/${blob.size}`,
        },
        body: chunk,
      },
      { signal },
    );

    if (fragmentRes.status === 200 || fragmentRes.status === 201) {
      return;
    }
    if (fragmentRes.status !== 202) {
      throw new Error(`OneDrive fragment upload failed (${fragmentRes.status})`);
    }
    offset = end;
  }
}

export const oneDriveProvider: CloudProvider = {
  id: 'onedrive',
  name: 'OneDrive',
  freeLimitBytes: ONEDRIVE_LIMIT_BYTES,
  freeLimitLabel: '5 GB',

  async signIn() {
    return signInWithPkcePopup({
      providerId: 'onedrive',
      authorizeEndpoint: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
      tokenEndpoint: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
      clientId: getOneDriveClientId(),
      redirectUri: window.location.origin,
      scopes: ['Files.ReadWrite.AppFolder'],
    });
  },

  async upload(files, options): Promise<CloudUploadResult> {
    let uploadedCount = 0;
    let uploadedBytes = 0;
    const failedFiles: string[] = [];

    await runWithConcurrency(files, options.concurrency ?? 3, async (file) => {
      options.onFileProgress?.(file.id, 'uploading');
      const relativePath = `${options.folderName}/${file.name}`;
      try {
        if (file.blob.size > FOUR_MB) {
          await uploadSessionFragments(relativePath, file.blob, options.accessToken, options.signal);
        } else {
          await uploadSimpleAppFolder(relativePath, file.blob, options.accessToken, options.signal);
        }
        uploadedCount += 1;
        uploadedBytes += file.blob.size;
        options.onFileProgress?.(file.id, 'done');
      } catch (error) {
        failedFiles.push(file.name);
        options.onFileProgress?.(
          file.id,
          'error',
          error instanceof Error ? error.message : 'Upload failed',
        );
      }
    });

    return {
      uploadedCount,
      uploadedBytes,
      folderPath: options.folderName,
      failedFiles,
    };
  },

  async signOut() {
    // Session-scoped token only.
  },
};
