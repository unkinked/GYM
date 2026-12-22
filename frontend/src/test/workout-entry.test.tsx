import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WeightPickerSheet } from '@/components/WeightPickerSheet';
import { CoachAI } from '@/components/TrueCoach';
import { SetNumberInput } from '@/components/SetNumberInput';
import { db } from '@/persistence/db';
import { ensureSeededDatabase, SEED_IDS } from '@/persistence/seedData';
import { catalogRepo } from '@/repositories/catalogRepo';
import { profileRepo } from '@/repositories/profileRepo';
import { workoutRepo } from '@/repositories/workoutRepo';
import { apiClient } from '@/services/apiClient';
import { readCoachContext, sessionAdvice } from '@/services/coach';
import { planNextSession } from '@shared/logic/progression';
import { useWorkoutStore } from '@/state/useWorkoutStore';
import { describeDifferences, recordLabel } from '@/utils/syncLabels';

const NO_FEELINGS = { energy: null, fatigue: null, difficulty: null, notes: null };

beforeEach(async () => {
  await db.delete();
  await db.open();
  localStorage.clear();
  await ensureSeededDatabase();
  useWorkoutStore.setState({ activeWorkout: null, currentExerciseIndex: 0, restTimer: null, lastUndo: null });
});

const pulldown = async () => {
  const machine = (await db.machines.get('42000000-0000-4000-8000-000000000004'))!;
  return (await db.exercises.get(machine.exerciseId!))!;
};
async function withSet(exerciseId: string) {
  const w = await workoutRepo.startWorkout({ title: 'T' });
  const we = await workoutRepo.addExerciseToWorkout(w.workout.id, exerciseId, 0);
  return { workoutId: w.workout.id, weId: we.id, setId: we.sets[0].id };
}

describe('Polea por agarradera', () => {
  it('trae los 20 pesos de la etiqueta y también llega a quien ya tenía la app', async () => {
    const scale = (await db.weightScales.get(SEED_IDS.scales.kgPerHandle))!;
    expect(scale.values).toHaveLength(20);
    expect([scale.values[0], scale.values[6], scale.values[19]]).toEqual([1.25, 16.25, 48.75]);

    await db.weightScales.delete(scale.id);
    await db.machines.delete('42000000-0000-4000-8000-000000000004');
    await ensureSeededDatabase();
    expect(await db.weightScales.get(scale.id)).toBeDefined();
    expect(await db.machines.get('42000000-0000-4000-8000-000000000004')).toBeDefined();
  });

  it('elegir 16,25 kg en un jalón conserva el tipo de carga, así que el historial sigue unido', async () => {
    const ex = await pulldown();
    const { setId } = await withSet(ex.id);
    const set = (await db.workoutSets.get(setId))!;
    const onConfirm = vi.fn();
    render(
      <WeightPickerSheet open onClose={() => {}} exerciseName={ex.name} exerciseId={ex.id}
        initialValue={null} initialUnit="kg" initialLoadType={set.loadType} initialEntryMode={set.weightEntryMode} onConfirm={onConfirm} />,
    );
    fireEvent.click(await screen.findByText('16.25 KG'));
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ weightValue: 16.25, weightUnit: 'kg', loadType: set.loadType });
  });
});

describe('Entrenador en polea', () => {
  it('conoce la siguiente placa real de la columna y no propone peso si no sabe qué máquina es', async () => {
    const ex = await pulldown();
    const machineId = '42000000-0000-4000-8000-000000000004';
    const first = await withSet(ex.id);
    await workoutRepo.updateCoachEntry(first.weId, { machineId });
    await workoutRepo.updateSet(first.setId, { weightValue: 16.25, weightUnit: 'kg', reps: 10, rir: 2, completed: true });
    await workoutRepo.finishWorkout(first.workoutId, NO_FEELINGS);
    const second = await withSet(ex.id);
    const advice = async (id: string | null) => {
      await workoutRepo.updateCoachEntry(second.weId, { machineId: id });
      const { workout, exercises: [entry] } = (await workoutRepo.getActiveWorkout())!;
      const { input } = await readCoachContext(workout, entry);
      const full = { ...input!, target: { sets: 1, repsMin: 8, repsMax: 10, rirTarget: 1 } };
      return sessionAdvice(planNextSession(full), entry.sets[0], full);
    };
    // Tope de repeticiones con margen: la placa siguiente a 16,25 es 18,75 (+15 %), así que antes propone más repeticiones
    const known = await advice(machineId);
    expect(known.load).toEqual({ weightValue: 16.25, weightUnit: 'kg' });
    expect(known.why).toMatch(/Siguiente valor disponible: 18\.75 kg/);
    expect((await advice(null)).load).toBeUndefined();
  });
});

describe('Selector de peso', () => {
  const open = (props: Partial<React.ComponentProps<typeof WeightPickerSheet>>) => {
    const onConfirm = vi.fn();
    render(
      <WeightPickerSheet open onClose={() => {}} exerciseName="Prueba" initialValue={null} initialUnit="kg"
        initialLoadType="barbell" initialEntryMode="total" onConfirm={onConfirm} {...props} />,
    );
    return onConfirm;
  };

  it('barra: «Usar» guarda el peso escrito sin tener que calcular discos antes', async () => {
    const onConfirm = open({});
    await screen.findByText(/Usar 20 kg/);
    fireEvent.change(screen.getByLabelText(/Peso total deseado/), { target: { value: '62,5' } });
    fireEvent.click(await screen.findByText(/Usar 62\.5 kg/));
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ weightValue: 62.5, loadType: 'barbell' });
  });

  it('avisa si el total no se puede armar y convierte al cambiar de unidad', async () => {
    open({ initialValue: 100 });
    await screen.findByText(/Usar 100 kg/);
    fireEvent.click(screen.getByText('LB'));
    expect(screen.getByLabelText(/Peso total deseado/)).toHaveValue('220.46');
    expect(await screen.findByRole('alert')).toHaveTextContent(/no se llega/);
  });

  it('directo: no admite pesos negativos ni imposibles', async () => {
    const onConfirm = open({ initialLoadType: 'external' });
    const input = await screen.findByLabelText('Peso (kg)');
    for (const value of ['-5', '99999', 'abc']) {
      fireEvent.change(input, { target: { value } });
      expect(screen.getByText('Aplicar peso').closest('button')).toBeDisabled();
    }
    fireEvent.change(input, { target: { value: '16,25' } });
    fireEvent.click(screen.getByText('Aplicar peso'));
    expect(onConfirm.mock.calls[0][0].weightValue).toBe(16.25);
  });
});

describe('Registro de series', () => {
  it('teclear deprisa guarda el último valor y un número imposible no se guarda', async () => {
    const onSave = vi.fn();
    render(<SetNumberInput label="Repeticiones serie 1" value={null} max={500} integer onSave={onSave} />);
    const input = screen.getByLabelText('Repeticiones serie 1');
    fireEvent.focus(input);
    for (const value of ['1', '12']) fireEvent.change(input, { target: { value } });
    expect(input).toHaveValue('12');
    fireEvent.blur(input);
    expect(onSave.mock.calls).toEqual([[12]]);
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '9999' } });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    fireEvent.blur(input);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('dos guardados casi simultáneos de la misma serie no se pisan', async () => {
    const { setId } = await withSet((await pulldown()).id);
    await Promise.all([
      workoutRepo.updateSet(setId, { reps: 12 }),
      workoutRepo.updateSet(setId, { weightValue: 16.25, weightUnit: 'kg' }),
      workoutRepo.updateSet(setId, { completed: true }),
    ]);
    expect(await db.workoutSets.get(setId)).toMatchObject({ reps: 12, weightValue: 16.25, completed: true });
  });

  it('pulsar dos veces Comenzar o Finalizar no duplica nada', async () => {
    const [a, b] = await Promise.all([workoutRepo.startWorkout({ title: 'A' }), workoutRepo.startWorkout({ title: 'B' })]);
    expect(b.workout.id).toBe(a.workout.id);
    const we = await workoutRepo.addExerciseToWorkout(a.workout.id, (await pulldown()).id, 0);
    await workoutRepo.updateSet(we.sets[0].id, { weightValue: 20, weightUnit: 'kg', reps: 10, completed: true });
    await workoutRepo.finishWorkout(a.workout.id, NO_FEELINGS);
    const records = await db.personalRecords.count();
    await workoutRepo.finishWorkout(a.workout.id, NO_FEELINGS);
    expect(await db.personalRecords.count()).toBe(records);
    expect(await workoutRepo.listFinishedWorkouts()).toHaveLength(1);
  });

  it('parar por molestias conserva las series hechas y se puede deshacer', async () => {
    const { weId, setId } = await withSet((await pulldown()).id);
    await workoutRepo.addSet(weId);
    await workoutRepo.updateSet(setId, { weightValue: 20, weightUnit: 'kg', reps: 10, completed: true });
    const store = useWorkoutStore.getState();
    await store.reloadActiveWorkout();
    const before = useWorkoutStore.getState().activeWorkout!.exercises[0].sets.length;
    await store.stopExerciseForDiscomfort(weId);
    const after = useWorkoutStore.getState().activeWorkout!.exercises[0];
    expect(after.sets.map((s) => s.id)).toEqual([setId]);
    expect(after.discomfort).toBe(true);
    await useWorkoutStore.getState().lastUndo!.undo();
    expect(useWorkoutStore.getState().activeWorkout!.exercises[0].sets).toHaveLength(before);
  });

  it('borrar un dato del perfil lo deja vacío y no enviarlo lo conserva', async () => {
    await profileRepo.saveProfile({ name: 'Ana', heightCm: 170, targetWeightKg: 60 } as never);
    await profileRepo.saveProfile({ targetWeightKg: null } as never);
    expect(await profileRepo.getProfile()).toMatchObject({ name: 'Ana', heightCm: 170, targetWeightKg: null });
  });
});

describe('Mensajes que se entienden', () => {
  it('la app dice por qué Groq no respondió', async () => {
    vi.spyOn(apiClient, 'coachStatus').mockResolvedValue({ enabled: true, configured: true, available: true, consent: true });
    vi.spyOn(apiClient, 'explainCoach').mockResolvedValue({ source: 'local', explanation: 'Texto local', fallbackReason: 'invalid_key' });
    try {
      render(<CoachAI advice={{ title: 'Repetir', why: 'Prueba', request: { kind: 'next_set', action: 'REPEAT', codes: ['WITHIN_RANGE'], uncertainty: 'low' } }} />);
      fireEvent.click(screen.getByText(/Consultar disponibilidad/));
      fireEvent.click(await screen.findByText(/Explicar esta sugerencia/));
      await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/rechazó la clave.*Texto local/));
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('un conflicto muestra los dos valores con nombre, no un identificador', async () => {
    expect(recordLabel('workout-sets', { weightValue: 16.25, weightUnit: 'kg', reps: 10 })).toBe('Serie · 16.25 kg × 10');
    expect(describeDifferences({ id: 'x', version: 3, reps: 10, foo: 1 }, { id: 'x', version: 4, reps: 8, foo: 2 }))
      .toEqual({ fields: [{ label: 'Repeticiones', phone: '10', pc: '8' }], others: 1 });
  });

  it('el catálogo sigue teniendo el jalón al pecho', async () => {
    expect((await catalogRepo.listExercises()).some((e) => /jal[oó]n al pecho/i.test(e.name))).toBe(true);
  });
});
