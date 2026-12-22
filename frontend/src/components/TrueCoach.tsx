import { useEffect, useState } from 'react';
import { apiClient, type CoachStatus } from '@/services/apiClient';
import { Sparkles, MessageCircle } from 'lucide-react';
import type { Workout } from '@/types/api';
import { workoutRepo, type WorkoutFull } from '@/repositories/workoutRepo';
import { useWorkoutStore } from '@/state/useWorkoutStore';
import { nextAdvice, readCoachContext, type Advice, type Entry } from '@/services/coach';

const problem = { title: 'Molestia registrada', why: 'No hay propuesta de peso. Puedes omitir el ejercicio o detener la sesión.' };
const box = 'rounded-2xl border border-[#c4ff43]/20 bg-gradient-to-br from-[#25301d] to-[#111518] p-4 space-y-3 text-sm';
const heading = 'flex items-center gap-2 text-xs font-bold tracking-wide text-[var(--tg-accent)]';

/** Por qué respondió el entrenador local y qué puede hacer el usuario. */
const GROQ_PROBLEMS: Record<string, string> = {
  disabled: 'Groq no está activado en el PC. Ejecuta TrueGym-Groq.cmd en ese PC.',
  no_key: 'El PC no tiene clave de Groq. Ejecuta TrueGym-Groq.cmd en ese PC.',
  no_consent: 'Falta tu permiso para usar Groq. Consulta de nuevo la disponibilidad.',
  invalid_key: 'Groq rechazó la clave guardada. Crea una nueva y ejecuta TrueGym-Groq.cmd en el PC.',
  model_unavailable: 'Groq ya no ofrece el modelo configurado. Actualiza el servidor del PC.',
  quota: 'Groq alcanzó su límite de uso gratuito. Prueba en unos minutos.',
  rate_limited: 'Llegaste al límite de consultas de la app. Prueba más tarde.',
  timeout: 'Groq tardó demasiado. Vuelve a intentarlo.',
  network: 'El PC no pudo conectarse con Groq. Revisa su conexión a internet.',
  invalid_response: 'Groq respondió algo que la app no pudo validar. Vuelve a intentarlo.',
  provider_error: 'Groq tuvo un error. Vuelve a intentarlo más tarde.',
};

export function CoachAI({ advice }: { advice: Advice }) {
  const [status,setStatus] = useState<CoachStatus>();
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const request = advice.request;
  if (!request?.codes.length || request.codes.includes('DISCOMFORT_REPORTED')) return null;
  const run = async (task: 'check' | 'allow' | 'revoke' | 'explain') => {
    setBusy(true);
    setMessage('');
    try {
      if (task === 'explain' && status?.available && status.consent) {
        const result = await apiClient.explainCoach(request);
        const reason = result.fallbackReason ? (GROQ_PROBLEMS[result.fallbackReason] ?? GROQ_PROBLEMS.provider_error) + ' ' : '';
        setMessage(result.source === 'ai' ? 'Groq · ' + result.explanation : reason + 'Respuesta local · ' + result.explanation);
      } else {
        const next = await apiClient.coachStatus(task === 'check' ? undefined : task === 'allow');
        setStatus(next);
        if (task === 'revoke' && !next.consent) setMessage('Permiso retirado.');
        else if (!next.configured || !next.enabled) setMessage((next.configured ? GROQ_PROBLEMS.disabled : GROQ_PROBLEMS.no_key) + ' Las explicaciones locales siguen disponibles.');
      }
    } catch {
      setMessage(task === 'revoke' ? 'No se pudo confirmar la retirada del permiso. Vuelve a intentarlo con el PC conectado.'
        : 'No se pudo consultar el PC: comprueba que esté encendido y conectado. Sigo en modo local.');
    } finally { setBusy(false); }
  };
  const css = 'text-[var(--tg-accent)] py-2 font-semibold disabled:opacity-50';
  return <div className="text-xs space-y-1 border-t border-white/10 mt-3 pt-2">
    {!status || !status.enabled || !status.configured ?
      <button type="button" className={css} disabled={busy} onClick={() => void run('check')}>Consultar disponibilidad de Groq</button> :
      !status.consent ? <>
        <p>Opcional. Tu PC podrá enviar a Groq el tipo de sugerencia, resultado, códigos de reglas e incertidumbre. El permiso se guarda hasta que lo retires. Cada consulta requiere un toque.</p>
        <button type="button" className={css} disabled={busy} onClick={() => void run('allow')}>Permitir explicaciones con Groq</button>
      </> : <button type="button" className={css} disabled={busy} onClick={() => void run('explain')}>Explicar esta sugerencia con Groq</button>}
    {status?.consent && <button type="button" disabled={busy} className="block py-2 underline" onClick={() => void run('revoke')}>Retirar permiso</button>}
    <p role="status">{busy ? 'Consultando el PC…' : message}</p>
  </div>;
}

function CoachQuestions({ advice, range }: { advice: Advice; range: string }) {
  const [question, setQuestion] = useState('');
  const replies: Record<string,string> = {
    '¿Por qué?': advice.why,
    '¿Cuál es mi objetivo?': range,
    '¿Qué es RIR?': 'Son las repeticiones que crees que aún podías completar al terminar una serie. Si no lo sabes, déjalo vacío.',
  };
  return <details>
    <summary className="cursor-pointer text-xs font-semibold py-1"><MessageCircle className="inline w-4 h-4 mr-1"/> Preguntar al entrenador</summary>
    <div className="flex flex-wrap gap-2 mt-2">
      {Object.keys(replies).map(q => <button type="button" key={q} aria-pressed={question === q}
        className="rounded-full border border-white/20 px-3 py-2 text-xs aria-pressed:text-[var(--tg-accent)]"
        onClick={() => setQuestion(q)}>{q}</button>)}
    </div>
    {question && <p role="status" className="mt-2 bg-black/25 p-3 rounded-xl text-xs leading-relaxed">{replies[question]}</p>}
    <CoachAI key={JSON.stringify(advice)} advice={advice}/>
  </details>;
}

export function LiveCoach({ w, entry }: { w: Workout; entry: Entry }) {
  const [ctx,setCtx] = useState<Awaited<ReturnType<typeof readCoachContext>>>();
  const [failed,setFailed] = useState(false);
  const update = useWorkoutStore(s => s.updateSet);
  const reload = useWorkoutStore(s => s.reloadActiveWorkout);
  useEffect(() => {
    let active = true;
    void readCoachContext(w, entry).then(c => { if (active) setCtx(c); }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [w.id, entry.id, entry.exerciseId, entry.machineId, entry.discomfort, entry.sets[0]?.weightEntryMode, entry.sets[0]?.loadType]);
  if (failed) return <p role="status">No se pudo leer el historial. Puedes seguir registrando series.</p>;
  if (!ctx) return null;
  const completed = entry.sets.filter(s => s.setType === 'failed_attempt' || (s.completed && !['warmup','skipped'].includes(s.setType)));
  const last = completed[completed.length - 1];
  const next = entry.sets.find(s => !s.completed && s.setType === 'normal');
  const advice: Advice | null = ctx.blocked ? problem : last && ctx.input ? nextAdvice(ctx.input, entry.sets, next) : ctx.suggestion;
  if (!advice) return null;
  const pending = advice.load;
  const change = pending && next && (next.weightValue !== pending.weightValue || next.weightUnit !== pending.weightUnit);
  const patch = async (fields: { discomfort?: boolean; machineId?: string | null }) => {
    await workoutRepo.updateCoachEntry(entry.id, fields);
    await reload();
  };
  return <section className={box} aria-label="Entrenador de series">
    <div className={heading}><Sparkles size={16}/> TRUE COACH <span className="ml-auto text-white/70">{next ? 'Serie ' + (entry.sets.indexOf(next)+1) : 'Cierre'}</span></div>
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
    <div aria-live="polite">
      <strong className="text-base">{advice.title}</strong>
      <p className="text-xs leading-relaxed text-white/75 mt-1">{advice.why}</p>
    </div>
    {ctx.suggestion?.trend && <p className="border-l-2 border-sky-300 pl-3 text-xs leading-relaxed text-sky-100">{ctx.suggestion.trend}</p>}
    {change && next && pending && <button type="button" className="w-full rounded-xl min-h-11 font-bold bg-[var(--tg-accent)] text-black"
      onClick={() => void update(next.id,pending,'Peso del entrenador')}>Aplicar peso a la serie {entry.sets.indexOf(next)+1}</button>}
    <button type="button" className="text-xs text-[#ffad88] py-2" aria-pressed={!!entry.discomfort}
      onClick={() => void patch({discomfort: !entry.discomfort})}>{entry.discomfort ? 'Desmarcar molestia del ejercicio' : 'Siento una molestia'}</button>
    <CoachQuestions advice={advice} range={ctx.min && ctx.max ? 'Tu rutina indica de ' + ctx.min + ' a ' + ctx.max + ' repeticiones.' : 'No hay rango configurado.'}/>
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
        return { entry, advice: ctx.blocked ? problem : ctx.suggestion ?? {title:'Sin propuesta',why:'Faltan datos.'} };
      } catch { return { entry, advice: {title:'Sin propuesta', why:'No se pudo leer el historial.'} }; }
    })).then(r => { if (active) setRows(r); });
    return () => { active = false; };
  }, [full]);
  if (!rows.length) return null;
  return <section className={box}>
    <div className={heading}><Sparkles size={16}/> TRUE COACH</div>
    <h3 className="font-bold text-lg">Próxima sesión equivalente</h3>
    <p className="text-xs text-white/70">Toca un ejercicio para ver el motivo. Las propuestas se revisan al volver a entrenar.</p>
    {rows.map(({entry,advice}) => <details key={entry.id} className="border-t border-white/10 pt-3">
      <summary className="cursor-pointer font-semibold">{names.get(entry.exerciseId)?.name ?? 'Ejercicio'}
        <span className="block text-[var(--tg-accent)] mt-1">{advice.title}</span>
      </summary>
      <p className="mt-2 text-xs leading-relaxed">{advice.why}</p>
      {advice.trend && <p className="mt-2 text-xs text-sky-200">{advice.trend}</p>}
      <CoachAI advice={advice}/>
    </details>)}
  </section>;
}
