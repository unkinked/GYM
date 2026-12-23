import React, { Suspense, lazy, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  HardDrive,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { Exercise } from '@/types/api';
import { Badge } from '@/design-system/Badge';
import {
  AnatomyViewer,
  MUSCLE_DISPLAY_NAMES,
  pickPreferredOrientation,
  type BodyOrientation,
} from '@/components/anatomy';
import type { MediaManifestEntry } from '@/data/mediaManifest';
import { formatBytesCompact, mediaService, type RemoteMediaCatalogItem } from '@/services/mediaService';
import type { MotionStageHandle } from '@/motion/MotionStage';
import { motionForExercise } from '@/motion/motionLookup';
import { supports3d } from '@/motion/support';
import { workoutRepo } from '@/repositories/workoutRepo';
import { formatShortDateEs } from '@/utils/dates';
import { formatWeightWithUnit } from '@/utils/weights';

const MotionStage = lazy(() => import('@/motion/MotionStage'));

export type PlaybackSpeed = 0.25 | 0.5 | 0.75 | 1;
type MainPanelTab = 'technique' | 'muscles' | 'history';
type GuideSubTab = 'preparation' | 'execution' | 'errors';

export interface ExerciseMediaPlayerProps {
  exercise: Exercise;
  primaryMuscleSlug: string | null;
  secondaryMuscleSlugs?: string[];
  /** Recurso multimedia opcional (si se omite, se resuelve desde mediaService). */
  media?: MediaManifestEntry | null;
  /** Recurso remoto descargable opcional del servidor PC. */
  remoteDownloadOption?: RemoteMediaCatalogItem | null;
  /** Mostrar pestañas inferiores Técnica | Músculos | Historial. */
  showPhaseInstructions?: boolean;
  /** Compacto para incrustar en WorkoutScreen sin recargar la cabecera. */
  compact?: boolean;
  /** Permite minimizar la demostración durante entrenamiento activo. */
  minimizable?: boolean;
  onMinimize?: () => void;
  /** Reproducción automática inicial (respeta reduce-motion). */
  autoPlay?: boolean;
  className?: string;
}

const SPEEDS: PlaybackSpeed[] = [0.25, 0.5, 0.75, 1];

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const ExerciseMediaPlayer: React.FC<ExerciseMediaPlayerProps> = ({
  exercise,
  primaryMuscleSlug,
  secondaryMuscleSlugs = [],
  media: providedMedia,
  remoteDownloadOption = null,
  showPhaseInstructions = true,
  compact = false,
  minimizable = false,
  onMinimize,
  autoPlay = true,
  className = '',
}) => {
  const playerId = useId();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const media = useMemo(
    () => (providedMedia !== undefined ? providedMedia : mediaService.resolveExerciseMedia(exercise.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [providedMedia, exercise.id, refreshTick],
  );

  const hasVideo = media?.contentType === 'video_mp4' || media?.contentType === 'video_webm';
  const phases = media?.phases ?? [];
  // Orden de preferencia: vídeo del PC, animación 3D, fotos por fases y, si nada sirve, cuerpo fijo
  const stageRef = useRef<MotionStageHandle | null>(null);
  const [motionFailed, setMotionFailed] = useState(false);
  const motionKey = useMemo(() => motionForExercise(exercise), [exercise]);
  const has3d = !hasVideo && Boolean(motionKey) && !motionFailed && supports3d();
  const hasPhaseSequence = !has3d && media?.contentType === 'phase_sequence' && phases.length > 0;
  const canPlay = hasVideo || has3d || hasPhaseSequence;
  const angles = media?.angles ?? [];

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const [playing, setPlaying] = useState<boolean>(
    Boolean(autoPlay && !prefersReducedMotion && canPlay),
  );
  const [loop, setLoop] = useState<boolean>(true);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [phaseIndex, setPhaseIndex] = useState<number>(0);
  const [angleIndex, setAngleIndex] = useState<number>(0);
  const [videoTime, setVideoTime] = useState<number>(0);
  const [videoDuration, setVideoDuration] = useState<number>(media?.durationSeconds ?? 0);
  const [fullscreen, setFullscreen] = useState<boolean>(false);
  const [panelTab, setPanelTab] = useState<MainPanelTab>('technique');
  const [guideTab, setGuideTab] = useState<GuideSubTab>('execution');
  const [downloading, setDownloading] = useState(false);
  const [downloadMsg, setDownloadMsg] = useState<string | null>(null);
  const [historyRows, setHistoryRows] = useState<
    Awaited<ReturnType<typeof workoutRepo.getExerciseHistory>>
  >([]);

  const primaryList = useMemo(
    () => (primaryMuscleSlug ? [primaryMuscleSlug] : []),
    [primaryMuscleSlug],
  );
  const defaultOrient = useMemo(() => pickPreferredOrientation(primaryList), [primaryList]);
  const [anatomyOrientation, setAnatomyOrientation] = useState<BodyOrientation>(defaultOrient);

  useEffect(() => {
    setPhaseIndex(0);
    setAngleIndex(0);
    setVideoTime(0);
    setPanelTab('technique');
    setAnatomyOrientation(defaultOrient);
    setDownloadMsg(null);
    setPlaying(Boolean(autoPlay && !prefersReducedMotion && canPlay));
    return () => {
      mediaService.releasePlayback(playerId);
      if (videoRef.current) videoRef.current.pause();
    };
  }, [exercise.id, defaultOrient, autoPlay, prefersReducedMotion, canPlay, playerId]);

  useEffect(() => {
    if (panelTab !== 'history') return;
    void workoutRepo.getExerciseHistory(exercise.id).then(setHistoryRows);
  }, [panelTab, exercise.id]);

  useEffect(() => {
    if (playing) {
      mediaService.claimPlayback(playerId, () => setPlaying(false));
    }
  }, [playing, playerId]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) setPlaying(false);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !hasVideo) return;
    el.playbackRate = speed;
    el.loop = loop;
    if (playing) {
      void el.play().catch(() => setPlaying(false));
    } else {
      el.pause();
    }
  }, [hasVideo, playing, speed, loop, angleIndex]);

  useEffect(() => {
    if (!hasPhaseSequence || !playing || panelTab === 'muscles') return;
    const baseMs = 1100;
    const intervalMs = Math.round(baseMs / speed);
    const id = window.setInterval(() => {
      setPhaseIndex((prev) => {
        if (prev < phases.length - 1) return prev + 1;
        if (loop) return 0;
        setPlaying(false);
        return prev;
      });
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [hasPhaseSequence, playing, speed, loop, phases.length, panelTab]);

  const jumpToStart = () => {
    if (has3d) { stageRef.current?.seek(0); return; }
    if (hasVideo && videoRef.current) {
      videoRef.current.currentTime = 0;
      setVideoTime(0);
    } else {
      setPhaseIndex(0);
    }
  };

  const jumpToEnd = () => {
    if (has3d) { setPlaying(false); stageRef.current?.end(); return; }
    if (hasVideo && videoRef.current && Number.isFinite(videoRef.current.duration)) {
      const target = Math.max(0, videoRef.current.duration - 0.1);
      videoRef.current.currentTime = target;
      setVideoTime(target);
    } else if (phases.length > 0) {
      setPhaseIndex(phases.length - 1);
    }
  };

  const stepPhase = (delta: number) => {
    if (has3d) { setPlaying(false); stageRef.current?.step(delta * 0.08); return; }
    if (hasVideo && videoRef.current) {
      const next = Math.max(
        0,
        Math.min(videoRef.current.duration || 10, videoRef.current.currentTime + delta * 0.5),
      );
      videoRef.current.currentTime = next;
      setVideoTime(next);
      return;
    }
    if (phases.length === 0) return;
    setPlaying(false);
    setPhaseIndex((prev) => (prev + delta + phases.length) % phases.length);
  };

  const handleReplay = () => {
    jumpToStart();
    if (panelTab === 'muscles') setPanelTab('technique');
    setPlaying(true);
  };

  const handleDownloadLocal = async () => {
    if (!remoteDownloadOption) return;
    setDownloading(true);
    setDownloadMsg(null);
    try {
      const res = await mediaService.downloadRemoteItem(remoteDownloadOption);
      if (res.ok) {
        setDownloadMsg('Video guardado en el dispositivo para uso offline.');
        setRefreshTick((t) => t + 1);
      } else {
        setDownloadMsg(res.reason ?? 'No se pudo descargar el video.');
      }
    } finally {
      setDownloading(false);
    }
  };

  const handleDeleteLocal = async () => {
    if (!media || media.availability !== 'cached_local') return;
    await mediaService.deleteDownloadedItem(media.id);
    setDownloadMsg('Descarga eliminada del almacenamiento local.');
    setRefreshTick((t) => t + 1);
  };

  const activePhase = phases[phaseIndex] ?? null;
  const activeVideoSrc = angles[angleIndex]?.uri ?? media?.uri ?? '';

  const fileStatusLabel = has3d
    ? 'Animación 3D'
    : media?.availability === 'cached_local'
      ? `Descargado · ${formatBytesCompact(media.sizeBytes)}`
      : media?.availability === 'bundled_offline'
        ? hasVideo
          ? 'Video offline'
          : 'Secuencia 3 fases'
        : remoteDownloadOption
          ? `Disponible en PC · ${formatBytesCompact(remoteDownloadOption.sizeBytes)}`
          : 'Vista anatómica 3D';

  const renderVisualStage = (isFs: boolean) => {
    const stageHeight = isFs ? 'h-[54dvh] max-h-[460px]' : compact ? 'h-[205px]' : 'h-[262px]';
    const showingAnatomy = panelTab === 'muscles' || !canPlay;

    if (showingAnatomy) {
      return (
        <div
          className={`relative w-full ${stageHeight} bg-[#0B0D10] rounded-[16px] border border-[var(--tg-border)] overflow-hidden p-2.5 flex flex-col`}
        >
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[var(--tg-accent)]">
              {panelTab === 'muscles' ? 'Mapa muscular activo' : 'Vista anatómica 3D'}
            </span>
            <span className="text-[10px] font-semibold text-[var(--tg-text-secondary)]">
              {fileStatusLabel}
            </span>
          </div>
          <div className="flex-1 min-h-0 flex items-center justify-center">
            <AnatomyViewer
              primarySlugs={primaryList}
              secondarySlugs={secondaryMuscleSlugs}
              orientation={anatomyOrientation}
              onOrientationChange={setAnatomyOrientation}
              showOrientationToggle
              showSide
              allowZoom={isFs}
              interactive={false}
              heightClass={isFs ? 'h-[42dvh]' : compact ? 'h-[150px]' : 'h-[198px]'}
            />
          </div>
        </div>
      );
    }

    return (
      <div
        className={`relative w-full ${stageHeight} bg-[#0D1014] rounded-[16px] border border-[var(--tg-border)] overflow-hidden flex items-center justify-center`}
      >
        {hasVideo && media ? (
          <video
            ref={videoRef}
            src={activeVideoSrc}
            poster={media.thumbnailUri}
            muted
            playsInline
            loop={loop}
            onTimeUpdate={(e) => setVideoTime(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => setVideoDuration(e.currentTarget.duration || media.durationSeconds)}
            className="h-full w-full object-contain"
          />
        ) : has3d && motionKey ? (
          <Suspense fallback={null}>
            <MotionStage
              ref={stageRef}
              motionKey={motionKey}
              label={exercise.name}
              primarySlugs={primaryList}
              secondarySlugs={secondaryMuscleSlugs}
              playing={playing && (isFs || !fullscreen)}
              speed={speed}
              loop={loop}
              onFinish={() => setPlaying(false)}
              onError={() => setMotionFailed(true)}
            />
          </Suspense>
        ) : activePhase ? (
          <img
            src={activePhase.uri}
            alt={`${exercise.name} — ${activePhase.label}`}
            draggable={false}
            className="h-full w-full object-contain transition-opacity duration-200 select-none"
          />
        ) : null}

        {/* Badges superiores */}
        <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none">
          {hasVideo ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#080A0C]/85 border border-[var(--tg-accent-border)] px-2.5 py-1 text-[10.5px] font-bold text-[var(--tg-accent)] backdrop-blur-sm tabular-nums">
              <Play className="h-3 w-3 fill-current" />
              <span>
                {fmtTime(videoTime)} / {fmtTime(videoDuration)} · {speed}x
              </span>
            </span>
          ) : has3d ? (
            <span className="rounded-full bg-[#080A0C]/85 border border-[var(--tg-border)] px-2 py-0.5 text-[10px] font-bold text-[var(--tg-text-secondary)]">
              Desliza para girar
            </span>
          ) : activePhase ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#080A0C]/85 border border-[var(--tg-accent-border)] px-2.5 py-1 text-[10.5px] font-bold text-[var(--tg-accent)] backdrop-blur-sm">
              <Sparkles className="h-3 w-3" />
              <span>
                {phaseIndex + 1}/{phases.length} · {activePhase.label}
              </span>
            </span>
          ) : null}

          <span className="rounded-full bg-[#080A0C]/85 border border-[var(--tg-border)] px-2 py-0.5 text-[10px] font-bold text-[var(--tg-text-secondary)]">
            {fileStatusLabel}
          </span>
        </div>

        {/* Barra de progreso inferior */}
        {hasVideo ? (
          <div className="absolute bottom-2 left-3 right-3 flex items-center gap-2">
            <input
              type="range"
              aria-label="Progreso del video"
              min={0}
              max={Math.max(0.1, videoDuration)}
              step={0.05}
              value={Math.min(videoTime, Math.max(0.1, videoDuration))}
              onChange={(e) => {
                const v = Number(e.target.value);
                setVideoTime(v);
                if (videoRef.current) videoRef.current.currentTime = v;
              }}
              className="w-full accent-[#C4FF43] h-1.5 cursor-pointer"
            />
          </div>
        ) : hasPhaseSequence ? (
          <div className="absolute bottom-2 left-3 right-3 flex items-center gap-1.5">
            {phases.map((p, idx) => (
              <button
                key={p.label}
                type="button"
                aria-label={`Ver ${p.label}`}
                onClick={() => {
                  setPlaying(false);
                  setPhaseIndex(idx);
                }}
                className={`h-1.5 flex-1 rounded-full transition-all cursor-pointer ${
                  idx === phaseIndex
                    ? 'bg-[var(--tg-accent)]'
                    : idx < phaseIndex
                      ? 'bg-[#799D38]'
                      : 'bg-white/20'
                }`}
              />
            ))}
          </div>
        ) : null}
      </div>
    );
  };

  const renderControls = (isFs: boolean) => (
    <div className="space-y-2">
      {activePhase && panelTab !== 'muscles' && hasPhaseSequence && (
        <p className="text-[11.5px] text-[var(--tg-text-secondary)] leading-snug px-0.5">
          <strong className="text-[var(--tg-text)]">{activePhase.label}:</strong> {activePhase.caption}
        </p>
      )}

      {/* Controles principales */}
      {canPlay && (
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Posición inicial"
              onClick={jumpToStart}
              className="h-8 px-2 rounded-[10px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] text-[11px] font-bold text-[var(--tg-text-secondary)] hover:text-[var(--tg-text)] flex items-center gap-1 cursor-pointer"
            >
              <SkipBack className="h-3.5 w-3.5" />
              {!compact && <span>Inicio</span>}
            </button>
            <button
              type="button"
              aria-label="Paso anterior"
              onClick={() => stepPhase(-1)}
              className="h-8 w-8 rounded-[10px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] text-[var(--tg-text)] flex items-center justify-center cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label={playing ? 'Pausar demostración' : 'Reproducir demostración'}
              onClick={() => {
                if (panelTab === 'muscles') setPanelTab('technique');
                setPlaying((p) => !p);
              }}
              className="h-8 px-3 rounded-[10px] bg-[var(--tg-accent)] text-[var(--tg-accent-ink)] font-extrabold text-[11.5px] flex items-center gap-1 cursor-pointer"
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 fill-current" />}
              <span>{playing ? 'Pausa' : 'Reproducir'}</span>
            </button>
            <button
              type="button"
              aria-label="Paso siguiente"
              onClick={() => stepPhase(1)}
              className="h-8 w-8 rounded-[10px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] text-[var(--tg-text)] flex items-center justify-center cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Posición final"
              onClick={jumpToEnd}
              className="h-8 px-2 rounded-[10px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] text-[11px] font-bold text-[var(--tg-text-secondary)] hover:text-[var(--tg-text)] flex items-center gap-1 cursor-pointer"
            >
              {!compact && <span>Final</span>}
              <SkipForward className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Reiniciar demostración"
              onClick={handleReplay}
              className="h-8 w-8 rounded-[10px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] text-[var(--tg-text-secondary)] flex items-center justify-center cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label={loop ? 'Desactivar bucle' : 'Activar bucle'}
              aria-pressed={loop}
              onClick={() => setLoop((l) => !l)}
              className={`h-8 w-8 rounded-[10px] border flex items-center justify-center cursor-pointer ${
                loop
                  ? 'bg-[var(--tg-accent-soft)] border-[var(--tg-accent-border)] text-[var(--tg-accent)]'
                  : 'bg-[var(--tg-surface-2)] border-[var(--tg-border)] text-[var(--tg-text-muted)]'
              }`}
            >
              <Repeat className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Cámara lenta 0.25x / 0.5x / 0.75x / 1x + Ángulos + Guardar offline + Ampliar/Minimizar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        {canPlay ? (
          <div
            role="group"
            aria-label="Velocidad de reproducción"
            className="inline-flex rounded-[10px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] p-0.5"
          >
            {SPEEDS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSpeed(s)}
                className={`px-2 py-1 rounded-[8px] text-[10.5px] font-bold tabular-nums cursor-pointer ${
                  speed === s
                    ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)]'
                    : 'text-[var(--tg-text-secondary)]'
                }`}
              >
                {s}x
              </button>
            ))}
          </div>
        ) : (
          <span className="text-[11px] text-[var(--tg-text-muted)]">
            Frontal · Posterior · Lateral
          </span>
        )}

        <div className="flex items-center gap-1">
          {angles.length > 1 && (
            <button
              type="button"
              onClick={() => setAngleIndex((i) => (i + 1) % angles.length)}
              className="h-8 px-2 rounded-[10px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] text-[10.5px] font-bold text-[var(--tg-text)] cursor-pointer"
            >
              Ángulo: {angles[angleIndex]?.label}
            </button>
          )}
          {media?.availability === 'cached_local' ? (
            <button
              type="button"
              aria-label="Eliminar descarga local"
              onClick={() => void handleDeleteLocal()}
              className="h-8 px-2 rounded-[10px] bg-[var(--tg-surface-2)] border border-[#FF5C65]/40 text-[10.5px] font-bold text-[#FF5C65] inline-flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {!compact && <span>Borrar</span>}
            </button>
          ) : remoteDownloadOption ? (
            <button
              type="button"
              disabled={downloading}
              aria-label="Guardar localmente"
              onClick={() => void handleDownloadLocal()}
              className="h-8 px-2.5 rounded-[10px] bg-[var(--tg-accent-soft)] border border-[var(--tg-accent-border)] text-[10.5px] font-bold text-[var(--tg-accent)] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{downloading ? 'Guardando...' : 'Guardar offline'}</span>
            </button>
          ) : null}
          {minimizable && onMinimize && !isFs && (
            <button
              type="button"
              aria-label="Minimizar demostración"
              onClick={onMinimize}
              className="h-8 w-8 rounded-[10px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] text-[var(--tg-text-secondary)] flex items-center justify-center cursor-pointer"
            >
              <Minimize2 className="h-3.5 w-3.5" />
            </button>
          )}
          {!isFs && (
            <button
              type="button"
              aria-label="Pantalla completa"
              onClick={() => setFullscreen(true)}
              className="h-8 px-2.5 rounded-[10px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] text-[11px] font-bold text-[var(--tg-text)] inline-flex items-center gap-1 cursor-pointer"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              {!compact && <span>Ampliar</span>}
            </button>
          )}
        </div>
      </div>

      {/* Atribución obligatoria de licencia (CC-BY / CC-BY-SA, contrato RC3 §5.1) */}
      {media?.attribution && (
        <p className="text-[10.5px] leading-snug text-[var(--tg-text-muted)] border-t border-[var(--tg-border)] pt-1.5">
          Crédito: {media.attribution}
        </p>
      )}

      {downloadMsg && (
        <div className="flex items-center gap-1.5 text-[11px] text-[var(--tg-accent)] px-1">
          <HardDrive className="h-3.5 w-3.5 shrink-0" />
          <span>{downloadMsg}</span>
        </div>
      )}
    </div>
  );

  const primaryLabel = primaryMuscleSlug
    ? MUSCLE_DISPLAY_NAMES[primaryMuscleSlug] ?? primaryMuscleSlug
    : 'Sin asignar';
  const secondaryLabels = secondaryMuscleSlugs
    .filter((s) => s !== primaryMuscleSlug)
    .map((s) => MUSCLE_DISPLAY_NAMES[s] ?? s);

  const guideItems =
    guideTab === 'preparation'
      ? exercise.instructions.preparation
      : guideTab === 'execution'
        ? exercise.instructions.execution
        : exercise.instructions.commonMistakes;

  return (
    <div className={`space-y-3 ${className}`}>
      {fullscreen && has3d ? <div className={compact ? 'h-[205px]' : 'h-[262px]'} /> : renderVisualStage(false)}
      {renderControls(false)}

      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        <Badge tone="accent">Principal: {primaryLabel}</Badge>
        {secondaryLabels.length > 0 && (
          <Badge tone="neutral">Secundarios: {secondaryLabels.join(', ')}</Badge>
        )}
      </div>

      {/* Pestañas RC3: Técnica | Músculos | Historial */}
      {showPhaseInstructions && (
        <div className="rounded-[14px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] p-3 space-y-2.5">
          <div className="grid grid-cols-3 gap-1 rounded-[10px] bg-[var(--tg-bg)] p-1">
            {(
              [
                ['technique', 'Técnica'],
                ['muscles', 'Músculos'],
                ['history', 'Historial'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPanelTab(key)}
                className={`py-1.5 rounded-[8px] text-[11.5px] font-bold transition-colors cursor-pointer ${
                  panelTab === key
                    ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)]'
                    : 'text-[var(--tg-text-secondary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {panelTab === 'technique' && (
            <>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    ['preparation', 'Preparación'],
                    ['execution', 'Ejecución'],
                    ['errors', 'Errores'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setGuideTab(key)}
                    className={`py-1 rounded-[8px] text-[11px] font-bold border transition-colors cursor-pointer ${
                      guideTab === key
                        ? 'bg-[var(--tg-surface)] text-[var(--tg-accent)] border-[var(--tg-accent-border)]'
                        : 'bg-transparent text-[var(--tg-text-secondary)] border-[var(--tg-border)]/70'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {guideItems.length > 0 ? (
                <ul className="space-y-1.5 text-[12.5px] text-[var(--tg-text)]">
                  {guideItems.map((line, i) => (
                    <li key={i} className="flex items-start gap-2 leading-snug">
                      {guideTab === 'errors' ? (
                        <AlertTriangle className="h-3.5 w-3.5 text-[#FFAD42] shrink-0 mt-0.5" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 text-[var(--tg-accent)] shrink-0 mt-0.5" />
                      )}
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[12px] text-[var(--tg-text-secondary)]">
                  Aún no hay indicaciones registradas para esta fase en el catálogo local.
                </p>
              )}

              <div className="flex items-center gap-1.5 pt-1 border-t border-[var(--tg-border)]/70 text-[10.5px] text-[var(--tg-text-muted)]">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#4C8DFF]" />
                <span>
                  {exercise.contentStatus === 'verified'
                    ? 'Indicaciones técnicas verificadas en el catálogo.'
                    : 'Guía orientativa pendiente de revisión técnica profesional.'}
                </span>
              </div>
            </>
          )}

          {panelTab === 'muscles' && (
            <div className="space-y-1.5 text-[12px] text-[var(--tg-text-secondary)]">
              <p>
                <strong className="text-[var(--tg-text)]">Músculo principal:</strong> {primaryLabel}.
              </p>
              {secondaryLabels.length > 0 && (
                <p>
                  <strong className="text-[var(--tg-text)]">Sinergistas / secundarios:</strong>{' '}
                  {secondaryLabels.join(', ')}.
                </p>
              )}
              <p className="text-[11px] text-[var(--tg-text-muted)]">
                Cambia entre Frontal, Posterior y Lateral en el visor superior para inspeccionar el estímulo.
              </p>
            </div>
          )}

          {panelTab === 'history' && (
            <div className="space-y-1.5">
              {historyRows.length === 0 ? (
                <p className="text-[12px] text-[var(--tg-text-secondary)]">
                  Sin sesiones previas registradas para este ejercicio todavía.
                </p>
              ) : (
                historyRows
                  .slice(-4)
                  .reverse()
                  .map((h) => (
                    <div
                      key={h.workoutId}
                      className="flex items-center justify-between rounded-[10px] bg-[var(--tg-surface)] px-3 py-2 text-[12px] tabular-nums"
                    >
                      <span className="inline-flex items-center gap-1.5 text-[var(--tg-text)] font-semibold">
                        <Clock className="h-3.5 w-3.5 text-[#4C8DFF]" />
                        {formatShortDateEs(h.date)} · {h.sets.length} ser
                      </span>
                      <span className="font-bold text-[var(--tg-accent)]">
                        Máx {formatWeightWithUnit(h.maxWeightKg, 'kg', 1)}
                      </span>
                    </div>
                  ))
              )}
            </div>
          )}
        </div>
      )}

      {/* Visor a pantalla completa (Portal z-[85], nunca interrumpe entrenamiento ni descanso) */}
      {fullscreen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Demostración: ${exercise.name}`}
            className="fixed inset-0 z-[85] bg-[#080A0C]/98 backdrop-blur-md flex flex-col justify-between p-4 pt-safe pb-safe"
          >
            <div className="flex items-center justify-between gap-2 pb-2">
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[var(--tg-accent)]">
                  DEMOSTRACIÓN TÉCNICA · {speed}x
                </p>
                <h2 className="font-display text-[19px] font-bold text-[var(--tg-text)] truncate">
                  {exercise.name}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Cerrar pantalla completa"
                onClick={() => setFullscreen(false)}
                className="h-10 w-10 rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] flex items-center justify-center text-[var(--tg-text)] cursor-pointer shrink-0"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 flex flex-col justify-center gap-3">
              {renderVisualStage(true)}
              {renderControls(true)}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
