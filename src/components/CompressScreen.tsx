import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { COMPRESSION_PRESETS } from '../lib/compress/compressCore';
import { compressKeptPhotos } from '../lib/compress/compressionPool';
import { formatBytes, formatSavingsPercent } from '../lib/format';
import { selectSwipeCounts } from '../store/swipeReducer';
import { useAppStore } from '../store/useAppStore';
import type { CompressionPreset, CompressionSettings } from '../types/photo';
import BlurText from './reactbits/BlurText';
import ShinyText from './reactbits/ShinyText';
import SpotlightCard from './reactbits/SpotlightCard';
import { AnimatedStat } from './ui/AnimatedStat';
import { Button } from './ui/Button';
import { IconArrowLeft, IconSparkles } from './ui/Icons';
import { SpringProgressBar } from './ui/SpringProgressBar';
import { StepProgressPills } from './ui/StepProgressPills';

const PRESET_ORDER: CompressionPreset[] = ['lossless', 'low', 'high'];

export function CompressScreen() {
  const photos = useAppStore((s) => s.photos);
  const compressionSettings = useAppStore((s) => s.compressionSettings);
  const updateCompressionSettings = useAppStore((s) => s.updateCompressionSettings);
  const applyCompressionResults = useAppStore((s) => s.applyCompressionResults);
  const navigate = useAppStore((s) => s.navigate);
  const addToast = useAppStore((s) => s.addToast);

  const counts = useMemo(() => selectSwipeCounts(photos), [photos]);
  const keptPhotos = useMemo(() => photos.filter((p) => p.decision === 'keep'), [photos]);

  const alreadyCompressed = useMemo(
    () => keptPhotos.length > 0 && keptPhotos.every((p) => p.compressedSize !== undefined),
    [keptPhotos],
  );

  const initialAfterBytes = useMemo(
    () => keptPhotos.reduce((acc, p) => acc + (p.compressedSize ?? p.originalSize), 0),
    [keptPhotos],
  );

  const [isCompressing, setIsCompressing] = useState(false);
  const [completedCount, setCompletedCount] = useState(alreadyCompressed ? keptPhotos.length : 0);
  const [afterBytes, setAfterBytes] = useState(initialAfterBytes);
  const hasAutoRun = useRef(false);

  const runCompression = useCallback(
    async (overrideSettings?: CompressionSettings) => {
      if (keptPhotos.length === 0 || isCompressing) {
        return;
      }
      const activeSettings = overrideSettings ?? compressionSettings;
      setIsCompressing(true);
      setCompletedCount(0);
      try {
        const summary = await compressKeptPhotos(
          photos,
          activeSettings,
          (done, _total, currentAfter) => {
            setCompletedCount(done);
            setAfterBytes(currentAfter);
          },
        );
        applyCompressionResults(summary.results);
        setAfterBytes(summary.afterBytes);
        setCompletedCount(keptPhotos.length);
      } catch {
        addToast('Compression hit an error on one or more files.', 'danger');
      } finally {
        setIsCompressing(false);
      }
    },
    [
      keptPhotos.length,
      isCompressing,
      photos,
      compressionSettings,
      applyCompressionResults,
      addToast,
    ],
  );

  useEffect(() => {
    if (!alreadyCompressed && !hasAutoRun.current && keptPhotos.length > 0) {
      hasAutoRun.current = true;
      void runCompression();
    }
  }, [alreadyCompressed, keptPhotos.length, runCompression]);

  const handleSelectPreset = (preset: CompressionPreset) => {
    if (isCompressing) {
      return;
    }
    const spec = COMPRESSION_PRESETS[preset];
    const nextSettings: CompressionSettings = {
      ...compressionSettings,
      preset,
      maxLongEdge: spec.maxLongEdge,
      quality: spec.quality,
    };
    updateCompressionSettings({
      preset,
      maxLongEdge: spec.maxLongEdge,
      quality: spec.quality,
    });
    void runCompression(nextSettings);
  };

  const beforeBytes = counts.keptBytes;
  const savedBytes = Math.max(0, beforeBytes - afterBytes);
  const savingsPct = formatSavingsPercent(beforeBytes, afterBytes);
  const progress = keptPhotos.length > 0 ? completedCount / keptPhotos.length : 1;
  const activePreset = COMPRESSION_PRESETS[compressionSettings.preset];

  return (
    <main className="swipe-radial-bg min-h-app safe-top w-full bg-slate-950 text-slate-300">
      <div className="mx-auto flex min-h-app max-w-lg flex-col justify-between gap-8 px-4 py-4 sm:py-8">
        <div className="flex flex-col gap-8">
          <header className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-4">
              <Button variant="secondary" onClick={() => navigate('review')} className="tap-target">
                <IconArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Review</span>
              </Button>
              <span className="text-sm font-medium text-slate-300">
                {completedCount} / {keptPhotos.length} processed
              </span>
            </div>
            <StepProgressPills active="compress" />
          </header>

          <section className="flex flex-col gap-8">
            <div className="flex flex-col gap-2">
              <h1 className="py-8 text-4xl font-semibold tracking-tight text-slate-100">
                <BlurText
                  text="Shrunk locally in your browser"
                  trigger="load"
                  effect="focus"
                  delay={45}
                  stepDuration={0.22}
                />
              </h1>
              <p className="py-2 text-base text-slate-300">{activePreset.description}.</p>
            </div>

            <SpotlightCard
              theme="dark"
              spotlightColor="#34d399"
              intensity={0.14}
              borderGlow={0.55}
              className="border border-slate-800 bg-slate-900/80 shadow-xl shadow-black/20"
            >
              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <p className="text-sm text-slate-500">Before: {formatBytes(beforeBytes)}</p>
                  <p className="text-4xl font-bold tracking-tight text-emerald-400">
                    After: {formatBytes(afterBytes)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-2 rounded-2xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-2 text-sm font-semibold text-emerald-300">
                    <IconSparkles className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                    <span>
                      Saved{' '}
                      <AnimatedStat
                        value={savedBytes}
                        format={(val) => formatBytes(Math.round(val))}
                      />{' '}
                      (
                      <ShinyText
                        text={`${savingsPct}%`}
                        color="#6ee7b7"
                        shineColor="#ffffff"
                        speed={2.4}
                      />
                      )
                    </span>
                  </span>
                </div>

                <SpringProgressBar
                  progress={progress}
                  label="Compression progress"
                  tone="emerald"
                />

                <div className="h-[1px] w-full bg-slate-800" />

                <div className="flex flex-col gap-2">
                  <span className="text-sm font-medium text-slate-200">Compression level</span>
                  <div
                    className="flex flex-col gap-2"
                    role="radiogroup"
                    aria-label="Compression level"
                  >
                    {PRESET_ORDER.map((presetKey) => {
                      const spec = COMPRESSION_PRESETS[presetKey];
                      const isActive = compressionSettings.preset === presetKey;
                      return (
                        <button
                          key={presetKey}
                          type="button"
                          role="radio"
                          aria-checked={isActive}
                          disabled={isCompressing}
                          onClick={() => handleSelectPreset(presetKey)}
                          className={`tap-target flex flex-col items-start gap-2 rounded-2xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 disabled:opacity-50 ${
                            isActive
                              ? 'border-indigo-400 bg-indigo-500/15 text-slate-100'
                              : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          <span className="text-sm font-semibold">{spec.label}</span>
                          <span className="text-xs text-slate-400">{spec.description}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="h-[1px] w-full bg-slate-800" />

                <label
                  htmlFor="exif-toggle"
                  className="tap-target flex cursor-pointer items-center justify-between gap-4 py-2"
                >
                  <div className="flex flex-col">
                    <span className="text-sm font-medium text-slate-200">Strip EXIF metadata</span>
                    <span className="text-xs text-slate-400">
                      Orientation is always preserved
                    </span>
                  </div>

                  <input
                    id="exif-toggle"
                    type="checkbox"
                    checked={compressionSettings.stripExif}
                    disabled={isCompressing}
                    onChange={(e) => {
                      const nextSettings = {
                        ...compressionSettings,
                        stripExif: e.target.checked,
                      };
                      updateCompressionSettings({ stripExif: e.target.checked });
                      void runCompression(nextSettings);
                    }}
                    className="h-6 w-6 accent-indigo-500"
                  />
                </label>
              </div>
            </SpotlightCard>
          </section>
        </div>

        <footer className="safe-bottom sticky bottom-0 -mx-4 border-t border-slate-800/80 bg-slate-950/90 px-4 py-4 backdrop-blur-md">
          <Button
            variant="primary"
            disabled={isCompressing || keptPhotos.length === 0}
            onClick={() => navigate('upload')}
            className="tap-target w-full"
          >
            Choose Cloud Provider
          </Button>
        </footer>
      </div>
    </main>
  );
}
