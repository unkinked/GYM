import React, { useCallback, useState } from 'react';
import { ConfirmDialog } from '@/design-system/ConfirmDialog';

interface ConfirmRequest {
  title: string;
  description: string;
  confirmLabel?: string;
  onConfirm: () => void | Promise<void>;
}

/** Confirmación previa a un borrado: `ask({...})` abre el diálogo y `dialog` se pinta en la pantalla. */
export function useConfirm(): { ask: (request: ConfirmRequest) => void; dialog: React.ReactNode } {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const ask = useCallback((next: ConfirmRequest) => setRequest(next), []);
  const dialog = request ? (
    <ConfirmDialog
      open
      danger
      title={request.title}
      description={request.description}
      confirmLabel={request.confirmLabel ?? 'Eliminar'}
      onCancel={() => setRequest(null)}
      onConfirm={() => {
        setRequest(null);
        void request.onConfirm();
      }}
    />
  ) : null;
  return { ask, dialog };
}
