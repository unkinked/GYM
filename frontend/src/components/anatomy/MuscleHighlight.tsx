import React from 'react';
import {
  ANATOMY_REGION_BY_ID,
  type AnatomyRegionId,
  type BodyOrientation,
} from './anatomyRegions';

export type MuscleHighlightRole = 'primary' | 'secondary' | 'stabilizer' | 'selected';

interface MuscleHighlightProps {
  loadPalette?: boolean;
  orientation: BodyOrientation;
  primaryRegions: AnatomyRegionId[];
  secondaryRegions?: AnatomyRegionId[];
  stabilizerRegions?: AnatomyRegionId[];
  selectedRegions?: AnatomyRegionId[];
}

const ROLE_FILL: Record<MuscleHighlightRole, { color: string; glow: string; opacity: number; liftOpacity: number }> = {
  selected: { color: '#D6FF78', glow: '#C4FF43', opacity: 0.96, liftOpacity: 0.34 },
  primary: { color: '#C4FF43', glow: '#C4FF43', opacity: 0.88, liftOpacity: 0.24 },
  secondary: { color: '#799D38', glow: '#799D38', opacity: 0.72, liftOpacity: 0.14 },
  stabilizer: { color: '#4C8DFF', glow: '#4C8DFF', opacity: 0.62, liftOpacity: 0.12 },
};

/**
 * Capa visual pura de resaltado anatómico.
 * Usa mix-blend-mode: color + una capa sutil de brillo soft-light con bordes difuminados
 * para preservar 100% del volumen 3D, las fibras y el sombreado de estudio del cuerpo base.
 */
export const MuscleHighlight: React.FC<MuscleHighlightProps> = ({
  loadPalette,
  orientation,
  primaryRegions,
  secondaryRegions = [],
  stabilizerRegions = [],
  selectedRegions = [],
}) => {
  const filterId = React.useId().replace(/:/g, "");

  const renderRolePaths = (regions: AnatomyRegionId[], role: MuscleHighlightRole) => {
    const color = loadPalette && role !== 'selected'
      ? { primary: '#ff7974', secondary: '#ffb349', stabilizer: '#85d8ff' }[role] : null;
    const style = color ? { ...ROLE_FILL[role], color, glow: color } : ROLE_FILL[role];
    return regions.map((regionId) => {
      const def = ANATOMY_REGION_BY_ID.get(regionId);
      const paths = def?.visualPaths[orientation];
      if (!paths || paths.length === 0) return null;
      return (
        <g key={`${role}-${regionId}`}>
          {paths.map((d, idx) => (
            <React.Fragment key={idx}>
              {/* Capa de tinte anatómico (preserva luz y sombra 3D reales) */}
              <path
                d={d}
                fill={style.color}
                fillOpacity={style.opacity}
                filter={`url(#${filterId})`}
                style={{ mixBlendMode: 'color' }}
              />
              {/* Realce luminoso sutil para definición sobre grafito oscuro */}
              <path
                d={d}
                fill={style.glow}
                fillOpacity={style.liftOpacity}
                filter={`url(#${filterId})`}
                style={{ mixBlendMode: 'screen' }}
              />
              {role === 'selected' && (
                <path
                  d={d}
                  fill="none"
                  stroke="#D6FF78"
                  strokeWidth="1.4"
                  strokeOpacity="0.85"
                />
              )}
            </React.Fragment>
          ))}
        </g>
      );
    });
  };

  const primarySet = new Set(primaryRegions);
  const secondaryFiltered = secondaryRegions.filter((r) => !primarySet.has(r) && !selectedRegions.includes(r));
  const stabilizerFiltered = stabilizerRegions.filter(
    (r) => !primarySet.has(r) && !secondaryFiltered.includes(r) && !selectedRegions.includes(r),
  );
  const primaryFiltered = primaryRegions.filter((r) => !selectedRegions.includes(r));

  return (
    <svg
      viewBox="0 0 360 640"
      className="absolute inset-0 h-full w-full pointer-events-none select-none"
      aria-hidden="true"
    >
      <defs>
        <filter id={filterId} x="-25%" y="-25%" width="150%" height="150%">
          <feGaussianBlur stdDeviation="4.2" />
        </filter>
      </defs>
      {renderRolePaths(stabilizerFiltered, 'stabilizer')}
      {renderRolePaths(secondaryFiltered, 'secondary')}
      {renderRolePaths(primaryFiltered, 'primary')}
      {renderRolePaths(selectedRegions, 'selected')}
    </svg>
  );
};
