import React from 'react';

type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info' | 'violet';

interface BadgeProps {
  tone?: BadgeTone;
  children: React.ReactNode;
  className?: string;
}

const tones: Record<BadgeTone, string> = {
  neutral: 'bg-[var(--tg-surface-2)] text-[var(--tg-text-secondary)] border-[var(--tg-border)]',
  accent: 'bg-[var(--tg-accent-soft)] text-[var(--tg-accent)] border-[var(--tg-accent-border)]',
  success: 'bg-[#91D632]/15 text-[#91D632] border-[#91D632]/35',
  warning: 'bg-[#FFAD42]/15 text-[#FFAD42] border-[#FFAD42]/35',
  danger: 'bg-[#FF5C65]/15 text-[#FF5C65] border-[#FF5C65]/35',
  info: 'bg-[#4C8DFF]/15 text-[#4C8DFF] border-[#4C8DFF]/35',
  violet: 'bg-[#9B7BFF]/15 text-[#9B7BFF] border-[#9B7BFF]/35',
};

export const Badge: React.FC<BadgeProps> = ({
  tone = 'neutral',
  children,
  className = '',
}) => (
  <span
    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold tracking-wide border ${tones[tone]} ${className}`}
  >
    {children}
  </span>
);
