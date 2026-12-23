import React, { useState } from 'react';
import { AlertTriangle, Check, Eye, RefreshCw } from 'lucide-react';
import type { Exercise, SubstitutionReason } from '@/types/api';
import { Badge } from '@/design-system/Badge';
import { BottomSheet } from '@/design-system/BottomSheet';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { ConfirmDialog } from '@/design-system/ConfirmDialog';
import { Input } from '@/design-system/Input';
import { ExerciseMediaPlayer } from '@/components/exercise-media/ExerciseMediaPlayer';
import { catalogRepo } from '@/repositories/catalogRepo';
import { profileRepo } from '@/repositories/profileRepo';
import { rotationRepo } from '@/repositories/rotationRepo';
import { toIsoDate } from '@/utils/dates';

interface ExerciseSwapSheetProps {
  open: boolean;
  onClose: () => void;
  exerciseId: string;
  exerciseName: string;
  onSelectSubstitute: (newExercise: Exercise, note: string) => void;
  onStopForDiscomfort: (discomfortNote: string) => void;
}

const REASONS: Array<{ id: SubstitutionReason; label: string }> = [
  { id: 'boredom', label: 'Estoy aburrido' },
  { id: 'equipment_busy', label: 'Equipo ocupado' },
  { id: 'unwanted', label: 'No me gusta' },
  { id: 'equipment_unavailable', label: 'Equipo no disponible' },
  { id: 'discomfort', label: 'Siento molestias' },
  { id: 'try_new', label: 'Quiero probar algo nuevo' },
];

const FOCUS = ['Masa muscular', 'Adelgazar', 'Fuerza', 'Técnica', 'Salud y movilidad'];
const area = 'w-full rounded-[13px] bg-[var(--tg-surface)] border border-[var(--tg-border)] px-3.5 py-2.5 text-[15px] text-[var(--tg-text)]';

export const ExerciseSwapSheet: React.FC<ExerciseSwapSheetProps> = ({
  open,
  onClose,
  exerciseId,
  exerciseName,
  onSelectSubstitute,
  onStopForDiscomfort,
}) => {
  const [reason, setReason] = useState<SubstitutionReason | null>(null);
  const [safetyStop, setSafetyStop] = useState(false);
  const [feeling, setFeeling] = useState('');
  const [why, setWhy] = useState('');
  const [focus, setFocus] = useState<string | null>(null);
  const [explained, setExplained] = useState(false);
  const [chosen, setChosen] = useState<Exercise | null>(null);
  const complete = feeling.trim().length >= 3 && why.trim().length >= 3 && Boolean(focus);
  const [message, setMessage] = useState('');
  const [options, setOptions] = useState<
    Array<{ exercise: Exercise; compatibility: string; notes: string }>
  >([]);
  const [discomfortArea, setDiscomfortArea] = useState('');
  const [discomfortDetail, setDiscomfortDetail] = useState('');
  const [previewEx, setPreviewEx] = useState<Exercise | null>(null);
  const [previewMuscleSlug, setPreviewMuscleSlug] = useState<string | null>(null);

  const openPreview = async (ex: Exercise) => {
    setPreviewEx(ex);
    if (ex.primaryMuscleId) {
      const ms = await catalogRepo.listMuscles();
      setPreviewMuscleSlug(ms.find((m) => m.id === ex.primaryMuscleId)?.slug ?? null);
    } else {
      setPreviewMuscleSlug(null);
    }
  };

  const handleChooseReason = async (r: SubstitutionReason) => {
    setReason(r);
    const res = await rotationRepo.suggestSubstitutes(exerciseId, r);
    setSafetyStop(res.safetyStop);
    setMessage(res.message);
    setOptions(res.options);
  };

  const handleSaveDiscomfort = async () => {
    const note = `Molestia en ${discomfortArea.trim() || 'zona no especificada'} durante ${exerciseName}${
      discomfortDetail.trim() ? `: ${discomfortDetail.trim()}` : ''
    }`;
    await profileRepo.saveRecoveryLog({
      date: toIsoDate(),
      sleepHours: null,
      sleepQuality: null,
      energy: null,
      fatigue: null,
      stress: null,
      discomfort: note,
      discomfortAreas: discomfortArea.trim() ? [discomfortArea.trim()] : [],
      notes: note,
    });
    onStopForDiscomfort(note);
    resetAndClose();
  };

  const resetAndClose = () => {
    setReason(null);
    setSafetyStop(false);
    setFeeling('');
    setWhy('');
    setFocus(null);
    setExplained(false);
    setChosen(null);
    setOptions([]);
    setDiscomfortArea('');
    setDiscomfortDetail('');
    setPreviewEx(null);
    onClose();
  };

  return (
    <BottomSheet
      open={open}
      onClose={resetAndClose}
      title="Cambiar ejercicio"
      subtitle={exerciseName}
      tall
    >
      {!reason ? (
        <div className="space-y-2.5">
          <Card className="border-[#FFAD42]/40 bg-[#FFAD42]/10">
            <p className="text-[13px] leading-relaxed text-[var(--tg-text)]">
              Mejor mantén tus ejercicios varias semanas: si los cambias a menudo, no podrás comparar pesos ni saber si progresas.
            </p>
          </Card>
          <p className="text-[13px] text-[#98A2B3] mb-1">Si aun así quieres cambiarlo hoy, ¿cuál es el motivo?</p>
          {REASONS.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => void handleChooseReason(r.id)}
              className={`w-full flex items-center justify-between px-4 py-3.5 rounded-[14px] border text-left font-semibold text-[14px] cursor-pointer ${
                r.id === 'discomfort'
                  ? 'bg-[#FF626D]/10 border-[#FF626D]/35 text-[#FF626D]'
                  : 'bg-[#1D2126] border-[#292E35] text-[#F5F7FA]'
              }`}
            >
              <span>{r.label}</span>
              {r.id === 'discomfort' ? (
                <AlertTriangle className="h-4 w-4" />
              ) : (
                <RefreshCw className="h-4 w-4 text-[#C2FF47]" />
              )}
            </button>
          ))}
        </div>
      ) : safetyStop ? (
        <div className="space-y-4">
          <Card className="border-[#FF626D]/40 bg-[#FF626D]/10 space-y-2">
            <div className="flex items-center gap-2 text-[#FF626D] font-bold text-[14px]">
              <AlertTriangle className="h-4 w-4" />
              <span>Prioriza tu seguridad</span>
            </div>
            <p className="text-[13px] text-[#F5F7FA] leading-relaxed">{message}</p>
          </Card>

          <Input
            label="Zona de la molestia"
            placeholder="Ej. Hombro derecho, codo, lumbar..."
            value={discomfortArea}
            onChange={(e) => setDiscomfortArea(e.target.value)}
          />
          <Input
            label="Detalle breve (opcional)"
            placeholder="Cuándo apareció o intensidad"
            value={discomfortDetail}
            onChange={(e) => setDiscomfortDetail(e.target.value)}
          />

          <div className="flex gap-2">
            <Button variant="secondary" fullWidth onClick={() => setReason(null)}>
              Volver
            </Button>
            <Button variant="danger" fullWidth onClick={() => void handleSaveDiscomfort()}>
              Detener y registrar molestia
            </Button>
          </div>
        </div>
      ) : !explained ? (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (complete) setExplained(true); }}>
          <label className="block space-y-1.5 text-[13px] font-semibold text-[var(--tg-text)]">
            <span>¿Qué sientes al hacerlo?</span>
            <textarea rows={2} maxLength={400} value={feeling} onChange={(e) => setFeeling(e.target.value)} placeholder="Ej. No siento el pecho, sólo el hombro" className={area} />
          </label>
          <label className="block space-y-1.5 text-[13px] font-semibold text-[var(--tg-text)]">
            <span>¿Por qué lo vas a cambiar?</span>
            <textarea rows={2} maxLength={400} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Ej. La máquina está ocupada" className={area} />
          </label>
          <div className="space-y-1.5" role="group" aria-label="¿En qué te quieres enfocar?">
            <p className="text-[13px] font-semibold text-[var(--tg-text)]">¿En qué te quieres enfocar?</p>
            <div className="flex flex-wrap gap-2">
              {FOCUS.map((f) => (
                <button key={f} type="button" aria-pressed={focus === f} onClick={() => setFocus(f)}
                  className="min-h-10 rounded-full border border-[var(--tg-border)] px-3.5 text-[13px] font-semibold text-[var(--tg-text)] cursor-pointer aria-pressed:bg-[var(--tg-accent)] aria-pressed:text-[var(--tg-accent-ink)]">
                  {f}
                </button>
              ))}
            </div>
          </div>
          {!complete && <p className="text-[12px] text-[var(--tg-text-secondary)]">Completa las tres respuestas para ver las alternativas.</p>}
          <div className="flex gap-2">
            <Button type="button" variant="secondary" fullWidth onClick={() => setReason(null)}>Volver</Button>
            <Button type="submit" fullWidth disabled={!complete}>Ver alternativas</Button>
          </div>
        </form>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-[13px] text-[#98A2B3]">{message}</p>
            <button
              type="button"
              onClick={() => setExplained(false)}
              className="text-[12px] font-bold text-[#C2FF47] cursor-pointer"
            >
              Cambiar respuestas
            </button>
          </div>
          {options.length === 0 ? (
            <p className="text-[13px] text-[#98A2B3] py-6 text-center">
              No hay alternativas configuradas para este ejercicio. Puedes añadir otro desde la biblioteca.
            </p>
          ) : (
            <div className="space-y-2">
              {previewEx && (
                <Card elevated padding="sm" className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-bold text-[var(--tg-accent)] truncate">
                      Vista previa: {previewEx.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPreviewEx(null)}
                      className="text-[11px] font-bold text-[var(--tg-text-secondary)] cursor-pointer"
                    >
                      Ocultar
                    </button>
                  </div>
                  <ExerciseMediaPlayer
                    exercise={previewEx}
                    primaryMuscleSlug={previewMuscleSlug}
                    showPhaseInstructions={false}
                    compact
                  />
                </Card>
              )}
              {options.map((opt) => (
                <Card
                  key={opt.exercise.id}
                  padding="sm"
                  className="flex items-center justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={() => setChosen(opt.exercise)}
                    className="flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-[14px] font-bold text-[#F5F7FA] truncate">
                        {opt.exercise.name}
                      </span>
                      <Badge tone="accent">{opt.compatibility}</Badge>
                    </div>
                    <p className="text-[11px] text-[#98A2B3] mt-0.5">{opt.notes}</p>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      aria-label={`Ver demostración de ${opt.exercise.name}`}
                      onClick={() => void openPreview(opt.exercise)}
                      className="h-8 w-8 rounded-[9px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] text-[var(--tg-text-secondary)] flex items-center justify-center cursor-pointer"
                    >
                      <Eye className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Elegir ${opt.exercise.name}`}
                      onClick={() => setChosen(opt.exercise)}
                      className="h-8 w-8 rounded-[9px] bg-[var(--tg-accent)] text-[var(--tg-accent-ink)] flex items-center justify-center cursor-pointer"
                    >
                      <Check className="h-4 w-4 stroke-[2.8]" />
                    </button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}
      <ConfirmDialog
        open={Boolean(chosen)}
        title="¿Confirmas el cambio?"
        description={`Harás ${chosen?.name ?? ''} en lugar de ${exerciseName}, sólo en este entrenamiento. Tu rutina no cambia.`}
        confirmLabel="Sí, cambiar"
        cancelLabel="No cambiar"
        onCancel={() => setChosen(null)}
        onConfirm={() => {
          const label = REASONS.find((r) => r.id === reason)?.label ?? '';
          onSelectSubstitute(chosen!, `Cambio de ${exerciseName} a ${chosen!.name}. Motivo: ${label}. Siente: ${feeling.trim()}. Por qué: ${why.trim()}. Enfoque: ${focus}.`);
          resetAndClose();
        }}
      />
    </BottomSheet>
  );
};
