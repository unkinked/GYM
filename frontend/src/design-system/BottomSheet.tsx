import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  tall?: boolean;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  tall = false,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const content = (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/75 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`w-full max-w-[480px] bg-[var(--tg-surface)] border-t border-x border-[var(--tg-border)] rounded-t-[26px] flex flex-col animate-tg-fade ${
          tall ? 'max-h-[92dvh]' : 'max-h-[84dvh]'
        }`}
        style={{ paddingBottom: 'var(--safe-bottom)' }}
      >
        <div className="flex justify-center pt-2.5 pb-1 shrink-0">
          <div className="w-11 h-1 rounded-full bg-[var(--tg-border)]" />
        </div>
        {(title || subtitle) && (
          <div className="flex items-start justify-between gap-3 px-5 pt-2 pb-3 border-b border-[var(--tg-border)]/80 shrink-0">
            <div className="min-w-0">
              {title && (
                <h2 className="font-display text-[18px] font-bold text-[var(--tg-text)] leading-snug truncate">
                  {title}
                </h2>
              )}
              {subtitle && (
                <p className="text-[12px] text-[var(--tg-text-secondary)] mt-0.5">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="h-8 w-8 rounded-full bg-[var(--tg-surface-2)] text-[var(--tg-text-secondary)] hover:text-[var(--tg-text)] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
        <div className="overflow-y-auto px-5 py-4 flex-1">{children}</div>
        {footer && (
          <div className="px-5 py-3.5 border-t border-[var(--tg-border)]/80 shrink-0 bg-[var(--tg-surface)]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};
