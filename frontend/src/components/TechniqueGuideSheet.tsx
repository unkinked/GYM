import React, { useEffect, useState } from 'react';
import {
  Clock,
  ShieldAlert,
  ShieldCheck,
  Wind,
} from 'lucide-react';
import type { Exercise } from '@/types/api';
import type { TechniqueDetailLevel } from '@/types/app';
import { Badge } from '@/design-system/Badge';
import { BottomSheet } from '@/design-system/BottomSheet';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { Input } from '@/design-system/Input';
import { SegmentedControl } from '@/design-system/SegmentedControl';
import { ExerciseMediaPlayer } from '@/components/exercise-media/ExerciseMediaPlayer';
import { catalogRepo } from '@/repositories/catalogRepo';
import { workoutRepo } from '@/repositories/workoutRepo';
import { useAppStore } from '@/state/useAppStore';
import { formatShortDateEs } from '@/utils/dates';
import { formatWeightWithUnit } from '@/utils/weights';

interface TechniqueGuideSheetProps {
  open: boolean;
  onClose: () => void;
  exercise: Exercise | null;
  muscleSlug?: string | null;
  secondaryMuscleSlugs?: string[];
  equipmentSlug?: string | null;
}

/**
 * Ficha técnica previa al ejercicio con reproductor de demostración integrado (ExerciseMediaPlayer),
 * 3 niveles de detalle guardables por ejercicio, respiración, seguridad para mancuernas,
 * ajustes personales e historial reciente.
 */
export const TechniqueGuideSheet: React.FC<TechniqueGuideSheetProps> = ({
  open,
  onClose,
  exercise,
  muscleSlug,
  secondaryMuscleSlugs = [],
}) => {
  const { settings, updateSettings, showToast } = useAppStore();
  const [personalNote, setPersonalNote] = useState('');
  const [machineSetup, setMachineSetup] = useState('');
  const [history, setHistory] = useState<Awaited<ReturnType<typeof workoutRepo.getExerciseHistory>>>([]);

  useEffect(() => {
    if (!open || !exercise) return;
    void Promise.all([
      catalogRepo.getNote(exercise.id),
      workoutRepo.getExerciseHistory(exercise.id),
    ]).then(([note, hist]) => {
      setPersonalNote(note?.personalNote ?? '');
      setMachineSetup(note?.machineSetup ?? '');
      setHistory(hist);
    });
  }, [open, exercise]);

  if (!exercise) return null;

  const currentLevel: TechniqueDetailLevel =
    settings.exerciseTechniqueLevels[exercise.id] ?? settings.defaultTechniqueLevel;

  const setExerciseLevel = (lvl: TechniqueDetailLevel) => {
    void updateSettings({
      exerciseTechniqueLevels: {
        ...settings.exerciseTechniqueLevels,
        [exercise.id]: lvl,
      },
    });
  };

  const handleSave = async () => {
    await catalogRepo.saveNote(exercise.id, personalNote, machineSetup);
    showToast('Ajustes y notas del ejercicio guardados.', 'success');
  };

  const isDumbbell = exercise.loadType === 'dumbbell';

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={exercise.name}
      subtitle="Demostración, técnica y ajustes personales"
      tall
    >
      <div className="space-y-4">
        {/* Reproductor interactivo de demostración / anatomía 3D */}
        <ExerciseMediaPlayer
          exercise={exercise}
          primaryMuscleSlug={muscleSlug ?? null}
          secondaryMuscleSlugs={secondaryMuscleSlugs}
          showPhaseInstructions
        />

        {/* Nivel de detalle en sesión + estado honesto de verificación */}
        <div className="flex items-center justify-between gap-2">
          <Badge
            tone={
              exercise.contentStatus === 'verified'
                ? 'success'
                : exercise.contentStatus === 'user'
                  ? 'info'
                  : 'warning'
            }
          >
            <ShieldCheck className="h-3 w-3" />
            {exercise.contentStatus === 'verified'
              ? 'Guía verificada'
              : exercise.contentStatus === 'user'
                ? 'Ejercicio propio'
                : 'Pendiente de verificación'}
          </Badge>
          <span className="text-[11px] font-semibold text-[var(--tg-text-secondary)]">
            Nivel en sesión
          </span>
        </div>

        <SegmentedControl<TechniqueDetailLevel>
          value={currentLevel}
          onChange={setExerciseLevel}
          options={[
            { value: 'full', label: 'Completo' },
            { value: 'summary', label: 'Resumido' },
            { value: 'on_demand', label: 'Bajo demanda' },
          ]}
        />

        {/* Respiración + Seguridad y entrada/salida con mancuernas */}
        <Card elevated className="space-y-3">
          {exercise.instructions.breathing.length > 0 && currentLevel === 'full' && (
            <div>
              <div className="flex items-center gap-1.5 text-[12px] font-bold text-[var(--tg-text)] mb-1">
                <Wind className="h-3.5 w-3.5 text-[#4C8DFF]" />
                <span>Respiración</span>
              </div>
              <ul className="space-y-1 pl-5 list-disc text-[12px] text-[var(--tg-text-secondary)] leading-relaxed">
                {exercise.instructions.breathing.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <div className="flex items-center gap-1.5 text-[12px] font-bold text-[var(--tg-text)] mb-1">
              <ShieldAlert className="h-3.5 w-3.5 text-[#FF5C65]" />
              <span>Entrada, salida y seguridad</span>
            </div>
            <ul className="space-y-1 pl-5 list-disc text-[12px] text-[var(--tg-text-secondary)] leading-relaxed">
              {exercise.instructions.safety.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
              {isDumbbell && (
                <li>
                  Entrada/salida con mancuernas: apóyalas en los muslos al recostarte y lleva las rodillas al pecho al terminar para devolverlas con control.
                </li>
              )}
            </ul>
          </div>
        </Card>

        {/* Ajustes personales y notas */}
        <div className="space-y-2.5">
          <Input
            label="Ajuste personal de equipo / asiento"
            placeholder="Ej. Asiento en 4, respaldo en 2, banco a 30°..."
            value={machineSetup}
            onChange={(e) => setMachineSetup(e.target.value)}
          />
          <Input
            label="Notas personales"
            placeholder="Agarre preferido, tempo, recordatorio..."
            value={personalNote}
            onChange={(e) => setPersonalNote(e.target.value)}
          />
          <Button variant="secondary" fullWidth onClick={() => void handleSave()}>
            Guardar ajustes personales
          </Button>
        </div>

        {/* Historial reciente */}
        {history.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11.5px] font-bold uppercase tracking-wider text-[var(--tg-text-secondary)]">
              <Clock className="h-3.5 w-3.5" />
              <span>Últimas sesiones</span>
            </div>
            {history
              .slice(-3)
              .reverse()
              .map((h) => (
                <div
                  key={h.workoutId}
                  className="flex items-center justify-between rounded-[11px] bg-[var(--tg-surface-2)] px-3 py-2 text-[12px] tabular-nums"
                >
                  <span className="font-semibold text-[var(--tg-text)]">
                    {formatShortDateEs(h.date)} · {h.sets.length} ser
                  </span>
                  <span className="font-bold text-[var(--tg-accent)]">
                    Máx {formatWeightWithUnit(h.maxWeightKg, 'kg', 1)}
                  </span>
                </div>
              ))}
          </div>
        )}
      </div>
    </BottomSheet>
  );
};
