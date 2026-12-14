interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className = '',
}: SegmentedControlProps<T>) {
  return (
    <div
      className={`inline-flex w-full p-1 rounded-[13px] bg-[var(--tg-surface)] border border-[var(--tg-border)] ${className}`}
      role="tablist"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`flex-1 py-2 px-2 rounded-[10px] text-[12.5px] font-bold transition-all cursor-pointer truncate ${
              active
                ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)]'
                : 'text-[var(--tg-text-secondary)] hover:text-[var(--tg-text)]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
