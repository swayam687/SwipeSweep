import { motion } from 'framer-motion';

interface SpringProgressBarProps {
  progress: number;
  label?: string;
  tone?: 'indigo' | 'emerald' | 'rose';
}

const BAR_COLORS = {
  indigo: 'bg-indigo-400',
  emerald: 'bg-emerald-400',
  rose: 'bg-rose-400',
};

export function SpringProgressBar({
  progress,
  label,
  tone = 'indigo',
}: SpringProgressBarProps) {
  const clamped = Math.max(0, Math.min(1, progress));

  return (
    <div
      className="h-2 w-full overflow-hidden rounded-full bg-slate-800"
      role="progressbar"
      aria-label={label ?? 'Progress'}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
    >
      <motion.div
        className={`h-full origin-left rounded-full ${BAR_COLORS[tone]}`}
        initial={{ scaleX: 0 }}
        animate={{ scaleX: clamped }}
        transition={{ type: 'spring', stiffness: 260, damping: 30 }}
      />
    </div>
  );
}
