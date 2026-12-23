import React, { useEffect, useRef, useState } from 'react';
import { apiClient, type ChatTurn, type CoachStatus } from '@/services/apiClient';
import { BottomSheet } from '@/design-system/BottomSheet';
import { Button } from '@/design-system/Button';
import { coachStatus, GROQ_PROBLEMS } from '@/services/coachAi';

/** La conversación dura mientras la app esté abierta; no se guarda en el teléfono ni en el PC. */
let conversation: ChatTurn[] = [];
export const clearConversation = () => { conversation = []; };

const PC_OFF = 'No se pudo hablar con el PC. Comprueba que esté encendido y conectado.';

export const CoachChat: React.FC<{ open: boolean; onClose: () => void; exercise?: string }> = ({ open, onClose, exercise }) => {
  const [status, setStatus] = useState<CoachStatus | null>(null);
  const [turns, setTurns] = useState<ChatTurn[]>(conversation);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const show = (next: ChatTurn[]) => { conversation = next; setTurns(next); };

  useEffect(() => {
    if (!open) return;
    let active = true;
    setTurns(conversation);
    setMessage('');
    void coachStatus.read(true).then((s) => { if (active) { setStatus(s); if (!s) setMessage(PC_OFF); } });
    return () => { active = false; };
  }, [open]);
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }); }, [turns, busy, message]);

  const permit = async (consent: boolean) => {
    setBusy(true);
    setMessage('');
    try {
      setStatus(await coachStatus.setConsent(consent));
      if (!consent) { show([]); setMessage('Permiso retirado.'); }
    } catch { setMessage(consent ? PC_OFF : 'No se pudo confirmar la retirada del permiso. Vuelve a intentarlo con el PC conectado.'); }
    finally { setBusy(false); }
  };
  const send = async () => {
    const content = text.trim();
    if (!content || busy) return;
    const before = turns;
    const next: ChatTurn[] = [...before, { role: 'user', content }];
    show(next);
    setText('');
    setMessage('');
    setBusy(true);
    try {
      const r = await apiClient.askCoach(next.slice(-15), exercise);
      if (r.answer) { show([...next, { role: 'assistant', content: r.answer }]); return; }
      setMessage(GROQ_PROBLEMS[r.fallbackReason ?? ''] ?? GROQ_PROBLEMS.provider_error);
    } catch { setMessage(PC_OFF); }
    finally { setBusy(false); }
    // No se perdió la pregunta: vuelve al cuadro para reintentar
    show(before);
    setText(content);
  };

  const ready = status?.available && status.training;
  return (
    <BottomSheet open={open} onClose={onClose} tall title="Entrenador personal" subtitle={exercise ? `Ejercicio actual: ${exercise}` : 'Pregunta lo que quieras'}
      footer={ready ? <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <textarea aria-label="Tu pregunta" rows={2} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Escribe tu pregunta"
          className="flex-1 min-w-0 rounded-[13px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] px-3.5 py-2.5 text-[15px] text-[var(--tg-text)]" />
        <Button type="submit" disabled={busy || !text.trim()}>Enviar</Button>
      </form> : undefined}>
      <div className="space-y-3 text-[14px] leading-relaxed text-[var(--tg-text)]">
        {!status && !message && <p>Consultando el PC…</p>}
        {status && (!status.enabled || !status.configured) && <p>{status.configured ? GROQ_PROBLEMS.disabled : GROQ_PROBLEMS.no_key} Las recomendaciones de peso siguen funcionando con el cálculo del teléfono.</p>}
        {status?.enabled && status.configured && !status.training && <>
          <p>Para responderte y recomendarte pesos, tu PC enviará a Groq, un servicio externo de inteligencia artificial:</p>
          <ul className="list-disc pl-5 space-y-1 text-[var(--tg-text-secondary)]">
            <li>Ejercicios, pesos, repeticiones y esfuerzo, y tu fatiga del día.</li>
            <li>Peso corporal, grasa, altura, sexo, objetivo y etapa.</li>
            <li>Lo que escribas aquí.</li>
          </ul>
          <p>No envía tu nombre, notas, fotos ni molestias registradas. Puedes retirar el permiso cuando quieras.</p>
          <Button fullWidth size="lg" loading={busy} onClick={() => void permit(true)}>Permitir y empezar</Button>
        </>}
        {ready && !turns.length && <p className="text-[var(--tg-text-secondary)]">Pregunta sobre técnica, pesos, comida, descanso o cualquier otra cosa. Conoce tus últimos entrenamientos.</p>}
        {turns.map((t, i) => (
          <div key={i} className={t.role === 'user'
            ? 'ml-8 rounded-[16px] bg-[var(--tg-accent-soft)] px-3.5 py-2.5 whitespace-pre-wrap'
            : 'mr-4 rounded-[16px] bg-[var(--tg-surface-2)] px-3.5 py-2.5 whitespace-pre-wrap'}>{t.content}</div>
        ))}
        <p role="status" className="text-[13px] text-[var(--tg-text-secondary)]">{busy ? 'Pensando…' : message}</p>
        {ready && <button type="button" disabled={busy} className="min-h-10 text-[12px] underline text-[var(--tg-text-muted)] cursor-pointer" onClick={() => void permit(false)}>Retirar permiso de Groq</button>}
        <div ref={end} />
      </div>
    </BottomSheet>
  );
};
