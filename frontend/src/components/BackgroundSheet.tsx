import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, TriangleAlert } from 'lucide-react';
import { App as CapApp } from '@capacitor/app';
import { BottomSheet } from '@/design-system/BottomSheet';
import { Button } from '@/design-system/Button';
import { TrueGymBackground, type BackgroundStatus } from '@/services/background';
import { isNativeAndroid } from '@/services/nativeSecurity';
import { useAppStore } from '@/state/useAppStore';
import { ensureNotificationPermission } from '@/utils/notifications';

export const BackgroundSheet: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const showToast = useAppStore((s) => s.showToast);
  const [status, setStatus] = useState<BackgroundStatus | null>(null);

  const refresh = useCallback(async () => {
    if (!isNativeAndroid()) return;
    setStatus(await TrueGymBackground.status().catch(() => null));
  }, []);

  // El permiso se concede fuera de la app: se vuelve a leer al regresar
  useEffect(() => {
    if (!open) return;
    void refresh();
    const listener = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) void refresh();
    });
    return () => {
      void listener.then((h) => h.remove());
    };
  }, [open, refresh]);

  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
    } catch {
      showToast('Este teléfono no permite abrir ese ajuste.', 'error');
    }
    await refresh();
  };
  const openSettings = () => run(() => TrueGymBackground.openAppSettings());

  const rows = status && [
    {
      ok: status.notifications,
      title: 'Notificaciones',
      good: 'Permitidas.',
      bad: 'Bloqueadas: no verás el fin del descanso ni el entrenamiento en curso.',
      label: 'Permitir',
      fix: () => run(async () => {
        if (!(await ensureNotificationPermission())) await TrueGymBackground.openAppSettings();
      }),
    },
    {
      ok: status.exactAlarms,
      title: 'Aviso puntual del descanso',
      good: 'Suena a la hora exacta, también con la pantalla apagada.',
      bad: 'Android puede retrasarlo.',
      label: 'Abrir ajustes',
      fix: openSettings,
    },
    status.restricted
      ? {
          ok: false,
          title: 'Batería',
          good: '',
          bad: 'Restringida: Android frena la app al salir de ella. Entra en Batería y elige «Sin restricciones».',
          label: 'Abrir ajustes',
          fix: openSettings,
        }
      : {
          ok: status.unrestrictedBattery,
          title: 'Batería',
          good: 'Sin restricciones.',
          bad: 'Optimizada: Android puede cerrar la app a mitad de un entrenamiento.',
          label: 'Quitar restricción',
          fix: () => run(() => TrueGymBackground.requestUnrestrictedBattery()),
        },
  ];

  return (
    <BottomSheet open={open} onClose={onClose} title="Segundo plano y avisos">
      <div className="space-y-3">
        {!rows && (
          <p className="text-[13px] text-[var(--tg-text-secondary)]">Solo disponible en la app de Android.</p>
        )}
        {rows && rows.map((row) => (
          <div key={row.title} className="rounded-[14px] border border-[var(--tg-border)] bg-[var(--tg-surface-2)] p-3.5 space-y-2.5">
            <div className="flex items-start gap-2.5">
              {row.ok
                ? <CheckCircle2 className="h-5 w-5 shrink-0 text-[#91D632]" />
                : <TriangleAlert className="h-5 w-5 shrink-0 text-[#FFAD42]" />}
              <div>
                <div className="text-[14px] font-bold text-[var(--tg-text)]">{row.title}</div>
                <p className="text-[12px] text-[var(--tg-text-secondary)]">{row.ok ? row.good : row.bad}</p>
              </div>
            </div>
            {!row.ok && (
              <Button size="sm" variant="secondary" fullWidth onClick={() => void row.fix()}>{row.label}</Button>
            )}
          </div>
        ))}
        {rows && (
          <p className="text-[12px] text-[var(--tg-text-secondary)]">
            La app solo se mantiene activa mientras tienes un entrenamiento abierto. Al salir de ella envía al PC lo que esté pendiente.
          </p>
        )}
      </div>
    </BottomSheet>
  );
};
