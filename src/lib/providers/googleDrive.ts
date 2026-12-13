import type { CloudProvider, CloudUploadResult, FolderMember, ShareRole } from '../../types/photo';
import { signInWithGoogleTokenPopup } from './pkce';
import { fetchWithRetry, runWithConcurrency } from './retry';

const FIVE_MB = 5 * 1024 * 1024;
const RESUMABLE_CHUNK_SIZE = 4 * 1024 * 1024; // 4 MiB (multiple of 256 KiB required by Google Drive)

export const GOOGLE_DRIVE_LIMIT_BYTES = 15 * 1024 * 1024 * 1024;

export function getGoogleClientId(): string {
  return (
    import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() ||
    localStorage.getItem('swipesweep:client_id:google-drive') ||
    ''
  );
}

async function readApiError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: { message?: string } };
    if (data?.error?.message) {
      return `${res.status}: ${data.error.message}`;
    }
  } catch {
    // Ignore non-JSON error body
  }
  return String(res.status);
}

async function createFolderDirect(
  name: string,
  parentId: string | null,
  accessToken: string,
  signal?: AbortSignal,
): Promise<string> {
  const createRes = await fetchWithRetry(
    'https://www.googleapis.com/drive/v3/files',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name,
        mimeType: 'application/vnd.google-apps.folder',
        ...(parentId ? { parents: [parentId] } : {}),
      }),
    },
    { signal },
  );
  if (!createRes.ok) {
    throw new Error(`Google Drive folder create failed (${await readApiError(createRes)})`);
  }
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

async function findOrCreateFolder(
  name: string,
  parentId: string | null,
  accessToken: string,
  signal?: AbortSignal,
): Promise<string> {
  const escaped = name.replace(/'/g, "\\'");
  const parentClause = parentId ? ` and '${parentId}' in parents` : '';
  const query = `name = '${escaped}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false${parentClause}`;

  const searchRes = await fetchWithRetry(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name)`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    { signal },
  );
  if (!searchRes.ok) {
    throw new Error(`Google Drive folder lookup failed (${await readApiError(searchRes)})`);
  }
  const searchJson = (await searchRes.json()) as { files?: Array<{ id: string }> };
  const existing = searchJson.files?.[0]?.id;
  if (existing) {
    return existing;
  }

  const createRes = await fetchWithRetry(
    'https://www.googleapis.com/drive/v3/files',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name,
        mimeType: 'application/vnd.google-apps.folder',
        ...(parentId ? { parents: [parentId] } : {}),
      }),
    },
    { signal },
  );
  if (!createRes.ok) {
    throw new Error(`Google Drive folder create failed (${await readApiError(createRes)})`);
  }
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

async function uploadMultipart(
  file: { name: string; blob: Blob; mimeType: string },
  folderId: string,
  accessToken: string,
  signal?: AbortSignal,
): Promise<void> {
  const boundary = `swipesweep_${Date.now()}`;
  const metadata = JSON.stringify({ name: file.name, parents: [folderId] });
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
    `--${boundary}\r\nContent-Type: ${file.mimeType}\r\n\r\n`,
    file.blob,
    `\r\n--${boundary}--`,
  ]);

  const res = await fetchWithRetry(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    },
    { signal },
  );

  if (!res.ok) {
    throw new Error(`Google Drive multipart upload failed (${await readApiError(res)})`);
  }
}

async function uploadResumable(
  file: { name: string; blob: Blob; mimeType: string },
  folderId: string,
  accessToken: string,
  signal?: AbortSignal,
): Promise<void> {
  const initRes = await fetchWithRetry(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': file.mimeType,
        'X-Upload-Content-Length': String(file.blob.size),
      },
      body: JSON.stringify({ name: file.name, parents: [folderId] }),
    },
    { signal },
  );

  if (!initRes.ok) {
    throw new Error(`Google Drive resumable session failed (${await readApiError(initRes)})`);
  }

  const sessionUri = initRes.headers.get('Location');
  if (!sessionUri) {
    throw new Error('Google Drive resumable upload missing Location header');
  }

  let offset = 0;
  while (offset < file.blob.size) {
    const end = Math.min(offset + RESUMABLE_CHUNK_SIZE, file.blob.size);
    const chunk = file.blob.slice(offset, end);
    const chunkRes = await fetchWithRetry(
      sessionUri,
      {
        method: 'PUT',
        headers: {
          'Content-Range': `bytes ${offset}-${end - 1}/${file.blob.size}`,
        },
        body: chunk,
      },
      { signal },
    );

    if (chunkRes.status === 200 || chunkRes.status === 201) {
      return;
    }
    if (chunkRes.status !== 308) {
      throw new Error(`Google Drive chunk upload failed (${chunkRes.status})`);
    }
    offset = end;
  }
}

export const googleDriveProvider: CloudProvider = {
  id: 'google-drive',
  name: 'Google Drive',
  freeLimitBytes: GOOGLE_DRIVE_LIMIT_BYTES,
  freeLimitLabel: '15 GB',

  async signIn() {
    // Google Web Application clients reject secret-less PKCE code exchange on /token,
    // so client-side SPAs use Google's browser token flow (no client_secret exposed).
    return signInWithGoogleTokenPopup({
      clientId: getGoogleClientId(),
      redirectUri: window.location.origin,
      scopes: ['https://www.googleapis.com/auth/drive.file'],
    });
  },

  async upload(files, options): Promise<CloudUploadResult> {
    let targetFolderId = options.targetFolderId;
    const folderPath = options.folderName;

    if (!targetFolderId) {
      const parts = options.folderName.split('/').filter(Boolean);
      if (options.createUniqueFolder) {
        // Create a brand-new private folder directly under My Drive (or root parent) so it cannot inherit shared permissions.
        const privateName = parts.length > 1 ? parts.join(' - ') : parts[0] || 'SwipeSweep Private';
        targetFolderId = await createFolderDirect(
          privateName,
          null,
          options.accessToken,
          options.signal,
        );
      } else {
        const [rootSegment, dateSegment] = parts;
        const rootFolderId = await findOrCreateFolder(
          rootSegment || 'SwipeSweep',
          null,
          options.accessToken,
          options.signal,
        );
        targetFolderId = dateSegment
          ? await findOrCreateFolder(dateSegment, rootFolderId, options.accessToken, options.signal)
          : rootFolderId;
      }
    }

    let uploadedCount = 0;
    let uploadedBytes = 0;
    const failedFiles: string[] = [];

    await runWithConcurrency(files, options.concurrency ?? 3, async (file) => {
      options.onFileProgress?.(file.id, 'uploading');
      try {
        if (file.blob.size > FIVE_MB) {
          await uploadResumable(file, targetFolderId, options.accessToken, options.signal);
        } else {
          await uploadMultipart(file, targetFolderId, options.accessToken, options.signal);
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

    const status = await getGoogleFolderStatus({
      accessToken: options.accessToken,
      folderId: targetFolderId,
    }).catch(() => ({ isShared: false, members: [] as FolderMember[] }));

    return {
      uploadedCount,
      uploadedBytes,
      folderPath,
      folderId: targetFolderId,
      isShared: status.isShared,
      members: status.members,
      failedFiles,
    };
  },

  async signOut() {
    // Token lives only in memory for this session.
  },
};

export async function shareGoogleDriveFolder(params: {
  accessToken: string;
  folderId: string;
  email: string;
  role: ShareRole;
}): Promise<FolderMember> {
  const res = await fetchWithRetry(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(params.folderId)}/permissions?sendNotificationEmail=true&fields=id,emailAddress,role,displayName`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: 'user',
        role: params.role === 'editor' ? 'writer' : 'reader',
        emailAddress: params.email.trim(),
      }),
    },
  );
  if (!res.ok) {
    throw new Error(`Failed to share folder (${await readApiError(res)})`);
  }
  const json = (await res.json()) as {
    id: string;
    emailAddress?: string;
    role?: string;
    displayName?: string;
  };
  return {
    id: json.id,
    email: json.emailAddress ?? params.email.trim(),
    role: json.role === 'writer' || json.role === 'owner' ? 'editor' : 'viewer',
    displayName: json.displayName,
  };
}

export async function getGoogleFolderStatus(params: {
  accessToken: string;
  folderId: string;
}): Promise<{ isShared: boolean; members: FolderMember[] }> {
  const res = await fetchWithRetry(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(params.folderId)}?fields=id,name,shared,permissions(id,emailAddress,role,displayName,type)`,
    {
      headers: { Authorization: `Bearer ${params.accessToken}` },
    },
  );
  if (!res.ok) {
    throw new Error(`Failed to check folder sharing (${await readApiError(res)})`);
  }
  const json = (await res.json()) as {
    shared?: boolean;
    permissions?: Array<{
      id: string;
      emailAddress?: string;
      role?: string;
      displayName?: string;
      type?: string;
    }>;
  };
  const members: FolderMember[] = (json.permissions ?? [])
    .filter((p) => p.role !== 'owner')
    .map((p) => ({
      id: p.id,
      email: p.emailAddress ?? (p.type === 'anyone' ? 'Anyone with link' : 'Shared user'),
      role: p.role === 'writer' || p.role === 'fileOrganizer' ? 'editor' : 'viewer',
      displayName: p.displayName,
    }));
  return {
    isShared: Boolean(json.shared) || members.length > 0,
    members,
  };
}

export async function listGoogleFolderMembers(params: {
  accessToken: string;
  folderId: string;
}): Promise<FolderMember[]> {
  const res = await fetchWithRetry(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(params.folderId)}/permissions?fields=permissions(id,emailAddress,role,displayName,type)`,
    {
      headers: { Authorization: `Bearer ${params.accessToken}` },
    },
  );
  if (!res.ok) {
    throw new Error(`Failed to list folder access (${await readApiError(res)})`);
  }
  const json = (await res.json()) as {
    permissions?: Array<{
      id: string;
      emailAddress?: string;
      role?: string;
      displayName?: string;
      type?: string;
    }>;
  };
  return (json.permissions ?? [])
    .filter((p) => p.type === 'user' && p.role !== 'owner')
    .map((p) => ({
      id: p.id,
      email: p.emailAddress ?? 'Shared user',
      role: p.role === 'writer' ? 'editor' : 'viewer',
      displayName: p.displayName,
    }));
}

export async function removeGoogleFolderMember(params: {
  accessToken: string;
  folderId: string;
  permissionId: string;
}): Promise<void> {
  const res = await fetchWithRetry(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(params.folderId)}/permissions/${encodeURIComponent(params.permissionId)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${params.accessToken}` },
    },
  );
  if (!res.ok && res.status !== 404) {
    throw new Error(`Failed to remove access (${await readApiError(res)})`);
  }
}
