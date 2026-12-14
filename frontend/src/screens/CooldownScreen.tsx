import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronRight, Pause, Play, Sparkles, Wind } from 'lucide-react';
import { Badge } from '@/design-system/Badge';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { ProgressRing } from '@/design-system/ProgressRing';
import { WarmupIllustration } from '@/design-system/WarmupIllustration';
import { buildCooldownSequence, formatSideLabelEs } from '@/data/warmupCatalog';
import { useAppStore } from '@/state/useAppStore';
import { useWorkoutStore } from '@/state/useWorkoutStore';
import { formatDurationSeconds } from '@/utils/dates';
import { hapticLight, hapticSuccess } from '@/utils/haptics';

interface CooldownScreenProps {
  workoutTitle: string;
  muscleSlugs: string[];
  finishMeta: {
    energy: number | null;
    fatigue: number | null;
    difficulty: number | null;
    notes: string | null;
  };
}

export const CooldownScreen: React.FC<CooldownScreenProps> = ({
  workoutTitle,
  muscleSlugs,
  finishMeta,
}) => {
  const { pushSubView, clearSubViews, bumpDataVersion } = useAppStore();
  const { finishWorkout } = useWorkoutStore();

  const sequence = useMemo(() => buildCooldownSequence(muscleSlugs), [muscleSlugs]);
  const [started, setStarted] = useState(false);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [remainingSec, setRemainingSec] = useState(sequence[0]?.durationSeconds ?? 40);
  const [finishing, setFinishing] = useState(false);

  const current = sequence[index];

  useEffect(() => {
    if (!started || !current) return;
    setRemainingSec(current.durationSeconds);
    setPaused(false);
  }, [started, index, current?.id]);

  useEffect(() => {
    if (!started || paused || !current) return;
    const id = setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          void hapticSuccess();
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
  }, [started, paused, current, index, sequence.length]);

  const completeAndSummarize = async () => {
    setFinishing(true);
    try {
      const res = await finishWorkout(finishMeta);
      clearSubViews();
      if (res) {
        bumpDataVersion();
        pushSubView({ type: 'workout-summary', workoutId: res.workoutId });
      }
    } finally {
      setFinishing(false);
    }
  };

  if (!started) {
    return (
      <div className="px-4 pt-safe pb-8 min-h-[100dvh] flex flex-col justify-between animate-tg-fade">
        <div className="pt-8 space-y-4">
          <Badge tone="info">
            <Wind className="h-3.5 w-3.5" />
            Vuelta a la calma
          </Badge>
          <h1 className="font-display text-[30px] font-bold uppercase leading-[1.04] text-[var(--tg-text)]">
            Cierra tu sesión con calma
          </h1>
          <p className="text-[14px] text-[var(--tg-text-secondary)] leading-relaxed">
            Has terminado el trabajo principal de <strong className="text-[var(--tg-text)]">{workoutTitle}</strong>.
            Dedica 2 minutos a estiramientos suaves y respiración para acelerar la recuperación, o finaliza ahora.
          </p>

          <Card className="space-y-2.5 mt-4">
            <div className="flex items-center gap-2 text-[13px] font-bold text-[var(--tg-text)]">
              <Sparkles className="h-4 w-4 text-[var(--tg-accent)]" />
              <span>Estiramientos recomendados ({sequence.length})</span>
            </div>
            {sequence.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between rounded-[11px] bg-[var(--tg-surface-2)] px-3 py-2 text-[12.5px]"
              >
                <span className="font-semibold text-[var(--tg-text)]">{m.name}</span>
                <span className="text-[var(--tg-text-secondary)] tabular-nums">{m.durationSeconds}s</span>
              </div>
            ))}
          </Card>
        </div>

        <div className="space-y-2.5">
          <Button size="lg" fullWidth onClick={() => setStarted(true)}>
            <Play className="h-4 w-4 fill-current" />
            <span>Comenzar estiramientos suaves</span>
          </Button>
          <Button
            variant="secondary"
            size="lg"
            fullWidth
            loading={finishing}
            onClick={() => void completeAndSummarize()}
          >
            <Check className="h-4 w-4" />
            <span>Omitir y finalizar entrenamiento</span>
          </Button>
        </div>
      </div>
    );
  }

  const isLast = index === sequence.length - 1;
  const progress = remainingSec / Math.max(1, current?.durationSeconds ?? 40);

  return (
    <div className="px-4 pt-safe pb-8 min-h-[100dvh] flex flex-col justify-between gap-4 animate-tg-fade">
      <header className="flex items-center justify-between pt-1">
        <span className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-[#4C8DFF]">
          VUELTA A LA CALMA · {index + 1} / {sequence.length}
        </span>
        <button
          type="button"
          onClick={() => void completeAndSummarize()}
          className="text-[12px] font-bold text-[var(--tg-text-secondary)] cursor-pointer"
        >
          Finalizar ya
        </button>
      </header>

      {current && (
        <div className="flex-1 flex flex-col items-center justify-center text-center gap-3">
          <WarmupIllustration
            kind={current.diagram}
            movementSlug={current.id}
            muscleSlugs={current.muscleSlugs}
            paused={paused}
            tone="cooldown"
          />
          <div className="space-y-1.5 max-w-[330px]">
            <div className="flex items-center justify-center gap-1.5 flex-wrap">
              <Badge tone="info">{current.muscleGroup}</Badge>
              <Badge tone="neutral">{formatSideLabelEs(current.side)}</Badge>
            </div>
            <h2 className="font-display text-[21px] font-bold uppercase text-[var(--tg-text)] leading-tight">
              {current.name}
            </h2>
            <p className="text-[12.5px] text-[var(--tg-text-secondary)] leading-snug">
              {current.instructions}
            </p>
          </div>

          <ProgressRing progress={progress} size={116} strokeWidth={7} color="#4C8DFF">
            <span className="font-display text-[26px] font-bold text-[var(--tg-text)] tabular-nums">
              {formatDurationSeconds(remainingSec)}
            </span>
          </ProgressRing>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2.5">
        <Button
          variant="secondary"
          size="lg"
          onClick={() => {
            void hapticLight();
            setPaused((p) => !p);
          }}
        >
          {paused ? <Play className="h-4 w-4 fill-current" /> : <Pause className="h-4 w-4" />}
          <span>{paused ? 'Seguir' : 'Pausa'}</span>
        </Button>
        {!isLast ? (
          <Button size="lg" onClick={() => setIndex((i) => i + 1)}>
            <span>Siguiente</span>
            <ChevronRight className="h-5 w-5" />
          </Button>
        ) : (
          <Button size="lg" loading={finishing} onClick={() => void completeAndSummarize()}>
            <Check className="h-5 w-5" />
            <span>Ver resumen</span>
          </Button>
        )}
      </div>
    </div>
  );
};
