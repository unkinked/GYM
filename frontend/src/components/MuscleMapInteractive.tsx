import React, { useMemo, useState } from 'react';
import {
  AnatomyViewer,
  MUSCLE_DISPLAY_NAMES,
  pickPreferredOrientation,
  resolveSlugsToRegions,
  type AnatomyRegionId,
  type BodyOrientation,
} from './anatomy';

export { MUSCLE_DISPLAY_NAMES };

export interface MuscleMapInteractiveProps {
  /** Slugs de músculos primarios resaltados. */
  highlightedSlugs: string[];
  /** Slugs de músculos secundarios opcionales. */
  secondarySlugs?: string[];
  /** Slug o región seleccionada actualmente. */
  selectedSlug?: string | null;
  /** Callback al tocar una zona anatómica. */
  onSelectMuscle?: (slug: string) => void;
  /** Modo compacto para tarjetas embebidas (sin controles de zoom). */
  compact?: boolean;
  /** Mostrar selector de orientación (compatibilidad). */
  showViewToggle?: boolean;
  /** Orientación inicial opcional. */
  defaultView?: BodyOrientation;
  /** Permitir ampliar desde la vista embebida. */
  onExpand?: () => void;
  /** Altura opcional personalizada. */
  heightClass?: string;
}

/**
 * Wrapper de compatibilidad sobre el nuevo sistema anatómico 3D de estudio (AnatomyViewer).
 */
export const MuscleMapInteractive: React.FC<MuscleMapInteractiveProps> = ({
  highlightedSlugs,
  secondarySlugs = [],
  selectedSlug = null,
  onSelectMuscle,
  compact = false,
  showViewToggle,
  defaultView,
  onExpand,
  heightClass,
}) => {
  const autoView = useMemo(
    () => defaultView ?? pickPreferredOrientation(highlightedSlugs),
    [defaultView, highlightedSlugs],
  );
  const [orientation, setOrientation] = useState<BodyOrientation>(autoView);

  const selectedRegion: AnatomyRegionId | null = useMemo(() => {
    if (!selectedSlug) return null;
    const resolved = resolveSlugsToRegions([selectedSlug]);
    return resolved[0] ?? null;
  }, [selectedSlug]);

  return (
    <AnatomyViewer
      primarySlugs={highlightedSlugs}
      secondarySlugs={secondarySlugs}
      selectedRegion={selectedRegion}
      orientation={compact ? autoView : orientation}
      onOrientationChange={compact ? undefined : setOrientation}
      onSelectRegion={onSelectMuscle ? (regionId) => onSelectMuscle(regionId) : undefined}
      showOrientationToggle={showViewToggle ?? !compact}
      showSide={!compact}
      allowZoom={!compact}
      onExpand={onExpand}
      interactive={Boolean(onSelectMuscle)}
      heightClass={heightClass ?? (compact ? 'h-[168px]' : 'h-[360px]')}
    />
  );
};
