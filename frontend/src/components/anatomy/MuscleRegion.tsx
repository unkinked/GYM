import React from 'react';
import {
  ANATOMY_REGIONS,
  type AnatomyRegionId,
  type BodyOrientation,
} from './anatomyRegions';

interface MuscleRegionLayerProps {
  orientation: BodyOrientation;
  selectedRegions?: AnatomyRegionId[];
  interactive?: boolean;
  onSelectRegion?: (regionId: AnatomyRegionId) => void;
}

/**
 * Capa de áreas táctiles separada de las máscaras visuales.
 * Permite seleccionar cualquiera de las 20 regiones anatómicas con precisión cómoda con una mano.
 */
export const MuscleRegion: React.FC<MuscleRegionLayerProps> = ({
  orientation,
  selectedRegions = [],
  interactive = true,
  onSelectRegion,
}) => {
  if (!interactive || !onSelectRegion) return null;

  return (
    <svg
      viewBox="0 0 360 640"
      className="absolute inset-0 h-full w-full"
      role="group"
      aria-label={`Zonas musculares interactivas vista ${orientation}`}
    >
      {ANATOMY_REGIONS.map((region) => {
        const hitPaths = region.hitPaths[orientation];
        if (!hitPaths || hitPaths.length === 0) return null;
        const isSelected = selectedRegions.includes(region.id);
        const focus = region.focusPoint[orientation];
        return (
          <g
            key={region.id}
            data-region={region.id}
            data-muscle={region.canonicalSlugs[0] ?? region.id}
            role="button"
            tabIndex={0}
            aria-label={region.name}
            aria-pressed={isSelected}
            onClick={() => onSelectRegion(region.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectRegion(region.id);
              }
            }}
            className="cursor-pointer focus:outline-none"
          >
            {hitPaths.map((d, i) => (
              <path
                key={i}
                d={d}
                fill="transparent"
                className="hover:fill-[#D6FF78]/10 transition-colors"
              />
            ))}
            {isSelected && focus && (
              <g className="pointer-events-none">
                <circle
                  cx={focus.x}
                  cy={focus.y}
                  r="8"
                  fill="#C4FF43"
                  fillOpacity="0.22"
                />
                <circle
                  cx={focus.x}
                  cy={focus.y}
                  r="3.5"
                  fill="#D6FF78"
                  stroke="#080A0C"
                  strokeWidth="1.2"
                />
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
};
