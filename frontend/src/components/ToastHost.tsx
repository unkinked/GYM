import React from 'react';
import { X } from 'lucide-react';
import { useAppStore } from '@/state/useAppStore';

/**
 * Toast flotante compacto posicionado sobre la barra inferior para nunca tapar cabeceras,
 * saludos editoriales ni barras de progreso de calentamiento.
 */
export const ToastHost: React.FC = () => {
  const { toasts, dismissToast } = useAppStore();
  if (toasts.length === 0) return null;

  const toneBorder = {
    info: 'border-[var(--tg-border-strong)]',
    success: 'border-[#91D632]/45',
    warning: 'border-[#FFAD42]/45',
    error: 'border-[#FF5C65]/45',
  };

  return (
    <div
      className="fixed left-1/2 -translate-x-1/2 z-[95] w-[calc(100%-32px)] max-w-[420px] flex flex-col gap-2 pointer-events-none"
      style={{ bottom: 'calc(var(--safe-bottom) + 92px)' }}
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex items-center justify-between gap-2.5 rounded-[14px] bg-[#161A20]/96 backdrop-blur-md border ${toneBorder[t.variant]} px-3.5 py-2.5 text-[12.5px] font-medium text-[var(--tg-text)] shadow-xl animate-tg-fade`}
        >
          <span className="leading-snug flex-1">{t.message}</span>
          <div className="flex items-center gap-1 shrink-0">
            {t.actionLabel && t.onAction && (
              <button
                type="button"
                onClick={() => {
                  t.onAction?.();
                  dismissToast(t.id);
                }}
                className="text-[var(--tg-accent)] font-bold text-[12.5px] cursor-pointer px-1.5 py-0.5"
              >
                {t.actionLabel}
              </button>
            )}
            <button
              type="button"
              aria-label="Cerrar aviso"
              onClick={() => dismissToast(t.id)}
              className="h-6 w-6 rounded-full flex items-center justify-center text-[var(--tg-text-muted)] hover:text-[var(--tg-text)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};
