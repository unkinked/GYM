import React, { useState } from 'react';
import type { TrainingPhase } from '@/types/api';
import { Badge } from '@/design-system/Badge';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { ConfirmDialog } from '@/design-system/ConfirmDialog';
import { Input } from '@/design-system/Input';
import { profileRepo } from '@/repositories/profileRepo';
import { toIsoDate } from '@/utils/dates';
import { parseDecimal, rangeError } from '@/utils/numbers';
import { cutGoal, phaseOn } from '@/utils/trainingPhase';
import { formatWeight } from '@/utils/weights';

/** La definición empieza al llegar a un peso, no en una fecha. */
export const CutPlanCard: React.FC<{ phases: TrainingPhase[]; weightKg: number | null; onChanged: () => void }> = ({ phases, weightKg, onChanged }) => {
  const phase = phaseOn(phases, toIsoDate());
  const cutting = phase?.type === 'definicion';
  const goal = cutGoal(phase, weightKg);
  const [draft, setDraft] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const text = draft ?? (goal ? String(goal.targetKg) : '');
  const error = rangeError(text, 30, 300);

  const saveTarget = async () => {
    const targetWeightKg = parseDecimal(text);
    if (phase) await profileRepo.savePhase({ ...phase, targetWeightKg });
    else await profileRepo.savePhase({ type: 'volumen', name: 'Volumen', startDate: toIsoDate(), endDate: null, targetWeightKg, notes: null });
    setDraft(null);
    onChanged();
  };
  const startCut = async () => {
    setConfirm(false);
    const today = new Date();
    if (phase) {
      const eve = toIsoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1, 12));
      // Una etapa creada hoy mismo no puede terminar ayer
      if (phase.startDate <= eve) await profileRepo.savePhase({ ...phase, endDate: eve });
      else await profileRepo.deletePhase(phase.id);
    }
    await profileRepo.savePhase({ type: 'definicion', name: 'Definición', startDate: toIsoDate(today), endDate: null, targetWeightKg: null, notes: null });
    onChanged();
  };

  return (
    <Card hero className="space-y-3">
      <Badge tone="accent">Apartado Definición</Badge>
      <h2 className="font-display text-[22px] font-bold text-[var(--tg-text)]">
        {cutting ? phase!.name : goal ? goal.text : 'Elige a qué peso empezar'}
      </h2>
      {cutting ? <p className="text-[12.5px] text-[var(--tg-text-secondary)]">En curso desde {phase!.startDate}.</p> : <>
        <p className="text-[12.5px] text-[var(--tg-text-secondary)] leading-relaxed">
          Sin fecha fija: empieza cuando llegues al peso que elijas{weightKg !== null ? `. Tu último peso es ${formatWeight(weightKg, 1)} kg` : ''}. Mira también la cintura y el porcentaje de grasa: si suben rápido, puedes empezar antes.
        </p>
        <Input label="Peso para empezar definición (kg)" inputMode="decimal" placeholder="Ej. 86" value={text} error={error} onChange={(e) => setDraft(e.target.value)} />
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" disabled={draft === null || Boolean(error)} onClick={() => void saveTarget()}>Guardar peso</Button>
          <Button variant={goal?.reached ? 'primary' : 'secondary'} onClick={() => setConfirm(true)}>Empezar hoy</Button>
        </div>
      </>}
      <ConfirmDialog open={confirm} title="¿Empezar definición hoy?" description="Tu etapa actual terminará y la app dejará de priorizar subir peso." confirmLabel="Empezar"
        onConfirm={() => void startCut()} onCancel={() => setConfirm(false)} />
    </Card>
  );
};
