import { create } from 'zustand';
import {
  hydrateStoredPhotoItem,
  revokeAllPhotoUrls,
} from '../lib/import/importPhotos';
import { createMockPhotos } from '../lib/mockPhotos';
import {
  clearAllPhotoStorage,
  getAllPhotoRecords,
  loadSessionState,
  saveSessionState,
  updatePhotoDecisionInDb,
  updatePhotoUploadStatusInDb,
} from '../lib/storage/photoDb';
import type {
  CloudProviderId,
  CompressionSettings,
  FolderMember,
  PhotoDecision,
  PhotoItem,
  ScreenId,
  SharedFolderTarget,
  ToastItem,
} from '../types/photo';
import {
  createInitialSwipeState,
  swipeReducer,
  type SwipeState,
} from './swipeReducer';

export type TransitionKind = 'color-stack' | 'clip-reveal' | 'fade-sweep';

const SCREEN_ORDER: Record<ScreenId, number> = {
  import: 0,
  swipe: 1,
  review: 2,
  compress: 3,
  upload: 4,
  done: 5,
};

export function resolveTransitionKind(from: ScreenId, to: ScreenId): TransitionKind {
  if ((from === 'import' && to === 'swipe') || (from === 'swipe' && to === 'import')) {
    return 'color-stack';
  }
  if ((from === 'swipe' && to === 'review') || (from === 'review' && to === 'swipe')) {
    return 'clip-reveal';
  }
  if (from === 'upload' && to === 'done') {
    return 'fade-sweep';
  }
  return SCREEN_ORDER[to] >= SCREEN_ORDER[from] ? 'clip-reveal' : 'color-stack';
}

interface AppStore extends SwipeState {
  screen: ScreenId;
  previousScreen: ScreenId;
  transitionKind: TransitionKind;
  isMockSession: boolean;
  isHydrated: boolean;
  compressionSettings: CompressionSettings;
  selectedProvider: CloudProviderId | null;
  targetFolder: SharedFolderTarget | null;
  lastUploadResult: {
    providerId: CloudProviderId;
    providerName: string;
    uploadedCount: number;
    uploadedBytes: number;
    folderPath: string;
    folderId?: string;
    isShared?: boolean;
    members?: FolderMember[];
    accessToken?: string;
  } | null;
  toasts: ToastItem[];
  isOffline: boolean;
  uploadFolderName: string;

  hydrateFromDb: () => Promise<void>;
  navigate: (to: ScreenId) => void;
  loadMockSession: () => void;
  setPhotos: (photos: PhotoItem[], isMock?: boolean) => void;
  decideCurrent: (decision: Exclude<PhotoDecision, 'pending'>) => void;
  undoSwipe: () => void;
  setPhotoDecision: (photoId: string, decision: PhotoDecision) => void;
  updateCompressionSettings: (partial: Partial<CompressionSettings>) => void;
  applyCompressionResults: (
    results: Array<{ id: string; compressedSize: number; compressedMimeType: string }>,
  ) => void;
  setSelectedProvider: (provider: CloudProviderId | null) => void;
  setTargetFolder: (folder: SharedFolderTarget | null) => void;
  updatePhotoUploadStatus: (
    photoId: string,
    status: 'pending' | 'uploading' | 'done' | 'error',
    error?: string,
  ) => void;
  setLastUploadResult: (result: AppStore['lastUploadResult']) => void;
  setOffline: (offline: boolean) => void;
  addToast: (message: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: string) => void;
  resetSession: () => Promise<void>;
}

const DEFAULT_COMPRESSION: CompressionSettings = {
  preset: 'lossless',
  maxLongEdge: 0,
  quality: 1,
  stripExif: true,
};

function todayFolderDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function persistSnapshot(state: AppStore): void {
  if (state.isMockSession) {
    return;
  }
  void saveSessionState({
    screen: state.screen,
    undoStack: state.undoStack,
    selectedProvider: state.selectedProvider,
    compressionSettings: state.compressionSettings,
    uploadFolderName: state.uploadFolderName,
  });
}

export const useAppStore = create<AppStore>((set, get) => ({
  ...createInitialSwipeState([]),
  screen: 'import',
  previousScreen: 'import',
  transitionKind: 'color-stack',
  isMockSession: false,
  isHydrated: false,
  compressionSettings: DEFAULT_COMPRESSION,
  selectedProvider: null,
  targetFolder: null,
  lastUploadResult: null,
  toasts: [],
  isOffline: typeof navigator !== 'undefined' ? !navigator.onLine : false,
  uploadFolderName: `SwipeSweep/${todayFolderDate()}`,

  hydrateFromDb: async () => {
    try {
      const [records, session] = await Promise.all([
        getAllPhotoRecords(),
        loadSessionState(),
      ]);

      if (records.length === 0) {
        set({ isHydrated: true });
        return;
      }

      const photos = records.map(hydrateStoredPhotoItem);
      const swipeState = createInitialSwipeState(photos);

      set({
        ...swipeState,
        undoStack: session?.undoStack ?? [],
        screen: session?.screen ?? 'swipe',
        selectedProvider: session?.selectedProvider ?? null,
        compressionSettings: session?.compressionSettings ?? DEFAULT_COMPRESSION,
        uploadFolderName: session?.uploadFolderName ?? `SwipeSweep/${todayFolderDate()}`,
        isMockSession: false,
        isHydrated: true,
      });
    } catch {
      set({ isHydrated: true });
    }
  },

  navigate: (to) => {
    set((state) => {
      if (state.screen === to) {
        return state;
      }
      return {
        previousScreen: state.screen,
        screen: to,
        transitionKind: resolveTransitionKind(state.screen, to),
      };
    });
    persistSnapshot(get());
  },

  loadMockSession: () =>
    set(() => {
      const photos = createMockPhotos();
      return {
        ...createInitialSwipeState(photos),
        isMockSession: true,
        screen: 'swipe',
        previousScreen: 'import',
        transitionKind: 'color-stack',
      };
    }),

  setPhotos: (photos, isMock = false) => {
    set(() => ({
      ...createInitialSwipeState(photos),
      isMockSession: isMock,
    }));
    persistSnapshot(get());
  },

  decideCurrent: (decision) => {
    const current = get().photos[get().currentIndex];
    set((state) => swipeReducer(state, { type: 'DECIDE_CURRENT', decision }));
    if (current && !get().isMockSession) {
      void updatePhotoDecisionInDb(current.id, decision);
      persistSnapshot(get());
    }
  },

  undoSwipe: () => {
    const last = get().undoStack[get().undoStack.length - 1];
    set((state) => swipeReducer(state, { type: 'UNDO' }));
    if (last && !get().isMockSession) {
      void updatePhotoDecisionInDb(last.photoId, last.previousDecision);
      persistSnapshot(get());
    }
  },

  setPhotoDecision: (photoId, decision) => {
    set((state) => swipeReducer(state, { type: 'SET_DECISION', photoId, decision }));
    if (!get().isMockSession) {
      void updatePhotoDecisionInDb(photoId, decision);
      persistSnapshot(get());
    }
  },

  updateCompressionSettings: (partial) => {
    set((state) => ({
      compressionSettings: { ...state.compressionSettings, ...partial },
    }));
    persistSnapshot(get());
  },

  applyCompressionResults: (results) =>
    set((state) => {
      const byId = new Map(results.map((r) => [r.id, r]));
      return {
        photos: state.photos.map((photo) => {
          const match = byId.get(photo.id);
          if (!match) {
            return photo;
          }
          return {
            ...photo,
            compressedSize: match.compressedSize,
            compressedMimeType: match.compressedMimeType,
          };
        }),
      };
    }),

  setSelectedProvider: (provider) => {
    set({ selectedProvider: provider });
    persistSnapshot(get());
  },

  setTargetFolder: (targetFolder) => set({ targetFolder }),

  updatePhotoUploadStatus: (photoId, uploadStatus, uploadError) => {
    set((state) => ({
      photos: state.photos.map((photo) =>
        photo.id === photoId ? { ...photo, uploadStatus, uploadError } : photo,
      ),
    }));
    if (!get().isMockSession) {
      void updatePhotoUploadStatusInDb(photoId, uploadStatus, uploadError);
    }
  },

  setLastUploadResult: (lastUploadResult) => set({ lastUploadResult }),

  setOffline: (isOffline) => set({ isOffline }),

  addToast: (message, tone = 'info') =>
    set((state) => ({
      toasts: [
        ...state.toasts.slice(-3),
        { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, message, tone },
      ],
    })),

  dismissToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),

  resetSession: async () => {
    revokeAllPhotoUrls();
    await clearAllPhotoStorage();
    set(() => ({
      ...swipeReducer(createInitialSwipeState([]), { type: 'RESET' }),
      isMockSession: false,
      selectedProvider: null,
      targetFolder: null,
      lastUploadResult: null,
      screen: 'import',
      previousScreen: 'done',
      transitionKind: 'fade-sweep',
      uploadFolderName: `SwipeSweep/${todayFolderDate()}`,
    }));
  },
}));
