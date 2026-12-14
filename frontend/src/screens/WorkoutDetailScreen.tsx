import React, { useEffect, useState } from 'react';
import { ArrowLeft, Clock, Flame } from 'lucide-react';
import type { Exercise } from '@/types/api';
import { Card } from '@/design-system/Card';
import { catalogRepo } from '@/repositories/catalogRepo';
import { workoutRepo, type WorkoutFull } from '@/repositories/workoutRepo';
import { useAppStore } from '@/state/useAppStore';
import { formatDurationSeconds, formatShortDateEs } from '@/utils/dates';
import { formatWeight } from '@/utils/weights';

interface WorkoutDetailScreenProps {
  workoutId: string;
}

export const WorkoutDetailScreen: React.FC<WorkoutDetailScreenProps> = ({ workoutId }) => {
  const { popSubView } = useAppStore();
  const [full, setFull] = useState<WorkoutFull | null>(null);
  const [exMap, setExMap] = useState<Map<string, Exercise>>(new Map());

  useEffect(() => {
    const load = async () => {
      const [wf, exs] = await Promise.all([
        workoutRepo.getWorkoutFull(workoutId),
        catalogRepo.listExercises(),
      ]);
      setFull(wf);
      setExMap(new Map(exs.map((e) => [e.id, e])));
    };
    void load();
  }, [workoutId]);

  if (!full) return null;

  return (
    <div className="px-4 pt-safe pb-nav space-y-4 animate-tg-fade">
      <header className="flex items-center gap-3 pt-1">
        <button
          type="button"
          onClick={() => popSubView()}
          aria-label="Volver"
          className="h-10 w-10 rounded-[12px] bg-[#15181C] border border-[#292E35] flex items-center justify-center text-[#F5F7FA] cursor-pointer"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="min-w-0">
          <h1 className="text-[20px] font-black text-[#F5F7FA] truncate">{full.workout.title}</h1>
          <div className="flex items-center gap-3 text-[12px] text-[#98A2B3] tabular-nums">
            <span>{formatShortDateEs(full.workout.startedAt)}</span>
            {full.workout.summary && (
              <>
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  {formatDurationSeconds(full.workout.summary.durationSeconds)}
                </span>
                <span className="inline-flex items-center gap-1 text-[#C2FF47]">
                  <Flame className="h-3 w-3" />
                  {formatWeight(full.workout.summary.validVolumeKg, 0)} kg
                </span>
              </>
            )}
          </div>
        </div>
      </header>

      <div className="space-y-3">
        {full.exercises.map((we) => (
          <Card key={we.id} className="space-y-2">
            <h2 className="text-[15px] font-bold text-[#F5F7FA]">
              {exMap.get(we.exerciseId)?.name ?? 'Ejercicio'}
            </h2>
            <div className="space-y-1">
              {we.sets.map((s, idx) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between rounded-[10px] bg-[#1D2126] px-3 py-2 text-[13px] tabular-nums"
                >
                  <span className="text-[#98A2B3] font-bold">Serie {idx + 1}</span>
                  <span className="font-bold text-[#F5F7FA]">
                    {s.machineLevel !== null
                      ? `Nivel ${s.machineLevel}`
                      : s.weightValue !== null
                        ? `${formatWeight(s.weightValue, 1)} ${s.weightUnit ?? 'kg'}`
                        : '—'}{' '}
                    × {s.reps ?? '—'}
                    {s.rir !== null ? ` (RIR ${s.rir})` : ''}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
};
