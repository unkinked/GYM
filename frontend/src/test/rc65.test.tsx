import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AccountSignIn } from '@/components/AccountSignIn';
import { ApiClientError, apiClient } from '@/services/apiClient';
import { useAppStore } from '@/state/useAppStore';
import { OnboardingScreen } from '@/screens/OnboardingScreen';
import { ExerciseSwapSheet } from '@/components/ExerciseSwapSheet';
import { CutPlanCard } from '@/components/CutPlanCard';
import { FeltMuscles, SensationSheet } from '@/components/SensationSheet';
import { FeedbackSheet } from '@/components/FeedbackSheet';
import { AppRouter } from '@/navigation/AppRouter';
import { db } from '@/persistence/db';
import { ensureSeededDatabase, installPersonalRoutineTemplate, SEED_IDS } from '@/persistence/seedData';
import { profileRepo } from '@/repositories/profileRepo';
import { routineRepo } from '@/repositories/routineRepo';
import { sensationRepo } from '@/repositories/sensationRepo';
import { workoutRepo } from '@/repositories/workoutRepo';
import { advisorInput, readCoachContext } from '@/services/coach';
import { planLoad } from '@shared/logic/load-advisor';

beforeEach(async () => {
  await db.delete();
  await db.open();
  localStorage.clear();
  await ensureSeededDatabase();
});

async function start(weekday = 1) {
  const routine = await installPersonalRoutineTemplate();
  const day = (await routineRepo.getRoutineFull(routine.id))!.days.find((d) => d.weekday === weekday)!;
  return workoutRepo.startWorkout({ title: day.name, routineDayId: day.id, routineExercises: day.exercises, applyRotation: false });
}

it('guarda los músculos sentidos, con molestia bloquea subir peso y se ven en el resumen', async () => {
  const full = await start();
  const entry = full.exercises[0];
  await workoutRepo.updateSet(entry.sets[0].id, { weightValue: 20, weightUnit: 'kg', reps: 10, completed: true });
  const now = (await workoutRepo.getActiveWorkout())!.exercises[0];
  const onSaved = vi.fn();
  render(<SensationSheet entry={now} exerciseName="Press" workoutId={full.workout.id} primarySlug="pecho" onClose={() => {}} onSaved={onSaved} />);
  expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Ahora no' })).toBeEnabled();
  const region = document.querySelector('[role="dialog"] svg [role="button"]') ?? document.querySelector('[role="dialog"] svg path[class*="cursor"]');
  expect(region).not.toBeNull();
  fireEvent.click(region!);
  fireEvent.click(await screen.findByRole('button', { name: '5' }));
  fireEvent.click(screen.getByRole('button', { name: 'Molestia o dolor' }));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(true));
  const [saved] = await sensationRepo.listForWorkout(full.workout.id);
  expect(saved).toMatchObject({ workoutExerciseId: entry.id, weightValue: 20, reps: 10, setNumber: 1, zones: [{ side: 'both', sensation: 'discomfort', intensity: 5 }] });
  expect((await db.syncOutbox.where('entityId').equals(saved.id).toArray())[0].entity).toBe('sensation-reports');
  expect((await db.workoutExercises.get(entry.id))!.discomfort).toBe(true);
  render(<FeltMuscles workoutId={full.workout.id} names={new Map([[entry.exerciseId, { name: 'Press' }]])} />);
  expect(await screen.findByText(/5\/5 \(molestia\)/)).toBeInTheDocument();
});

it('cambiar de ejercicio exige explicarlo y confirmarlo', async () => {
  await start();
  const onSelect = vi.fn();
  render(<ExerciseSwapSheet open onClose={() => {}} exerciseId={SEED_IDS.exercises.pressPlanoBarra} exerciseName="Press plano" onSelectSubstitute={onSelect} onStopForDiscomfort={() => {}} />);
  expect(screen.getByText(/Mejor mantén tus ejercicios/)).toBeInTheDocument();
  fireEvent.click(screen.getByText('Equipo ocupado'));
  const next = await screen.findByRole('button', { name: 'Ver alternativas' });
  expect(next).toBeDisabled();
  fireEvent.change(screen.getByLabelText('¿Qué sientes al hacerlo?'), { target: { value: 'Nada raro' } });
  fireEvent.change(screen.getByLabelText('¿Por qué lo vas a cambiar?'), { target: { value: 'Hay fila' } });
  expect(next).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Masa muscular' }));
  fireEvent.click(next);
  fireEvent.click((await screen.findAllByRole('button', { name: /^Elegir / }))[0]);
  expect(onSelect).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: 'Sí, cambiar' }));
  expect(onSelect).toHaveBeenCalledTimes(1);
  expect(onSelect.mock.calls[0][1]).toMatch(/Siente: Nada raro\. Por qué: Hay fila\. Enfoque: Masa muscular/);
});

it('la definición se fija por peso y sólo empieza cuando la persona confirma', async () => {
  await profileRepo.savePhase({ type: 'volumen', name: 'Volumen', startDate: '2026-01-01', endDate: null, targetWeightKg: null, notes: null });
  const view = render(<CutPlanCard phases={await profileRepo.listPhases()} weightKg={70.5} onChanged={() => {}} />);
  fireEvent.change(screen.getByLabelText(/Peso para empezar definición/), { target: { value: '86' } });
  fireEvent.click(screen.getByText('Guardar peso'));
  await waitFor(async () => expect((await profileRepo.listPhases())[0].targetWeightKg).toBe(86));
  view.rerender(<CutPlanCard phases={await profileRepo.listPhases()} weightKg={70.5} onChanged={() => {}} />);
  expect(screen.getByText(/faltan 15[.,]5 kg/)).toBeInTheDocument();
  fireEvent.click(screen.getByText('Empezar hoy'));
  expect(await profileRepo.listPhases()).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Empezar' }));
  await waitFor(async () => expect((await profileRepo.listPhases()).map((p) => p.type)).toEqual(['definicion', 'volumen']));
  expect((await profileRepo.listPhases())[1].endDate).not.toBeNull();
});

it('la barra inferior se oculta con el teclado y vuelve al cerrarlo', async () => {
  const height = window.innerHeight;
  const resize = (h: number) => { Object.defineProperty(window, 'innerHeight', { value: h, configurable: true }); fireEvent(window, new Event('resize')); };
  const view = render(<><AppRouter /><input aria-label="peso" /></>);
  expect(screen.getByRole('navigation', { name: 'Navegación principal' })).toHaveClass('tg-hide-with-keyboard');
  screen.getByLabelText('peso').focus();
  resize(height - 300);
  expect(document.documentElement).toHaveAttribute('data-keyboard');
  resize(height);
  expect(document.documentElement).not.toHaveAttribute('data-keyboard');
  view.unmount();
});

it('en una máquina sin elegir también recomienda la semana siguiente a partir del peso anterior', async () => {
  const full = await start(3);
  const machine = [];
  for (const e of full.exercises) if ((await db.exercises.get(e.exerciseId))?.loadType === 'machine_weight') machine.push(e);
  const entry = machine[0];
  expect(entry).toBeDefined();
  for (const set of entry.sets) await workoutRepo.updateSet(set.id, { weightValue: 160, weightUnit: 'lb', reps: 30, completed: true });
  await db.workouts.update(full.workout.id, { startedAt: new Date(Date.now() - 7 * 86_400_000).toISOString() });
  await workoutRepo.finishWorkout(full.workout.id, { energy: null, fatigue: null, difficulty: null, notes: null });
  const again = await start(3);
  const e2 = again.exercises.find((e) => e.exerciseId === entry.exerciseId)!;
  const ctx = await readCoachContext(again.workout, e2);
  const plan = planLoad(advisorInput(ctx.input!, e2.sets, again.workout.startedAt))!;
  expect(plan).toMatchObject({ stage: 'start', advice: { move: 'subir', weightUnit: 'lb', weightValue: 170 } });
});

it('una sugerencia queda en cola para el PC', async () => {
  render(<FeedbackSheet open onClose={() => {}} />);
  fireEvent.change(screen.getByLabelText('Tu sugerencia'), { target: { value: 'Botones más grandes' } });
  fireEvent.click(screen.getByText('Enviar'));
  await waitFor(async () => expect((await db.syncOutbox.where('entity').equals('app-feedback').toArray())[0]?.data).toMatchObject({ category: 'idea', body: 'Botones más grandes' }));
});

const INFO = { serverId: 's1', name: 'PC', version: '1.2.0', tls: null } as never;
const NOTHING = { workouts: 0, sets: 0, reps: 0, routines: 0, activeRoutine: null, bodyMeasurements: 0, firstWorkoutAt: null, lastWorkoutAt: null, mediaAvailable: 0, mediaBytes: 0 } as never;

it('inicia sesión con usuario y contraseña, y un error deja reintentar', async () => {
  await useAppStore.getState().updateSettings({ serverUrl: 'https://pc.ejemplo.ts.net/api/v1' });
  vi.spyOn(apiClient, 'probeServerInfo').mockResolvedValue(INFO);
  const signIn = vi.spyOn(apiClient, 'signIn').mockRejectedValueOnce(new ApiClientError(401, 'UNAUTHORIZED', 'Usuario o contraseña incorrectos')).mockResolvedValue({} as never);
  const done = vi.fn();
  render(<AccountSignIn onSignedIn={done} />);
  const button = screen.getByRole('button', { name: 'Iniciar sesión' });
  expect(button).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Usuario'), { target: { value: ' ana ' } });
  fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'clave-de-prueba' } });
  expect(screen.getByLabelText('Contraseña')).toHaveAttribute('type', 'password');
  fireEvent.click(button);
  expect(await screen.findByRole('alert')).toHaveTextContent('Usuario o contraseña incorrectos');
  expect(done).not.toHaveBeenCalled();
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  await waitFor(() => expect(done).toHaveBeenCalledTimes(1));
  expect(signIn).toHaveBeenLastCalledWith(expect.objectContaining({ username: 'ana', password: 'clave-de-prueba' }));
  expect(screen.getByLabelText('Contraseña')).toHaveValue('');
  vi.restoreAllMocks();
});

it('en una instalación nueva, una cuenta sin historial va directa al perfil', async () => {
  await useAppStore.getState().updateSettings({ serverUrl: 'https://pc.ejemplo.ts.net/api/v1' });
  vi.spyOn(apiClient, 'probeServerInfo').mockResolvedValue(INFO);
  vi.spyOn(apiClient, 'signIn').mockResolvedValue({} as never);
  vi.spyOn(apiClient, 'getInitialSyncSummary').mockResolvedValue(NOTHING);
  render(<OnboardingScreen onCompleted={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Iniciar sesión' }));
  fireEvent.change(await screen.findByLabelText('Usuario'), { target: { value: 'ana' } });
  fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'clave-de-prueba' } });
  fireEvent.click(screen.getByRole('button', { name: 'Iniciar sesión' }));
  expect(await screen.findByText('Confirmar perfil')).toBeInTheDocument();
  vi.restoreAllMocks();
});
