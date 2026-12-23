import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { db } from '@/persistence/db';
import { ensureSeededDatabase } from '@/persistence/seedData';
import { catalogRepo } from '@/repositories/catalogRepo';
import { ExerciseLibraryScreen } from '@/screens/ExerciseLibraryScreen';
import { MuscleMapScreen } from '@/screens/MuscleMapScreen';
import { useAppStore } from '@/state/useAppStore';

const chip = (name: string) => screen.getAllByRole('button', { name }).find((b) => b.tagName === 'BUTTON' && b.hasAttribute('aria-pressed'))!;
const count = () => Number(/\((\d+)\)/.exec(screen.getByText(/Ver ejercicios asociados/).textContent!)![1]);

describe('Selección de varios músculos', () => {
  beforeEach(async () => {
    await ensureSeededDatabase();
    useAppStore.getState().clearSubViews();
  });

  it('el mapa suma músculos, no tapa el cuerpo con la ficha y permite quitarlos', async () => {
    const { container } = render(<MuscleMapScreen />);
    expect(screen.getByText(/Elige uno o varios músculos/)).toBeInTheDocument();
    const tap = (id: string) => fireEvent.click(container.querySelector(`[data-region="${id}"]`)!);

    tap('pectoral_mayor');
    await waitFor(() => expect(count()).toBeGreaterThan(0));
    const chest = count();
    tap('biceps');
    await waitFor(() => expect(count()).toBeGreaterThan(chest));
    const both = count();
    expect(screen.getByText('2 músculos elegidos')).toBeInTheDocument();
    expect(container.querySelectorAll('[data-region][aria-pressed="true"]')).toHaveLength(2);
    expect(screen.queryByRole('dialog')).toBeNull();

    tap('pectoral_mayor');
    await waitFor(() => expect(count()).toBe(both - chest));
    tap('biceps');
    expect(screen.getByText(/Elige uno o varios músculos/)).toBeInTheDocument();
  });

  it('una sesión que trabajó los dos músculos cuenta una sola vez', async () => {
    const muscles = await catalogRepo.listMuscles(), all = await catalogRepo.listExercises();
    const first = (slug: string) => all.find((e) => e.primaryMuscleId === muscles.find((m) => m.slug === slug)!.id)!;
    const now = new Date().toISOString(), base = { version: 1, createdAt: now, updatedAt: now, deletedAt: null };
    await db.workouts.put({ ...base, id: 'w1', title: 'Prueba', status: 'finished', startedAt: now, finishedAt: now } as never);
    for (const [i, slug] of ['pecho', 'biceps'].entries()) {
      await db.workoutExercises.put({ ...base, id: `we${i}`, workoutId: 'w1', exerciseId: first(slug).id, position: i } as never);
      await db.workoutSets.put({ ...base, id: `s${i}`, workoutExerciseId: `we${i}`, position: 0, setType: 'normal', completed: true, reps: 10, weightKg: 20 } as never);
    }
    render(<MuscleMapScreen initialRegions={['pectoral_mayor', 'biceps']} />);
    await screen.findByText('2 series (7d)');
    expect(screen.getByText('Sesiones totales').parentElement!.parentElement).toHaveTextContent(/Sesiones totales1$/);
  });

  it('tocar un ejercicio abre ese ejercicio y al volver se conserva la combinación', async () => {
    render(<MuscleMapScreen initialRegions={['pectoral_mayor', 'biceps']} />);
    await waitFor(() => expect(count()).toBeGreaterThan(1));
    fireEvent.click(screen.getByText(/Ver ejercicios asociados/));
    const dialog = await screen.findByRole('dialog');
    const item = within(dialog).getAllByRole('button').find((b) => b.querySelector('span')?.textContent?.includes('Press'))!;
    const name = item.textContent!;
    fireEvent.click(item);
    const view = useAppStore.getState().subView;
    if (view.type !== 'exercise-library') throw new Error('no abrió la biblioteca');
    const opened = (await catalogRepo.listExercises()).find((e) => e.id === view.initialExerciseId);
    expect(opened?.name).toBe(name);
    expect(view.initialMuscleIds?.length).toBeGreaterThan(1);
    useAppStore.getState().popSubView();
    expect(useAppStore.getState().subView).toEqual({ type: 'muscle-map', initialRegions: ['pectoral_mayor', 'biceps'] });
  });

  it('la biblioteca combina filtros de músculo y «Todos los músculos» los limpia', async () => {
    const muscles = await catalogRepo.listMuscles(), all = await catalogRepo.listExercises();
    const id = (slug: string) => muscles.find((m) => m.slug === slug)!.id, total = (...s: string[]) => all.filter((e) => s.map(id).includes(e.primaryMuscleId ?? '')).length;
    const label = (slug: string) => muscles.find((m) => m.slug === slug)!.name;
    render(<ExerciseLibraryScreen />);
    const shown = (n: number) => waitFor(() => expect(screen.getByText(`${n} ejercicios disponibles sin internet`)).toBeInTheDocument());
    await shown(all.length);
    fireEvent.click(chip(label('pecho')));
    await shown(total('pecho'));
    fireEvent.click(chip(label('biceps')));
    await shown(total('pecho', 'biceps'));
    fireEvent.click(chip('Todos los músculos'));
    await shown(all.length);
  });
});
