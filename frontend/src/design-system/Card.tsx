import React from 'react';

interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  elevated?: boolean;
  accent?: boolean;
  hero?: boolean;
  interactive?: boolean;
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const padMap = {
  none: '',
  sm: 'p-3',
  md: 'p-4',
  lg: 'p-5',
};

export const Card: React.FC<CardProps> = ({
  elevated = false,
  accent = false,
  hero = false,
  interactive = false,
  padding = 'md',
  className = '',
  children,
  ...rest
}) => {
  const surfaceClass = hero
    ? 'tg-hero-surface'
    : elevated
      ? 'bg-[var(--tg-surface-2)] border border-[var(--tg-border)]'
      : accent
        ? 'bg-[var(--tg-surface)] border border-[var(--tg-accent-border)]'
        : 'bg-[var(--tg-surface)] border border-[var(--tg-border)]/85';

  const interactiveClass = interactive
    ? 'cursor-pointer active:scale-[0.985] transition-all hover:border-[var(--tg-accent-border)]'
    : '';

  return (
    <div
      className={`rounded-[18px] ${surfaceClass} ${interactiveClass} ${padMap[padding]} ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
};
