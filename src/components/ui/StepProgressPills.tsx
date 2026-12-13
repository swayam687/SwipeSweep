import type { ScreenId } from '../../types/photo';

const STEPS: Array<{ id: ScreenId; label: string }> = [
  { id: 'import', label: 'Import' },
  { id: 'swipe', label: 'Swipe' },
  { id: 'review', label: 'Review' },
  { id: 'compress', label: 'Shrink' },
  { id: 'upload', label: 'Cloud' },
  { id: 'done', label: 'Done' },
];

export function StepProgressPills({ active }: { active: ScreenId }) {
  const activeIdx = STEPS.findIndex((s) => s.id === active);

  return (
    <nav aria-label="Workflow progress" className="flex w-full items-center gap-2">
      {STEPS.map((step, index) => {
        const isCurrent = step.id === active;
        const isComplete = index < activeIdx;
        return (
          <div key={step.id} className="flex flex-1 flex-col gap-2">
            <div
              className={`h-2 w-full rounded-full transition-colors ${
                isCurrent
                  ? 'bg-indigo-400'
                  : isComplete
                    ? 'bg-emerald-400/70'
                    : 'bg-slate-800'
              }`}
            />
            <span
              className={`hidden text-center text-xs sm:block ${
                isCurrent
                  ? 'font-semibold text-indigo-300'
                  : isComplete
                    ? 'text-emerald-300'
                    : 'text-slate-500'
              }`}
            >
              {step.label}
            </span>
          </div>
        );
      })}
    </nav>
  );
}
