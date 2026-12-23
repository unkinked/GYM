import React from 'react';
import {
  ANATOMY_REGIONS,
  type AnatomyRegionId,
  type BodyOrientation,
} from './anatomyRegions';
import { AnatomyViewer } from './AnatomyViewer';

export interface MuscleMapProps {
  primarySlugs?: string[];
  secondarySlugs?: string[];
  stabilizerSlugs?: string[];
  selectedRegion?: AnatomyRegionId | null;
  /** Varias regiones seleccionadas a la vez; tiene prioridad sobre `selectedRegion`. */
  selectedRegions?: AnatomyRegionId[];
  orientation?: BodyOrientation;
  onOrientationChange?: (o: BodyOrientation) => void;
  onSelectRegion?: (regionId: AnatomyRegionId) => void;
  showSide?: boolean;
  showQuickChips?: boolean;
  heightClass?: string;
  compact?: boolean;
}

export const MuscleMap: React.FC<MuscleMapProps> = ({
  primarySlugs = [],
  secondarySlugs = [],
  stabilizerSlugs = [],
  selectedRegion = null,
  selectedRegions = selectedRegion ? [selectedRegion] : [],
  orientation,
  onOrientationChange,
  onSelectRegion,
  showSide = true,
  showQuickChips = false,
  heightClass,
  compact = false,
}) => {
  const viewOrientation = orientation ?? 'front';

  const visibleRegions = ANATOMY_REGIONS.filter(
    (r) => (r.visualPaths[viewOrientation]?.length ?? 0) > 0,
  );

  return (
    <div className="w-full flex flex-col items-center gap-3">
      <AnatomyViewer
        primarySlugs={primarySlugs}
        secondarySlugs={secondarySlugs}
        stabilizerSlugs={stabilizerSlugs}
        selectedRegions={selectedRegions}
        orientation={orientation}
        onOrientationChange={onOrientationChange}
        onSelectRegion={onSelectRegion}
        showOrientationToggle={!compact}
        showSide={showSide}
        allowZoom={!compact}
        interactive={Boolean(onSelectRegion)}
        heightClass={heightClass ?? (compact ? 'h-[190px]' : 'h-[370px]')}
      />

      {showQuickChips && onSelectRegion && (
        <div className="w-full flex flex-wrap justify-center gap-1.5 pt-0.5">
          {visibleRegions.map((r) => {
            const active = selectedRegions.includes(r.id);
            return (
              <button
                key={r.id}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectRegion(r.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-all cursor-pointer ${
                  active
                    ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)] border-[var(--tg-accent)]'
                    : 'bg-[var(--tg-surface-2)] text-[var(--tg-text-secondary)] border-[var(--tg-border)] hover:text-[var(--tg-text)]'
                }`}
              >
                {r.shortName}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
