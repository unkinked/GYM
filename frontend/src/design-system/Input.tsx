import React from 'react';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  suffix?: React.ReactNode;
}

export const Input: React.FC<InputProps> = ({
  label,
  hint,
  error,
  suffix,
  className = '',
  id,
  ...rest
}) => {
  const inputId = id ?? (label ? `inp-${label.toLowerCase().replace(/\s+/g, '-')}` : undefined);
  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && (
        <label htmlFor={inputId} className="text-[13px] font-semibold text-[var(--tg-text)]">
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        <input
          id={inputId}
          className={`w-full h-12 rounded-[13px] bg-[var(--tg-surface)] border px-3.5 text-[15px] text-[var(--tg-text)] placeholder:text-[var(--tg-text-muted)] focus:outline-none focus:border-[var(--tg-accent)] transition-colors ${
            error ? 'border-[#FF5C65]' : 'border-[var(--tg-border)]'
          } ${suffix ? 'pr-12' : ''} ${className}`}
          {...rest}
        />
        {suffix && (
          <div className="absolute right-3 text-[13px] font-bold text-[var(--tg-text-secondary)] pointer-events-none">
            {suffix}
          </div>
        )}
      </div>
      {error && <p className="text-[12px] text-[#FF5C65]">{error}</p>}
      {!error && hint && <p className="text-[12px] text-[var(--tg-text-secondary)]">{hint}</p>}
    </div>
  );
};
