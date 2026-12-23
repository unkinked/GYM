import { useEffect, useState } from 'react';
import { planLoad, type LoadAdvice } from '@shared/logic/load-advisor';
import { CoachChat } from '@/components/CoachChat';
import { groqLoad } from '@/services/coachAi';
import { Sparkles, MessageCircle } from 'lucide-react';
import type { Workout } from '@/types/api';
import { workoutRepo, type WorkoutFull } from '@/repositories/workoutRepo';
import { useWorkoutStore } from '@/state/useWorkoutStore';
import { advisorInput, describeAdvice, nextWeekStart, readCoachContext, type Advice, type Entry } from '@/services/coach';

const problem = { title: 'Molestia registrada', why: 'No hay propuesta de peso. Puedes omitir el ejercicio o detener la sesión.' };
const box = 'rounded-2xl border border-[#c4ff43]/20 bg-gradient-to-br from-[#25301d] to-[#111518] p-4 space-y-3 text-sm';
const heading = 'flex items-center gap-2 text-xs font-bold tracking-wide text-[var(--tg-accent)]';

const MOVES = { bajar: 'Baja el peso', mantener: 'Mantén el peso', subir: 'Sube el peso' } as const;

export function AskCoach({ exercise }: { exercise?: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="w-full min-h-11 rounded-xl border border-white/20 px-3 text-[13px] font-semibold inline-flex items-center justify-center gap-2" onClick={() => setOpen(true)}>
      <MessageCircle className="w-4 h-4" aria-hidden /> Preguntar al entrenador
    </button>
    <CoachChat open={open} onClose={() => setOpen(false)} exercise={exercise} />
  </>;
}

export function LiveCoach({ w, entry, exerciseName }: { w: Workout; entry: Entry; exerciseName?: string }) {
  const [ctx,setCtx] = useState<Awaited<ReturnType<typeof readCoachContext>>>();
  const [failed,setFailed] = useState(false);
  const update = useWorkoutStore(s => s.updateSet);
  const reload = useWorkoutStore(s => s.reloadActiveWorkout);
  useEffect(() => {
    let active = true;
    void readCoachContext(w, entry).then(c => { if (active) setCtx(c); }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [w.id, entry.id, entry.exerciseId, entry.machineId, entry.discomfort, entry.sets[0]?.weightEntryMode, entry.sets[0]?.loadType]);
  const next = entry.sets.find(s => !s.completed && s.setType === 'normal');
  const data = ctx?.input && !ctx.blocked ? advisorInput(ctx.input, entry.sets, w.startedAt) : null;
  const plan = data && planLoad(data);
  // Groq sólo se consulta cuando cambia algo que afecta a la próxima serie
  const question = next && plan ? JSON.stringify([exerciseName, data]) : null;
  const [ai,setAi] = useState<{ question: string; advice: LoadAdvice }>();
  const [asking,setAsking] = useState(false);
  useEffect(() => {
    if (!question || !data || !exerciseName) return;
    let active = true;
    const timer = setTimeout(() => {
      setAsking(true);
      void groqLoad(exerciseName, data).then(advice => { if (active && advice) setAi({ question, advice }); })
        .finally(() => { if (active) setAsking(false); });
    }, 900);
    return () => { active = false; clearTimeout(timer); setAsking(false); };
  }, [question]);
  if (failed) return <p role="status">No se pudo leer el historial. Puedes seguir registrando series.</p>;
  if (!ctx) return null;
  const completed = entry.sets.filter(s => s.setType === 'failed_attempt' || (s.completed && !['warmup','skipped'].includes(s.setType)));
  const last = completed[completed.length - 1];
  const mode = (next ?? last)?.weightEntryMode ?? 'total';
  const fromGroq = ai && ai.question === question ? ai.advice : null;
  const load = fromGroq ?? plan?.advice ?? null;
  const upcoming = !next && ctx.input && !ctx.blocked ? nextWeekStart(ctx.input, entry.sets) : null;
  const advice: Advice | null = ctx.blocked ? problem
    : !next ? (upcoming ? { title: 'La próxima vez empieza con ' + describeAdvice(upcoming, mode).title, why: upcoming.reason }
      : { title: 'Series de trabajo completas', why: 'Revisa los datos antes de pasar al siguiente ejercicio.' })
    : load ? describeAdvice(load, mode) : ctx.suggestion;
  if (!advice) return null;
  const pending = advice.load;
  const change = pending && next && (next.weightValue !== pending.weightValue || next.weightUnit !== pending.weightUnit);
  const patch = async (fields: { discomfort?: boolean; machineId?: string | null }) => {
    await workoutRepo.updateCoachEntry(entry.id, fields);
    await reload();
  };
  return <section className={box} aria-label="Entrenador de series">
    <div className={heading}><Sparkles size={16}/> TRUE COACH <span className="ml-auto text-white/70">{next ? 'Serie ' + (entry.sets.indexOf(next)+1) : 'Cierre'}</span></div>
    <div aria-live="polite">
      {next && load && !ctx.blocked && <p className="text-xs font-bold text-[var(--tg-accent)]">{plan?.stage === 'start' ? 'Para empezar' : MOVES[load.move]}</p>}
      <strong className="text-base">{advice.title}</strong>
      <p className="text-xs leading-relaxed text-white/75 mt-1">{advice.why}</p>
      {next && load && !ctx.blocked && <p className="text-[11px] text-white/60 mt-1">{fromGroq ? 'Recomendado por Groq' : asking ? 'Consultando a Groq…' : 'Calculado en el teléfono'}</p>}
    </div>
    {ctx.suggestion?.trend && <p className="border-l-2 border-sky-300 pl-3 text-xs leading-relaxed text-sky-100">{ctx.suggestion.trend}</p>}
    {change && next && pending && <button type="button" className="w-full rounded-xl min-h-11 font-bold bg-[var(--tg-accent)] text-black"
      onClick={() => void update(next.id,pending,'Peso del entrenador')}>Aplicar peso a la serie {entry.sets.indexOf(next)+1}</button>}
    {!!ctx.available.length && <select aria-label="Máquina del ejercicio" className="w-full bg-[#15191b] rounded-xl p-2"
      value={entry.machineId ?? ''} disabled={completed.length > 0}
      onChange={e => void patch({machineId:e.target.value || null})}>
      <option value="">Seleccionar máquina</option>
      {ctx.available.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
    </select>}
    {last && ['normal','drop'].includes(last.setType) && <>
      <p className="text-xs">Serie {entry.sets.indexOf(last)+1} · ¿Cuántas repeticiones te quedaban?</p>
      <div className="flex gap-1">
        {[0,1,2,3,4].map(n => <button type="button" key={n} aria-pressed={last.rir === n}
          className="rounded-xl bg-white/10 flex-1 min-h-11 font-bold aria-pressed:bg-[var(--tg-accent)] aria-pressed:text-black"
          onClick={() => void update(last.id,{rir:last.rir === n ? null : n})}>{n === 0 ? '0 · Límite' : n}</button>)}
      </div>
    </>}
    <button type="button" className="text-xs text-[#ffad88] py-2" aria-pressed={!!entry.discomfort}
      onClick={() => void patch({discomfort: !entry.discomfort})}>{entry.discomfort ? 'Desmarcar molestia del ejercicio' : 'Siento una molestia'}</button>
    <AskCoach exercise={exerciseName}/>
  </section>;
}

export function CoachReport({ full, names }: { full: WorkoutFull; names: Map<string,{name:string}> }) {
  const [rows,setRows] = useState<Array<{ entry: Entry; advice: Advice }>>([]);
  useEffect(() => {
    let active = true;
    const entries = full.exercises.filter(e => e.sets.some(s => s.completed && ['normal','failure'].includes(s.setType)));
    void Promise.all(entries.map(async entry => {
      try {
        const ctx = await readCoachContext(full.workout,entry);
        const start = ctx.input && !ctx.blocked ? nextWeekStart(ctx.input, entry.sets) : null;
        const mode = entry.sets.find(s => s.completed)?.weightEntryMode ?? 'total';
        return { entry, advice: ctx.blocked ? problem : start ? { ...describeAdvice(start, mode), trend: ctx.suggestion?.trend } : ctx.suggestion ?? {title:'Sin propuesta',why:'Faltan datos.'} };
      } catch { return { entry, advice: {title:'Sin propuesta', why:'No se pudo leer el historial.'} }; }
    })).then(r => { if (active) setRows(r); });
    return () => { active = false; };
  }, [full]);
  if (!rows.length) return null;
  return <section className={box}>
    <div className={heading}><Sparkles size={16}/> TRUE COACH</div>
    <h3 className="font-bold text-lg">Con qué empezar la próxima semana</h3>
    <p className="text-xs text-white/70">Toca un ejercicio para ver el motivo. Las propuestas se revisan al volver a entrenar.</p>
    {rows.map(({entry,advice}) => <details key={entry.id} className="border-t border-white/10 pt-3">
      <summary className="cursor-pointer font-semibold">{names.get(entry.exerciseId)?.name ?? 'Ejercicio'}
        <span className="block text-[var(--tg-accent)] mt-1">{advice.title}</span>
      </summary>
      <p className="mt-2 text-xs leading-relaxed">{advice.why}</p>
      {advice.trend && <p className="mt-2 text-xs text-sky-200">{advice.trend}</p>}
    </details>)}
    <AskCoach/>
  </section>;
}
