import { AnimatePresence, motion } from 'framer-motion';
import { useEffect } from 'react';
import { useAppStore } from '../../store/useAppStore';

const TONE_CLASSES = {
  info: 'border-indigo-400/40 bg-slate-900/95 text-indigo-200',
  success: 'border-emerald-400/40 bg-slate-900/95 text-emerald-200',
  warning: 'border-rose-400/40 bg-slate-900/95 text-rose-200',
  danger: 'border-rose-400/60 bg-slate-900/95 text-rose-200',
};

export function ToastContainer() {
  const toasts = useAppStore((s) => s.toasts);
  const dismissToast = useAppStore((s) => s.dismissToast);

  useEffect(() => {
    if (toasts.length === 0) {
      return;
    }
    const timers = toasts.map((toast) =>
      window.setTimeout(() => dismissToast(toast.id), 4500),
    );
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [toasts, dismissToast]);

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-4 z-50 mx-auto flex max-w-md flex-col gap-2 px-4"
    >
      <AnimatePresence>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className={`pointer-events-auto flex items-center justify-between gap-4 rounded-2xl border px-4 py-4 text-sm shadow-xl shadow-black/40 ${TONE_CLASSES[toast.tone]}`}
          >
            <span className="min-w-0 flex-1">{toast.message}</span>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="min-h-8 min-w-8 rounded-2xl px-2 py-2 text-xs text-slate-300 hover:bg-slate-800"
            >
              Close
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
