import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Camera,
  ChevronRight,
  Flame,
  History,
  Plus,
  Scale,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  BodyMeasurement,
  Exercise,
  PhaseType,
  RecoveryLog,
  TrainingPhase,
  Workout,
} from '@/types/api';
import type { LocalProgressPhoto } from '@/types/app';
import { Badge } from '@/design-system/Badge';
import { BottomSheet } from '@/design-system/BottomSheet';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { Input } from '@/design-system/Input';
import { SegmentedControl } from '@/design-system/SegmentedControl';
import {
  BodyMeasurementSilhouette,
  BODY_ZONES,
  type MeasurementZoneKey,
} from '@/components/BodyMeasurementSilhouette';
import { MuscleMapInteractive } from '@/components/MuscleMapInteractive';
import { db } from '@/persistence/db';
import { catalogRepo } from '@/repositories/catalogRepo';
import { profileRepo } from '@/repositories/profileRepo';
import { workoutRepo } from '@/repositories/workoutRepo';
import { useAppStore } from '@/state/useAppStore';
import { formatDurationSeconds, formatShortDateEs, toIsoDate } from '@/utils/dates';
import { formatWeight, formatWeightWithUnit } from '@/utils/weights';

type ProgressTab = 'stats' | 'body' | 'cut' | 'history';
type TimeRange = '7d' | '30d' | '90d' | '6m' | '1y' | 'all' | 'phase';

interface ProgressScreenProps {
  initialTab?: ProgressTab;
}

export const ProgressScreen: React.FC<ProgressScreenProps> = ({ initialTab = 'stats' }) => {
  const { profile, pushSubView, showToast, dataVersion, bumpDataVersion } = useAppStore();

  const [tab, setTab] = useState<ProgressTab>(initialTab);
  const [range, setRange] = useState<TimeRange>('90d');
  const [selectedPhaseId, setSelectedPhaseId] = useState<string>('');

  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [measurements, setMeasurements] = useState<BodyMeasurement[]>([]);
  const [phases, setPhases] = useState<TrainingPhase[]>([]);
  const [recoveryLogs, setRecoveryLogs] = useState<RecoveryLog[]>([]);
  const [photos, setPhotos] = useState<LocalProgressPhoto[]>([]);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [muscleVolume, setMuscleVolume] = useState<Array<{ slug: string; name: string; sets: number }>>([]);

  const [selectedExId, setSelectedExId] = useState<string>('');
  const [exHistory, setExHistory] = useState<Awaited<ReturnType<typeof workoutRepo.getExerciseHistory>>>([]);
  const [selectedZone, setSelectedZone] = useState<MeasurementZoneKey | null>(null);

  // Modales Mi cuerpo (soporta las 11 zonas)
  const [measureOpen, setMeasureOpen] = useState(false);
  const [mWeight, setMWeight] = useState('');
  const [mWaist, setMWaist] = useState('');
  const [mNeck, setMNeck] = useState('');
  const [mShoulders, setMShoulders] = useState('');
  const [mChest, setMChest] = useState('');
  const [mArm, setMArm] = useState('');
  const [mForearm, setMForearm] = useState('');
  const [mAbdomen, setMAbdomen] = useState('');
  const [mHips, setMHips] = useState('');
  const [mThigh, setMThigh] = useState('');
  const [mCalf, setMCalf] = useState('');
  const [mBodyFat, setMBodyFat] = useState('');
  const [mNotes, setMNotes] = useState('');

  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [rSleep, setRSleep] = useState('7.5');
  const [rEnergy, setREnergy] = useState('7');
  const [rStress, setRStress] = useState('4');
  const [rFatigue, setRFatigue] = useState('5');
  const [rNotes, setRNotes] = useState('');

  const [phaseOpen, setPhaseOpen] = useState(false);
  const [pName, setPName] = useState('');
  const [pType, setPType] = useState<PhaseType>('definicion');
  const [pStart, setPStart] = useState(toIsoDate());
  const [pEnd, setPEnd] = useState('');

  const [comparePhotoIds, setComparePhotoIds] = useState<[string, string] | null>(null);

  const load = async () => {
    const [wList, mList, pList, rList, phList, exList, musList] = await Promise.all([
      workoutRepo.listFinishedWorkouts(),
      profileRepo.listMeasurements(),
      profileRepo.listPhases(),
      profileRepo.listRecoveryLogs(),
      profileRepo.listProgressPhotos(),
      catalogRepo.listExercises(),
      catalogRepo.listMuscles(),
    ]);
    setWorkouts(wList);
    setMeasurements(mList);
    setPhases(pList);
    setRecoveryLogs(rList);
    setPhotos(phList);
    setExercises(exList);

    if (!selectedPhaseId && pList[0]) setSelectedPhaseId(pList[0].id);
    if (!selectedExId && exList[0]) setSelectedExId(exList[0].id);

    const exMap = new Map(exList.map((e) => [e.id, e]));
    const musMap = new Map(musList.map((m) => [m.id, m]));
    const allWe = (await db.workoutExercises.toArray()).filter((e) => !e.deletedAt);
    const allSets = (await db.workoutSets.toArray()).filter(
      (s) => !s.deletedAt && s.completed && s.setType !== 'warmup',
    );
    const weMap = new Map(allWe.map((e) => [e.id, e]));
    const agg = new Map<string, { slug: string; name: string; sets: number }>();

    for (const s of allSets) {
      const we = weMap.get(s.workoutExerciseId);
      if (!we) continue;
      const ex = exMap.get(we.exerciseId);
      const mus = ex?.primaryMuscleId ? musMap.get(ex.primaryMuscleId) : undefined;
      if (!mus) continue;
      const curr = agg.get(mus.slug) ?? { slug: mus.slug, name: mus.name, sets: 0 };
      curr.sets += 1;
      agg.set(mus.slug, curr);
    }
    setMuscleVolume(Array.from(agg.values()).sort((a, b) => b.sets - a.sets));
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataVersion]);

  useEffect(() => {
    if (!selectedExId) return;
    void workoutRepo.getExerciseHistory(selectedExId).then(setExHistory);
  }, [selectedExId, dataVersion]);

  const rangeBounds = useMemo(() => {
    const now = new Date();
    const to = now.getTime();
    if (range === 'all') return { from: 0, to };
    if (range === 'phase') {
      const ph = phases.find((p) => p.id === selectedPhaseId);
      if (ph) {
        return {
          from: new Date(`${ph.startDate}T00:00:00`).getTime(),
          to: ph.endDate ? new Date(`${ph.endDate}T23:59:59`).getTime() : to,
        };
      }
    }
    const daysMap: Record<Exclude<TimeRange, 'all' | 'phase'>, number> = {
      '7d': 7,
      '30d': 30,
      '90d': 90,
      '6m': 180,
      '1y': 365,
    };
    const days = daysMap[range === 'phase' ? '90d' : range];
    return { from: to - days * 86400 * 1000, to };
  }, [range, phases, selectedPhaseId]);

  const filteredWorkouts = useMemo(
    () =>
      workouts.filter((w) => {
        const t = new Date(w.startedAt).getTime();
        return t >= rangeBounds.from && t <= rangeBounds.to;
      }),
    [workouts, rangeBounds],
  );

  const filteredMeasurements = useMemo(
    () =>
      [...measurements]
        .reverse()
        .filter((m) => {
          const t = new Date(m.measuredAt).getTime();
          return t >= rangeBounds.from && t <= rangeBounds.to;
        }),
    [measurements, rangeBounds],
  );

  // Calendario de actividad (últimos 28 días)
  const activityDays = useMemo(() => {
    const trainedSet = new Set(workouts.map((w) => toIsoDate(new Date(w.startedAt))));
    const today = new Date();
    return Array.from({ length: 28 }, (_, i) => {
      const d = new Date(today);
      d.setDate(today.getDate() - (27 - i));
      const iso = toIsoDate(d);
      return { iso, dayNum: d.getDate(), trained: trainedSet.has(iso) };
    });
  }, [workouts]);

  const bodyweightChartData = useMemo(() => {
    const withWeight = filteredMeasurements.filter((m) => m.weightKg !== null);
    return withWeight.map((m, idx) => {
      const currMs = new Date(m.measuredAt).getTime();
      const windowVals = withWeight
        .slice(0, idx + 1)
        .filter((x) => currMs - new Date(x.measuredAt).getTime() <= 7 * 86400 * 1000)
        .map((x) => x.weightKg!);
      const avg = windowVals.reduce((a, b) => a + b, 0) / Math.max(1, windowVals.length);
      return {
        date: formatShortDateEs(m.measuredAt),
        peso: Number(m.weightKg!.toFixed(2)),
        promedio: Number(avg.toFixed(2)),
      };
    });
  }, [filteredMeasurements]);

  const weeklyChartData = useMemo(() => {
    const map = new Map<string, { week: string; volume: number; reps: number }>();
    for (const w of [...filteredWorkouts].reverse()) {
      const d = new Date(w.startedAt);
      const label = `${d.getDate()}/${d.getMonth() + 1}`;
      const key = `${d.getFullYear()}-W${Math.ceil(d.getDate() / 7)}-${d.getMonth()}`;
      const existing = map.get(key) ?? { week: label, volume: 0, reps: 0 };
      existing.volume += Math.round(w.summary?.validVolumeKg ?? 0);
      existing.reps += w.summary?.totalReps ?? 0;
      map.set(key, existing);
    }
    return Array.from(map.values()).slice(-10);
  }, [filteredWorkouts]);

  const latestMeas = measurements[0] ?? null;
  const latestWeightKg = measurements.find((m) => m.weightKg !== null)?.weightKg ?? null;

  const exerciseChartData = useMemo(() => {
    return exHistory
      .filter((h) => {
        const t = new Date(h.date).getTime();
        return t >= rangeBounds.from && t <= rangeBounds.to;
      })
      .map((h) => ({
        date: formatShortDateEs(h.date),
        rm: h.est1rmKg,
        maxKg: h.maxWeightKg,
        relativa:
          latestWeightKg && latestWeightKg > 0 ? Number((h.est1rmKg / latestWeightKg).toFixed(2)) : null,
      }));
  }, [exHistory, rangeBounds, latestWeightKg]);

  const handleSaveMeasurement = async () => {
    const num = (v: string) => (v.trim() ? Number(v) : null);
    await profileRepo.addMeasurement({
      weightKg: num(mWeight),
      waistCm: num(mWaist),
      neckCm: num(mNeck),
      shouldersCm: num(mShoulders),
      chestCm: num(mChest),
      armLeftCm: num(mArm),
      armRightCm: num(mArm),
      forearmLeftCm: num(mForearm),
      forearmRightCm: num(mForearm),
      abdomenCm: num(mAbdomen),
      hipsCm: num(mHips),
      thighLeftCm: num(mThigh),
      thighRightCm: num(mThigh),
      calfLeftCm: num(mCalf),
      calfRightCm: num(mCalf),
      bodyFatPercent: num(mBodyFat),
      notes: mNotes.trim() || null,
      source: 'user',
    });
    setMeasureOpen(false);
    setMWeight('');
    setMWaist('');
    setMNeck('');
    setMShoulders('');
    setMChest('');
    setMArm('');
    setMForearm('');
    setMAbdomen('');
    setMHips('');
    setMThigh('');
    setMCalf('');
    setMBodyFat('');
    setMNotes('');
    bumpDataVersion();
    showToast('Medición corporal guardada.', 'success');
  };

  const handleSaveRecovery = async () => {
    await profileRepo.saveRecoveryLog({
      date: toIsoDate(),
      sleepHours: rSleep ? Number(rSleep) : null,
      sleepQuality: null,
      energy: rEnergy ? Number(rEnergy) : null,
      stress: rStress ? Number(rStress) : null,
      fatigue: rFatigue ? Number(rFatigue) : null,
      discomfort: null,
      discomfortAreas: [],
      notes: rNotes.trim() || null,
    });
    setRecoveryOpen(false);
    setRNotes('');
    bumpDataVersion();
    showToast('Registro de recuperación guardado.', 'success');
  };

  const handleSavePhase = async () => {
    if (!pName.trim()) return;
    await profileRepo.savePhase({
      name: pName.trim(),
      type: pType,
      startDate: pStart,
      endDate: pEnd || null,
      targetWeightKg: null,
      notes: null,
    });
    setPhaseOpen(false);
    setPName('');
    setPEnd('');
    bumpDataVersion();
    showToast('Etapa guardada.', 'success');
  };

  const handleUploadPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        await profileRepo.addProgressPhoto({
          takenAt: new Date().toISOString(),
          pose: 'frente',
          dataUrl: reader.result,
          notes: null,
          weightKgSnapshot: latestWeightKg,
        });
        bumpDataVersion();
        showToast('Fotografía guardada de forma privada en el dispositivo.', 'success');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Métricas reales para panel de Definición (sin inventar metas)
  const cutPhase = phases.find((p) => p.type === 'definicion') ?? null;
  const weightsInRange = filteredMeasurements.filter((m) => m.weightKg !== null);
  const startWeight = weightsInRange[0]?.weightKg ?? null;
  const endWeight = weightsInRange[weightsInRange.length - 1]?.weightKg ?? null;
  const avgWeight =
    weightsInRange.length > 0
      ? weightsInRange.reduce((s, m) => s + m.weightKg!, 0) / weightsInRange.length
      : null;
  const weightDelta = startWeight !== null && endWeight !== null ? endWeight - startWeight : null;
  const firstWaist = filteredMeasurements.find((m) => m.waistCm !== null)?.waistCm ?? null;
  const lastWaist = [...filteredMeasurements].reverse().find((m) => m.waistCm !== null)?.waistCm ?? null;
  const waistDelta = firstWaist !== null && lastWaist !== null ? lastWaist - firstWaist : null;

  return (
    <div className="px-4 pt-safe pb-nav space-y-4 animate-tg-fade">
      <header className="flex items-center justify-between gap-2 pt-1">
        <div>
          <h1 className="font-display text-[25px] font-bold text-[var(--tg-text)]">Progreso</h1>
          <p className="text-[12px] text-[var(--tg-text-secondary)]">
            Rendimiento, mapa muscular, cuerpo y definición
          </p>
        </div>
        <Button size="sm" onClick={() => setMeasureOpen(true)}>
          <Plus className="h-4 w-4" />
          <span>Medición</span>
        </Button>
      </header>

      <SegmentedControl
        value={tab}
        onChange={setTab}
        options={[
          { value: 'stats', label: 'Gráficas' },
          { value: 'body', label: 'Mi cuerpo' },
          { value: 'cut', label: 'Definición' },
          { value: 'history', label: 'Historial' },
        ]}
      />

      {tab !== 'history' && (
        <div className="space-y-2">
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {(
              [
                ['7d', '7 días'],
                ['30d', '30 días'],
                ['90d', '90 días'],
                ['6m', '6 meses'],
                ['1y', '1 año'],
                ['all', 'Todo'],
                ['phase', 'Etapa'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setRange(id)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-bold border whitespace-nowrap cursor-pointer ${
                  range === id
                    ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)] border-[var(--tg-accent)]'
                    : 'bg-[var(--tg-surface)] text-[var(--tg-text-secondary)] border-[var(--tg-border)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {range === 'phase' && phases.length > 0 && (
            <select
              value={selectedPhaseId}
              onChange={(e) => setSelectedPhaseId(e.target.value)}
              className="w-full h-10 rounded-[10px] bg-[var(--tg-surface)] border border-[var(--tg-border)] px-3 text-[13px] text-[var(--tg-text)]"
            >
              {phases.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.startDate})
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {/* ---------------- TAB ESTADÍSTICAS ---------------- */}
      {tab === 'stats' && (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            <Card padding="sm">
              <div className="text-[10px] font-bold uppercase text-[var(--tg-text-secondary)]">
                Sesiones
              </div>
              <div className="font-display text-[22px] font-bold text-[var(--tg-text)] tabular-nums mt-0.5">
                {filteredWorkouts.length}
              </div>
            </Card>
            <Card padding="sm">
              <div className="text-[10px] font-bold uppercase text-[var(--tg-text-secondary)]">
                Volumen
              </div>
              <div className="font-display text-[20px] font-bold text-[var(--tg-accent)] tabular-nums mt-0.5">
                {Math.round(
                  filteredWorkouts.reduce((s, w) => s + (w.summary?.validVolumeKg ?? 0), 0) / 1000,
                )}
                t
              </div>
            </Card>
            <Card padding="sm">
              <div className="text-[10px] font-bold uppercase text-[var(--tg-text-secondary)]">
                Reps
              </div>
              <div className="font-display text-[22px] font-bold text-[var(--tg-text)] tabular-nums mt-0.5">
                {filteredWorkouts.reduce((s, w) => s + (w.summary?.totalReps ?? 0), 0)}
              </div>
            </Card>
          </div>

          {/* Calendario de actividad 28 días */}
          <Card className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-[15px] font-bold text-[var(--tg-text)]">
                Calendario de actividad (28 días)
              </h2>
              <span className="text-[11px] font-bold text-[var(--tg-accent)] tabular-nums">
                {activityDays.filter((d) => d.trained).length} días activos
              </span>
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {activityDays.map((d) => (
                <div
                  key={d.iso}
                  className={`h-7 rounded-[8px] flex items-center justify-center text-[10px] font-bold tabular-nums border ${
                    d.trained
                      ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)] border-[var(--tg-accent)]'
                      : 'bg-[var(--tg-surface-2)] text-[var(--tg-text-muted)] border-[var(--tg-border)]/50'
                  }`}
                >
                  {d.dayNum}
                </div>
              ))}
            </div>
          </Card>

          {/* Mapa muscular interactivo directo */}
          <Card className="space-y-2">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-[15px] font-bold text-[var(--tg-text)]">
                  Mapa muscular
                </h2>
                <p className="text-[11px] text-[var(--tg-text-secondary)]">
                  Toca una zona para explorar historial y ejercicios
                </p>
              </div>
              <button
                type="button"
                onClick={() => pushSubView({ type: 'muscle-map' })}
                className="text-[12px] font-bold text-[var(--tg-accent)] cursor-pointer"
              >
                Ampliar →
              </button>
            </div>
            <MuscleMapInteractive
              highlightedSlugs={muscleVolume.slice(0, 5).map((m) => m.slug)}
              onSelectMuscle={(slug) => pushSubView({ type: 'muscle-map', initialMuscleSlug: slug })}
            />
          </Card>

          {/* Peso corporal + Promedio móvil */}
          <Card>
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="font-display text-[15px] font-bold text-[var(--tg-text)]">
                  Peso corporal y promedio móvil
                </h2>
                <p className="text-[11px] text-[var(--tg-text-secondary)]">
                  Media móvil 7 días en acento
                </p>
              </div>
              <Scale className="h-4 w-4 text-[var(--tg-accent)]" />
            </div>
            {bodyweightChartData.length < 1 ? (
              <p className="text-[12px] text-[var(--tg-text-muted)] py-6 text-center">
                Registra tu peso corporal en «Mi cuerpo» para visualizar la curva real.
              </p>
            ) : (
              <div className="h-48 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={bodyweightChartData}>
                    <CartesianGrid stroke="#252B32" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="date" stroke="#67727E" fontSize={10} />
                    <YAxis stroke="#67727E" fontSize={10} domain={['auto', 'auto']} width={36} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#111417',
                        border: '1px solid #252B32',
                        borderRadius: 12,
                        fontSize: 12,
                      }}
                    />
                    <Line type="monotone" dataKey="peso" name="Peso (kg)" stroke="#9CA6AF" strokeWidth={1.5} dot={{ r: 3 }} />
                    <Line type="monotone" dataKey="promedio" name="Promedio 7d" stroke="#C4FF43" strokeWidth={2.5} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          {/* Fuerza y 1RM estimado */}
          <Card className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-[15px] font-bold text-[var(--tg-text)]">
                Fuerza y 1RM estimado
              </h2>
              <Badge tone="accent">Epley</Badge>
            </div>
            <select
              value={selectedExId}
              onChange={(e) => setSelectedExId(e.target.value)}
              className="w-full h-10 rounded-[10px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] px-3 text-[13px] text-[var(--tg-text)]"
            >
              {exercises.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
            {exerciseChartData.length === 0 ? (
              <p className="text-[12px] text-[var(--tg-text-muted)] py-5 text-center">
                Sin series registradas para este ejercicio en este período.
              </p>
            ) : (
              <>
                <div className="h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={exerciseChartData}>
                      <CartesianGrid stroke="#252B32" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="date" stroke="#67727E" fontSize={10} />
                      <YAxis stroke="#67727E" fontSize={10} width={36} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#111417',
                          border: '1px solid #252B32',
                          borderRadius: 12,
                          fontSize: 12,
                        }}
                      />
                      <Line type="monotone" dataKey="rm" name="1RM est. (kg)" stroke="#C4FF43" strokeWidth={2.5} />
                      <Line type="monotone" dataKey="maxKg" name="Máx carga (kg)" stroke="#4C8DFF" strokeWidth={1.8} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                {exerciseChartData[exerciseChartData.length - 1]?.relativa !== null && (
                  <div className="text-[12px] text-[var(--tg-text-secondary)] flex items-center justify-between pt-1">
                    <span>Fuerza relativa (1RM / peso corporal)</span>
                    <strong className="text-[var(--tg-accent)] tabular-nums">
                      {exerciseChartData[exerciseChartData.length - 1].relativa}× BW
                    </strong>
                  </div>
                )}
              </>
            )}
          </Card>

          {/* Volumen semanal */}
          <Card>
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-[15px] font-bold text-[var(--tg-text)]">
                Volumen semanal válido (kg)
              </h2>
              <Flame className="h-4 w-4 text-[var(--tg-accent)]" />
            </div>
            {weeklyChartData.length === 0 ? (
              <p className="text-[12px] text-[var(--tg-text-muted)] py-5 text-center">
                Completa sesiones para graficar tu volumen semanal.
              </p>
            ) : (
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={weeklyChartData}>
                    <CartesianGrid stroke="#252B32" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="week" stroke="#67727E" fontSize={10} />
                    <YAxis stroke="#67727E" fontSize={10} width={42} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#111417',
                        border: '1px solid #252B32',
                        borderRadius: 12,
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="volume" name="Volumen (kg)" fill="#C4FF43" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* ---------------- TAB MI CUERPO (con silueta interactiva) ---------------- */}
      {tab === 'body' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5">
            <Card>
              <span className="text-[11px] font-bold uppercase text-[var(--tg-text-secondary)]">Altura</span>
              <div className="font-display text-[23px] font-bold text-[var(--tg-text)] tabular-nums mt-0.5">
                {profile?.heightCm ? `${profile.heightCm} cm` : '—'}
              </div>
            </Card>
            <Card>
              <span className="text-[11px] font-bold uppercase text-[var(--tg-text-secondary)]">Último peso</span>
              <div className="font-display text-[23px] font-bold text-[var(--tg-accent)] tabular-nums mt-0.5">
                {latestWeightKg !== null ? formatWeightWithUnit(latestWeightKg, 'kg', 1) : '—'}
              </div>
            </Card>
          </div>

          {/* Silueta corporal anatómica 3D interactiva con cinta métrica curva */}
          <Card className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-[15px] font-bold text-[var(--tg-text)]">
                  Anatomía de mediciones
                </h2>
                <p className="text-[11px] text-[var(--tg-text-secondary)]">
                  Toca una zona o chip para acercar la cinta métrica y registrar su medida
                </p>
              </div>
            </div>
            <BodyMeasurementSilhouette
              latest={latestMeas}
              history={measurements}
              selectedZone={selectedZone}
              onSelectZone={(z) => setSelectedZone(z)}
              onQuickSaveZone={async (zone, valueCm) => {
                await profileRepo.addMeasurement({
                  measuredAt: new Date().toISOString(),
                  weightKg: latestMeas?.weightKg ?? null,
                  bodyFatPercent: latestMeas?.bodyFatPercent ?? null,
                  waistCm: zone === 'waistCm' ? valueCm : latestMeas?.waistCm ?? null,
                  neckCm: zone === 'neckCm' ? valueCm : latestMeas?.neckCm ?? null,
                  chestCm: zone === 'chestCm' ? valueCm : latestMeas?.chestCm ?? null,
                  shouldersCm: zone === 'shouldersCm' ? valueCm : latestMeas?.shouldersCm ?? null,
                  armLeftCm: zone === 'armLeftCm' ? valueCm : latestMeas?.armLeftCm ?? null,
                  armRightCm: zone === 'armRightCm' ? valueCm : latestMeas?.armRightCm ?? null,
                  forearmLeftCm:
                    zone === 'forearmLeftCm' ? valueCm : latestMeas?.forearmLeftCm ?? null,
                  forearmRightCm:
                    zone === 'forearmRightCm' ? valueCm : latestMeas?.forearmRightCm ?? null,
                  abdomenCm: zone === 'abdomenCm' ? valueCm : latestMeas?.abdomenCm ?? null,
                  hipsCm: zone === 'hipsCm' ? valueCm : latestMeas?.hipsCm ?? null,
                  thighLeftCm: zone === 'thighLeftCm' ? valueCm : latestMeas?.thighLeftCm ?? null,
                  thighRightCm: zone === 'thighRightCm' ? valueCm : latestMeas?.thighRightCm ?? null,
                  calfLeftCm: zone === 'calfLeftCm' ? valueCm : latestMeas?.calfLeftCm ?? null,
                  calfRightCm: zone === 'calfRightCm' ? valueCm : latestMeas?.calfRightCm ?? null,
                  source: 'user',
                  notes: null,
                });
                bumpDataVersion();
                showToast('Medida corporal guardada localmente.', 'success');
              }}
            />
          </Card>

          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="primary" onClick={() => setMeasureOpen(true)}>
              <Scale className="h-4 w-4" />
              <span>Registrar medidas</span>
            </Button>
            <Button variant="secondary" onClick={() => setRecoveryOpen(true)}>
              <Activity className="h-4 w-4 text-[var(--tg-accent)]" />
              <span>Sueño / Bienestar</span>
            </Button>
          </div>

          {/* Etapas */}
          <Card className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-[15px] font-bold text-[var(--tg-text)]">
                Etapas de entrenamiento
              </h2>
              <Button variant="ghost" size="sm" onClick={() => setPhaseOpen(true)}>
                <Plus className="h-3.5 w-3.5 text-[var(--tg-accent)]" />
                <span>Nueva</span>
              </Button>
            </div>
            {phases.length === 0 ? (
              <p className="text-[12px] text-[var(--tg-text-muted)]">
                Crea etapas de volumen, definición o mantenimiento.
              </p>
            ) : (
              phases.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-[12px] bg-[var(--tg-surface-2)] px-3 py-2.5"
                >
                  <div>
                    <div className="text-[13px] font-bold text-[var(--tg-text)]">{p.name}</div>
                    <div className="text-[11px] text-[var(--tg-text-secondary)] tabular-nums">
                      Inicio: {p.startDate} {p.endDate ? `· Fin: ${p.endDate}` : ''}
                    </div>
                  </div>
                  <Badge tone={p.type === 'definicion' ? 'accent' : 'neutral'}>{p.type}</Badge>
                </div>
              ))
            )}
          </Card>

          {/* Fotografías privadas */}
          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-[15px] font-bold text-[var(--tg-text)]">
                  Fotografías privadas
                </h2>
                <p className="text-[11px] text-[var(--tg-text-secondary)]">
                  Nunca se muestran en tarjetas compartibles
                </p>
              </div>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] text-[12px] font-bold text-[var(--tg-accent)] cursor-pointer">
                <Camera className="h-4 w-4" />
                <span>Añadir</span>
                <input type="file" accept="image/*" className="hidden" onChange={handleUploadPhoto} />
              </label>
            </div>

            {photos.length >= 2 && (
              <Button
                variant="secondary"
                size="sm"
                fullWidth
                onClick={() => setComparePhotoIds([photos[photos.length - 1].id, photos[0].id])}
              >
                Comparar antes vs. reciente
              </Button>
            )}

            {photos.length > 0 && (
              <div className="grid grid-cols-3 gap-2">
                {photos.map((ph) => (
                  <div
                    key={ph.id}
                    className="relative rounded-[12px] overflow-hidden border border-[var(--tg-border)] aspect-[3/4] bg-[#080A0C]"
                  >
                    <img src={ph.dataUrl} alt="Progreso privado" className="w-full h-full object-cover" />
                    <div className="absolute bottom-0 inset-x-0 bg-black/75 px-1.5 py-1 text-[10px] text-white tabular-nums">
                      {formatShortDateEs(ph.takenAt)}
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await profileRepo.deleteProgressPhoto(ph.id);
                        bumpDataVersion();
                      }}
                      className="absolute top-1 right-1 h-6 w-6 rounded-full bg-black/70 text-[#FF5C65] flex items-center justify-center cursor-pointer"
                      aria-label="Eliminar foto"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {recoveryLogs.length > 0 && (
            <Card className="space-y-2">
              <h2 className="font-display text-[15px] font-bold text-[var(--tg-text)]">
                Recuperación reciente
              </h2>
              {recoveryLogs.slice(0, 4).map((r) => (
                <div
                  key={r.id}
                  className="rounded-[12px] bg-[var(--tg-surface-2)] px-3 py-2 text-[12px] flex items-center justify-between"
                >
                  <div>
                    <div className="font-bold text-[var(--tg-text)]">{r.date}</div>
                    {r.discomfort && <div className="text-[#FFAD42]">{r.discomfort}</div>}
                  </div>
                  <div className="text-right text-[var(--tg-text-secondary)] tabular-nums">
                    {r.sleepHours ? `${r.sleepHours}h · ` : ''}
                    {r.energy ? `E:${r.energy} ` : ''}
                    {r.fatigue ? `F:${r.fatigue}` : ''}
                  </div>
                </div>
              ))}
            </Card>
          )}
        </div>
      )}

      {/* ---------------- TAB DEFINICIÓN ---------------- */}
      {tab === 'cut' && (
        <div className="space-y-4">
          <Card hero className="space-y-2">
            <div className="flex items-center justify-between">
              <Badge tone="accent">Apartado Definición</Badge>
              <Sparkles className="h-4 w-4 text-[var(--tg-accent)]" />
            </div>
            <h2 className="font-display text-[22px] font-bold uppercase text-[var(--tg-text)]">
              {cutPhase ? cutPhase.name : 'Definición Enero 2027'}
            </h2>
            <p className="text-[12.5px] text-[var(--tg-text-secondary)] leading-relaxed">
              Panel de seguimiento real de peso promedio, medidas corporales, retención de fuerza y recuperación. Sin metas médicas ni de pérdida de peso inventadas.
            </p>
            {cutPhase && (
              <div className="text-[12px] font-bold text-[var(--tg-accent)] tabular-nums">
                Inicio programado: {cutPhase.startDate} {cutPhase.endDate ? `· Fin: ${cutPhase.endDate}` : ''}
              </div>
            )}
          </Card>

          <div className="grid grid-cols-2 gap-2.5">
            <Card>
              <span className="text-[11px] font-bold text-[var(--tg-text-secondary)]">Peso inicial (rango)</span>
              <div className="font-display text-[22px] font-bold text-[var(--tg-text)] tabular-nums mt-1">
                {startWeight !== null ? `${formatWeight(startWeight, 1)} kg` : 'Sin datos'}
              </div>
            </Card>
            <Card>
              <span className="text-[11px] font-bold text-[var(--tg-text-secondary)]">Peso promedio</span>
              <div className="font-display text-[22px] font-bold text-[var(--tg-accent)] tabular-nums mt-1">
                {avgWeight !== null ? `${formatWeight(avgWeight, 1)} kg` : 'Sin datos'}
              </div>
            </Card>
            <Card>
              <span className="text-[11px] font-bold text-[var(--tg-text-secondary)]">Cambio de peso</span>
              <div className="font-display text-[22px] font-bold text-[var(--tg-text)] tabular-nums mt-1">
                {weightDelta !== null
                  ? `${weightDelta > 0 ? '+' : ''}${formatWeight(weightDelta, 2)} kg`
                  : 'Sin datos'}
              </div>
            </Card>
            <Card>
              <span className="text-[11px] font-bold text-[var(--tg-text-secondary)]">Cambio de cintura</span>
              <div className="font-display text-[22px] font-bold text-[#4C8DFF] tabular-nums mt-1">
                {waistDelta !== null
                  ? `${waistDelta > 0 ? '+' : ''}${formatWeight(waistDelta, 1)} cm`
                  : 'Sin datos'}
              </div>
            </Card>
          </div>

          <Card className="space-y-2">
            <h3 className="font-display text-[15px] font-bold text-[var(--tg-text)]">
              Rendimiento y recuperación en etapa
            </h3>
            <p className="text-[12.5px] text-[var(--tg-text-secondary)] leading-relaxed">
              Sesiones registradas en el rango: <strong className="text-[var(--tg-text)]">{filteredWorkouts.length}</strong> · Registros de bienestar: <strong className="text-[var(--tg-text)]">{recoveryLogs.length}</strong>.
            </p>
          </Card>
        </div>
      )}

      {/* ---------------- TAB HISTORIAL ---------------- */}
      {tab === 'history' && (
        <div className="space-y-2.5">
          {workouts.length === 0 ? (
            <Card className="py-10 text-center space-y-2">
              <History className="h-8 w-8 text-[var(--tg-text-secondary)] mx-auto" />
              <div className="font-display text-[16px] font-bold text-[var(--tg-text)]">
                Sin entrenamientos finalizados
              </div>
              <p className="text-[12px] text-[var(--tg-text-secondary)]">
                Tus sesiones finalizadas o importadas de Hevy aparecerán aquí.
              </p>
            </Card>
          ) : (
            workouts.map((w) => (
              <Card
                key={w.id}
                interactive
                padding="sm"
                onClick={() => pushSubView({ type: 'workout-detail', workoutId: w.id })}
                className="flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="font-display text-[15px] font-bold text-[var(--tg-text)] truncate">
                    {w.title}
                  </div>
                  <div className="text-[11.5px] text-[var(--tg-text-secondary)] tabular-nums mt-0.5">
                    {formatShortDateEs(w.startedAt)} ·{' '}
                    {w.summary ? formatDurationSeconds(w.summary.durationSeconds) : '—'} ·{' '}
                    {w.summary?.completedSets ?? 0} series ·{' '}
                    {Math.round(w.summary?.validVolumeKg ?? 0)} kg
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-[var(--tg-text-secondary)] shrink-0" />
              </Card>
            ))
          )}
        </div>
      )}

      {/* Modal registrar todas las medidas corporales */}
      <BottomSheet
        open={measureOpen}
        onClose={() => setMeasureOpen(false)}
        title="Registrar medidas corporales"
        subtitle={
          selectedZone
            ? `Zona seleccionada: ${BODY_ZONES.find((z) => z.key === selectedZone)?.label ?? ''}`
            : 'Introduce solo los campos que mediste hoy'
        }
        tall
        footer={
          <Button fullWidth size="lg" onClick={() => void handleSaveMeasurement()}>
            Guardar medición
          </Button>
        }
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Input label="Peso corporal" type="number" inputMode="decimal" step="0.1" suffix="kg" value={mWeight} onChange={(e) => setMWeight(e.target.value)} />
            <Input label="% Grasa (opc.)" type="number" inputMode="decimal" step="0.1" suffix="%" value={mBodyFat} onChange={(e) => setMBodyFat(e.target.value)} />
            <Input label="Cintura" type="number" inputMode="decimal" suffix="cm" value={mWaist} onChange={(e) => setMWaist(e.target.value)} />
            <Input label="Abdomen" type="number" inputMode="decimal" suffix="cm" value={mAbdomen} onChange={(e) => setMAbdomen(e.target.value)} />
            <Input label="Cuello" type="number" inputMode="decimal" suffix="cm" value={mNeck} onChange={(e) => setMNeck(e.target.value)} />
            <Input label="Hombros" type="number" inputMode="decimal" suffix="cm" value={mShoulders} onChange={(e) => setMShoulders(e.target.value)} />
            <Input label="Pecho" type="number" inputMode="decimal" suffix="cm" value={mChest} onChange={(e) => setMChest(e.target.value)} />
            <Input label="Brazo" type="number" inputMode="decimal" suffix="cm" value={mArm} onChange={(e) => setMArm(e.target.value)} />
            <Input label="Antebrazo" type="number" inputMode="decimal" suffix="cm" value={mForearm} onChange={(e) => setMForearm(e.target.value)} />
            <Input label="Cadera" type="number" inputMode="decimal" suffix="cm" value={mHips} onChange={(e) => setMHips(e.target.value)} />
            <Input label="Muslo" type="number" inputMode="decimal" suffix="cm" value={mThigh} onChange={(e) => setMThigh(e.target.value)} />
            <Input label="Pantorrilla" type="number" inputMode="decimal" suffix="cm" value={mCalf} onChange={(e) => setMCalf(e.target.value)} />
          </div>
          <Input label="Notas (opcional)" placeholder="En ayunas, post-entreno..." value={mNotes} onChange={(e) => setMNotes(e.target.value)} />
        </div>
      </BottomSheet>

      <BottomSheet
        open={recoveryOpen}
        onClose={() => setRecoveryOpen(false)}
        title="Bienestar y recuperación"
        footer={
          <Button fullWidth size="lg" onClick={() => void handleSaveRecovery()}>
            Guardar registro
          </Button>
        }
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Input label="Horas de sueño" type="number" inputMode="decimal" step="0.5" suffix="h" value={rSleep} onChange={(e) => setRSleep(e.target.value)} />
            <Input label="Energía (1-10)" type="number" inputMode="numeric" value={rEnergy} onChange={(e) => setREnergy(e.target.value)} />
            <Input label="Estrés (1-10)" type="number" inputMode="numeric" value={rStress} onChange={(e) => setRStress(e.target.value)} />
            <Input label="Fatiga (1-10)" type="number" inputMode="numeric" value={rFatigue} onChange={(e) => setRFatigue(e.target.value)} />
          </div>
          <Input label="Notas" placeholder="Calidad del descanso o molestias..." value={rNotes} onChange={(e) => setRNotes(e.target.value)} />
        </div>
      </BottomSheet>

      <BottomSheet
        open={phaseOpen}
        onClose={() => setPhaseOpen(false)}
        title="Nueva etapa de entrenamiento"
        footer={
          <Button fullWidth size="lg" disabled={!pName.trim()} onClick={() => void handleSavePhase()}>
            Guardar etapa
          </Button>
        }
      >
        <div className="space-y-3">
          <Input label="Nombre de la etapa" placeholder="Ej. Definición Enero 2027" value={pName} onChange={(e) => setPName(e.target.value)} />
          <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-[var(--tg-text)]">
            Tipo de etapa
            <select
              value={pType}
              onChange={(e) => setPType(e.target.value as PhaseType)}
              className="h-11 rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] px-3 text-[14px] text-[var(--tg-text)]"
            >
              <option value="volumen">Volumen</option>
              <option value="definicion">Definición</option>
              <option value="mantenimiento">Mantenimiento</option>
              <option value="recomposicion">Recomposición</option>
              <option value="fuerza">Fuerza</option>
              <option value="personalizada">Personalizada</option>
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Fecha inicio" type="date" value={pStart} onChange={(e) => setPStart(e.target.value)} />
            <Input label="Fecha fin (opc.)" type="date" value={pEnd} onChange={(e) => setPEnd(e.target.value)} />
          </div>
        </div>
      </BottomSheet>

      <BottomSheet
        open={Boolean(comparePhotoIds)}
        onClose={() => setComparePhotoIds(null)}
        title="Comparación temporal privada"
      >
        {comparePhotoIds && (
          <div className="grid grid-cols-2 gap-2.5">
            {comparePhotoIds.map((pid, idx) => {
              const ph = photos.find((p) => p.id === pid);
              if (!ph) return null;
              return (
                <div key={pid} className="space-y-1.5">
                  <div className="text-[11px] font-bold text-[var(--tg-accent)]">
                    {idx === 0 ? 'Antes' : 'Reciente'} · {formatShortDateEs(ph.takenAt)}
                  </div>
                  <img
                    src={ph.dataUrl}
                    alt="Comparación"
                    className="w-full aspect-[3/4] object-cover rounded-[12px] border border-[var(--tg-border)]"
                  />
                  {ph.weightKgSnapshot && (
                    <div className="text-[11px] text-[var(--tg-text-secondary)] tabular-nums">
                      Peso: {formatWeight(ph.weightKgSnapshot, 1)} kg
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
