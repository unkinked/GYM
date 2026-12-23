import React from 'react';
import { Calendar, ChevronRight, Clock, Dumbbell, Star } from 'lucide-react';
import type { Exercise } from '@/types/api';
import { Badge } from '@/design-system/Badge';
import { BottomSheet } from '@/design-system/BottomSheet';
import { formatShortDateEs } from '@/utils/dates';
import { ANATOMY_REGION_BY_ID, type AnatomyRegionId } from './anatomyRegions';

export interface MuscleRegionStats {
  weeklySets: number;
  lastTrainedIso: string | null;
  totalSessions: number;
  nextRoutineLabel: string | null;
}

interface MuscleInformationSheetProps {
  open: boolean;
  onClose: () => void;
  /** Una o varias regiones: la ficha resume la combinación. */
  regionIds: AnatomyRegionId[];
  stats: MuscleRegionStats;
  exercises: Exercise[];
  favorites: Exercise[];
  onOpenExercise: (ex: Exercise) => void;
}

/**
 * Ficha detallada al pulsar un músculo en el mapa anatómico.
 * Muestra únicamente datos reales (nunca porcentajes inventados de recuperación muscular).
 */
export const MuscleInformationSheet: React.FC<MuscleInformationSheetProps> = ({
  open,
  onClose,
  regionIds,
  stats,
  exercises,
  favorites,
  onOpenExercise,
}) => {
  const defs = regionIds.map((id) => ANATOMY_REGION_BY_ID.get(id)).filter((d) => d !== undefined);
  const names = defs.map((d) => (defs.length > 1 ? d.shortName : d.name)).join(' + ');

  return (
    <BottomSheet
      open={open && defs.length > 0}
      onClose={onClose}
      title={names}
      subtitle="Datos reales de tu historial local"
    >
      {defs.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <Badge tone={stats.weeklySets > 0 ? 'accent' : 'neutral'}>
              {stats.weeklySets} {stats.weeklySets === 1 ? 'serie' : 'series'} efectivas (7 días)
            </Badge>
            {stats.nextRoutineLabel && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4C8DFF]">
                <Clock className="h-3.5 w-3.5" />
                {stats.nextRoutineLabel}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)]/70 p-3">
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--tg-text-secondary)]">
                <Calendar className="h-3.5 w-3.5 text-[#4C8DFF]" />
                <span>Último entrenamiento</span>
              </div>
              <div className="text-[15px] font-bold text-[var(--tg-text)] mt-1 tabular-nums">
                {stats.lastTrainedIso ? formatShortDateEs(stats.lastTrainedIso) : 'Sin registros'}
              </div>
            </div>
            <div className="rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)]/70 p-3">
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--tg-text-secondary)]">
                <Dumbbell className="h-3.5 w-3.5 text-[var(--tg-accent)]" />
                <span>Sesiones totales</span>
              </div>
              <div className="text-[15px] font-bold text-[var(--tg-text)] mt-1 tabular-nums">
                {stats.totalSessions}
              </div>
            </div>
          </div>

          {favorites.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--tg-text-secondary)]">
                Favoritos en {defs.map((d) => d.shortName).join(', ')}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {favorites.map((ex) => (
                  <button
                    key={ex.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenExercise(ex);
                    }}
                    className="inline-flex items-center gap-1 rounded-full bg-[var(--tg-accent-soft)] border border-[var(--tg-accent-border)] px-2.5 py-1 text-[11.5px] font-bold text-[var(--tg-accent)] cursor-pointer"
                  >
                    <Star className="h-3 w-3 fill-current" />
                    <span>{ex.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--tg-text-secondary)]">
              Ejercicios asociados ({exercises.length})
            </span>
            {exercises.length === 0 ? (
              <p className="text-[12.5px] text-[var(--tg-text-secondary)]">
                No hay ejercicios asignados directamente a {names.toLowerCase()} en el catálogo local.
              </p>
            ) : (
              <div className="space-y-1.5">
                {exercises.map((ex) => (
                  <button
                    key={ex.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenExercise(ex);
                    }}
                    className="w-full flex items-center justify-between rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)]/70 px-3 py-2.5 text-left hover:bg-[var(--tg-surface-3)] cursor-pointer"
                  >
                    <span className="text-[13px] font-semibold text-[var(--tg-text)] pr-2">
                      {ex.name}
                    </span>
                    <ChevronRight className="h-4 w-4 text-[var(--tg-text-secondary)] shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </BottomSheet>
  );
};
