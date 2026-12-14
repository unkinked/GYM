import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  SkipForward,
  Vibrate,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { PreWorkoutDraft, WarmupPreset } from '@/types/app';
import { Badge } from '@/design-system/Badge';
import { Button } from '@/design-system/Button';
import { ProgressRing } from '@/design-system/ProgressRing';
import { WarmupIllustration } from '@/design-system/WarmupIllustration';
import {
  buildWarmupSequence,
  formatSideLabelEs,
  WARMUP_MOVEMENTS,
  type WarmupMovement,
} from '@/data/warmupCatalog';
import { useAppStore } from '@/state/useAppStore';
import { useWorkoutStore } from '@/state/useWorkoutStore';
import { formatDurationSeconds } from '@/utils/dates';
import { hapticLight, hapticSuccess } from '@/utils/haptics';
import { playRestCompleteBeep } from '@/utils/notifications';

interface WarmupPlayerScreenProps {
  draft: PreWorkoutDraft;
  preset: WarmupPreset;
  customMinutes?: number;
}

export const WarmupPlayerScreen: React.FC<WarmupPlayerScreenProps> = ({
  draft,
  preset,
  customMinutes,
}) => {
  const { settings, updateSettings, clearSubViews, setTab, showToast } = useAppStore();
  const { startFromRoutineDay, startEmptyWorkout } = useWorkoutStore();

  const initialSeq = useMemo(
    () => buildWarmupSequence(draft.muscleSlugs, preset, customMinutes),
    [draft.muscleSlugs, preset, customMinutes],
  );

  const [sequence, setSequence] = useState<WarmupMovement[]>(initialSeq);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [remainingSec, setRemainingSec] = useState<number>(initialSeq[0]?.durationSeconds ?? 40);
  const [startedAtMs] = useState<number>(() => draft.prepStartedAtMs ?? Date.now());
  const [launching, setLaunching] = useState(false);

  const current = sequence[index];

  useEffect(() => {
    if (!current) return;
    setRemainingSec(current.durationSeconds);
    setPaused(false);
  }, [index, current?.id]);

  useEffect(() => {
    if (!current || paused) return;
    const id = setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          if (settings.soundEnabled) playRestCompleteBeep();
          if (settings.vibrationEnabled) void hapticSuccess();
          if (index < sequence.length - 1) {
            setIndex((i) => i + 1);
          } else {
            setPaused(true);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [current, paused, index, sequence.length, settings.soundEnabled, settings.vibrationEnabled]);

  const enterMainWorkout = async () => {
    setLaunching(true);
    try {
      const prepSeconds = Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000));
      if (draft.routineExercises.length > 0) {
        await startFromRoutineDay(draft.title, draft.routineDayId, draft.routineExercises, prepSeconds);
      } else {
        await startEmptyWorkout(draft.title, prepSeconds);
      }
      clearSubViews();
      setTab('train');
    } finally {
      setLaunching(false);
    }
  };

  const handleSwapMovement = () => {
    if (!current) return;
    const usedIds = new Set(sequence.map((m) => m.id));
    const alternative = WARMUP_MOVEMENTS.find((m) => !usedIds.has(m.id)) ?? WARMUP_MOVEMENTS[0];
    if (!alternative) return;
    void hapticLight();
    setSequence((prev) => prev.map((item, i) => (i === index ? alternative : item)));
    showToast(`Cambiado a ${alternative.name}.`, 'info');
  };

  if (!current) {
    return (
      <div className="px-4 pt-safe pb-8 flex flex-col items-center justify-center min-h-[85dvh] gap-4">
        <Button size="lg" fullWidth onClick={() => void enterMainWorkout()}>
          Comenzar entrenamiento principal
        </Button>
      </div>
    );
  }

  const progress = remainingSec / Math.max(1, current.durationSeconds);
  const isLast = index === sequence.length - 1;

  return (
    <div className="px-4 pt-safe pb-8 min-h-[100dvh] flex flex-col justify-between gap-4 animate-tg-fade">
      {/* Cabecera */}
      <header className="space-y-3 pt-1">
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="text-[10.5px] font-extrabold uppercase tracking-[0.18em] text-[var(--tg-accent)]">
              CALENTAMIENTO · {String(index + 1).padStart(2, '0')} / {String(sequence.length).padStart(2, '0')}
            </span>
            <p className="text-[12px] font-semibold text-[var(--tg-text-secondary)]">
              {current.phase}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void updateSettings({ soundEnabled: !settings.soundEnabled })}
              aria-label="Sonido"
              className={`h-9 w-9 rounded-[11px] bg-[var(--tg-surface)] border border-[var(--tg-border)] flex items-center justify-center cursor-pointer ${
                settings.soundEnabled ? 'text-[var(--tg-accent)]' : 'text-[var(--tg-text-muted)]'
              }`}
            >
              {settings.soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => void updateSettings({ vibrationEnabled: !settings.vibrationEnabled })}
              aria-label="Vibración"
              className={`h-9 w-9 rounded-[11px] bg-[var(--tg-surface)] border border-[var(--tg-border)] flex items-center justify-center cursor-pointer ${
                settings.vibrationEnabled ? 'text-[var(--tg-accent)]' : 'text-[var(--tg-text-muted)]'
              }`}
            >
              <Vibrate className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void enterMainWorkout()}
              aria-label="Saltar al entrenamiento"
              className="h-9 px-2.5 rounded-[11px] bg-[var(--tg-surface)] border border-[var(--tg-border)] text-[11px] font-bold text-[var(--tg-text-secondary)] flex items-center gap-1 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              <span>Entrenar</span>
            </button>
          </div>
        </div>

        {/* Barra de pasos */}
        <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${sequence.length}, 1fr)` }}>
          {sequence.map((m, i) => (
            <div
              key={`${m.id}-${i}`}
              className={`h-1.5 rounded-full transition-colors ${
                i < index
                  ? 'bg-[#91D632]'
                  : i === index
                    ? 'bg-[var(--tg-accent)]'
                    : 'bg-[var(--tg-surface-3)]'
              }`}
            />
          ))}
        </div>
      </header>

      {/* Cuerpo principal del movimiento (compacto y equilibrado en pantallas 360–430px) */}
      <div className="flex-1 flex flex-col items-center text-center justify-center gap-3 py-1">
        <WarmupIllustration
          kind={current.diagram}
          movementSlug={current.id}
          muscleSlugs={current.muscleSlugs}
          paused={paused}
          tone="warmup"
        />

        <div className="space-y-1 max-w-[340px]">
          <div className="flex items-center justify-center gap-1.5 flex-wrap">
            <Badge tone="neutral">{current.muscleGroup}</Badge>
            <Badge tone="info">{formatSideLabelEs(current.side)}</Badge>
          </div>
          <h1 className="font-display text-[22px] font-bold uppercase text-[var(--tg-text)] leading-tight pt-0.5">
            {current.name}
          </h1>
          <p className="text-[12.5px] text-[var(--tg-text-secondary)] leading-snug">
            {current.instructions}
          </p>
        </div>

        {/* Temporizador circular compacto + siguiente movimiento */}
        <div className="flex items-center justify-center gap-4 w-full max-w-[340px]">
          <ProgressRing progress={progress} size={114} strokeWidth={7}>
            <span className="font-display text-[26px] font-bold text-[var(--tg-text)] tabular-nums leading-none">
              {formatDurationSeconds(remainingSec)}
            </span>
            {current.repsHint && (
              <span className="text-[10px] font-bold text-[var(--tg-accent)] mt-1 px-1.5 text-center leading-tight">
                {current.repsHint}
              </span>
            )}
          </ProgressRing>

          <div className="flex-1 text-left space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--tg-text-muted)]">
              Objetivo
            </p>
            <p className="text-[12px] text-[var(--tg-text-secondary)] leading-snug">
              {current.objective}
            </p>
            {sequence[index + 1] && (
              <p className="text-[11px] text-[var(--tg-text-muted)] pt-1">
                Siguiente:{' '}
                <strong className="text-[var(--tg-text)]">{sequence[index + 1].name}</strong>
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Controles táctiles inferiores */}
      <div className="space-y-2.5">
        <div className="grid grid-cols-3 gap-2">
          <Button
            variant="secondary"
            size="lg"
            disabled={index === 0}
            onClick={() => {
              void hapticLight();
              setIndex((i) => Math.max(0, i - 1));
            }}
          >
            <ChevronLeft className="h-5 w-5" />
            <span>Anterior</span>
          </Button>
          <Button
            variant={paused ? 'primary' : 'secondary'}
            size="lg"
            onClick={() => {
              void hapticLight();
              setPaused((p) => !p);
            }}
          >
            {paused ? <Play className="h-5 w-5 fill-current" /> : <Pause className="h-5 w-5" />}
            <span>{paused ? 'Seguir' : 'Pausa'}</span>
          </Button>
          {!isLast ? (
            <Button
              size="lg"
              onClick={() => {
                void hapticLight();
                setIndex((i) => Math.min(sequence.length - 1, i + 1));
              }}
            >
              <span>Siguiente</span>
              <ChevronRight className="h-5 w-5" />
            </Button>
          ) : (
            <Button size="lg" loading={launching} onClick={() => void enterMainWorkout()}>
              <span>Entrenar</span>
              <ChevronRight className="h-5 w-5" />
            </Button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setRemainingSec(current.durationSeconds);
              setPaused(false);
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Repetir</span>
          </Button>
          <Button variant="ghost" size="sm" onClick={handleSwapMovement}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Cambiar</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              if (!isLast) setIndex((i) => i + 1);
              else void enterMainWorkout();
            }}
          >
            <SkipForward className="h-3.5 w-3.5" />
            <span>Omitir</span>
          </Button>
        </div>
      </div>
    </div>
  );
};
