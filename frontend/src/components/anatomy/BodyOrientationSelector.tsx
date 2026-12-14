import React from 'react';
import type { BodyOrientation } from './anatomyRegions';

interface BodyOrientationSelectorProps {
  value: BodyOrientation;
  onChange: (orientation: BodyOrientation) => void;
  showSide?: boolean;
  compact?: boolean;
}

const LABELS: Record<BodyOrientation, string> = {
  front: 'Frontal',
  back: 'Posterior',
  side: 'Lateral',
};

export const BodyOrientationSelector: React.FC<BodyOrientationSelectorProps> = ({
  value,
  onChange,
  showSide = true,
  compact = false,
}) => {
  const options: BodyOrientation[] = showSide ? ['front', 'back', 'side'] : ['front', 'back'];

  return (
    <div
      role="group"
      aria-label="Orientación anatómica"
      className={`inline-flex rounded-full bg-[var(--tg-surface-2)] border border-[var(--tg-border)] ${
        compact ? 'p-0.5' : 'p-1'
      }`}
    >
      {options.map((opt) => {
        const active = value === opt;
        return (
          <button
            key={opt}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt)}
            className={`rounded-full font-bold transition-all cursor-pointer ${
              compact ? 'px-2.5 py-1 text-[10.5px]' : 'px-3.5 py-1.5 text-[11.5px]'
            } ${
              active
                ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)] shadow-sm'
                : 'text-[var(--tg-text-secondary)] hover:text-[var(--tg-text)]'
            }`}
          >
            {LABELS[opt]}
          </button>
        );
      })}
    </div>
  );
};
