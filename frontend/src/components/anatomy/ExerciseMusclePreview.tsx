import React, { useMemo } from 'react';
import {
  ANATOMY_IMAGES,
  ANATOMY_REGION_BY_ID,
  pickPreferredOrientation,
  resolveSlugsToRegions,
  type BodyOrientation,
} from './anatomyRegions';
import { MuscleHighlight } from './MuscleHighlight';

interface ExerciseMusclePreviewProps {
  primarySlugs: string[];
  secondarySlugs?: string[];
  orientation?: BodyOrientation;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  /** Enfoca suavemente la zona muscular principal en tamaños pequeños. */
  cropToActive?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<ExerciseMusclePreviewProps['size']>, string> = {
  xs: 'h-12 w-12 rounded-[11px]',
  sm: 'h-16 w-16 rounded-[13px]',
  md: 'h-[118px] w-[96px] rounded-[15px]',
  lg: 'h-[210px] w-[142px] rounded-[16px]',
};

/**
 * Miniatura anatómica 3D de estudio para tarjetas de ejercicios, entrenamientos y resúmenes.
 * Sustituye por completo las figuras geométricas / iconos de polígonos de RC1.
 */
export const ExerciseMusclePreview: React.FC<ExerciseMusclePreviewProps> = ({
  primarySlugs,
  secondarySlugs = [],
  orientation: forcedOrientation,
  size = 'sm',
  cropToActive = true,
  className = '',
}) => {
  const orientation = forcedOrientation ?? pickPreferredOrientation(primarySlugs);
  const primaryRegions = useMemo(() => resolveSlugsToRegions(primarySlugs), [primarySlugs]);
  const secondaryRegions = useMemo(() => resolveSlugsToRegions(secondarySlugs), [secondarySlugs]);

  const { scale, origin } = useMemo(() => {
    if (!cropToActive || size === 'lg') return { scale: 1.06, origin: '50% 44%' };
    const first = primaryRegions[0];
    const pt = first ? ANATOMY_REGION_BY_ID.get(first)?.focusPoint[orientation] : undefined;
    if (!pt) return { scale: 1.25, origin: '50% 38%' };
    return {
      scale: size === 'xs' || size === 'sm' ? 1.75 : 1.38,
      origin: `${((pt.x / 360) * 100).toFixed(0)}% ${((pt.y / 640) * 100).toFixed(0)}%`,
    };
  }, [cropToActive, primaryRegions, orientation, size]);

  return (
    <div
      className={`relative shrink-0 overflow-hidden bg-[#0E1115] border border-[var(--tg-border)] flex items-center justify-center ${SIZE_CLASSES[size]} ${className}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 40%, rgba(196,255,67,0.09) 0%, transparent 72%)',
        }}
      />
      <div
        className="relative h-full aspect-[9/16]"
        style={{
          transform: `scale(${scale})`,
          transformOrigin: origin,
        }}
      >
        <img
          src={ANATOMY_IMAGES[orientation]}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="h-full w-full object-contain select-none"
        />
        <MuscleHighlight
          orientation={orientation}
          primaryRegions={primaryRegions}
          secondaryRegions={secondaryRegions}
        />
      </div>
    </div>
  );
};
