import { CoachReport } from '@/components/TrueCoach';
import { FeltMuscles } from '@/components/SensationSheet';
import React, { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Clock,
  Download,
  Dumbbell,
  Flame,
  Scale,
  Share2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { Exercise, Muscle, Workout } from '@/types/api';
import { Badge } from '@/design-system/Badge';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { AnatomyViewer, MUSCLE_DISPLAY_NAMES } from '@/components/anatomy';
import { SyncBadge } from '@/components/SyncBadge';
import { catalogRepo } from '@/repositories/catalogRepo';
import { profileRepo } from '@/repositories/profileRepo';
import { workoutRepo, type WorkoutFull } from '@/repositories/workoutRepo';
import { useAppStore } from '@/state/useAppStore';
import { formatDurationSeconds, formatShortDateEs } from '@/utils/dates';
import { formatRecordValue, recordLabel } from '@/utils/records';
import { formatWeight, formatWeightWithUnit } from '@/utils/weights';

interface WorkoutSummaryScreenProps {
  workoutId: string;
}

/**
 * Genera una tarjeta gráfica PNG limpia del resumen de sesión para exportar/compartir
 * mediante acción explícita del usuario. Excluye datos personales sensibles por defecto.
 */
function renderSummaryCardPng(params: {
  title: string;
  dateText: string;
  durationText: string;
  volumeText: string;
  setsText: string;
  repsText: string;
  musclesText: string;
  recordsCount: number;
}): string {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Fondo Performance Dark
  ctx.fillStyle = '#080A0C';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Halo superior sutil
  const grad = ctx.createRadialGradient(900, 120, 40, 900, 120, 680);
  grad.addColorStop(0, 'rgba(196, 255, 67, 0.22)');
  grad.addColorStop(1, 'rgba(8, 10, 12, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Marco editorial
  ctx.strokeStyle = '#252B32';
  ctx.lineWidth = 4;
  ctx.strokeRect(48, 48, 984, 1254);

  // Marca TRUE GYM
  ctx.fillStyle = '#C4FF43';
  ctx.font = '800 40px sans-serif';
  ctx.fillText('TRUE GYM', 96, 140);

  ctx.fillStyle = '#9CA6AF';
  ctx.font = '600 28px sans-serif';
  ctx.fillText(params.dateText.toUpperCase(), 96, 196);

  // Título rutina
  ctx.fillStyle = '#F7F8FA';
  ctx.font = '900 72px sans-serif';
  ctx.fillText(params.title.toUpperCase().slice(0, 22), 96, 320);

  // Músculos trabajados
  ctx.fillStyle = '#C4FF43';
  ctx.font = '700 28px sans-serif';
  ctx.fillText(params.musclesText.slice(0, 48), 96, 378);

  // Bloques KPI
  const cards = [
    { label: 'DURACIÓN', value: params.durationText, x: 96, y: 460 },
    { label: 'VOLUMEN VÁLIDO', value: params.volumeText, x: 560, y: 460 },
    { label: 'SERIES COMPLETADAS', value: params.setsText, x: 96, y: 710 },
    { label: 'REPETICIONES', value: params.repsText, x: 560, y: 710 },
  ];

  cards.forEach((c) => {
    ctx.fillStyle = '#111417';
    ctx.fillRect(c.x, c.y, 424, 210);
    ctx.strokeStyle = '#252B32';
    ctx.lineWidth = 2;
    ctx.strokeRect(c.x, c.y, 424, 210);

    ctx.fillStyle = '#9CA6AF';
    ctx.font = '700 24px sans-serif';
    ctx.fillText(c.label, c.x + 32, c.y + 62);

    ctx.fillStyle = c.label === 'VOLUMEN VÁLIDO' ? '#C4FF43' : '#F7F8FA';
    ctx.font = '900 60px sans-serif';
    ctx.fillText(c.value, c.x + 32, c.y + 152);
  });

  if (params.recordsCount > 0) {
    ctx.fillStyle = 'rgba(196, 255, 67, 0.14)';
    ctx.fillRect(96, 970, 888, 110);
    ctx.strokeStyle = 'rgba(196, 255, 67, 0.45)';
    ctx.strokeRect(96, 970, 888, 110);
    ctx.fillStyle = '#C4FF43';
    ctx.font = '800 34px sans-serif';
    ctx.fillText(`★ ${params.recordsCount} NUEVO(S) RÉCORD(S) PERSONAL(ES)`, 136, 1038);
  }

  ctx.fillStyle = '#67727E';
  ctx.font = '600 24px sans-serif';
  ctx.fillText('Fuerza · Disciplina · Progreso Real · TRUE Gym', 96, 1230);

  return canvas.toDataURL('image/png');
}

export const WorkoutSummaryScreen: React.FC<WorkoutSummaryScreenProps> = ({ workoutId }) => {
  const { clearSubViews, setTab, pushSubView, showToast } = useAppStore();
  const [full, setFull] = useState<WorkoutFull | null>(null);
  const [workout, setWorkout] = useState<Workout | null>(null);
  const [exMap, setExMap] = useState<Map<string, Exercise>>(new Map());
  const [muscleMap, setMuscleMap] = useState<Map<string, Muscle>>(new Map());
  const [latestWeight, setLatestWeight] = useState<number | null>(null);
  const [timing, setTiming] = useState<{ prepDurationSeconds: number; restAccumulatedSeconds: number }>({
    prepDurationSeconds: 0,
    restAccumulatedSeconds: 0,
  });

  useEffect(() => {
    const load = async () => {
      const [wf, exs, ms, bw] = await Promise.all([
        workoutRepo.getWorkoutFull(workoutId),
        catalogRepo.listExercises(),
        catalogRepo.listMuscles(),
        profileRepo.getLatestWeightKg(),
      ]);
      setFull(wf);
      setWorkout(wf?.workout ?? null);
      setExMap(new Map(exs.map((e) => [e.id, e])));
      setMuscleMap(new Map(ms.map((m) => [m.id, m])));
      setLatestWeight(bw);
      try {
        const raw = localStorage.getItem(`tg_workout_timing_${workoutId}`);
        if (raw) setTiming(JSON.parse(raw));
      } catch {
        // noop
      }
    };
    void load();
  }, [workoutId]);

  if (!workout || !workout.summary) return null;
  const s = workout.summary;

  const workedSlugs = Array.from(
    new Set(
      (full?.exercises ?? [])
        .filter((we) => we.sets.some((st) => st.completed))
        .map((we) => {
          const ex = exMap.get(we.exerciseId);
          return ex?.primaryMuscleId ? muscleMap.get(ex.primaryMuscleId)?.slug : null;
        })
        .filter((slug): slug is string => Boolean(slug)),
    ),
  );

  const workTimeSec = Math.max(0, s.durationSeconds - timing.restAccumulatedSeconds);

  const handleExportCard = async (share: boolean) => {
    const dataUrl = renderSummaryCardPng({
      title: workout.title,
      dateText: formatShortDateEs(workout.startedAt),
      durationText: formatDurationSeconds(s.durationSeconds),
      volumeText: `${formatWeight(s.validVolumeKg, 0)} kg`,
      setsText: `${s.completedSets} series`,
      repsText: `${s.totalReps} reps`,
      musclesText:
        workedSlugs.map((sl) => MUSCLE_DISPLAY_NAMES[sl] ?? sl).join(' · ') || 'Entrenamiento completo',
      recordsCount: s.newRecords.length,
    });
    if (!dataUrl) return;

    if (share && typeof navigator !== 'undefined' && 'share' in navigator) {
      try {
        const blob = await (await fetch(dataUrl)).blob();
        const file = new File([blob], `true-gym-${workout.id.slice(0, 6)}.png`, {
          type: 'image/png',
        });
        await (navigator as Navigator & { share: (d: unknown) => Promise<void> }).share({
          title: `TRUE Gym · ${workout.title}`,
          files: [file],
        });
        return;
      } catch {
        // fallback a descarga directa si compartir es cancelado o no soportado
      }
    }

    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `true-gym-${workout.title.toLowerCase().replace(/\s+/g, '-')}.png`;
    a.click();
    showToast('Tarjeta gráfica exportada sin datos personales sensibles.', 'success');
  };

  return (
    <div className="px-4 pt-safe pb-8 space-y-4 animate-tg-fade">
      {/* Cabecera de celebración */}
      <div className="flex flex-col items-center text-center pt-3 pb-1">
        <div className="h-16 w-16 rounded-[22px] bg-[var(--tg-accent)] text-[var(--tg-accent-ink)] flex items-center justify-center animate-tg-pop shadow-[var(--tg-shadow-accent)]">
          <CheckCircle2 className="h-9 w-9 stroke-[2.5]" />
        </div>
        <Badge tone="accent" className="mt-3">
          Sesión guardada localmente
        </Badge>
        <h1 className="font-display text-[28px] font-bold uppercase text-[var(--tg-text)] mt-2 leading-tight">
          {workout.title}
        </h1>
        <p className="text-[12.5px] text-[var(--tg-text-secondary)] mt-0.5">
          {formatShortDateEs(workout.startedAt)} · Progreso registrado
        </p>
        <div className="mt-2.5">
          <SyncBadge onClick={() => pushSubView({ type: 'sync-settings' })} />
        </div>
      </div>

      {/* Mapa de músculos trabajados + desglose de tiempos */}
      <Card hero padding="md" className="flex items-center justify-between gap-3">
        <div className="flex-1 space-y-2">
          <span className="text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-[var(--tg-accent)]">
            Músculos trabajados
          </span>
          <div className="flex flex-wrap gap-1">
            {workedSlugs.length > 0 ? (
              workedSlugs.map((sl) => (
                <Badge key={sl} tone="neutral">
                  {MUSCLE_DISPLAY_NAMES[sl] ?? sl}
                </Badge>
              ))
            ) : (
              <span className="text-[12px] text-[var(--tg-text-secondary)]">Sesión general</span>
            )}
          </div>
          <div className="grid grid-cols-3 gap-1.5 pt-2 text-center">
            <div className="rounded-[10px] bg-[var(--tg-bg)]/60 p-2">
              <div className="text-[9.5px] text-[var(--tg-text-secondary)] font-bold">Prep.</div>
              <div className="font-display text-[13px] font-bold text-[var(--tg-text)] tabular-nums">
                {formatDurationSeconds(timing.prepDurationSeconds)}
              </div>
            </div>
            <div className="rounded-[10px] bg-[var(--tg-bg)]/60 p-2">
              <div className="text-[9.5px] text-[var(--tg-text-secondary)] font-bold">Trabajo</div>
              <div className="font-display text-[13px] font-bold text-[var(--tg-accent)] tabular-nums">
                {formatDurationSeconds(workTimeSec)}
              </div>
            </div>
            <div className="rounded-[10px] bg-[var(--tg-bg)]/60 p-2">
              <div className="text-[9.5px] text-[var(--tg-text-secondary)] font-bold">Descanso</div>
              <div className="font-display text-[13px] font-bold text-[#4C8DFF] tabular-nums">
                {formatDurationSeconds(timing.restAccumulatedSeconds)}
              </div>
            </div>
          </div>
        </div>
        <div className="w-[126px] shrink-0">
          <AnatomyViewer
            primarySlugs={workedSlugs}
            showOrientationToggle={false}
            showSide={false}
            allowZoom={false}
            interactive={false}
            heightClass="h-[192px]"
          />
        </div>
      </Card>

      {/* Métricas principales */}
      <div className="grid grid-cols-2 gap-2.5">
        <Card>
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--tg-text-secondary)]">
            <Clock className="h-3.5 w-3.5 text-[var(--tg-accent)]" />
            <span>Duración total</span>
          </div>
          <div className="font-display text-[25px] font-bold text-[var(--tg-text)] tabular-nums mt-1">
            {formatDurationSeconds(s.durationSeconds)}
          </div>
        </Card>
        <Card>
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--tg-text-secondary)]">
            <Flame className="h-3.5 w-3.5 text-[var(--tg-accent)]" />
            <span>Volumen válido</span>
          </div>
          <div className="font-display text-[25px] font-bold text-[var(--tg-accent)] tabular-nums mt-1">
            {formatWeight(s.validVolumeKg, 0)} kg
          </div>
        </Card>
        <Card>
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--tg-text-secondary)]">
            <Dumbbell className="h-3.5 w-3.5 text-[#4C8DFF]" />
            <span>Ejercicios / Series</span>
          </div>
          <div className="font-display text-[22px] font-bold text-[var(--tg-text)] tabular-nums mt-1">
            {s.exercisesCompleted} ej · {s.completedSets} ser
          </div>
        </Card>
        <Card>
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--tg-text-secondary)]">
            <Scale className="h-3.5 w-3.5 text-[#9B7BFF]" />
            <span>Reps / Cumplimiento</span>
          </div>
          <div className="font-display text-[22px] font-bold text-[var(--tg-text)] tabular-nums mt-1">
            {s.totalReps} · {s.routineCompliance !== null ? `${Math.round(s.routineCompliance * 100)}%` : '—'}
          </div>
        </Card>
      </div>

      {/* Comparación respecto a sesión equivalente anterior */}
      {s.comparison && (
        <Card elevated className="flex items-center justify-between gap-3">
          <div>
            <div className="text-[11.5px] font-bold text-[var(--tg-text-secondary)]">
              vs. sesión equivalente anterior
            </div>
            <div className="font-display text-[16px] font-bold text-[var(--tg-text)] tabular-nums mt-0.5">
              {s.comparison.volumeDeltaKg >= 0 ? '+' : ''}
              {formatWeight(s.comparison.volumeDeltaKg, 0)} kg ·{' '}
              {s.comparison.repsDelta >= 0 ? '+' : ''}
              {s.comparison.repsDelta} reps
            </div>
          </div>
          {s.comparison.volumeDeltaKg >= 0 ? (
            <TrendingUp className="h-6 w-6 text-[#91D632] shrink-0" />
          ) : (
            <TrendingDown className="h-6 w-6 text-[#FFAD42] shrink-0" />
          )}
        </Card>
      )}

      {/* Récords personales reales */}
      {s.newRecords.length > 0 && (
        <Card accent className="space-y-2.5">
          <div className="flex items-center gap-2 text-[var(--tg-accent)] font-display font-bold text-[15px]">
            <Award className="h-5 w-5" />
            <span>Nuevos récords personales ({s.newRecords.length})</span>
          </div>
          {s.newRecords.map((pr, idx) => (
            <div
              key={`${pr.exerciseId}-${pr.recordType}-${idx}`}
              className="flex items-center justify-between rounded-[12px] bg-[var(--tg-surface-2)] px-3 py-2"
            >
              <div>
                <div className="text-[13px] font-bold text-[var(--tg-text)]">
                  {exMap.get(pr.exerciseId)?.name ?? 'Ejercicio'}
                </div>
                <div className="text-[11px] text-[var(--tg-text-secondary)]">
                  {recordLabel(pr.recordType)}
                  {pr.previous !== null ? ` · Antes ${formatRecordValue(pr.recordType, pr.previous)}` : ''}
                </div>
              </div>
              <span className="font-display text-[16px] font-bold text-[var(--tg-accent)] tabular-nums">
                {formatRecordValue(pr.recordType, pr.value)}
              </span>
            </div>
          ))}
        </Card>
      )}

      <FeltMuscles workoutId={workout.id} names={exMap} />

      {full && <CoachReport full={full} names={exMap} />}

      {/* Exportar / Compartir tarjeta gráfica (acción explícita, sin datos personales) */}
      <Card className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div>
            <div className="font-display text-[14px] font-bold text-[var(--tg-text)]">
              Tarjeta gráfica de resumen
            </div>
            <div className="text-[11px] text-[var(--tg-text-secondary)]">
              Excluye peso corporal, fotos y notas privadas por defecto
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" size="sm" onClick={() => void handleExportCard(false)}>
            <Download className="h-4 w-4 text-[var(--tg-accent)]" />
            <span>Exportar PNG</span>
          </Button>
          <Button variant="secondary" size="sm" onClick={() => void handleExportCard(true)}>
            <Share2 className="h-4 w-4 text-[#4C8DFF]" />
            <span>Compartir</span>
          </Button>
        </div>
      </Card>

      {/* Sensaciones y notas */}
      <Card className="space-y-2.5">
        <div className="flex items-center justify-between text-[12.5px]">
          <span className="text-[var(--tg-text-secondary)]">Peso corporal actual</span>
          <span className="font-bold text-[var(--tg-text)] tabular-nums">
            {latestWeight !== null ? formatWeightWithUnit(latestWeight, 'kg', 1) : 'Sin registrar'}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: 'Energía', val: s.feelings.energy },
            { label: 'Fatiga', val: s.feelings.fatigue },
            { label: 'Dificultad', val: s.feelings.difficulty },
          ].map((f) => (
            <div key={f.label} className="rounded-[12px] bg-[var(--tg-surface-2)] p-2.5 text-center">
              <div className="text-[10px] font-semibold text-[var(--tg-text-secondary)]">{f.label}</div>
              <div className="font-display text-[17px] font-bold text-[var(--tg-text)] tabular-nums mt-0.5">
                {f.val !== null ? `${f.val}/10` : '—'}
              </div>
            </div>
          ))}
        </div>
        {workout.notes && (
          <p className="text-[12px] text-[var(--tg-text-secondary)] pt-1 leading-relaxed">
            {workout.notes}
          </p>
        )}
      </Card>

      <div className="grid grid-cols-2 gap-2.5 pt-1">
        <Button
          variant="secondary"
          size="lg"
          onClick={() => pushSubView({ type: 'workout-detail', workoutId: workout.id })}
        >
          Ver detalle
        </Button>
        <Button
          size="lg"
          onClick={() => {
            clearSubViews();
            setTab('home');
          }}
        >
          Volver al inicio
        </Button>
      </div>
    </div>
  );
};
