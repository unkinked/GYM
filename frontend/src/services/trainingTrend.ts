import type { CoachSessionInput } from '@shared/logic/progression';

type Input = Pick<CoachSessionInput,'history'|'machineId'|'intensityClass'|'phaseType'|'loadType'|'target'>;

// Señal descriptiva, no altera el plan ni envía datos al proveedor.
export function trainingTrend(i: Input): string | null {
  if (!['barbell','dumbbell','machine_weight','external','smith'].includes(i.loadType) ||
      (i.loadType === 'machine_weight' && !i.machineId)) return null;
  const sessions = [...i.history].filter(s => s.machineId === i.machineId && s.intensityClass === i.intensityClass)
    .sort((a,b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
    .filter((s,n,all) => all.findIndex(other => other.workoutId === s.workoutId) === n)
    .slice(0,4).reverse();
  if (sessions.length < 4) return null;
  const days = sessions.map(s => Date.parse(s.startedAt)/86400000);
  if (!(days[3]-days[0] >= 14) || days.some((d,n) => n && (d-days[n-1]<0.5 || d-days[n-1]>21))) return null;
  const rows = sessions.map(s => s.sets.filter(x => x.completed && ['normal','failure'].includes(x.setType)));
  const count = rows[0].length;
  if (count < Math.max(2,i.target.sets ?? 0) || sessions.some(s => s.discomfort || s.sets.some(x => x.setType === 'failed_attempt'))) return null;
  const base = rows[0][0].weightKg;
  if (!base || rows.some(row => row.length !== count || row.some(x => x.verificationStatus !== 'verified' ||
      !x.weightKg || Math.abs(x.weightKg-base)>0.02 || !x.reps))) return null;
  const reps = rows.map(row => row.reduce((sum,x) => sum+(x.reps ?? 0),0));
  const detail = '4 sesiones con la misma carga · ' + count + ' series · ' + reps.join(' → ') + ' reps totales.';
  const early = reps[0]+reps[1], late = reps[2]+reps[3];
  if (late > early || reps[3] > Math.max(...reps.slice(0,3))) return null;
  if (late <= early*0.9 && Math.max(reps[2],reps[3]) < Math.min(reps[0],reps[1]))
    return 'Rendimiento en descenso. ' + detail + ' Revisa descansos y esfuerzo antes de subir.';
  if (Math.max(...reps)-Math.min(...reps)>2) return null;
  if (rows.flat().every(x => x.rir != null && x.effortSource !== 'prefilled')) {
    const rir = rows.map(row => row.reduce((n,x) => n+x.rir!,0)/count);
    if (rir[2]+rir[3] >= rir[0]+rir[1]+2 && late === early)
      return 'Mejor reserva de repeticiones. ' + detail + ' Registraste menos esfuerzo para el mismo trabajo.';
  }
  if (i.phaseType === 'definicion' || i.phaseType === 'mantenimiento')
    return 'Rendimiento estable. ' + detail + ' Mantener el rendimiento puede ser tu objetivo en esta etapa.';
  if (i.target.repsMax && rows[3].every(x => x.reps! >= i.target.repsMax!)) return null;
  return 'Posible estancamiento. ' + detail + ' Compara la técnica, los descansos y el RIR antes de cambiar la carga.';
}
