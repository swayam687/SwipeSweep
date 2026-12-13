import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  CloudProviderId,
  CompressionSettings,
  PhotoDecision,
  ScreenId,
  UndoEntry,
} from '../../types/photo';

export interface StoredPhotoRecord {
  id: string;
  name: string;
  originalSize: number;
  mimeType: string;
  width: number;
  height: number;
  createdAt: number;
  decision: PhotoDecision;
  thumbBlob: Blob;
  fullBlob?: Blob;
  compressedBlob?: Blob;
  compressedSize?: number;
  compressedMimeType?: string;
  uploadStatus?: 'pending' | 'uploading' | 'done' | 'error';
  uploadError?: string;
}

export interface PersistedSessionRecord {
  key: 'current';
  screen: ScreenId;
  undoStack: UndoEntry[];
  selectedProvider: CloudProviderId | null;
  compressionSettings: CompressionSettings;
  uploadFolderName: string;
  updatedAt: number;
}

interface SwipeSweepDB extends DBSchema {
  photos: {
    key: string;
    value: StoredPhotoRecord;
    indexes: { 'by-createdAt': number };
  };
  session: {
    key: 'current';
    value: PersistedSessionRecord;
  };
}

const DB_NAME = 'swipesweep-db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<SwipeSweepDB>> | null = null;

export function getPhotoDb(): Promise<IDBPDatabase<SwipeSweepDB>> {
  if (!dbPromise) {
    dbPromise = openDB<SwipeSweepDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('photos')) {
          const store = db.createObjectStore('photos', { keyPath: 'id' });
          store.createIndex('by-createdAt', 'createdAt');
        }
        if (!db.objectStoreNames.contains('session')) {
          db.createObjectStore('session', { keyPath: 'key' });
        }
      },
    });
  }
  return dbPromise;
}

export function isIOSSafari(): boolean {
  if (typeof navigator === 'undefined') {
    return false;
  }
  const ua = navigator.userAgent;
  const isIOSDevice =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return isIOSDevice && isSafari;
}

export async function requestStoragePersistence(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return false;
  }
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function savePhotoRecord(record: StoredPhotoRecord): Promise<void> {
  const db = await getPhotoDb();
  await db.put('photos', record);
}

export async function getAllPhotoRecords(): Promise<StoredPhotoRecord[]> {
  const db = await getPhotoDb();
  return db.getAllFromIndex('photos', 'by-createdAt');
}

export async function getPhotoRecord(id: string): Promise<StoredPhotoRecord | undefined> {
  const db = await getPhotoDb();
  return db.get('photos', id);
}

export async function updatePhotoDecisionInDb(id: string, decision: PhotoDecision): Promise<void> {
  const db = await getPhotoDb();
  const existing = await db.get('photos', id);
  if (!existing) {
    return;
  }
  await db.put('photos', { ...existing, decision });
}

export async function updatePhotoCompressionInDb(
  id: string,
  compressedBlob: Blob,
  compressedMimeType: string,
): Promise<void> {
  const db = await getPhotoDb();
  const existing = await db.get('photos', id);
  if (!existing) {
    return;
  }
  await db.put('photos', {
    ...existing,
    compressedBlob,
    compressedSize: compressedBlob.size,
    compressedMimeType,
  });
}

export async function updatePhotoUploadStatusInDb(
  id: string,
  uploadStatus: StoredPhotoRecord['uploadStatus'],
  uploadError?: string,
): Promise<void> {
  const db = await getPhotoDb();
  const existing = await db.get('photos', id);
  if (!existing) {
    return;
  }
  await db.put('photos', { ...existing, uploadStatus, uploadError });
}

export async function saveSessionState(
  session: Omit<PersistedSessionRecord, 'key' | 'updatedAt'>,
): Promise<void> {
  const db = await getPhotoDb();
  await db.put('session', {
    ...session,
    key: 'current',
    updatedAt: Date.now(),
  });
}

export async function loadSessionState(): Promise<PersistedSessionRecord | undefined> {
  const db = await getPhotoDb();
  return db.get('session', 'current');
}

export async function clearAllPhotoStorage(): Promise<void> {
  const db = await getPhotoDb();
  const tx = db.transaction(['photos', 'session'], 'readwrite');
  await Promise.all([tx.objectStore('photos').clear(), tx.objectStore('session').clear(), tx.done]);
}
