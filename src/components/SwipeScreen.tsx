import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  motion,
  useAnimation,
  useMotionValue,
  useTransform,
  type PanInfo,
} from 'framer-motion';
import { usePhotoDisplayUrl } from '../hooks/useObjectUrl';
import { formatBytes } from '../lib/format';
import { resolvePhotoFullResUrl } from '../lib/import/importPhotos';
import { selectSwipeCounts } from '../store/swipeReducer';
import { useAppStore } from '../store/useAppStore';
import type { PhotoItem } from '../types/photo';
import ClickSpark, { type ClickSparkHandle } from './reactbits/ClickSpark';
import { Button } from './ui/Button';
import { IconArrowLeft, IconCheck, IconTrash, IconUndo } from './ui/Icons';
import { SpringProgressBar } from './ui/SpringProgressBar';

const SWIPE_THRESHOLD_PX = 96;
const SWIPE_VELOCITY_THRESHOLD = 420;

interface DraggablePhotoCardProps {
  photo: PhotoItem;
  onDecision: (decision: 'keep' | 'delete') => void;
  disabled: boolean;
}

function DraggablePhotoCard({ photo, onDecision, disabled }: DraggablePhotoCardProps) {
  const x = useMotionValue(0);
  const controls = useAnimation();
  const isAnimatingOut = useRef(false);
  const displayUrl = usePhotoDisplayUrl(photo);

  const rotate = useTransform(x, [-220, 0, 220], [-8, 0, 8]);
  const opacity = useTransform(x, [-260, -140, 0, 140, 260], [0.25, 0.9, 1, 0.9, 0.25]);
  const deleteTintOpacity = useTransform(x, [-160, -24, 0], [0.55, 0.14, 0]);
  const keepTintOpacity = useTransform(x, [0, 24, 160], [0, 0.14, 0.55]);
  const deleteBadgeOpacity = useTransform(x, [-110, -28, 0], [1, 0.35, 0]);
  const keepBadgeOpacity = useTransform(x, [0, 28, 110], [0, 0.35, 1]);

  useEffect(() => {
    isAnimatingOut.current = false;
    x.set(0);
    controls.set({ x: 0, opacity: 1, scale: 1 });
  }, [photo.id, controls, x]);

  const triggerExit = async (decision: 'keep' | 'delete') => {
    if (isAnimatingOut.current || disabled) {
      return;
    }
    isAnimatingOut.current = true;
    const targetX = decision === 'keep' ? 380 : -380;
    await controls.start({
      x: targetX,
      opacity: 0,
      transition: { duration: 0.22, ease: 'easeOut' },
    });
    onDecision(decision);
  };

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (disabled || isAnimatingOut.current) {
      return;
    }
    const { offset, velocity } = info;
    if (offset.x > SWIPE_THRESHOLD_PX || velocity.x > SWIPE_VELOCITY_THRESHOLD) {
      void triggerExit('keep');
      return;
    }
    if (offset.x < -SWIPE_THRESHOLD_PX || velocity.x < -SWIPE_VELOCITY_THRESHOLD) {
      void triggerExit('delete');
      return;
    }
    void controls.start({
      x: 0,
      opacity: 1,
      transition: { type: 'spring', stiffness: 320, damping: 28 },
    });
  };

  return (
    <motion.div
      drag={disabled ? false : 'x'}
      dragElastic={0.85}
      dragConstraints={{ left: 0, right: 0 }}
      style={{ x, rotate, opacity }}
      animate={controls}
      onDragEnd={handleDragEnd}
      whileDrag={{ cursor: 'grabbing' }}
      aria-label={`Photo ${photo.name}, ${formatBytes(photo.originalSize)}. Drag left to delete or right to keep.`}
      className="relative h-full w-full cursor-grab select-none overflow-hidden rounded-3xl border border-slate-800 bg-slate-900/80 shadow-xl shadow-black/20 touch-pan-y"
    >
      <img
        src={displayUrl}
        alt={photo.name}
        draggable={false}
        className="h-full w-full object-cover"
      />

      <motion.div
        style={{ opacity: deleteTintOpacity }}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-rose-500/50"
      />
      <motion.div
        style={{ opacity: keepTintOpacity }}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-emerald-500/50"
      />

      <motion.div
        style={{ opacity: deleteBadgeOpacity }}
        aria-hidden="true"
        className="pointer-events-none absolute right-4 top-4 rounded-2xl border-2 border-rose-400 bg-slate-950/80 px-4 py-2 text-sm font-semibold tracking-wider text-rose-400"
      >
        DELETE
      </motion.div>
      <motion.div
        style={{ opacity: keepBadgeOpacity }}
        aria-hidden="true"
        className="pointer-events-none absolute left-4 top-4 rounded-2xl border-2 border-emerald-400 bg-slate-950/80 px-4 py-2 text-sm font-semibold tracking-wider text-emerald-400"
      >
        KEEP
      </motion.div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/95 via-slate-950/60 to-transparent p-4">
        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="truncate text-base font-semibold tracking-tight text-slate-100">
              {photo.name}
            </p>
            <p className="py-2 text-sm text-slate-300">
              {photo.width} × {photo.height} · {formatBytes(photo.originalSize)}
            </p>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

export function SwipeScreen() {
  const photos = useAppStore((s) => s.photos);
  const currentIndex = useAppStore((s) => s.currentIndex);
  const undoStack = useAppStore((s) => s.undoStack);
  const isMockSession = useAppStore((s) => s.isMockSession);
  const decideCurrent = useAppStore((s) => s.decideCurrent);
  const undoSwipe = useAppStore((s) => s.undoSwipe);
  const navigate = useAppStore((s) => s.navigate);
  const loadMockSession = useAppStore((s) => s.loadMockSession);

  const [isBusy, setIsBusy] = useState(false);
  const sparkRef = useRef<ClickSparkHandle>(null);

  const counts = useMemo(() => selectSwipeCounts(photos), [photos]);
  const currentPhoto = photos[currentIndex];
  const nextOne = photos[currentIndex + 1];
  const nextTwo = photos[currentIndex + 2];
  const completedCount = counts.keptCount + counts.deleteCount;
  const swipeProgress = photos.length > 0 ? completedCount / photos.length : 1;

  // Preload the next 2 full-resolution images for smooth 60fps card swaps
  useEffect(() => {
    const preloadTargets = [nextOne, nextTwo].filter((item): item is PhotoItem => Boolean(item));
    let cancelled = false;
    const images: HTMLImageElement[] = [];

    for (const item of preloadTargets) {
      if (item.fullResUrl || item.isMock) {
        const img = new Image();
        img.src = item.fullResUrl ?? item.thumbnailUrl;
        images.push(img);
      } else {
        void resolvePhotoFullResUrl(item.id).then((resolved) => {
          if (!cancelled && resolved) {
            const img = new Image();
            img.src = resolved;
            images.push(img);
          }
        });
      }
    }

    return () => {
      cancelled = true;
      images.forEach((img) => {
        img.src = '';
      });
    };
  }, [nextOne, nextTwo]);

  const pulseHaptic = (ms = 12) => {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  };

  const handleDecision = useCallback(
    (decision: 'keep' | 'delete') => {
      if (!currentPhoto || isBusy) {
        return;
      }
      if (decision === 'keep') {
        sparkRef.current?.spark();
      }
      pulseHaptic(14);
      setIsBusy(true);
      decideCurrent(decision);
      window.setTimeout(() => setIsBusy(false), 120);
    },
    [currentPhoto, isBusy, decideCurrent],
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) {
      return;
    }
    pulseHaptic(8);
    undoSwipe();
  }, [undoStack.length, undoSwipe]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        handleDecision('delete');
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        handleDecision('keep');
      } else if (
        event.key === 'Backspace' ||
        ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') ||
        event.key.toLowerCase() === 'u'
      ) {
        if (undoStack.length > 0) {
          event.preventDefault();
          handleUndo();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleDecision, handleUndo, undoStack.length]);

  return (
    <main className="swipe-radial-bg h-app safe-top safe-bottom w-full overflow-hidden bg-slate-950 text-slate-300">
      <div className="mx-auto flex h-full max-w-lg flex-col justify-between gap-4 px-4 py-4 sm:gap-8 sm:py-8">
        <header className="flex shrink-0 flex-col gap-2 sm:gap-4">
          <div className="flex items-center justify-between gap-2">
            <Button
              variant="secondary"
              aria-label="Back to import screen"
              onClick={() => navigate('import')}
              className="tap-target"
            >
              <IconArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Import</span>
            </Button>

            <div className="flex items-center gap-2">
              {isMockSession && (
                <span className="rounded-2xl border border-indigo-400/30 bg-indigo-500/10 px-4 py-2 text-xs font-medium text-indigo-300">
                  Demo
                </span>
              )}
              <Button
                variant="secondary"
                disabled={undoStack.length === 0}
                aria-label={`Undo last swipe (${undoStack.length} available)`}
                onClick={handleUndo}
                className="tap-target"
              >
                <IconUndo className="h-4 w-4" aria-hidden="true" />
                <span>Undo ({undoStack.length})</span>
              </Button>
            </div>
          </div>

          <div
            aria-live="polite"
            className="flex flex-col gap-2 rounded-3xl border border-slate-800 bg-slate-900/80 p-4 shadow-xl shadow-black/20"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-slate-200">
                <span className="text-emerald-400">{counts.keptCount} kept</span>
                <span className="px-2 text-slate-500">·</span>
                <span className="text-rose-400">{counts.deleteCount} delete</span>
                <span className="px-2 text-slate-500">·</span>
                <span className="text-indigo-400">{counts.remainingCount} left</span>
              </p>

              {counts.remainingCount === 0 && photos.length > 0 && (
                <Button variant="primary" onClick={() => navigate('review')} className="tap-target">
                  Review ({counts.keptCount})
                </Button>
              )}
            </div>
            <SpringProgressBar
              progress={swipeProgress}
              label="Photo triage progress"
              tone="indigo"
            />
          </div>
        </header>

        <section
          aria-label="Photo swipe deck"
          className="relative flex min-h-0 flex-1 items-center justify-center py-2"
        >
          {currentPhoto ? (
            <ClickSpark
              ref={sparkRef}
              sparkColor={['#34d399', '#818cf8']}
              sparkCount={10}
              sparkRadius={36}
              duration={280}
              className="flex h-full w-full items-center justify-center"
            >
              <div className="relative h-full max-h-full w-full max-w-md aspect-[3/4]">
                {nextTwo && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 translate-y-4 scale-90 overflow-hidden rounded-3xl border border-slate-800 bg-slate-900/60 opacity-40"
                  >
                    <img
                      src={nextTwo.thumbnailUrl}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  </div>
                )}

                {nextOne && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 translate-y-2 scale-95 overflow-hidden rounded-3xl border border-slate-800 bg-slate-900/80 opacity-75"
                  >
                    <img
                      src={nextOne.thumbnailUrl}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  </div>
                )}

                <DraggablePhotoCard
                  key={currentPhoto.id}
                  photo={currentPhoto}
                  onDecision={handleDecision}
                  disabled={isBusy}
                />
              </div>
            </ClickSpark>
          ) : (
            <div className="flex w-full flex-col items-center gap-4 rounded-3xl border border-slate-800 bg-slate-900/80 p-8 text-center shadow-xl shadow-black/20">
              <h1 className="py-8 text-4xl font-semibold tracking-tight text-slate-100">
                Deck complete
              </h1>
              <p className="py-2 text-base text-slate-300">
                {counts.keptCount} kept ({formatBytes(counts.keptBytes)}) and {counts.deleteCount}{' '}
                marked for deletion ({formatBytes(counts.deleteBytes)}).
              </p>
              <div className="flex flex-wrap items-center justify-center gap-4 pt-4">
                <Button variant="primary" onClick={() => navigate('review')} className="tap-target">
                  Continue to Review
                </Button>
                {isMockSession && (
                  <Button variant="secondary" onClick={loadMockSession} className="tap-target">
                    Replay Demo Deck
                  </Button>
                )}
              </div>
            </div>
          )}
        </section>

        <footer className="flex shrink-0 flex-col gap-2">
          <div className="grid grid-cols-2 gap-4">
            <Button
              variant="delete"
              disabled={!currentPhoto || isBusy}
              aria-label="Delete photo (Left Arrow)"
              onClick={() => handleDecision('delete')}
              className="tap-target w-full py-4 text-base"
            >
              <IconTrash className="h-4 w-4" aria-hidden="true" />
              <span>Delete</span>
            </Button>

            <Button
              variant="keep"
              disabled={!currentPhoto || isBusy}
              aria-label="Keep photo (Right Arrow)"
              onClick={() => handleDecision('keep')}
              className="tap-target w-full py-4 text-base"
            >
              <IconCheck className="h-4 w-4" aria-hidden="true" />
              <span>Keep</span>
            </Button>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
            <span className="sm:hidden">Swipe card or tap below</span>
            <span className="hidden sm:inline">Swipe or use Left / Right arrow keys</span>
            <button
              type="button"
              onClick={() => navigate('review')}
              className="tap-target inline-flex items-center justify-end px-2 text-indigo-400 hover:text-indigo-300 focus-visible:outline-none focus-visible:underline"
            >
              Jump to Review →
            </button>
          </div>
        </footer>
      </div>
    </main>
  );
}
