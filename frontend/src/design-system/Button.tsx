import React from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  loading?: boolean;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)] font-bold active:scale-[0.97] hover:brightness-105 disabled:opacity-40 shadow-[var(--tg-shadow-accent)]',
  secondary:
    'bg-[var(--tg-surface-2)] text-[var(--tg-text)] font-semibold border border-[var(--tg-border)] active:scale-[0.98] hover:bg-[var(--tg-surface-3)] disabled:opacity-40',
  outline:
    'bg-transparent text-[var(--tg-text)] font-semibold border border-[var(--tg-border)] active:scale-[0.98] hover:bg-[var(--tg-surface)] disabled:opacity-40',
  ghost:
    'bg-transparent text-[var(--tg-text-secondary)] font-medium hover:text-[var(--tg-text)] hover:bg-[var(--tg-surface-2)] active:scale-[0.97] disabled:opacity-40',
  danger:
    'bg-[#FF5C65]/15 text-[#FF5C65] font-semibold border border-[#FF5C65]/35 active:scale-[0.98] hover:bg-[#FF5C65]/25 disabled:opacity-40',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-9 px-3.5 text-[13px] rounded-[11px] gap-1.5',
  md: 'h-11 px-4 text-[14px] rounded-[13px] gap-2',
  lg: 'h-[54px] px-5 text-[15px] rounded-[15px] gap-2',
  icon: 'h-10 w-10 rounded-[12px] p-0',
};

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  loading = false,
  className = '',
  disabled,
  children,
  type = 'button',
  ...rest
}) => {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center transition-all duration-150 select-none cursor-pointer disabled:cursor-not-allowed ${variantClasses[variant]} ${sizeClasses[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...rest}
    >
      {loading && (
        <span className="h-4 w-4 rounded-full border-2 border-current border-t-transparent animate-spin" />
      )}
      {children}
    </button>
  );
};
