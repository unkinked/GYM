import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  FileSpreadsheet,
  RotateCcw,
  Upload,
} from 'lucide-react';
import type { ImportIssue, ImportPreview, Workout, WorkoutExercise, WorkoutSet } from '@/types/api';
import { Badge } from '@/design-system/Badge';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { db } from '@/persistence/db';
import { catalogRepo } from '@/repositories/catalogRepo';
import { profileRepo } from '@/repositories/profileRepo';
import { upsertSynced } from '@/repositories/baseRepo';
import { apiClient } from '@/services/apiClient';
import { storageService } from '@/services/storageService';
import { useAppStore } from '@/state/useAppStore';
import { analyzeHevyCsvLocally, parseHevyDate, type LocalHevyAnalysis } from '@/utils/csv';
import { lbToKg } from '@/utils/weights';
import { generateUUID } from '@/utils/uuid';

type ImportStep = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

const STEP_TITLES: Record<ImportStep, string> = {
  1: 'Seleccionar archivos CSV',
  2: 'Analizando historial',
  3: 'Resumen del análisis',
  4: 'Revisar posibles duplicados',
  5: 'Revisar unidades dudosas',
  6: 'Revisar pesos atípicos',
  7: 'Confirmar importación',
  8: 'Importación completada',
};

export const HevyImportScreen: React.FC = () => {
  const { popSubView, pushSubView, showToast, bumpDataVersion } = useAppStore();
  const [existingHevyCount, setExistingHevyCount] = useState(0);

  useEffect(() => {
    void db.workouts
      .filter((w) => !w.deletedAt && w.source === 'hevy_import')
      .count()
      .then(setExistingHevyCount);
  }, []);

  const [step, setStep] = useState<ImportStep>(1);
  const [workoutCsv, setWorkoutCsv] = useState<string | null>(null);
  const [workoutFileName, setWorkoutFileName] = useState<string | null>(null);
  const [measurementCsv, setMeasurementCsv] = useState<string | null>(null);
  const [measurementFileName, setMeasurementFileName] = useState<string | null>(null);

  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [localAnalysis, setLocalAnalysis] = useState<LocalHevyAnalysis | null>(null);
  const [usedBackend, setUsedBackend] = useState(false);
  const [resolutions, setResolutions] = useState<Record<string, ImportIssue['resolution']>>({});
  const [committing, setCommitting] = useState(false);
  const [importedIds, setImportedIds] = useState<{ workouts: string[]; measurements: string[] }>({
    workouts: [],
    measurements: [],
  });

  const handleFileChange = (kind: 'workout' | 'measurement', e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      if (kind === 'workout') {
        setWorkoutCsv(text);
        setWorkoutFileName(file.name);
      } else {
        setMeasurementCsv(text);
        setMeasurementFileName(file.name);
      }
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleAnalyze = async () => {
    if (!workoutCsv && !measurementCsv) {
      showToast('Selecciona al menos workout_data.csv o measurement_data.csv.', 'warning');
      return;
    }
    setStep(2);

    const tokens = await storageService.getAuthTokens();
    if (tokens) {
      try {
        const res = await apiClient.previewHevyImport({
          workoutCsv: workoutCsv ?? undefined,
          measurementCsv: measurementCsv ?? undefined,
          fileName: workoutFileName ?? measurementFileName ?? 'hevy_import.csv',
        });
        setPreview(res);
        setUsedBackend(true);
        const initRes: Record<string, ImportIssue['resolution']> = {};
        res.issues.forEach((iss) => {
          initRes[iss.id] = iss.resolution;
        });
        setResolutions(initRes);
        setStep(3);
        return;
      } catch {
        // Fallback automático a analizador local offline si el PC no responde
      }
    }

    const exercises = await catalogRepo.listExercises();
    const analyzed = analyzeHevyCsvLocally(workoutCsv, measurementCsv, exercises);
    setLocalAnalysis(analyzed);
    setPreview(analyzed.preview);
    setUsedBackend(false);
    const initRes: Record<string, ImportIssue['resolution']> = {};
    analyzed.preview.issues.forEach((iss) => {
      initRes[iss.id] = iss.resolution;
    });
    setResolutions(initRes);
    setStep(3);
  };

  const handleCommit = async () => {
    if (!preview) return;
    setCommitting(true);
    try {
      if (usedBackend) {
        await apiClient.updateHevyMapping(preview.id, { issueResolutions: resolutions });
        const committed = await apiClient.commitHevyImport(preview.id);
        setPreview(committed);
        bumpDataVersion();
        setStep(8);
        showToast('Importación confirmada en el servidor.', 'success');
        return;
      }

      // Importación local offline-first
      const createdWorkouts: string[] = [];
      const createdMeasurements: string[] = [];

      if (localAnalysis) {
        const exercises = await catalogRepo.listExercises();
        const exById = new Map(exercises.map((e) => [e.id, e]));
        const suggestedMap = new Map(
          preview.exercises.map((e) => [e.hevyName, e.suggestedExerciseId]),
        );

        // Agrupar filas por sesión (title + start_time)
        const grouped = new Map<string, Array<{ row: Record<string, string>; rowNum: number }>>();
        localAnalysis.workoutRows.forEach((row, i) => {
          const key = `${row.title || 'Entrenamiento'}__${row.start_time || ''}`;
          const list = grouped.get(key) ?? [];
          list.push({ row, rowNum: i + 2 });
          grouped.set(key, list);
        });

        for (const [, rows] of grouped.entries()) {
          const first = rows[0].row;
          const startedAt = parseHevyDate(first.start_time || '');
          const endedAt = first.end_time ? parseHevyDate(first.end_time) : startedAt;
          const durationSeconds = Math.max(
            60,
            Math.floor((new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 1000),
          );

          const workoutId = generateUUID();
          let completedSets = 0;
          let totalReps = 0;
          let validVolumeKg = 0;

          const exOrder: string[] = [];
          const byExName = new Map<string, Array<{ row: Record<string, string>; rowNum: number }>>();
          for (const item of rows) {
            const name = item.row.exercise_title || 'Ejercicio';
            if (!byExName.has(name)) exOrder.push(name);
            const arr = byExName.get(name) ?? [];
            arr.push(item);
            byExName.set(name, arr);
          }

          for (let exIdx = 0; exIdx < exOrder.length; exIdx++) {
            const hevyName = exOrder[exIdx];
            let exerciseId = suggestedMap.get(hevyName) ?? null;
            if (!exerciseId || !exById.has(exerciseId)) {
              const created = await catalogRepo.createCustomExercise({
                name: hevyName,
                primaryMuscleId: null,
                equipmentId: null,
                loadType: 'external',
                weightEntryMode: 'total',
              });
              exerciseId = created.id;
              exById.set(created.id, created);
              suggestedMap.set(hevyName, created.id);
            }

            const we = await upsertSynced<WorkoutExercise>(
              db.workoutExercises,
              'workoutExercises',
              'workout-exercises',
              {
                workoutId,
                exerciseId,
                routineExerciseId: null,
                position: exIdx,
                supersetGroup: null,
                machineId: null,
                notes: null,
              },
            );

            const exRows = byExName.get(hevyName) ?? [];
            for (let sIdx = 0; sIdx < exRows.length; sIdx++) {
              const { row, rowNum } = exRows[sIdx];
              const issueUnit = resolutions[`unit-${rowNum}`];
              const issueOutlier = resolutions[`outlier-${rowNum}`];
              if (issueUnit === 'reject' || issueOutlier === 'reject') continue;

              const rawWeight = row.weight_kg ? Number(row.weight_kg) : null;
              const isLb = issueUnit === 'as_lb';
              const weightUnit = isLb ? 'lb' : 'kg';
              const weightKg =
                rawWeight !== null && Number.isFinite(rawWeight)
                  ? isLb
                    ? lbToKg(rawWeight)
                    : rawWeight
                  : null;
              const reps = row.reps ? Number(row.reps) : null;

              completedSets++;
              totalReps += reps ?? 0;
              if (weightKg && reps) validVolumeKg += weightKg * reps;

              await upsertSynced<WorkoutSet>(db.workoutSets, 'workoutSets', 'workout-sets', {
                workoutExerciseId: we.id,
                position: sIdx,
                setType: row.set_type === 'warmup' ? 'warmup' : 'normal',
                weightValue: rawWeight,
                weightUnit,
                weightKg,
                weightEntryMode: 'total',
                loadType: 'external',
                machineLevel: null,
                bodyweightKg: null,
                assistKg: null,
                addedKg: null,
                effectiveLoadKg: weightKg,
                reps,
                durationSeconds: row.duration_seconds ? Number(row.duration_seconds) : null,
                distanceMeters: row.distance_km ? Number(row.distance_km) * 1000 : null,
                rir: null,
                rpe: row.rpe ? Number(row.rpe) : null,
                completed: true,
                verificationStatus: 'verified',
                source: 'hevy_import',
                notes: row.exercise_notes || null,
              });
            }
          }

          await upsertSynced<Workout>(db.workouts, 'workouts', 'workouts', {
            id: workoutId,
            routineDayId: null,
            title: first.title || 'Entrenamiento Hevy',
            status: 'finished',
            startedAt,
            endedAt,
            pausedSeconds: 0,
            pausedAt: null,
            energy: null,
            fatigue: null,
            difficulty: null,
            notes: first.description || null,
            source: 'hevy_import',
            importId: preview.id,
            summary: {
              durationSeconds,
              completedSets,
              totalReps,
              validVolumeKg: Number(validVolumeKg.toFixed(2)),
              exercisesCompleted: exOrder.length,
              failedAttempts: 0,
              skippedSets: 0,
              excludedFromStats: 0,
              newRecords: [],
              comparison: null,
              routineCompliance: null,
              feelings: { energy: null, fatigue: null, difficulty: null },
            },
          });
          createdWorkouts.push(workoutId);
        }

        // Importar mediciones corporales
        for (const row of localAnalysis.measurementRows) {
          const m = await profileRepo.addMeasurement({
            measuredAt: parseHevyDate(row.date || ''),
            weightKg: row.weight_kg ? Number(row.weight_kg) : null,
            bodyFatPercent: row.fat_percent ? Number(row.fat_percent) : null,
            neckCm: row.neck_cm ? Number(row.neck_cm) : null,
            shouldersCm: row.shoulder_cm ? Number(row.shoulder_cm) : null,
            chestCm: row.chest_cm ? Number(row.chest_cm) : null,
            armLeftCm: row.left_bicep_cm ? Number(row.left_bicep_cm) : null,
            armRightCm: row.right_bicep_cm ? Number(row.right_bicep_cm) : null,
            forearmLeftCm: row.left_forearm_cm ? Number(row.left_forearm_cm) : null,
            forearmRightCm: row.right_forearm_cm ? Number(row.right_forearm_cm) : null,
            abdomenCm: row.abdomen_cm ? Number(row.abdomen_cm) : null,
            waistCm: row.waist_cm ? Number(row.waist_cm) : null,
            hipsCm: row.hips_cm ? Number(row.hips_cm) : null,
            thighLeftCm: row.left_thigh_cm ? Number(row.left_thigh_cm) : null,
            thighRightCm: row.right_thigh_cm ? Number(row.right_thigh_cm) : null,
            calfLeftCm: row.left_calf_cm ? Number(row.left_calf_cm) : null,
            calfRightCm: row.right_calf_cm ? Number(row.right_calf_cm) : null,
            source: 'hevy_import',
            notes: 'Importado desde Hevy CSV',
          });
          createdMeasurements.push(m.id);
        }
      }

      setImportedIds({ workouts: createdWorkouts, measurements: createdMeasurements });
      bumpDataVersion();
      setStep(8);
      showToast('Datos de Hevy importados localmente.', 'success');
    } finally {
      setCommitting(false);
    }
  };

  const handleUndoImport = async () => {
    if (usedBackend && preview) {
      await apiClient.undoHevyImport(preview.id);
    } else {
      for (const wid of importedIds.workouts) {
        const w = await db.workouts.get(wid);
        if (w) await db.workouts.update(wid, { deletedAt: new Date().toISOString() });
      }
      for (const mid of importedIds.measurements) {
        await profileRepo.deleteMeasurement(mid);
      }
    }
    bumpDataVersion();
    showToast('Importación deshecha correctamente.', 'info');
    setStep(1);
  };

  const duplicateIssues = preview?.issues.filter(
    (i) => i.kind === 'duplicate_workout' || i.kind === 'possible_duplicate_exercise',
  ) ?? [];
  const unitIssues = preview?.issues.filter((i) => i.kind === 'possible_unit_error') ?? [];
  const outlierIssues = preview?.issues.filter((i) => i.kind === 'suspect_outlier') ?? [];

  return (
    <div className="px-4 pt-safe pb-nav space-y-4 animate-tg-fade">
      <header className="flex items-center gap-3 pt-1">
        <button
          type="button"
          onClick={() => popSubView()}
          aria-label="Volver"
          className="h-10 w-10 rounded-[12px] bg-[#15181C] border border-[#292E35] flex items-center justify-center text-[#F5F7FA] cursor-pointer"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div>
          <h1 className="text-[20px] font-black text-[#F5F7FA]">Importar desde Hevy</h1>
          <p className="text-[11px] text-[#98A2B3]">
            Paso {step} de 8 · {STEP_TITLES[step]}
          </p>
        </div>
      </header>

      <div className="h-1.5 w-full rounded-full bg-[#1D2126] overflow-hidden">
        <div
          className="h-full bg-[#C2FF47] transition-all duration-300"
          style={{ width: `${Math.round((step / 8) * 100)}%` }}
        />
      </div>

      {step === 1 && (
        <div className="space-y-3">
          {existingHevyCount > 0 && (
            <Card accent className="space-y-2">
              <div className="flex items-center gap-2 text-[13px] font-bold text-[var(--tg-accent)]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>Historial de Hevy ya recuperado ({existingHevyCount} sesiones)</span>
              </div>
              <p className="text-[12px] text-[var(--tg-text-secondary)] leading-snug">
                No necesitas volver a importar tus CSV si ya sincronizaste tu historial desde tu PC. Puedes consultarlo directamente en Progreso → Historial.
              </p>
              <Button size="sm" variant="secondary" onClick={() => pushSubView({ type: 'history' })}>
                Ver historial recuperado
              </Button>
            </Card>
          )}
          <p className="text-[13px] text-[#98A2B3] leading-relaxed">
            Selecciona tus archivos originales exportados de Hevy. Nunca se modifican ni se envían a servicios externos.
          </p>

          <Card className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-[14px] text-[#F5F7FA]">
                <FileSpreadsheet className="h-4 w-4 text-[#C2FF47]" />
                <span>workout_data.csv</span>
              </div>
              {workoutFileName && <Badge tone="success">Cargado</Badge>}
            </div>
            <label className="flex items-center justify-center gap-2 h-11 rounded-[12px] bg-[#1D2126] border border-dashed border-[#292E35] text-[13px] font-semibold text-[#C2FF47] cursor-pointer">
              <Upload className="h-4 w-4" />
              <span>{workoutFileName ?? 'Seleccionar workout_data.csv'}</span>
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => handleFileChange('workout', e)} />
            </label>
          </Card>

          <Card className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-[14px] text-[#F5F7FA]">
                <FileSpreadsheet className="h-4 w-4 text-[#60A5FA]" />
                <span>measurement_data.csv</span>
              </div>
              {measurementFileName && <Badge tone="success">Cargado</Badge>}
            </div>
            <label className="flex items-center justify-center gap-2 h-11 rounded-[12px] bg-[#1D2126] border border-dashed border-[#292E35] text-[13px] font-semibold text-[#F5F7FA] cursor-pointer">
              <Upload className="h-4 w-4" />
              <span>{measurementFileName ?? 'Seleccionar measurement_data.csv'}</span>
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => handleFileChange('measurement', e)} />
            </label>
          </Card>

          <Button
            size="lg"
            fullWidth
            disabled={!workoutCsv && !measurementCsv}
            onClick={() => void handleAnalyze()}
          >
            Analizar archivos
          </Button>
        </div>
      )}

      {step === 2 && (
        <Card className="py-12 text-center space-y-3">
          <div className="h-10 w-10 rounded-full border-3 border-[#C2FF47] border-t-transparent animate-spin mx-auto" />
          <div className="text-[15px] font-bold text-[#F5F7FA]">Analizando sesiones y medidas...</div>
        </Card>
      )}

      {step === 3 && preview && (
        <div className="space-y-4">
          <Card accent className="grid grid-cols-2 gap-3">
            <div>
              <span className="text-[11px] text-[#98A2B3]">Entrenamientos</span>
              <div className="text-[24px] font-black text-[#C2FF47] tabular-nums">{preview.stats.workouts}</div>
            </div>
            <div>
              <span className="text-[11px] text-[#98A2B3]">Series totales</span>
              <div className="text-[24px] font-black text-[#F5F7FA] tabular-nums">{preview.stats.sets}</div>
            </div>
            <div>
              <span className="text-[11px] text-[#98A2B3]">Ejercicios distintos</span>
              <div className="text-[20px] font-black text-[#F5F7FA] tabular-nums">{preview.stats.distinctExercises}</div>
            </div>
            <div>
              <span className="text-[11px] text-[#98A2B3]">Mediciones</span>
              <div className="text-[20px] font-black text-[#F5F7FA] tabular-nums">{preview.stats.measurements}</div>
            </div>
          </Card>
          <p className="text-[12px] text-[#98A2B3]">
            Modo de análisis: <strong className="text-[#F5F7FA]">{usedBackend ? 'Servidor PC' : 'Local en dispositivo'}</strong>.
            Se detectaron {preview.issues.length} elementos para revisar antes de importar.
          </p>
          <Button size="lg" fullWidth onClick={() => setStep(4)}>
            Revisar duplicados
          </Button>
        </div>
      )}

      {step === 4 && (
        <div className="space-y-3">
          {duplicateIssues.length === 0 ? (
            <Card className="text-center py-6 text-[13px] text-[#34D399]">
              No se detectaron duplicados problemáticos.
            </Card>
          ) : (
            duplicateIssues.map((iss) => (
              <Card key={iss.id} padding="sm" className="space-y-2">
                <p className="text-[13px] text-[#F5F7FA]">{iss.message}</p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant={resolutions[iss.id] === 'accept' ? 'primary' : 'secondary'}
                    onClick={() => setResolutions((r) => ({ ...r, [iss.id]: 'accept' }))}
                  >
                    Mantener
                  </Button>
                  <Button
                    size="sm"
                    variant={resolutions[iss.id] === 'reject' ? 'danger' : 'secondary'}
                    onClick={() => setResolutions((r) => ({ ...r, [iss.id]: 'reject' }))}
                  >
                    Omitir
                  </Button>
                </div>
              </Card>
            ))
          )}
          <Button size="lg" fullWidth onClick={() => setStep(5)}>
            Revisar unidades dudosas ({unitIssues.length})
          </Button>
        </div>
      )}

      {step === 5 && (
        <div className="space-y-3">
          {unitIssues.length === 0 ? (
            <Card className="text-center py-6 text-[13px] text-[#34D399]">
              No se detectaron unidades dudosas en máquinas/poleas.
            </Card>
          ) : (
            unitIssues.map((iss) => (
              <Card key={iss.id} padding="sm" className="space-y-2">
                <div className="flex items-start gap-2 text-[13px] text-[#F5F7FA]">
                  <AlertTriangle className="h-4 w-4 text-[#FFB454] shrink-0 mt-0.5" />
                  <span>{iss.message}</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <Button
                    size="sm"
                    variant={resolutions[iss.id] === 'as_lb' ? 'primary' : 'secondary'}
                    onClick={() => setResolutions((r) => ({ ...r, [iss.id]: 'as_lb' }))}
                  >
                    Son libras (lb)
                  </Button>
                  <Button
                    size="sm"
                    variant={resolutions[iss.id] === 'accept' ? 'primary' : 'secondary'}
                    onClick={() => setResolutions((r) => ({ ...r, [iss.id]: 'accept' }))}
                  >
                    Dejar en kg
                  </Button>
                  <Button
                    size="sm"
                    variant={resolutions[iss.id] === 'reject' ? 'danger' : 'secondary'}
                    onClick={() => setResolutions((r) => ({ ...r, [iss.id]: 'reject' }))}
                  >
                    Omitir
                  </Button>
                </div>
              </Card>
            ))
          )}
          <Button size="lg" fullWidth onClick={() => setStep(6)}>
            Revisar pesos atípicos ({outlierIssues.length})
          </Button>
        </div>
      )}

      {step === 6 && (
        <div className="space-y-3">
          {outlierIssues.length === 0 ? (
            <Card className="text-center py-6 text-[13px] text-[#34D399]">
              No se detectaron pesos atípicos.
            </Card>
          ) : (
            outlierIssues.map((iss) => (
              <Card key={iss.id} padding="sm" className="space-y-2">
                <p className="text-[13px] text-[#F5F7FA]">{iss.message}</p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant={resolutions[iss.id] === 'accept' ? 'primary' : 'secondary'}
                    onClick={() => setResolutions((r) => ({ ...r, [iss.id]: 'accept' }))}
                  >
                    Aceptar valor
                  </Button>
                  <Button
                    size="sm"
                    variant={resolutions[iss.id] === 'reject' ? 'danger' : 'secondary'}
                    onClick={() => setResolutions((r) => ({ ...r, [iss.id]: 'reject' }))}
                  >
                    Rechazar serie
                  </Button>
                </div>
              </Card>
            ))
          )}
          <Button size="lg" fullWidth onClick={() => setStep(7)}>
            Ir a confirmación
          </Button>
        </div>
      )}

      {step === 7 && preview && (
        <div className="space-y-4">
          <Card accent className="space-y-2">
            <h2 className="text-[16px] font-bold text-[#F5F7FA]">Listo para confirmar</h2>
            <p className="text-[13px] text-[#98A2B3] leading-relaxed">
              Se importarán <strong>{preview.stats.workouts}</strong> entrenamientos,{' '}
              <strong>{preview.stats.sets}</strong> series y{' '}
              <strong>{preview.stats.measurements}</strong> mediciones. Podrás deshacer esta importación si lo necesitas.
            </p>
          </Card>
          <Button size="lg" fullWidth loading={committing} onClick={() => void handleCommit()}>
            <Check className="h-5 w-5" />
            <span>Confirmar importación</span>
          </Button>
        </div>
      )}

      {step === 8 && (
        <div className="space-y-4 text-center pt-4">
          <CheckCircle2 className="h-14 w-14 text-[#C2FF47] mx-auto animate-tg-pop" />
          <h2 className="text-[22px] font-black text-[#F5F7FA]">¡Importación completada!</h2>
          <p className="text-[13px] text-[#98A2B3]">
            Tu historial de Hevy ya está integrado en TRUE Gym y listo para gráficas y progresión.
          </p>
          <div className="grid grid-cols-2 gap-2.5 pt-2">
            <Button variant="secondary" onClick={() => void handleUndoImport()}>
              <RotateCcw className="h-4 w-4" />
              <span>Deshacer</span>
            </Button>
            <Button onClick={() => popSubView()}>Volver</Button>
          </div>
        </div>
      )}
    </div>
  );
};
