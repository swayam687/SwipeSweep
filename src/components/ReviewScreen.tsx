import { useMemo, useState } from 'react';
import { formatBytes } from '../lib/format';
import { selectSwipeCounts } from '../store/swipeReducer';
import { useAppStore } from '../store/useAppStore';
import type { PhotoItem } from '../types/photo';
import BlurText from './reactbits/BlurText';
import { Button } from './ui/Button';
import { IconArrowLeft, IconUndo } from './ui/Icons';
import { StepProgressPills } from './ui/StepProgressPills';
import { VirtualPhotoGrid } from './ui/VirtualPhotoGrid';

export function ReviewScreen() {
  const photos = useAppStore((s) => s.photos);
  const setPhotoDecision = useAppStore((s) => s.setPhotoDecision);
  const navigate = useAppStore((s) => s.navigate);
  const addToast = useAppStore((s) => s.addToast);

  const [mobileTab, setMobileTab] = useState<'keep' | 'delete'>('keep');

  const counts = useMemo(() => selectSwipeCounts(photos), [photos]);
  const keptPhotos = useMemo(() => photos.filter((p) => p.decision === 'keep'), [photos]);
  const deletePhotos = useMemo(() => photos.filter((p) => p.decision === 'delete'), [photos]);

  const handleUnswipe = (photo: PhotoItem) => {
    setPhotoDecision(photo.id, 'pending');
    addToast(`Returned ${photo.name} to swipe deck`, 'info');
  };

  return (
    <main className="min-h-app safe-top w-full bg-slate-950 text-slate-300">
      <div className="mx-auto flex min-h-app max-w-4xl flex-col justify-between gap-8 px-4 py-4 sm:py-8">
        <div className="flex flex-col gap-8">
          <header className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-4">
              <Button variant="secondary" onClick={() => navigate('swipe')} className="tap-target">
                <IconArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Back to Swipe</span>
              </Button>

              {counts.remainingCount > 0 && (
                <span className="text-sm font-medium text-indigo-400">
                  {counts.remainingCount} unreviewed
                </span>
              )}
            </div>
            <StepProgressPills active="review" />
          </header>

          <section className="flex flex-col gap-2">
            <h1 className="py-8 text-4xl font-semibold tracking-tight text-slate-100">
              <BlurText
                text="Review your triage"
                trigger="load"
                effect="focus"
                delay={45}
                stepDuration={0.22}
              />
            </h1>
            <p className="py-2 text-base text-slate-300">
              Tap any photo below to un-swipe and return it to the deck before compression.
            </p>
          </section>

          <div
            role="tablist"
            aria-label="Review category tabs"
            className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-800 bg-slate-900/80 p-2 md:hidden"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === 'keep'}
              onClick={() => setMobileTab('keep')}
              className={`tap-target rounded-2xl px-4 py-2 text-sm font-medium transition-colors ${
                mobileTab === 'keep'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Keep ({counts.keptCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === 'delete'}
              onClick={() => setMobileTab('delete')}
              className={`tap-target rounded-2xl px-4 py-2 text-sm font-medium transition-colors ${
                mobileTab === 'delete'
                  ? 'bg-rose-500/20 text-rose-300 border border-rose-400/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Delete ({counts.deleteCount})
            </button>
          </div>

          <section className="grid grid-cols-1 gap-8 md:grid-cols-2">
            <div
              className={`flex-col gap-4 rounded-3xl border border-slate-800 bg-slate-900/80 p-4 shadow-xl shadow-black/20 ${
                mobileTab === 'keep' ? 'flex' : 'hidden md:flex'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold tracking-tight text-emerald-400">
                  Keep ({counts.keptCount})
                </h2>
                <span className="text-sm font-medium text-slate-300">
                  {formatBytes(counts.keptBytes)}
                </span>
              </div>

              <VirtualPhotoGrid
                items={keptPhotos}
                getKey={(item) => item.id}
                emptyState={
                  <p className="py-4 text-sm text-slate-400">
                    No photos marked to keep yet. Swipe right on photos you want to back up.
                  </p>
                }
                renderItem={(photo) => (
                  <button
                    type="button"
                    onClick={() => handleUnswipe(photo)}
                    aria-label={`Un-swipe kept photo ${photo.name}`}
                    className="group relative h-full w-full overflow-hidden rounded-2xl border border-emerald-400/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                  >
                    <img
                      src={photo.thumbnailUrl}
                      alt={photo.name}
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                    />
                    <span className="absolute inset-0 flex items-center justify-center bg-slate-950/60 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                      <IconUndo className="h-4 w-4 text-slate-100" aria-hidden="true" />
                    </span>
                  </button>
                )}
              />
            </div>

            <div
              className={`flex-col gap-4 rounded-3xl border border-slate-800 bg-slate-900/80 p-4 shadow-xl shadow-black/20 ${
                mobileTab === 'delete' ? 'flex' : 'hidden md:flex'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold tracking-tight text-rose-400">
                  Delete ({counts.deleteCount})
                </h2>
                <span className="text-sm font-medium text-slate-300">
                  {formatBytes(counts.deleteBytes)}
                </span>
              </div>

              <VirtualPhotoGrid
                items={deletePhotos}
                getKey={(item) => item.id}
                emptyState={
                  <p className="py-4 text-sm text-slate-400">
                    No photos marked for deletion yet. Swipe left on photos to clean up later.
                  </p>
                }
                renderItem={(photo) => (
                  <button
                    type="button"
                    onClick={() => handleUnswipe(photo)}
                    aria-label={`Un-swipe delete-marked photo ${photo.name}`}
                    className="group relative h-full w-full overflow-hidden rounded-2xl border border-rose-400/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                  >
                    <img
                      src={photo.thumbnailUrl}
                      alt={photo.name}
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                    />
                    <span className="absolute inset-0 flex items-center justify-center bg-slate-950/60 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                      <IconUndo className="h-4 w-4 text-slate-100" aria-hidden="true" />
                    </span>
                  </button>
                )}
              />
            </div>
          </section>
        </div>

        <footer className="safe-bottom sticky bottom-0 -mx-4 border-t border-slate-800/80 bg-slate-950/90 px-4 py-4 backdrop-blur-md">
          <Button
            variant="primary"
            disabled={counts.keptCount === 0}
            onClick={() => navigate('compress')}
            className="tap-target w-full"
          >
            Compress &amp; Continue ({counts.keptCount})
          </Button>
        </footer>
      </div>
    </main>
  );
}
