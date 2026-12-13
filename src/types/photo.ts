export type ScreenId = 'import' | 'swipe' | 'review' | 'compress' | 'upload' | 'done';

export type PhotoDecision = 'pending' | 'keep' | 'delete';

export type CloudProviderId = 'google-drive' | 'dropbox' | 'onedrive';

export interface PhotoItem {
  id: string;
  name: string;
  originalSize: number;
  mimeType: string;
  width: number;
  height: number;
  createdAt: number;
  decision: PhotoDecision;
  thumbnailUrl: string;
  fullResUrl?: string;
  isMock?: boolean;
  compressedSize?: number;
  compressedMimeType?: string;
  uploadStatus?: 'pending' | 'uploading' | 'done' | 'error';
  uploadError?: string;
}

export interface UndoEntry {
  photoId: string;
  previousDecision: PhotoDecision;
  previousIndex: number;
}

export type CompressionPreset = 'lossless' | 'low' | 'high';

export interface CompressionSettings {
  preset: CompressionPreset;
  maxLongEdge: number;
  quality: number;
  stripExif: boolean;
}

export interface ToastItem {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'warning' | 'danger';
}

export interface CloudQuotaInfo {
  id: CloudProviderId;
  name: string;
  freeLimitBytes: number;
  freeLimitLabel: string;
  scopes: string[];
}

export type ShareRole = 'viewer' | 'editor';

export interface FolderMember {
  id: string;
  email: string;
  role: ShareRole;
  displayName?: string;
}

export interface SharedFolderTarget {
  providerId: CloudProviderId;
  id: string;
  name: string;
  pathDisplay?: string;
}

export interface CloudUploadResult {
  uploadedCount: number;
  uploadedBytes: number;
  folderPath: string;
  folderId?: string;
  isShared?: boolean;
  members?: FolderMember[];
  failedFiles: string[];
}

export interface CloudProvider {
  readonly id: CloudProviderId;
  readonly name: string;
  readonly freeLimitBytes: number;
  readonly freeLimitLabel: string;
  signIn(): Promise<{ accessToken: string; expiresAt: number }>;
  upload(
    files: Array<{ id: string; name: string; blob: Blob; mimeType: string }>,
    options: {
      accessToken: string;
      folderName: string;
      targetFolderId?: string;
      targetFolderPath?: string;
      createUniqueFolder?: boolean;
      concurrency?: number;
      signal?: AbortSignal;
      onFileProgress?: (fileId: string, status: 'uploading' | 'done' | 'error', error?: string) => void;
    },
  ): Promise<CloudUploadResult>;
  signOut(): Promise<void>;
}
