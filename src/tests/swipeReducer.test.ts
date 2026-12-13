import { describe, expect, it } from 'vitest';
import {
  createInitialSwipeState,
  MAX_UNDO_HISTORY,
  selectSwipeCounts,
  swipeReducer,
} from '../store/swipeReducer';
import type { PhotoItem } from '../types/photo';

function makePhoto(id: string, size = 1_000_000, decision: PhotoItem['decision'] = 'pending'): PhotoItem {
  return {
    id,
    name: `${id}.jpg`,
    originalSize: size,
    mimeType: 'image/jpeg',
    width: 4000,
    height: 3000,
    createdAt: 1_700_000_000_000,
    decision,
    thumbnailUrl: `blob:${id}`,
  };
}

describe('swipeReducer', () => {
  it('advances through photos, tracks counts, and undoes decisions', () => {
    const photos = [makePhoto('a', 1000), makePhoto('b', 2000), makePhoto('c', 3000)];
    let state = createInitialSwipeState(photos);

    expect(state.currentIndex).toBe(0);
    state = swipeReducer(state, { type: 'DECIDE_CURRENT', decision: 'keep' });
    state = swipeReducer(state, { type: 'DECIDE_CURRENT', decision: 'delete' });

    const counts = selectSwipeCounts(state.photos);
    expect(counts).toEqual({
      keptCount: 1,
      deleteCount: 1,
      remainingCount: 1,
      keptBytes: 1000,
      deleteBytes: 2000,
      totalBytes: 6000,
    });
    expect(state.currentIndex).toBe(2);

    state = swipeReducer(state, { type: 'UNDO' });
    expect(state.currentIndex).toBe(1);
    expect(state.photos[1]?.decision).toBe('pending');
    expect(state.undoStack).toHaveLength(1);
  });

  it('caps the undo stack at MAX_UNDO_HISTORY (20)', () => {
    const photos = Array.from({ length: 25 }, (_, i) => makePhoto(`p-${i}`));
    let state = createInitialSwipeState(photos);

    for (let i = 0; i < 25; i += 1) {
      state = swipeReducer(state, {
        type: 'DECIDE_CURRENT',
        decision: i % 2 === 0 ? 'keep' : 'delete',
      });
    }

    expect(state.undoStack).toHaveLength(MAX_UNDO_HISTORY);
    expect(state.undoStack[0]?.photoId).toBe('p-5');
  });

  it('supports un-swiping an individual photo from Review', () => {
    const photos = [
      makePhoto('a', 1000, 'keep'),
      makePhoto('b', 2000, 'delete'),
      makePhoto('c', 3000, 'keep'),
    ];
    let state = createInitialSwipeState(photos);
    expect(state.currentIndex).toBe(3);

    state = swipeReducer(state, { type: 'SET_DECISION', photoId: 'b', decision: 'pending' });
    expect(state.currentIndex).toBe(1);
    expect(state.photos[1]?.decision).toBe('pending');
  });
});
