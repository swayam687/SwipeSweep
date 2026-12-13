import type { PhotoDecision, PhotoItem, UndoEntry } from '../types/photo';

export const MAX_UNDO_HISTORY = 20;

export interface SwipeState {
  photos: PhotoItem[];
  currentIndex: number;
  undoStack: UndoEntry[];
}

export type SwipeAction =
  | { type: 'LOAD_PHOTOS'; photos: PhotoItem[] }
  | { type: 'DECIDE_CURRENT'; decision: Exclude<PhotoDecision, 'pending'> }
  | { type: 'UNDO' }
  | { type: 'SET_DECISION'; photoId: string; decision: PhotoDecision }
  | { type: 'RESET' };

export interface SwipeCounts {
  keptCount: number;
  deleteCount: number;
  remainingCount: number;
  keptBytes: number;
  deleteBytes: number;
  totalBytes: number;
}

export function createInitialSwipeState(photos: PhotoItem[] = []): SwipeState {
  const firstPendingIndex = photos.findIndex((photo) => photo.decision === 'pending');
  return {
    photos,
    currentIndex: firstPendingIndex === -1 ? photos.length : firstPendingIndex,
    undoStack: [],
  };
}

function findNextPendingIndex(photos: PhotoItem[], startIndex: number): number {
  for (let i = startIndex; i < photos.length; i += 1) {
    if (photos[i]?.decision === 'pending') {
      return i;
    }
  }
  for (let i = 0; i < photos.length; i += 1) {
    if (photos[i]?.decision === 'pending') {
      return i;
    }
  }
  return photos.length;
}

export function swipeReducer(state: SwipeState, action: SwipeAction): SwipeState {
  switch (action.type) {
    case 'LOAD_PHOTOS': {
      return createInitialSwipeState(action.photos);
    }

    case 'DECIDE_CURRENT': {
      const current = state.photos[state.currentIndex];
      if (!current) {
        return state;
      }

      const undoEntry: UndoEntry = {
        photoId: current.id,
        previousDecision: current.decision,
        previousIndex: state.currentIndex,
      };

      const nextPhotos = state.photos.map((photo, index) =>
        index === state.currentIndex ? { ...photo, decision: action.decision } : photo,
      );

      const nextUndoStack = [...state.undoStack, undoEntry].slice(-MAX_UNDO_HISTORY);
      const nextIndex = findNextPendingIndex(nextPhotos, state.currentIndex + 1);

      return {
        photos: nextPhotos,
        currentIndex: nextIndex,
        undoStack: nextUndoStack,
      };
    }

    case 'UNDO': {
      const last = state.undoStack[state.undoStack.length - 1];
      if (!last) {
        return state;
      }

      const nextPhotos = state.photos.map((photo) =>
        photo.id === last.photoId ? { ...photo, decision: last.previousDecision } : photo,
      );

      const restoredIndex = nextPhotos.findIndex((photo) => photo.id === last.photoId);

      return {
        photos: nextPhotos,
        currentIndex: restoredIndex === -1 ? state.currentIndex : restoredIndex,
        undoStack: state.undoStack.slice(0, -1),
      };
    }

    case 'SET_DECISION': {
      const nextPhotos = state.photos.map((photo) =>
        photo.id === action.photoId ? { ...photo, decision: action.decision } : photo,
      );
      const nextIndex = findNextPendingIndex(nextPhotos, 0);
      return {
        ...state,
        photos: nextPhotos,
        currentIndex: nextIndex,
      };
    }

    case 'RESET': {
      return {
        photos: [],
        currentIndex: 0,
        undoStack: [],
      };
    }

    default:
      return state;
  }
}

export function selectSwipeCounts(photos: PhotoItem[]): SwipeCounts {
  let keptCount = 0;
  let deleteCount = 0;
  let remainingCount = 0;
  let keptBytes = 0;
  let deleteBytes = 0;
  let totalBytes = 0;

  for (const photo of photos) {
    totalBytes += photo.originalSize;
    if (photo.decision === 'keep') {
      keptCount += 1;
      keptBytes += photo.originalSize;
    } else if (photo.decision === 'delete') {
      deleteCount += 1;
      deleteBytes += photo.originalSize;
    } else {
      remainingCount += 1;
    }
  }

  return {
    keptCount,
    deleteCount,
    remainingCount,
    keptBytes,
    deleteBytes,
    totalBytes,
  };
}
