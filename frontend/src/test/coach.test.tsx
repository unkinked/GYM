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
import { CoachAI } from '@/components/TrueCoach';

it('consulta Groq solo tras consentimiento y petición explícita, y deja retirar permiso', async () => {
  const status = vi.spyOn(apiClient,'coachStatus').mockImplementation(async consent => ({
    enabled:true, configured:true, available:!!consent, consent:!!consent,
  }));
  const explain = vi.spyOn(apiClient,'explainCoach').mockResolvedValue({source:'ai',explanation:'Texto simulado'});
  try {
    render(<CoachAI advice={{title:'Repetir',why:'Prueba',request:{
      kind:'next_set',action:'REPEAT',codes:['WITHIN_RANGE'],uncertainty:'low',
    }}}/>);
    expect(status).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(/Consultar disponibilidad/));
    fireEvent.click(await screen.findByText(/Permitir explicaciones/));
    const button = await screen.findByText(/Explicar esta sugerencia/);
    expect(explain).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(await screen.findByText(/Texto simulado/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('Retirar permiso'));
    expect(await screen.findByText('Permiso retirado.')).toBeInTheDocument();
    expect(status).toHaveBeenLastCalledWith(false);
  } finally { vi.restoreAllMocks(); }
});
