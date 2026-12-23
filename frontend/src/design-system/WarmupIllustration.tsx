import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Play, Sparkles } from 'lucide-react';
import {
  AnatomyViewer,
  pickPreferredOrientation,
  type BodyOrientation,
} from '@/components/anatomy';
import { motionForMovement } from '@/motion/motionLookup';
import { supports3d } from '@/motion/support';
import { mediaService } from '@/services/mediaService';

const MotionStage = lazy(() => import('@/motion/MotionStage'));

export type WarmupDiagramKind =
  | 'shoulder_circles'
  | 'thoracic_rotation'
  | 'scapular_control'
  | 'hip_mobility'
  | 'ankle_mobility'
  | 'lunge_reach'
  | 'band_pull'
  | 'bodyweight_squat'
  | 'breathing_stretch';

interface WarmupIllustrationProps {
  kind: WarmupDiagramKind;
  /** Slug real del movimiento (ej. wu-shoulder-circles, wu-hip-mobility, cd-chest-stretch). */
  movementSlug?: string | null;
  /** Slugs de músculos implicados para el respaldo anatómico 3D. */
  muscleSlugs?: string[];
  /** Sincroniza el ciclo de fases con el temporizador de calentamiento. */
  paused?: boolean;
  /** Variante cromática fría para vuelta a la calma / estiramientos. */
  tone?: 'warmup' | 'cooldown';
  className?: string;
}

const DIAGRAM_FALLBACK_MUSCLES: Record<WarmupDiagramKind, string[]> = {
  shoulder_circles: ['deltoide_anterior', 'deltoide_lateral', 'trapecio'],
  thoracic_rotation: ['romboides', 'oblicuos', 'pecho'],
  scapular_control: ['trapecio', 'romboides', 'deltoide_posterior'],
  band_pull: ['deltoide_posterior', 'romboides', 'trapecio'],
  hip_mobility: ['gluteos', 'cuadriceps', 'aductores'],
  ankle_mobility: ['pantorrillas', 'cuadriceps'],
  lunge_reach: ['cuadriceps', 'gluteos', 'isquiotibiales'],
  bodyweight_squat: ['cuadriceps', 'gluteos', 'isquiotibiales'],
  breathing_stretch: ['pecho', 'dorsal_ancho', 'abdomen'],
};

const DIAGRAM_SLUG_MAP: Partial<Record<WarmupDiagramKind, string>> = {
  shoulder_circles: 'wu-shoulder-circles',
  scapular_control: 'wu-shoulder-circles',
  band_pull: 'wu-shoulder-circles',
  hip_mobility: 'wu-hip-mobility',
  lunge_reach: 'wu-hip-mobility',
  bodyweight_squat: 'wu-hip-mobility',
  ankle_mobility: 'wu-hip-mobility',
};

/**
 * Demostración visual profesional para calentamientos y vuelta a la calma.
 * Reemplaza por completo los muñecos de palitos anteriores:
 * - El maniquí 3D animado hace el movimiento completo, sin conexión.
 * - Si el teléfono no puede dibujarlo y existe secuencia multifase (hombros / cadera-piernas), reproduce sus 3 fases en bucle
 *   sincronizado con el temporizador.
 * - Para estiramientos y movimientos sin secuencia dedicada, muestra el modelo anatómico 3D
 *   con los músculos implicados resaltados y cambio de vista frontal/posterior.
 */
export const WarmupIllustration: React.FC<WarmupIllustrationProps> = ({
  kind,
  movementSlug,
  muscleSlugs,
  paused = false,
  tone = 'warmup',
  className = '',
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lookupSlug = movementSlug ?? DIAGRAM_SLUG_MAP[kind] ?? null;
  const resolvedMedia = mediaService.resolveWarmupMedia(lookupSlug);
  const hasVideo =
    resolvedMedia?.contentType === 'video_mp4' || resolvedMedia?.contentType === 'video_webm';
  const phases = tone === 'cooldown' && !hasVideo ? [] : resolvedMedia?.phases ?? [];
  const hasSequence = phases.length > 0;

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !hasVideo) return;
    if (paused) el.pause();
    else void el.play().catch(() => {});
  }, [hasVideo, paused, resolvedMedia?.uri]);

  const [motionFailed, setMotionFailed] = useState(false);
  const motionKey = motionForMovement(movementSlug);

  const [phaseIdx, setPhaseIdx] = useState(0);
  const resolvedMuscles =
    muscleSlugs && muscleSlugs.length > 0 ? muscleSlugs : DIAGRAM_FALLBACK_MUSCLES[kind];
  const [orientation, setOrientation] = useState<BodyOrientation>(() =>
    pickPreferredOrientation(resolvedMuscles),
  );

  useEffect(() => {
    setPhaseIdx(0);
    setOrientation(pickPreferredOrientation(resolvedMuscles));
  }, [kind, movementSlug]);

  useEffect(() => {
    if (!hasSequence || paused) return;
    const id = window.setInterval(() => {
      setPhaseIdx((i) => (i + 1) % phases.length);
    }, 1150);
    return () => window.clearInterval(id);
  }, [hasSequence, paused, phases.length]);

  if (hasVideo && resolvedMedia) {
    return (
      <div
        className={`relative w-full max-w-[340px] rounded-[20px] bg-[#0D1014] border overflow-hidden ${
          tone === 'cooldown' ? 'border-[#4C8DFF]/40' : 'border-[var(--tg-border)]'
        } ${className}`}
      >
        <div className="relative h-[220px] w-full flex items-center justify-center bg-[#0D1014]">
          <video
            ref={videoRef}
            src={resolvedMedia.uri}
            poster={resolvedMedia.thumbnailUri}
            muted
            playsInline
            loop
            autoPlay={!paused}
            className="h-full w-full object-contain"
          />
          <div className="absolute top-2.5 left-2.5 flex items-center gap-1 rounded-full bg-[#080A0C]/85 border border-[var(--tg-accent-border)] px-2.5 py-0.5 text-[10.5px] font-bold text-[var(--tg-accent)]">
            <Play className="h-3 w-3 fill-current" />
            <span>Video offline en bucle</span>
          </div>
        </div>
      </div>
    );
  }

  if (motionKey && !motionFailed && supports3d()) {
    return (
      <div
        className={`relative w-full max-w-[340px] h-[250px] rounded-[20px] bg-[#0D1014] border overflow-hidden ${
          tone === 'cooldown' ? 'border-[#4C8DFF]/40' : 'border-[var(--tg-border)]'
        } ${className}`}
      >
        <Suspense fallback={null}>
          <MotionStage
            motionKey={motionKey}
            label="movimiento guiado"
            primarySlugs={resolvedMuscles}
            playing={!paused}
            onError={() => setMotionFailed(true)}
          />
        </Suspense>
      </div>
    );
  }

  if (hasSequence) {
    const active = phases[phaseIdx] ?? phases[0];
    return (
      <div
        className={`relative w-full max-w-[340px] rounded-[20px] bg-[#0D1014] border border-[var(--tg-border)] overflow-hidden ${className}`}
      >
        <div className="relative h-[220px] w-full flex items-center justify-center bg-[#0D1014]">
          <img
            src={active.uri}
            alt={active.label}
            draggable={false}
            className="h-full w-full object-contain select-none"
          />

          <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#080A0C]/85 border border-[var(--tg-accent-border)] px-2.5 py-0.5 text-[10.5px] font-bold text-[var(--tg-accent)]">
              <Sparkles className="h-3 w-3" />
              <span>
                Fase {phaseIdx + 1}/{phases.length} · {active.label}
              </span>
            </span>
          </div>
        </div>

        <div className="px-3 py-2 bg-[#111417] border-t border-[var(--tg-border)]/80 space-y-1.5">
          <div className="flex items-center gap-1.5">
            {phases.map((p, i) => (
              <button
                key={p.label}
                type="button"
                aria-label={`Ver ${p.label}`}
                onClick={() => setPhaseIdx(i)}
                className={`h-1.5 flex-1 rounded-full transition-colors cursor-pointer ${
                  i === phaseIdx ? 'bg-[var(--tg-accent)]' : 'bg-[var(--tg-surface-3)]'
                }`}
              />
            ))}
          </div>
          <p className="text-[11px] text-[var(--tg-text-secondary)] text-left leading-snug">
            {active.caption}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`relative w-full max-w-[340px] rounded-[20px] bg-[#0D1014] border p-3 ${
        tone === 'cooldown' ? 'border-[#4C8DFF]/35' : 'border-[var(--tg-border)]'
      } ${className}`}
    >
      <div className="flex items-center justify-between mb-1">
        <span
          className={`text-[10px] font-extrabold uppercase tracking-[0.15em] ${
            tone === 'cooldown' ? 'text-[#4C8DFF]' : 'text-[var(--tg-accent)]'
          }`}
        >
          {tone === 'cooldown' ? 'Zona de relajación y estiramiento' : 'Anatomía activa'}
        </span>
      </div>
      <AnatomyViewer
        primarySlugs={tone === 'cooldown' ? [] : resolvedMuscles}
        stabilizerSlugs={tone === 'cooldown' ? resolvedMuscles : []}
        orientation={orientation}
        onOrientationChange={setOrientation}
        showOrientationToggle
        showSide={false}
        allowZoom={false}
        interactive={false}
        heightClass="h-[205px]"
      />
    </div>
  );
};
