import React, { useEffect, useState } from 'react';
import type { SensationReport, SensationZone, WorkoutSet } from '@/types/api';
import type { Entry } from '@/services/coach';
import { ANATOMY_REGION_BY_ID, AnatomyViewer, pickPreferredOrientation, type AnatomyRegionId } from '@/components/anatomy';
import { BottomSheet } from '@/design-system/BottomSheet';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { sensationRepo } from '@/repositories/sensationRepo';
import { workoutRepo } from '@/repositories/workoutRepo';

const regionName = (id: string) => ANATOMY_REGION_BY_ID.get(id as AnatomyRegionId)?.name ?? id;
const SIDES = [['both', 'Ambos lados'], ['left', 'Izquierdo'], ['right', 'Derecho']] as const;
const chip = 'min-h-10 rounded-[10px] border border-[var(--tg-border)] px-2.5 text-[12px] font-bold text-[var(--tg-text-secondary)] cursor-pointer aria-pressed:bg-[var(--tg-accent)] aria-pressed:text-[var(--tg-accent-ink)] aria-pressed:border-[var(--tg-accent)]';

interface Props { entry: Entry; exerciseName: string; workoutId: string; primarySlug: string | null; onClose: () => void; onSaved: (discomfort: boolean) => void }

/** Avatar que pregunta qué músculos se sintieron al terminar un ejercicio. Se puede omitir. */
export const SensationSheet: React.FC<Props> = ({ entry, exerciseName, workoutId, primarySlug, onClose, onSaved }) => {
  const [zones, setZones] = useState<SensationZone[]>([]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  // Se abre por el lado del músculo principal, sin iluminarlo: parecería ya elegido
  const [side, setSide] = useState(() => pickPreferredOrientation(primarySlug ? [primarySlug] : []));
  useEffect(() => {
    let active = true;
    void sensationRepo.forExercise(entry.id).then((r) => {
      if (!active || !r) return;
      setZones(r.zones);
      setNotes(r.notes ?? '');
    });
    return () => { active = false; };
  }, [entry.id]);

  const toggle = (region: string) => setZones((list) => list.some((z) => z.region === region)
    ? list.filter((z) => z.region !== region)
    : [...list, { region, side: 'both', sensation: 'effort', intensity: 3 }]);
  const patch = (region: string, change: Partial<SensationZone>) =>
    setZones((list) => list.map((z) => (z.region === region ? { ...z, ...change } : z)));

  const save = async () => {
    setSaving(true);
    try {
      const done = entry.sets.filter((s) => s.completed);
      const last: WorkoutSet | undefined = done[done.length - 1];
      await sensationRepo.save({
        workoutId, workoutExerciseId: entry.id, workoutSetId: last?.id ?? null, exerciseId: entry.exerciseId,
        setNumber: last ? entry.sets.indexOf(last) + 1 : null, quickAnswer: null, zones, machineId: entry.machineId ?? null,
        weightValue: last?.weightValue ?? null, weightUnit: last?.weightUnit ?? null, reps: last?.reps ?? null,
        weightEntryMode: last?.weightEntryMode ?? null, rir: last?.rir ?? null, notes: notes.trim() || null,
      });
      const discomfort = zones.some((z) => z.sensation === 'discomfort');
      if (discomfort) await workoutRepo.updateCoachEntry(entry.id, { discomfort: true });
      onSaved(discomfort);
    } finally { setSaving(false); }
  };

  return (
    <BottomSheet open onClose={onClose} tall title="¿Qué músculos sentiste?" subtitle={exerciseName}
      footer={<div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" size="lg" onClick={onClose}>Ahora no</Button>
        <Button size="lg" disabled={!zones.length} loading={saving} onClick={() => void save()}>Guardar</Button>
      </div>}>
      <div className="space-y-3">
        <p className="text-[12.5px] text-[var(--tg-text-secondary)]">Toca en el cuerpo todas las zonas que trabajaron. Gíralo para ver la espalda.</p>
        <AnatomyViewer orientation={side} onOrientationChange={setSide} selectedRegions={zones.map((z) => z.region as AnatomyRegionId)}
          onSelectRegion={toggle} interactive showOrientationToggle allowZoom={false} heightClass="h-[300px]" />
        {zones.map((z) => (
          <Card key={z.region} padding="sm" className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <strong className="text-[14px] text-[var(--tg-text)]">{regionName(z.region)}</strong>
              <button type="button" className="min-h-10 text-[12px] font-semibold text-[var(--tg-text-secondary)] underline cursor-pointer" onClick={() => toggle(z.region)}>Quitar</button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SIDES.map(([id, label]) => <button key={id} type="button" className={chip} aria-pressed={z.side === id} onClick={() => patch(z.region, { side: id })}>{label}</button>)}
            </div>
            <div className="flex gap-1.5" role="group" aria-label={`Intensidad en ${regionName(z.region)}`}>
              {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" className={`${chip} flex-1`} aria-pressed={z.intensity === n} onClick={() => patch(z.region, { intensity: n })}>{n}</button>)}
            </div>
            <p className="text-[11px] text-[var(--tg-text-secondary)]">1 apenas lo sentí · 5 muy intenso</p>
            <div className="flex gap-1.5">
              <button type="button" className={`${chip} flex-1`} aria-pressed={z.sensation === 'effort'} onClick={() => patch(z.region, { sensation: 'effort' })}>Esfuerzo normal</button>
              <button type="button" className={`${chip} flex-1`} aria-pressed={z.sensation === 'discomfort'} onClick={() => patch(z.region, { sensation: 'discomfort' })}>Molestia o dolor</button>
            </div>
          </Card>
        ))}
        <textarea aria-label="Comentario" rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Comentario (opcional)"
          className="w-full rounded-[13px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] px-3.5 py-2.5 text-[14px] text-[var(--tg-text)]" />
      </div>
    </BottomSheet>
  );
};

/** Lo que se sintió en cada ejercicio de una sesión terminada. */
export const FeltMuscles: React.FC<{ workoutId: string; names: Map<string, { name: string }> }> = ({ workoutId, names }) => {
  const [reports, setReports] = useState<SensationReport[]>([]);
  useEffect(() => {
    let active = true;
    void sensationRepo.listForWorkout(workoutId).then((r) => { if (active) setReports(r); }).catch(() => { /* sin datos: no se muestra */ });
    return () => { active = false; };
  }, [workoutId]);
  if (!reports.length) return null;
  return (
    <Card className="space-y-2">
      <h2 className="font-display text-[15px] font-bold text-[var(--tg-text)]">Músculos que sentiste</h2>
      {reports.map((r) => (
        <div key={r.id} className="text-[12.5px]">
          <div className="font-bold text-[var(--tg-text)]">{names.get(r.exerciseId)?.name ?? 'Ejercicio'}</div>
          <div className="text-[var(--tg-text-secondary)]">
            {r.zones.map((z) => `${regionName(z.region)}${z.side === 'left' ? ' izquierdo' : z.side === 'right' ? ' derecho' : ''} ${z.intensity}/5${z.sensation === 'discomfort' ? ' (molestia)' : ''}`).join(' · ')}
          </div>
          {r.notes && <p className="text-[var(--tg-text-secondary)]">{r.notes}</p>}
        </div>
      ))}
    </Card>
  );
};
