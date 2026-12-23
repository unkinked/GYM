import { beforeEach, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { db } from '@/persistence/db';
import { ensureSeededDatabase, installPersonalRoutineTemplate } from '@/persistence/seedData';
import { routineRepo } from '@/repositories/routineRepo';
import { workoutRepo } from '@/repositories/workoutRepo';
import { nextAdvice, readCoachContext } from '@/services/coach';
import { LiveCoach, CoachReport } from '@/components/TrueCoach';
import { useWorkoutStore } from '@/state/useWorkoutStore';

beforeEach(async () => {
  await db.delete();
  await db.open();
  localStorage.clear();
  await ensureSeededDatabase();
});
async function monday() {
  const routine = await installPersonalRoutineTemplate();
  const full = await routineRepo.getRoutineFull(routine.id);
  const day = full!.days.find(d => d.weekday === 1)!;
  return workoutRepo.startWorkout({title:day.name,routineDayId:day.id,routineExercises:day.exercises,applyRotation:false});
}

it('solo aplica la carga por mano tras aceptar y no marca la serie como hecha', async () => {
  const full = await monday();
  const [first, second] = full.exercises[0].sets;
  expect(first.rir).toBeNull();
  await workoutRepo.updateSet(first.id,{weightValue:24,weightUnit:'kg',reps:10,completed:true});
  const recovered = (await workoutRepo.getActiveWorkout())!;
  useWorkoutStore.setState({activeWorkout:recovered});
  render(<LiveCoach w={recovered.workout} entry={recovered.exercises[0]} />);
  const apply = await screen.findByRole('button',{name:/Aplicar peso a la serie 2/});
  expect(screen.getByText(/24 kg por mano/)).toBeInTheDocument();
  expect((await db.workoutSets.get(second.id))!.weightValue).toBeNull();
  fireEvent.click(apply);
  await waitFor(async () => expect(await db.workoutSets.get(second.id)).toMatchObject({weightValue:24,effectiveLoadKg:48,completed:false,rir:null}));
  fireEvent.click(screen.getByRole('button',{name:'2'}));
  await waitFor(async () => expect((await db.workoutSets.get(first.id))!.rir).toBe(2));
});
it('baja al escalón en libras tras un intento fallido y bloquea propuestas ante molestias', async () => {
  const {workout, exercises:[entry]} = await monday();
  const {input} = await readCoachContext(workout,entry);
  const [first,next] = entry.sets;
  const advice = nextAdvice({...input!,scale:{unit:'lb',values:[40,55,70]}},
    [{...first,completed:false,setType:'failed_attempt',weightUnit:'lb',weightValue:70,weightKg:31.7515}],next);
  expect(advice.load).toEqual({weightUnit:'lb',weightValue:55});
  await workoutRepo.updateCoachEntry(entry.id,{discomfort:true});
  const saved = (await workoutRepo.getActiveWorkout())!;
  expect(await readCoachContext(workout,saved.exercises[0])).toMatchObject({blocked:true,suggestion:null});
});
it('muestra el plan al terminar y excluye días ligeros del historial normal', async () => {
  const full = await monday();
  const e = full.exercises[0];
  await workoutRepo.updateSet(e.sets[0].id,{weightValue:22,weightUnit:'kg',reps:10,completed:true});
  await workoutRepo.finishWorkout(full.workout.id,{energy:null,fatigue:null,difficulty:null,notes:null});
  const saved = (await workoutRepo.getWorkoutFull(full.workout.id))!;
  render(<CoachReport full={saved} names={new Map([[e.exerciseId,{name:'Press de prueba'}]])} />);
  expect(await screen.findByText(/22 kg por mano/)).toBeInTheDocument();
  const light = await workoutRepo.startWorkout({title:'Viernes ligero'});
  expect(await workoutRepo.getPreviousExerciseSets(e.exerciseId,light.workout.id)).toEqual([]);
});
import { vi } from 'vitest';
import { apiClient } from '@/services/apiClient';
import { coachStatus } from '@/services/coachAi';
import { CoachChat, clearConversation } from '@/components/CoachChat';

it('entrenador abierto: pide permiso, responde cualquier pregunta y deja retirarlo', async () => {
  coachStatus.forget();
  clearConversation();
  const status = vi.spyOn(apiClient,'coachStatus').mockImplementation(async consent => ({
    enabled:true, configured:true, available:!!consent, consent:!!consent, training:!!consent,
  }));
  const ask = vi.spyOn(apiClient,'askCoach').mockRejectedValueOnce(new Error('sin red')).mockResolvedValue({answer:'Come algo ligero antes.',fallbackReason:null});
  try {
    render(<CoachChat open onClose={() => {}} exercise="Sentadilla"/>);
    fireEvent.click(await screen.findByText('Permitir y empezar'));
    const box = await screen.findByLabelText('Tu pregunta');
    fireEvent.change(box,{target:{value:'¿Qué como antes de entrenar?'}});
    fireEvent.click(screen.getByText('Enviar'));
    // Si falla, la pregunta no se pierde
    expect(await screen.findByText(/No se pudo hablar con el PC/)).toBeInTheDocument();
    expect(box).toHaveValue('¿Qué como antes de entrenar?');
    fireEvent.click(screen.getByText('Enviar'));
    expect(await screen.findByText('Come algo ligero antes.')).toBeInTheDocument();
    expect(ask).toHaveBeenLastCalledWith([{role:'user',content:'¿Qué como antes de entrenar?'}],'Sentadilla');
    fireEvent.click(screen.getByText('Retirar permiso de Groq'));
    expect(await screen.findByText('Permiso retirado.')).toBeInTheDocument();
    expect(status).toHaveBeenLastCalledWith(false);
  } finally { vi.restoreAllMocks(); coachStatus.forget(); clearConversation(); }
});

it('tras cada serie muestra la recomendación de Groq y, sin él, la del teléfono', async () => {
  const full = await monday();
  const entry = full.exercises[0];
  await workoutRepo.updateSet(entry.sets[0].id,{weightValue:24,weightUnit:'kg',reps:20,rir:4,completed:true});
  const now = (await workoutRepo.getActiveWorkout())!;
  coachStatus.forget();
  const off = vi.spyOn(apiClient,'coachStatus').mockRejectedValue(new Error('PC apagado'));
  const first = render(<LiveCoach w={now.workout} entry={now.exercises[0]} exerciseName="Press" />);
  expect(await screen.findByText('Sube el peso')).toBeInTheDocument();
  expect(screen.getByText(/26 kg por mano/)).toBeInTheDocument();
  expect(await screen.findByText('Calculado en el teléfono')).toBeInTheDocument();
  first.unmount();
  off.mockResolvedValue({enabled:true,configured:true,consent:true,training:true,available:true});
  coachStatus.forget();
  vi.spyOn(apiClient,'recommendLoad').mockResolvedValue({source:'ai',fallbackReason:null,advice:{move:'mantener',weightValue:24,weightUnit:'kg',reps:12,reason:'Consolida este peso.',approx:false}});
  render(<LiveCoach w={now.workout} entry={now.exercises[0]} exerciseName="Press" />);
  expect(await screen.findByText('Recomendado por Groq',undefined,{timeout:4000})).toBeInTheDocument();
  expect(screen.getByText('Consolida este peso.')).toBeInTheDocument();
  vi.restoreAllMocks();
  coachStatus.forget();
});
