import React, { useMemo, useState } from 'react';
import { Maximize2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import {
  ANATOMY_IMAGES,
  ANATOMY_REGION_BY_ID,
  pickPreferredOrientation,
  resolveSlugsToRegions,
  type AnatomyRegionId,
  type BodyOrientation,
} from './anatomyRegions';
import { BodyOrientationSelector } from './BodyOrientationSelector';
import { MuscleHighlight } from './MuscleHighlight';
import { MuscleRegion } from './MuscleRegion';

export interface AnatomyViewerProps {
  /** Slugs de músculos primarios (admiten formato Claude o semilla). */
  loadPalette?: boolean;
  primarySlugs?: string[];
  /** Slugs de músculos secundarios. */
  secondarySlugs?: string[];
  /** Slugs de estabilizadores (solo si están documentados). */
  stabilizerSlugs?: string[];
  /** Región seleccionada actualmente. */
  selectedRegion?: AnatomyRegionId | null;
  /** Varias regiones seleccionadas a la vez; tiene prioridad sobre `selectedRegion`. */
  selectedRegions?: AnatomyRegionId[];
  /** Orientación controlada opcional. */
  orientation?: BodyOrientation;
  onOrientationChange?: (o: BodyOrientation) => void;
  onSelectRegion?: (regionId: AnatomyRegionId) => void;
  /** Mostrar selector frontal/posterior/lateral. */
  showOrientationToggle?: boolean;
  showSide?: boolean;
  /** Mostrar controles de zoom y restablecer vista. */
  allowZoom?: boolean;
  /** Botón opcional para ampliar el cuerpo (ej. desde tarjeta de Inicio). */
  onExpand?: () => void;
  /** Interactivo para tocar regiones. */
  interactive?: boolean;
  /** Clase de altura/tamaño del visor. */
  heightClass?: string;
  /** Zoom automático hacia la región seleccionada. */
  autoFocusSelected?: boolean;
  className?: string;
}

export const AnatomyViewer: React.FC<AnatomyViewerProps> = ({
  loadPalette,
  primarySlugs = [],
  secondarySlugs = [],
  stabilizerSlugs = [],
  selectedRegion: singleRegion = null,
  selectedRegions: manyRegions,
  orientation: controlledOrientation,
  onOrientationChange,
  onSelectRegion,
  showOrientationToggle = true,
  showSide = true,
  allowZoom = true,
  onExpand,
  interactive = true,
  heightClass = 'h-[370px]',
  autoFocusSelected = false,
  className = '',
}) => {
  const autoOrient = useMemo(() => pickPreferredOrientation(primarySlugs), [primarySlugs]);
  const [internalOrientation, setInternalOrientation] = useState<BodyOrientation>(autoOrient);
  const [zoom, setZoom] = useState<number>(1);

  const selectedRegions = manyRegions ?? (singleRegion ? [singleRegion] : []);
  const selectedRegion = selectedRegions[selectedRegions.length - 1] ?? null;

  const orientation = controlledOrientation ?? internalOrientation;
  const setOrientation = (next: BodyOrientation) => {
    if (onOrientationChange) onOrientationChange(next);
    else setInternalOrientation(next);
  };

  const primaryRegions = useMemo(() => resolveSlugsToRegions(primarySlugs), [primarySlugs]);
  const secondaryRegions = useMemo(() => resolveSlugsToRegions(secondarySlugs), [secondarySlugs]);
  const stabilizerRegions = useMemo(() => resolveSlugsToRegions(stabilizerSlugs), [stabilizerSlugs]);

  const effectiveZoom = autoFocusSelected && selectedRegion && zoom === 1 ? 1.42 : zoom;

  const transformOrigin = useMemo(() => {
    const focusTarget = selectedRegion ?? primaryRegions[0] ?? null;
    if (!focusTarget || effectiveZoom <= 1.01) return '50% 45%';
    const def = ANATOMY_REGION_BY_ID.get(focusTarget);
    const pt = def?.focusPoint[orientation];
    if (!pt) return '50% 45%';
    return `${((pt.x / 360) * 100).toFixed(1)}% ${((pt.y / 640) * 100).toFixed(1)}%`;
  }, [selectedRegion, primaryRegions, orientation, effectiveZoom]);

  return (
    <div className={`flex flex-col items-center w-full ${className}`}>
      {(showOrientationToggle || allowZoom || onExpand) && (
        <div className="flex items-center justify-between w-full gap-2 mb-2.5">
          {showOrientationToggle ? (
            <BodyOrientationSelector
              value={orientation}
              onChange={setOrientation}
              showSide={showSide}
              compact
            />
          ) : (
            <span />
          )}

          <div className="flex items-center gap-1">
            {allowZoom && (
              <>
                <button
                  type="button"
                  aria-label="Alejar anatomía"
                  disabled={zoom <= 1}
                  onClick={() => setZoom((z) => Math.max(1, Number((z - 0.35).toFixed(2))))}
                  className="h-7 w-7 rounded-[9px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] flex items-center justify-center text-[var(--tg-text-secondary)] disabled:opacity-35 cursor-pointer"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Acercar anatomía"
                  disabled={zoom >= 2.05}
                  onClick={() => setZoom((z) => Math.min(2.05, Number((z + 0.35).toFixed(2))))}
                  className="h-7 w-7 rounded-[9px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] flex items-center justify-center text-[var(--tg-text-secondary)] disabled:opacity-35 cursor-pointer"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
                {zoom > 1 && (
                  <button
                    type="button"
                    aria-label="Restablecer vista"
                    onClick={() => setZoom(1)}
                    className="h-7 w-7 rounded-[9px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] flex items-center justify-center text-[var(--tg-accent)] cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                )}
              </>
            )}
            {onExpand && (
              <button
                type="button"
                aria-label="Ampliar mapa anatómico"
                onClick={onExpand}
                className="h-7 w-7 rounded-[9px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] flex items-center justify-center text-[var(--tg-text)] cursor-pointer"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Escenario anatómico 3D de estudio */}
      <div
        className={`relative w-full ${heightClass} flex items-center justify-center overflow-hidden rounded-[16px]`}
      >
        {/* Halo de estudio muy discreto detrás del cuerpo */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 52% 60% at 50% 42%, rgba(196,255,67,0.065) 0%, rgba(104,115,127,0.04) 48%, transparent 78%)',
          }}
        />

        <div
          className="relative h-full aspect-[9/16] transition-transform duration-300 ease-out will-change-transform"
          style={{
            transform: `scale(${effectiveZoom})`,
            transformOrigin,
          }}
        >
          <img
            src={ANATOMY_IMAGES[orientation]}
            alt={`Anatomía humana atlética vista ${orientation === 'front' ? 'frontal' : orientation === 'back' ? 'posterior' : 'lateral'}`}
            draggable={false}
            className="h-full w-full object-contain select-none pointer-events-none"
          />

          <MuscleHighlight loadPalette={loadPalette}
            orientation={orientation}
            primaryRegions={primaryRegions}
            secondaryRegions={secondaryRegions}
            stabilizerRegions={stabilizerRegions}
            selectedRegions={selectedRegions}
          />

          <MuscleRegion
            orientation={orientation}
            selectedRegions={selectedRegions}
            interactive={interactive}
            onSelectRegion={onSelectRegion}
          />
        </div>
      </div>
    </div>
  );
};
