import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Flame,
  Play,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type { PreWorkoutDraft, WarmupPreset } from '@/types/app';
import { Badge } from '@/design-system/Badge';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { Input } from '@/design-system/Input';
import { MuscleMapInteractive, MUSCLE_DISPLAY_NAMES } from '@/components/MuscleMapInteractive';
import { profileRepo } from '@/repositories/profileRepo';
import { useAppStore } from '@/state/useAppStore';
import { useWorkoutStore } from '@/state/useWorkoutStore';
import { toIsoDate } from '@/utils/dates';

interface PreWorkoutScreenProps {
  draft: PreWorkoutDraft;
}

const PRESETS: Array<{ id: WarmupPreset; label: string; sub: string }> = [
  { id: 'quick', label: 'Rápido', sub: '5 min' },
  { id: 'normal', label: 'Normal', sub: '8 min' },
  { id: 'complete', label: 'Completo', sub: '10 min' },
  { id: 'custom', label: 'Personalizado', sub: 'A medida' },
  { id: 'skip', label: 'Omitir', sub: 'Directo' },
];

export const PreWorkoutScreen: React.FC<PreWorkoutScreenProps> = ({ draft }) => {
  const { settings, popSubView, pushSubView, clearSubViews, setTab, showToast } = useAppStore();
  const { startFromRoutineDay, startEmptyWorkout } = useWorkoutStore();

  const [preset, setPreset] = useState<WarmupPreset>(settings.defaultWarmupPreset ?? 'normal');
  const [customMinutes, setCustomMinutes] = useState('6');
  const [energy, setEnergy] = useState<number>(7);
  const [fatigue, setFatigue] = useState<number>(4);
  const [hasDiscomfort, setHasDiscomfort] = useState(false);
  const [discomfortArea, setDiscomfortArea] = useState('');
  const [starting, setStarting] = useState(false);

  const saveOptionalCheckIn = async () => {
    if (hasDiscomfort && discomfortArea.trim()) {
      await profileRepo.saveRecoveryLog({
        date: toIsoDate(),
        sleepHours: null,
        sleepQuality: null,
        energy,
        fatigue,
        stress: null,
        discomfort: `Molestia previa al entrenamiento (${draft.title}): ${discomfortArea.trim()}`,
        discomfortAreas: [discomfortArea.trim()],
        notes: 'Registrado en preparación previa.',
      });
    }
  };

  const handleProceed = async () => {
    setStarting(true);
    try {
      await saveOptionalCheckIn();
      const enrichedDraft: PreWorkoutDraft = {
        ...draft,
        energy,
        fatigue,
        discomfort: hasDiscomfort ? discomfortArea.trim() || 'Molestia reportada' : null,
        prepStartedAtMs: Date.now(),
      };

      if (preset === 'skip') {
        if (draft.routineExercises.length > 0) {
          await startFromRoutineDay(draft.title, draft.routineDayId, draft.routineExercises, 0);
        } else {
          await startEmptyWorkout(draft.title);
        }
        clearSubViews();
        setTab('train');
      } else {
        pushSubView({
          type: 'warmup',
          draft: enrichedDraft,
          preset,
          customMinutes: Number(customMinutes) || 6,
        });
      }
    } finally {
      setStarting(false);
    }
  };

  const handlePauseForDiscomfort = async () => {
    await saveOptionalCheckIn();
    showToast('Molestia registrada. Puedes descansar hoy o modificar los ejercicios.', 'warning');
    popSubView();
  };

  return (
    <div className="px-4 pt-safe pb-8 space-y-4 animate-tg-fade">
      <header className="flex items-center gap-3 pt-1">
        <button
          type="button"
          onClick={() => popSubView()}
          aria-label="Volver"
          className="h-10 w-10 rounded-[12px] bg-[var(--tg-surface)] border border-[var(--tg-border)] flex items-center justify-center text-[var(--tg-text)] cursor-pointer"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div>
          <span className="text-[10.5px] font-extrabold uppercase tracking-[0.16em] text-[var(--tg-accent)]">
            Preparación
          </span>
          <h1 className="font-display text-[22px] font-bold text-[var(--tg-text)] leading-tight">
            ¿Listo para entrenar?
          </h1>
        </div>
      </header>

      {/* Tarjeta resumen de rutina */}
      <Card hero padding="md" className="flex items-center justify-between gap-3">
        <div className="flex-1 min-w-0 space-y-2">
          <h2 className="font-display text-[22px] font-bold uppercase text-[var(--tg-text)] leading-tight">
            {draft.title}
          </h2>
          <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--tg-text-secondary)] tabular-nums">
            <span>{draft.routineExercises.length || 'Libre'} ejercicios</span>
            {draft.estimatedMinutes && (
              <>
                <span>·</span>
                <span className="inline-flex items-center gap-1 text-[var(--tg-text)]">
                  <Clock className="h-3.5 w-3.5 text-[var(--tg-accent)]" />~{draft.estimatedMinutes} min
                </span>
              </>
            )}
          </div>
          {draft.muscleSlugs.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {draft.muscleSlugs.map((slug) => (
                <Badge key={slug} tone="neutral">
                  {MUSCLE_DISPLAY_NAMES[slug] ?? slug}
                </Badge>
              ))}
            </div>
          )}
        </div>
        <MuscleMapInteractive
          highlightedSlugs={draft.muscleSlugs}
          showViewToggle={false}
          compact
        />
      </Card>

      {/* Selector de calentamiento */}
      <Card className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-display text-[15px] font-bold text-[var(--tg-text)]">
            <Flame className="h-4 w-4 text-[var(--tg-accent)]" />
            <span>Calentamiento guiado</span>
          </div>
          <span className="text-[11px] font-semibold text-[var(--tg-text-secondary)]">
            Offline
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {PRESETS.map((p) => {
            const active = preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setPreset(p.id)}
                className={`p-2.5 rounded-[13px] border text-left transition-all cursor-pointer ${
                  active
                    ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)] border-[var(--tg-accent)]'
                    : 'bg-[var(--tg-surface-2)] text-[var(--tg-text)] border-[var(--tg-border)]'
                }`}
              >
                <div className="text-[13px] font-extrabold">{p.label}</div>
                <div className={`text-[11px] font-semibold ${active ? 'opacity-80' : 'text-[var(--tg-text-secondary)]'}`}>
                  {p.sub}
                </div>
              </button>
            );
          })}
        </div>

        {preset === 'custom' && (
          <Input
            label="Duración aproximada (minutos)"
            type="number"
            inputMode="numeric"
            min={2}
            max={15}
            suffix="min"
            value={customMinutes}
            onChange={(e) => setCustomMinutes(e.target.value)}
          />
        )}
      </Card>

      {/* Check-in rápido opcional */}
      <Card className="space-y-3.5">
        <div className="flex items-center gap-2 font-display text-[15px] font-bold text-[var(--tg-text)]">
          <Sparkles className="h-4 w-4 text-[#4C8DFF]" />
          <span>Estado actual (opcional)</span>
        </div>

        <div className="space-y-2.5">
          <div>
            <div className="flex justify-between text-[12px] mb-1">
              <span className="font-semibold text-[var(--tg-text-secondary)]">Energía</span>
              <span className="font-bold text-[var(--tg-accent)] tabular-nums">{energy}/10</span>
            </div>
            <input
              type="range"
              min={1}
              max={10}
              value={energy}
              onChange={(e) => setEnergy(Number(e.target.value))}
              className="w-full accent-[var(--tg-accent)]"
            />
          </div>

          <div>
            <div className="flex justify-between text-[12px] mb-1">
              <span className="font-semibold text-[var(--tg-text-secondary)]">Fatiga previa</span>
              <span className="font-bold text-[#FFAD42] tabular-nums">{fatigue}/10</span>
            </div>
            <input
              type="range"
              min={1}
              max={10}
              value={fatigue}
              onChange={(e) => setFatigue(Number(e.target.value))}
              className="w-full accent-[#FFAD42]"
            />
          </div>
        </div>

        {/* Registro opcional de molestias */}
        <button
          type="button"
          onClick={() => setHasDiscomfort((v) => !v)}
          className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-[12px] border text-[12.5px] font-bold cursor-pointer ${
            hasDiscomfort
              ? 'bg-[#FF5C65]/15 border-[#FF5C65]/40 text-[#FF5C65]'
              : 'bg-[var(--tg-surface-2)] border-[var(--tg-border)] text-[var(--tg-text-secondary)]'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="h-4 w-4" />
            ¿Tienes alguna molestia hoy?
          </span>
          <span>{hasDiscomfort ? 'Sí' : 'No'}</span>
        </button>

        {hasDiscomfort && (
          <div className="space-y-2.5 pt-1">
            <Input
              placeholder="Zona (ej. hombro derecho, lumbar, rodilla...)"
              value={discomfortArea}
              onChange={(e) => setDiscomfortArea(e.target.value)}
            />
            <div className="rounded-[12px] bg-[#FF5C65]/10 border border-[#FF5C65]/30 p-3 text-[12px] text-[var(--tg-text)] leading-relaxed flex gap-2">
              <ShieldAlert className="h-4 w-4 text-[#FF5C65] shrink-0 mt-0.5" />
              <span>
                No te presiones a completar movimientos dolorosos. Puedes detener hoy o adaptar/omitir ejercicios durante la sesión.
              </span>
            </div>
            <Button variant="danger" fullWidth size="sm" onClick={() => void handlePauseForDiscomfort()}>
              Registrar molestia y posponer sesión
            </Button>
          </div>
        )}
      </Card>

      <Button size="lg" fullWidth loading={starting} onClick={() => void handleProceed()}>
        <Play className="h-4 w-4 fill-current" />
        <span className="uppercase tracking-[0.04em]">
          {preset === 'skip' ? 'Ir directo al entrenamiento' : 'Comenzar calentamiento'}
        </span>
      </Button>
    </div>
  );
};
