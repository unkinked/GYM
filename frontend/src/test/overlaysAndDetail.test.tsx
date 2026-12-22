import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, act } from '@testing-library/react';
import { useConfirm } from '@/components/useConfirm';
import { BottomSheet } from '@/design-system/BottomSheet';
import { db } from '@/persistence/db';
import { ensureSeededDatabase, installPersonalRoutineTemplate } from '@/persistence/seedData';
import { workoutRepo } from '@/repositories/workoutRepo';
import { profileRepo } from '@/repositories/profileRepo';
import { ProfileScreen } from '@/screens/ProfileScreen';
import { WorkoutDetailScreen } from '@/screens/WorkoutDetailScreen';
import { useAppStore } from '@/state/useAppStore';
import { closeTopOverlay } from '@/utils/overlays';

const back = () => {
  let handled = false;
  act(() => {
    handled = closeTopOverlay();
  });
  return handled;
};

describe('Botón Atrás y confirmaciones', () => {
  it('cierra primero la capa superior y sólo después deja actuar a la navegación', () => {
    const onConfirm = vi.fn();
    const Demo = () => {
      const [open, setOpen] = useState(true);
      const { ask, dialog } = useConfirm();
      return (
        <>
          <BottomSheet open={open} onClose={() => setOpen(false)} title="Hoja">
            <button type="button" onClick={() => ask({ title: '¿Borrar?', description: 'x', onConfirm })}>
              Borrar
            </button>
          </BottomSheet>
          {dialog}
        </>
      );
    };
    render(<Demo />);
    fireEvent.click(screen.getByText('Borrar'));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();

    expect(back()).toBe(true);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    expect(back()).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(back()).toBe(false);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('una hoja sin título (sin botón Cerrar) también se cierra', () => {
    const onClose = vi.fn();
    render(<BottomSheet open onClose={onClose}>contenido</BottomSheet>);
    expect(back()).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('Editar perfil', () => {
  it('una sincronización no pisa lo escrito y vaciar nombre y altura los borra', async () => {
    await db.delete();
    await db.open();
    await ensureSeededDatabase();
    await profileRepo.saveProfile({ name: 'Prueba', heightCm: 170 });
    await useAppStore.getState().refreshProfile();
    render(<ProfileScreen />);
    fireEvent.click(screen.getByRole('button', { name: /Editar/i }));
    const [name, height] = screen.getAllByRole('textbox') as HTMLInputElement[];
    expect([name.value, height.value]).toEqual(['Prueba', '170']);
    fireEvent.change(name, { target: { value: '' } });
    fireEvent.change(height, { target: { value: '' } });
    await act(() => useAppStore.getState().refreshProfile());
    expect([name.value, height.value]).toEqual(['', '']);
    fireEvent.click(screen.getByRole('button', { name: /Guardar/i }));
    await waitFor(async () => expect(await profileRepo.getProfile()).toMatchObject({ name: null, heightCm: null }));
  });
});

describe('Detalle de un entrenamiento terminado', () => {
  let workoutId: string;
  beforeEach(async () => {
    await db.delete();
    await db.open();
    localStorage.clear();
    await ensureSeededDatabase();
    await installPersonalRoutineTemplate();
    const exercise = (await db.exercises.toArray()).find((e) => e.loadType === 'cable')!;
    const started = await workoutRepo.startWorkout({ title: 'Espalda', routineDayId: null, routineExercises: [] });
    workoutId = started.workout.id;
    await workoutRepo.addExerciseToWorkout(workoutId, exercise.id, 0);
    const [first] = (await workoutRepo.getWorkoutFull(workoutId))!.exercises[0].sets;
    await workoutRepo.updateSet(first.id, { weightValue: 16, weightUnit: 'kg', reps: 10, completed: true });
    await workoutRepo.finishWorkout(workoutId, { energy: null, fatigue: null, difficulty: null, notes: null });
  });

  it('corrige una serie y recalcula el volumen', async () => {
    render(<WorkoutDetailScreen workoutId={workoutId} />);
    fireEvent.click(await screen.findByRole('button', { name: /Serie 1 Hecha/i }));
    fireEvent.change(screen.getByLabelText('Peso'), { target: { value: '18,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(async () =>
      expect((await db.workouts.get(workoutId))?.summary?.validVolumeKg).toBe(185),
    );
    expect(await screen.findByText(/18\.5 kg/)).toBeInTheDocument();
  });

  it('eliminar pide confirmación y sincroniza el borrado', async () => {
    render(<WorkoutDetailScreen workoutId={workoutId} />);
    fireEvent.click(await screen.findByRole('button', { name: /Eliminar entrenamiento/i }));
    expect((await db.workouts.get(workoutId))?.deletedAt).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    await waitFor(async () => expect((await db.workouts.get(workoutId))?.deletedAt).toBeTruthy());
    await waitFor(async () =>
      expect((await db.syncOutbox.where('entityId').equals(workoutId).toArray()).some((o) => o.op === 'delete')).toBe(true),
    );
  });
});
