import { it,expect } from 'vitest';
import { trainingTrend } from '@/services/trainingTrend';
function sample(reps=[10,10,10,10]): Parameters<typeof trainingTrend>[0] {
  return {phaseType:'volumen',machineId:null,intensityClass:'normal',loadType:'dumbbell',
    target:{sets:2,repsMin:8,repsMax:12,rirTarget:2},
    history:reps.map((n,k)=>({workoutId:String(k),startedAt:new Date(k*604800000).toISOString(),
      discomfort:false,fatigue:null,machineId:null,intensityClass:'normal',
      sets:[1,2].map(()=>({completed:true,setType:'normal',weightValue:20,weightKg:20,weightUnit:'kg',reps:n,rir:2,rpe:null,verificationStatus:'verified'}))})) };
}
it('separa meseta, descenso y progreso',()=>{
  expect(trainingTrend(sample())).toContain('Posible estancamiento');
  expect(trainingTrend(sample([10,10,8,8]))).toContain('descenso');
  expect(trainingTrend(sample([9,9,10,10]))).toBeNull();
});
it('reconoce reserva y mantenimiento',()=>{
  const i=sample();
  expect(trainingTrend({...i,phaseType:'definicion'})).toContain('estable');
  i.history.slice(2).forEach(w=>w.sets.forEach(x=>x.rir=3));
  expect(trainingTrend(i)).toContain('Mejor reserva');
});
it('excluye días ligeros, duplicados y cambios de carga o máquina',()=>{
  for(const patch of [{machineId:'otra'},{intensityClass:'light'},{workoutId:'0'},{discomfort:true}]){
    const i=sample(); Object.assign(i.history[2],patch);
    expect(trainingTrend(i)).toBeNull();
  }
  const i=sample(); i.history[2].sets[0].weightKg=24;
  expect(trainingTrend(i)).toBeNull();
});
