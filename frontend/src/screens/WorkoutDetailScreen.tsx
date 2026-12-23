import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Check, Clock, Flame, Pencil, Trash2 } from 'lucide-react';
import type { Exercise, WeightUnit, WorkoutSet } from '@/types/api';
import { FeltMuscles } from '@/components/SensationSheet';
import { useConfirm } from '@/components/useConfirm';
import { BottomSheet } from '@/design-system/BottomSheet';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { Input } from '@/design-system/Input';
import { SegmentedControl } from '@/design-system/SegmentedControl';
import { catalogRepo } from '@/repositories/catalogRepo';
import { workoutRepo, type WorkoutFull } from '@/repositories/workoutRepo';
import { useAppStore } from '@/state/useAppStore';
import { formatDurationSeconds, formatShortDateEs } from '@/utils/dates';
import { parseDecimal } from '@/utils/numbers';
import { setCorrection, setLoadText, setStatus } from '@/utils/setDetail';
import { formatWeight } from '@/utils/weights';

interface WorkoutDetailScreenProps {
  workoutId: string;
}

interface SetForm {
  set: WorkoutSet;
  title: string;
  load: string;
  unit: WeightUnit;
  reps: string;
  rir: string;
  done: boolean;
}

/** Vacío es válido; un texto que no sea un número dentro del rango, no. */
const invalid = (raw: string, max: number, integer: boolean) => {
  if (!raw.trim()) return false;
  const n = parseDecimal(raw);
  return n === null || n < 0 || n > max || (integer && !Number.isInteger(n));
};

export const WorkoutDetailScreen: React.FC<WorkoutDetailScreenProps> = ({ workoutId }) => {
  const { popSubView, showToast, bumpDataVersion } = useAppStore();
  const [full, setFull] = useState<WorkoutFull | null>(null);
  const [exMap, setExMap] = useState<Map<string, Exercise>>(new Map());
  const [form, setForm] = useState<SetForm | null>(null);
  const { ask, dialog } = useConfirm();

  const load = useCallback(async () => {
    const [wf, exs] = await Promise.all([
      workoutRepo.getWorkoutFull(workoutId),
      catalogRepo.listExercises(),
    ]);
    setFull(wf);
    setExMap(new Map(exs.map((e) => [e.id, e])));
  }, [workoutId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!full) return null;

  const allSets = full.exercises.flatMap((we) => we.sets);
  const doneCount = allSets.filter((s) => setStatus(s).done).length;
  const editable = full.workout.status === 'finished';

  const loadInvalid = form ? invalid(form.load, 1000, false) : false;
  const repsInvalid = form
    ? invalid(form.reps, 1000, true) ||
      (form.done && !parseDecimal(form.reps) && !form.set.durationSeconds && !form.set.distanceMeters)
    : false;
  const rirInvalid = form ? invalid(form.rir, 10, false) : false;

  const refresh = async (message: string) => {
    await workoutRepo.recalculateFinishedWorkout(workoutId);
    bumpDataVersion();
    await load();
    showToast(message, 'success');
  };

  const handleSaveSet = async () => {
    if (!form || loadInvalid || repsInvalid || rirInvalid) return;
    await workoutRepo.updateSet(
      form.set.id,
      setCorrection(form.set, {
        load: parseDecimal(form.load),
        unit: form.unit,
        reps: parseDecimal(form.reps),
        rir: parseDecimal(form.rir),
        done: form.done,
      }),
    );
    setForm(null);
    await refresh('Serie corregida. Se actualizaron el resumen y los récords.');
  };

  const handleDeleteSet = (target: SetForm) =>
    ask({
      title: `¿Eliminar ${target.title}?`,
      description: 'Se quitará de este entrenamiento y se recalcularán el volumen y los récords.',
      onConfirm: async () => {
        await workoutRepo.deleteSet(target.set.id);
        setForm(null);
        await refresh('Serie eliminada.');
      },
    });

  const handleDeleteWorkout = () =>
    ask({
      title: '¿Eliminar este entrenamiento?',
      description: `"${full.workout.title}" del ${formatShortDateEs(full.workout.startedAt)} desaparecerá del historial y de las gráficas, y se recalcularán tus récords.`,
      onConfirm: async () => {
        await workoutRepo.deleteFinishedWorkout(workoutId);
        bumpDataVersion();
        showToast('Entrenamiento eliminado.', 'info');
        popSubView();
      },
    });

  return (
    <div className="px-4 pt-safe pb-nav space-y-4 animate-tg-fade">
      <header className="flex items-center gap-3 pt-1">
        <button
          type="button"
          onClick={() => popSubView()}
          aria-label="Volver"
          className="h-11 w-11 shrink-0 rounded-[12px] bg-[#15181C] border border-[#292E35] flex items-center justify-center text-[#F5F7FA] cursor-pointer"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="min-w-0">
          <h1 className="text-[20px] font-black text-[#F5F7FA] truncate">{full.workout.title}</h1>
          <div className="flex items-center gap-3 text-[12px] text-[#98A2B3] tabular-nums">
            <span>{formatShortDateEs(full.workout.startedAt)}</span>
            {full.workout.summary && (
              <>
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  {formatDurationSeconds(full.workout.summary.durationSeconds)}
                </span>
                <span className="inline-flex items-center gap-1 text-[#C2FF47]">
                  <Flame className="h-3 w-3" />
                  {formatWeight(full.workout.summary.validVolumeKg, 0)} kg
                </span>
              </>
            )}
          </div>
        </div>
      </header>

      <p className="text-[12px] text-[#98A2B3]">
        {doneCount} de {allSets.length} series hechas
        {editable && allSets.length > 0 ? ' · Toca una serie para corregirla' : ''}
      </p>

      <FeltMuscles workoutId={workoutId} names={exMap} />

      <div className="space-y-3">
        {full.exercises.map((we) => (
          <Card key={we.id} className="space-y-2">
            <h2 className="text-[15px] font-bold text-[#F5F7FA]">
              {exMap.get(we.exerciseId)?.name ?? 'Ejercicio'}
            </h2>
            <div className="space-y-1">
              {we.sets.map((s, idx) => {
                const status = setStatus(s);
                const title = `Serie ${idx + 1}`;
                return (
                  <button
                    key={s.id}
                    type="button"
                    disabled={!editable}
                    onClick={() =>
                      setForm({
                        set: s,
                        title,
                        load: String(s.machineLevel ?? s.weightValue ?? ''),
                        unit: s.weightUnit ?? 'kg',
                        reps: String(s.reps ?? ''),
                        rir: String(s.rir ?? ''),
                        done: status.done,
                      })
                    }
                    className={`w-full min-h-11 flex items-center justify-between gap-2 rounded-[10px] px-3 py-2 text-[13px] text-left tabular-nums ${
                      editable ? 'cursor-pointer' : ''
                    } ${status.done ? 'bg-[#1D2126]' : 'border border-dashed border-[#292E35]'}`}
                  >
                    <span className="min-w-0">
                      <span className="text-[#98A2B3] font-bold">{title}</span>{' '}
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                          status.done ? 'text-[#C2FF47]' : 'text-[#FFB454]'
                        }`}
                      >
                        {status.done && <Check className="h-3 w-3" />}
                        {status.label}
                      </span>
                    </span>
                    <span
                      className={`flex items-center gap-2 text-right ${
                        status.done ? 'font-bold text-[#F5F7FA]' : 'text-[#98A2B3]'
                      }`}
                    >
                      {setLoadText(s)} × {s.reps ?? '—'}
                      {s.rir !== null ? ` (RIR ${s.rir})` : ''}
                      {editable && <Pencil className="h-3.5 w-3.5 shrink-0 text-[#667085]" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </Card>
        ))}
      </div>

      {editable && (
        <Button variant="danger" fullWidth onClick={handleDeleteWorkout}>
          <Trash2 className="h-4 w-4" />
          <span>Eliminar entrenamiento</span>
        </Button>
      )}

      <BottomSheet
        open={Boolean(form)}
        onClose={() => setForm(null)}
        title={form ? `Corregir ${form.title.toLowerCase()}` : undefined}
        subtitle="El resumen y los récords se recalculan al guardar"
        footer={
          <div className="flex gap-2.5">
            <Button variant="danger" size="lg" onClick={() => form && handleDeleteSet(form)}>
              <Trash2 className="h-4 w-4" />
              <span>Eliminar</span>
            </Button>
            <Button
              fullWidth
              size="lg"
              disabled={loadInvalid || repsInvalid || rirInvalid}
              onClick={() => void handleSaveSet()}
            >
              Guardar
            </Button>
          </div>
        }
      >
        {form && (
          <div className="space-y-3">
            <SegmentedControl
              value={form.done ? 'done' : 'pending'}
              onChange={(v) => setForm({ ...form, done: v === 'done' })}
              options={[
                { value: 'done', label: 'Hecha' },
                { value: 'pending', label: 'Sin hacer' },
              ]}
            />
            <Input
              label={
                form.set.machineLevel !== null
                  ? 'Nivel'
                  : form.set.loadType === 'assisted'
                    ? 'Ayuda'
                    : form.set.weightEntryMode === 'per_hand'
                      ? 'Peso por mano'
                      : form.set.weightEntryMode === 'per_side'
                        ? 'Peso por lado'
                        : 'Peso'
              }
              inputMode="decimal"
              value={form.load}
              onChange={(e) => setForm({ ...form, load: e.target.value })}
              error={loadInvalid ? 'Escribe un número, por ejemplo 22,5.' : undefined}
            />
            {form.set.machineLevel === null && (
              <SegmentedControl
                value={form.unit}
                onChange={(unit) => setForm({ ...form, unit })}
                options={[
                  { value: 'kg', label: 'kg' },
                  { value: 'lb', label: 'lb' },
                ]}
              />
            )}
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Repeticiones"
                inputMode="numeric"
                value={form.reps}
                onChange={(e) => setForm({ ...form, reps: e.target.value })}
                error={repsInvalid ? 'Escribe cuántas hiciste.' : undefined}
              />
              <Input
                label="RIR (opc.)"
                inputMode="decimal"
                value={form.rir}
                onChange={(e) => setForm({ ...form, rir: e.target.value })}
                error={rirInvalid ? 'Entre 0 y 10.' : undefined}
              />
            </div>
          </div>
        )}
      </BottomSheet>
      {dialog}
    </div>
  );
};
