import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { formatBytes } from '../lib/format';
import { importPhotoFiles } from '../lib/import/importPhotos';
import { useAppStore } from '../store/useAppStore';
import BlurText from './reactbits/BlurText';
import ShinyText from './reactbits/ShinyText';
import SpotlightCard from './reactbits/SpotlightCard';
import { Button } from './ui/Button';
import { IconCheck, IconSparkles, IconTrash, IconUpload } from './ui/Icons';
import { SpringProgressBar } from './ui/SpringProgressBar';
import { StepProgressPills } from './ui/StepProgressPills';

export function ImportScreen() {
  const inputRef = useRef<HTMLInputElement>(null);
  const photos = useAppStore((s) => s.photos);
  const isMockSession = useAppStore((s) => s.isMockSession);
  const addImportedPhotos = useAppStore((s) => s.setPhotos);
  const loadMockSession = useAppStore((s) => s.loadMockSession);
  const navigate = useAppStore((s) => s.navigate);
  const addToast = useAppStore((s) => s.addToast);

  const [isDragging, setIsDragging] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState(0);
  const [thumbsOnlyNotice, setThumbsOnlyNotice] = useState(false);

  const realPhotos = isMockSession ? [] : photos;
  const totalBytes = realPhotos.reduce((acc, p) => acc + p.originalSize, 0);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || isImporting) {
      return;
    }

    const files = Array.from(fileList);
    setIsImporting(true);
    setImportProgress(0);

    try {
      const existingNames = new Set(realPhotos.map((p) => p.name));
      const result = await importPhotoFiles(files, existingNames, (done, total) => {
        setImportProgress(total > 0 ? done / total : 0);
      });

      if (result.thumbsOnlyMode) {
        setThumbsOnlyNotice(true);
      }

      if (result.skippedFiles.length > 0) {
        const preview = result.skippedFiles.slice(0, 2).join(', ');
        const extra =
          result.skippedFiles.length > 2 ? ` +${result.skippedFiles.length - 2} more` : '';
        addToast(`Skipped unsupported or corrupt file: ${preview}${extra}`, 'warning');
      }

      if (result.imported.length > 0) {
        addImportedPhotos([...realPhotos, ...result.imported], false);
        addToast(
          `Imported ${result.imported.length} photo${result.imported.length === 1 ? '' : 's'}`,
          'success',
        );
        navigate('swipe');
      }
    } catch {
      addToast('Failed to import selected photos. Please try again.', 'danger');
    } finally {
      setIsImporting(false);
      if (inputRef.current) {
        inputRef.current.value = '';
      }
    }
  };

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    void handleFiles(event.target.files);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    void handleFiles(event.dataTransfer.files);
  };

  return (
    <main className="swipe-radial-bg min-h-app safe-top safe-bottom w-full bg-slate-950 text-slate-300">
      <div className="mx-auto flex min-h-app max-w-lg flex-col justify-between gap-8 px-4 py-4 sm:py-8">
        <header className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-4">
            <span className="text-base font-semibold tracking-tight text-indigo-400">
              SwipeSweep
            </span>
            <span className="rounded-2xl border border-slate-800 bg-slate-900/80 px-4 py-2 text-xs font-medium text-slate-200">
              <ShinyText text="100% On-Device" color="#cbd5e1" shineColor="#818cf8" speed={3} />
            </span>
          </div>
          <StepProgressPills active="import" />
        </header>

        <section className="flex flex-col items-start gap-8">
          <div className="flex flex-col gap-2">
            <h1 className="py-8 text-4xl font-semibold tracking-tight text-slate-100">
              <BlurText
                text="Triage, shrink, and back up your photos."
                trigger="load"
                effect="focus"
                delay={45}
                stepDuration={0.22}
              />
            </h1>
            <p className="py-2 text-base text-slate-300">
              Swipe left to mark shots for cleanup, right to keep, shrink locally, and upload
              straight to your cloud drive.
            </p>
          </div>

          <div className="grid w-full grid-cols-3 gap-2">
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/60 p-4 text-center">
              <IconTrash className="h-4 w-4 text-rose-400" aria-hidden="true" />
              <span className="text-xs font-medium text-slate-200">Left · Delete</span>
            </div>
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/60 p-4 text-center">
              <IconCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              <span className="text-xs font-medium text-slate-200">Right · Keep</span>
            </div>
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/60 p-4 text-center">
              <IconUpload className="h-4 w-4 text-indigo-400" aria-hidden="true" />
              <span className="text-xs font-medium text-slate-200">Cloud Backup</span>
            </div>
          </div>

          <SpotlightCard
            theme="dark"
            spotlightColor="#818cf8"
            intensity={0.14}
            borderGlow={0.5}
            onDragOver={(event) => {
              event.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={onDrop}
            className={`w-full border bg-slate-900/80 shadow-xl shadow-black/20 transition-colors ${
              isDragging ? 'border-indigo-400' : 'border-slate-800'
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,.heic,.heif"
              onChange={onFileChange}
              className="hidden"
              aria-label="Select photos to import"
            />

            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Button
                  variant="primary"
                  disabled={isImporting}
                  onClick={() => inputRef.current?.click()}
                  className="tap-target w-full"
                >
                  <IconUpload className="h-4 w-4" aria-hidden="true" />
                  <span>{isImporting ? 'Importing Photos...' : 'Import Photos'}</span>
                </Button>
                <p className="text-center text-xs text-slate-400">
                  Pick from Camera Roll or drop JPEG, PNG, WebP, AVIF, HEIC
                </p>
              </div>

              {isImporting && (
                <div className="flex flex-col gap-2">
                  <SpringProgressBar
                    progress={importProgress}
                    label="Importing photos"
                    tone="indigo"
                  />
                </div>
              )}

              <div className="h-[1px] w-full bg-slate-800" />

              <div className="flex flex-wrap items-center justify-between gap-4">
                <span className="text-sm font-medium text-slate-200">
                  {`${realPhotos.length} photos · ${formatBytes(totalBytes)} total`}
                </span>

                {realPhotos.length > 0 ? (
                  <Button variant="secondary" onClick={() => navigate('swipe')} className="tap-target">
                    Resume Swipe
                  </Button>
                ) : (
                  <Button variant="secondary" onClick={loadMockSession} className="tap-target">
                    <IconSparkles className="h-4 w-4" aria-hidden="true" />
                    <span>Try Demo Deck</span>
                  </Button>
                )}
              </div>

              {thumbsOnlyNotice && (
                <p className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 text-xs text-slate-300">
                  iOS Safari mode: thumbnails are saved offline in IndexedDB; keep this tab open for
                  full-resolution compression and upload.
                </p>
              )}
            </div>
          </SpotlightCard>
        </section>

        <footer className="py-2 text-xs text-slate-400">
          Zero servers, zero tracking. Photos stay on your device until you upload.
        </footer>
      </div>
    </main>
  );
}
