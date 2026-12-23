import React, { useState } from 'react';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { BottomSheet } from '@/design-system/BottomSheet';
import { Button } from '@/design-system/Button';
import { SegmentedControl } from '@/design-system/SegmentedControl';
import { feedbackRepo } from '@/repositories/sensationRepo';
import { useAppStore } from '@/state/useAppStore';

export const FeedbackSheet: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const showToast = useAppStore((s) => s.showToast);
  const [kind, setKind] = useState<'idea' | 'problema'>('idea');
  const [text, setText] = useState('');
  const send = async () => {
    const version = Capacitor.isNativePlatform() ? await App.getInfo().then((i) => i.version).catch(() => null) : null;
    await feedbackRepo.send(kind, text, version);
    setText('');
    onClose();
    showToast('Sugerencia guardada. Llegará al PC al sincronizar.', 'success');
  };
  return (
    <BottomSheet open={open} onClose={onClose} title="Enviar sugerencia" subtitle="La lee la persona que administra el servidor"
      footer={<Button fullWidth size="lg" disabled={!text.trim()} onClick={() => void send()}>Enviar</Button>}>
      <div className="space-y-3">
        <SegmentedControl value={kind} onChange={setKind} options={[{ value: 'idea', label: 'Una mejora' }, { value: 'problema', label: 'Algo falla' }]} />
        <textarea aria-label="Tu sugerencia" rows={5} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)}
          placeholder={kind === 'idea' ? '¿Qué te gustaría que hiciera la app?' : '¿Qué estabas haciendo y qué pasó?'}
          className="w-full rounded-[13px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] px-3.5 py-2.5 text-[15px] text-[var(--tg-text)]" />
      </div>
    </BottomSheet>
  );
};
