import React from 'react';
import { ExerciseMusclePreview } from '@/components/anatomy';
import { findExerciseMedia } from '@/data/mediaManifest';

interface ExerciseIllustrationProps {
  exerciseId?: string | null;
  muscleSlug?: string | null;
  secondaryMuscleSlugs?: string[];
  equipmentSlug?: string | null;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Ilustración profesional 100% offline para ejercicios.
 * Prioriza la miniatura de secuencia 3D real cuando existe en mediaManifest;
 * de lo contrario muestra la vista anatómica 3D de estudio con músculos resaltados.
 */
export const ExerciseIllustration: React.FC<ExerciseIllustrationProps> = ({
  exerciseId,
  muscleSlug,
  secondaryMuscleSlugs = [],
  equipmentSlug,
  size = 'md',
  className = '',
}) => {
  const mediaMatch = findExerciseMedia(exerciseId);

  if (mediaMatch && size !== 'lg') {
    const dim = size === 'sm' ? 'h-12 w-12 rounded-[12px]' : 'h-16 w-16 rounded-[14px]';
    return (
      <div
        className={`relative shrink-0 overflow-hidden bg-[#0D1014] border border-[var(--tg-border)] ${dim} ${className}`}
      >
        <img
          src={mediaMatch.entry.thumbnailUri}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="h-full w-full object-cover select-none"
        />
        <span
          aria-hidden="true"
          className="absolute bottom-1 right-1 h-2 w-2 rounded-full bg-[var(--tg-accent)] shadow-[0_0_6px_rgba(196,255,67,0.85)]"
        />
      </div>
    );
  }

  if (size === 'lg') {
    return (
      <div
        className={`relative w-full h-44 rounded-[16px] overflow-hidden bg-[#0D1014] border border-[var(--tg-border)] flex items-center justify-center ${className}`}
      >
        {mediaMatch ? (
          <img
            src={mediaMatch.entry.uri}
            alt=""
            aria-hidden="true"
            className="h-full w-full object-contain"
          />
        ) : (
          <ExerciseMusclePreview
            primarySlugs={muscleSlug ? [muscleSlug] : ['pecho']}
            secondarySlugs={secondaryMuscleSlugs}
            size="lg"
            cropToActive={false}
            className="border-0 bg-transparent"
          />
        )}
        {equipmentSlug && (
          <span className="absolute bottom-2.5 right-3 px-2.5 py-1 rounded-full bg-[#080A0C]/85 text-[11px] font-bold text-[var(--tg-text-secondary)] border border-[var(--tg-border)] capitalize">
            {equipmentSlug.replace(/_/g, ' ')}
          </span>
        )}
      </div>
    );
  }

  return (
    <ExerciseMusclePreview
      primarySlugs={muscleSlug ? [muscleSlug] : ['pecho']}
      secondarySlugs={secondaryMuscleSlugs}
      size={size === 'sm' ? 'xs' : 'sm'}
      className={className}
    />
  );
};
