import React from 'react';
import { createPortal } from 'react-dom';
import { Button } from './Button';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  danger = false,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;

  const dialog = (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-5 bg-black/75"
      role="alertdialog"
      aria-modal="true"
    >
      <div className="w-full max-w-[360px] rounded-[20px] bg-[var(--tg-surface)] border border-[var(--tg-border)] p-5 animate-tg-pop">
        <h3 className="font-display text-[17px] font-bold text-[var(--tg-text)]">{title}</h3>
        <p className="text-[14px] text-[var(--tg-text-secondary)] mt-2 leading-relaxed">{description}</p>
        <div className="flex items-center gap-2.5 mt-5">
          <Button variant="secondary" fullWidth onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} fullWidth onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(dialog, document.body) : dialog;
};
