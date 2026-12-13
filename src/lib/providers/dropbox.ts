import type { CloudProvider, CloudUploadResult, FolderMember, ShareRole } from '../../types/photo';
import { signInWithPkcePopup } from './pkce';
import { fetchWithRetry, runWithConcurrency } from './retry';

const ONE_FIFTY_MB = 150 * 1024 * 1024;
const CHUNK_SIZE = 8 * 1024 * 1024; // 8 MiB

export const DROPBOX_LIMIT_BYTES = 2 * 1024 * 1024 * 1024;

export function getDropboxClientId(): string {
  return (
    import.meta.env.VITE_DROPBOX_CLIENT_ID?.trim() ||
    localStorage.getItem('swipesweep:client_id:dropbox') ||
    ''
  );
}

async function uploadSimple(
  path: string,
  blob: Blob,
  accessToken: string,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetchWithRetry(
    'https://content.dropboxapi.com/2/files/upload',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/octet-stream',
        'Dropbox-API-Arg': JSON.stringify({
          path,
          mode: 'add',
          autorename: true,
          mute: false,
        }),
      },
      body: blob,
    },
    { signal },
  );
  if (!res.ok) {
    throw new Error(`Dropbox upload failed (${res.status})`);
  }
}

async function uploadChunkedSession(
  path: string,
  blob: Blob,
  accessToken: string,
  signal?: AbortSignal,
): Promise<void> {
  const firstChunk = blob.slice(0, Math.min(CHUNK_SIZE, blob.size));
  const startRes = await fetchWithRetry(
    'https://content.dropboxapi.com/2/files/upload_session/start',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/octet-stream',
        'Dropbox-API-Arg': JSON.stringify({ close: false }),
      },
      body: firstChunk,
    },
    { signal },
  );
  if (!startRes.ok) {
    throw new Error(`Dropbox upload_session/start failed (${startRes.status})`);
  }
  const { session_id: sessionId } = (await startRes.json()) as { session_id: string };

  let offset = firstChunk.size;
  while (offset < blob.size) {
    const end = Math.min(offset + CHUNK_SIZE, blob.size);
    const chunk = blob.slice(offset, end);
    const isLast = end >= blob.size;

    if (isLast) {
      const finishRes = await fetchWithRetry(
        'https://content.dropboxapi.com/2/files/upload_session/finish',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/octet-stream',
            'Dropbox-API-Arg': JSON.stringify({
              cursor: { session_id: sessionId, offset },
              commit: { path, mode: 'add', autorename: true, mute: false },
            }),
          },
          body: chunk,
        },
        { signal },
      );
      if (!finishRes.ok) {
        throw new Error(`Dropbox upload_session/finish failed (${finishRes.status})`);
      }
      return;
    }

    const appendRes = await fetchWithRetry(
      'https://content.dropboxapi.com/2/files/upload_session/append_v2',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/octet-stream',
          'Dropbox-API-Arg': JSON.stringify({
            cursor: { session_id: sessionId, offset },
            close: false,
          }),
        },
        body: chunk,
      },
      { signal },
    );
    if (!appendRes.ok) {
      throw new Error(`Dropbox upload_session/append_v2 failed (${appendRes.status})`);
    }
    offset = end;
  }
}

export const dropboxProvider: CloudProvider = {
  id: 'dropbox',
  name: 'Dropbox',
  freeLimitBytes: DROPBOX_LIMIT_BYTES,
  freeLimitLabel: '2 GB',

  async signIn() {
    return signInWithPkcePopup({
      providerId: 'dropbox',
      authorizeEndpoint: 'https://www.dropbox.com/oauth2/authorize',
      tokenEndpoint: 'https://api.dropboxapi.com/oauth2/token',
      clientId: getDropboxClientId(),
      redirectUri: window.location.origin,
      scopes: ['files.content.write', 'files.content.read'],
      extraParams: { token_access_type: 'online' },
    });
  },

  async upload(files, options): Promise<CloudUploadResult> {
    let uploadedCount = 0;
    let uploadedBytes = 0;
    const failedFiles: string[] = [];
    const baseFolder = options.targetFolderPath
      ? options.targetFolderPath.replace(/\/+$/, '')
      : `/${options.folderName}`;

    await runWithConcurrency(files, options.concurrency ?? 3, async (file) => {
      options.onFileProgress?.(file.id, 'uploading');
      const targetPath = `${baseFolder}/${file.name}`;
      try {
        if (file.blob.size > ONE_FIFTY_MB) {
          await uploadChunkedSession(targetPath, file.blob, options.accessToken, options.signal);
        } else {
          await uploadSimple(targetPath, file.blob, options.accessToken, options.signal);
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

    const status = await getDropboxFolderStatus({
      accessToken: options.accessToken,
      folderPath: baseFolder,
    }).catch(() => ({ isShared: Boolean(options.targetFolderPath), members: [] as FolderMember[] }));

    return {
      uploadedCount,
      uploadedBytes,
      folderPath: baseFolder.replace(/^\//, ''),
      isShared: status.isShared,
      members: status.members,
      failedFiles,
    };
  },

  async signOut() {
    // Session-scoped token only.
  },
};

export async function signInDropboxSharing(): Promise<{ accessToken: string; expiresAt: number }> {
  return signInWithPkcePopup({
    providerId: 'dropbox',
    authorizeEndpoint: 'https://www.dropbox.com/oauth2/authorize',
    tokenEndpoint: 'https://api.dropboxapi.com/oauth2/token',
    clientId: getDropboxClientId(),
    redirectUri: window.location.origin,
    scopes: ['files.content.write', 'files.content.read', 'sharing.write', 'sharing.read'],
    extraParams: { token_access_type: 'online' },
  });
}

async function readDropboxError(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  try {
    const parsed = JSON.parse(text) as { error_summary?: string };
    if (parsed.error_summary) {
      return `${res.status}: ${parsed.error_summary}`;
    }
  } catch {
    // Fall back to raw text
  }
  return text ? `${res.status}: ${text}` : String(res.status);
}

export async function getDropboxFolderStatus(params: {
  accessToken: string;
  folderPath: string;
}): Promise<{ isShared: boolean; members: FolderMember[] }> {
  const normalizedPath = params.folderPath.startsWith('/')
    ? params.folderPath
    : `/${params.folderPath}`;

  const metaRes = await fetchWithRetry('https://api.dropboxapi.com/2/files/get_metadata', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ path: normalizedPath }),
  });
  if (!metaRes.ok) {
    return { isShared: false, members: [] };
  }

  const meta = (await metaRes.json()) as {
    sharing_info?: { shared_folder_id?: string; parent_shared_folder_id?: string };
  };
  const sharedFolderId =
    meta.sharing_info?.shared_folder_id ?? meta.sharing_info?.parent_shared_folder_id;
  if (!sharedFolderId) {
    return { isShared: false, members: [] };
  }

  // Try listing members if the current token has sharing.read; otherwise still report isShared = true.
  const membersRes = await fetchWithRetry(
    'https://api.dropboxapi.com/2/sharing/list_folder_members',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ shared_folder_id: sharedFolderId, limit: 30 }),
    },
  ).catch(() => null);

  if (!membersRes || !membersRes.ok) {
    return { isShared: true, members: [] };
  }

  const memberData = (await membersRes.json()) as {
    users?: Array<{
      access_type?: { '.tag'?: string };
      user?: { email?: string; display_name?: string; account_id?: string };
    }>;
  };
  const members: FolderMember[] = (memberData.users ?? [])
    .filter((u) => u.access_type?.['.tag'] !== 'owner')
    .map((u) => ({
      id: u.user?.email ?? u.user?.account_id ?? 'member',
      email: u.user?.email ?? u.user?.display_name ?? 'Dropbox collaborator',
      role: u.access_type?.['.tag'] === 'editor' ? 'editor' : 'viewer',
      displayName: u.user?.display_name,
    }));

  return { isShared: true, members };
}

export async function listDropboxSharedFolders(
  accessToken: string,
): Promise<Array<{ id: string; name: string; path: string }>> {
  const res = await fetchWithRetry('https://api.dropboxapi.com/2/sharing/list_folders', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ limit: 50 }),
  });
  if (!res.ok) {
    throw new Error(`Dropbox shared folders failed (${await readDropboxError(res)})`);
  }
  const data = (await res.json()) as {
    entries?: Array<{
      shared_folder_id: string;
      name: string;
      path_lower?: string;
    }>;
  };
  return (data.entries ?? [])
    .filter((entry) => Boolean(entry.path_lower))
    .map((entry) => ({
      id: entry.shared_folder_id,
      name: entry.name,
      path: entry.path_lower!,
    }));
}

export async function shareDropboxFolder(params: {
  accessToken: string;
  folderPath: string;
  email: string;
  role: ShareRole;
}): Promise<{ sharedFolderId: string; member: FolderMember }> {
  const normalizedPath = params.folderPath.startsWith('/')
    ? params.folderPath
    : `/${params.folderPath}`;

  const shareRes = await fetchWithRetry('https://api.dropboxapi.com/2/sharing/share_folder', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      path: normalizedPath,
      acl_update_policy: 'owner',
      force_async: false,
    }),
  });
  if (!shareRes.ok) {
    const msg = await readDropboxError(shareRes);
    if (msg.includes('app_folder') || msg.includes('no_permission')) {
      throw new Error(
        'Dropbox folder sharing requires a "Full Dropbox" app with sharing.write & sharing.read permissions enabled in Dropbox App Console.',
      );
    }
    throw new Error(`Dropbox share failed (${msg})`);
  }

  const shareData = (await shareRes.json()) as { shared_folder_id?: string };
  const sharedFolderId = shareData.shared_folder_id;
  if (!sharedFolderId) {
    throw new Error('Dropbox share did not return shared_folder_id');
  }

  const addRes = await fetchWithRetry('https://api.dropboxapi.com/2/sharing/add_folder_member', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      shared_folder_id: sharedFolderId,
      members: [
        {
          member: { '.tag': 'email', email: params.email.trim() },
          access_level: params.role === 'editor' ? 'editor' : 'viewer',
        },
      ],
      quiet: false,
    }),
  });

  if (!addRes.ok) {
    throw new Error(`Dropbox add member failed (${await readDropboxError(addRes)})`);
  }

  return {
    sharedFolderId,
    member: {
      id: params.email.trim(),
      email: params.email.trim(),
      role: params.role,
    },
  };
}

export async function removeDropboxFolderMember(params: {
  accessToken: string;
  sharedFolderId: string;
  email: string;
}): Promise<void> {
  const res = await fetchWithRetry('https://api.dropboxapi.com/2/sharing/remove_folder_member', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      shared_folder_id: params.sharedFolderId,
      member: { '.tag': 'email', email: params.email },
      leave_a_copy: false,
    }),
  });
  if (!res.ok) {
    throw new Error(`Dropbox remove member failed (${await readDropboxError(res)})`);
  }
}
