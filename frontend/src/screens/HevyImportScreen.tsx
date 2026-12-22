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
import type { Exercise, ImportIssue, ImportPreview } from '@/types/api';
import { useConfirm } from '@/components/useConfirm';
import { Badge } from '@/design-system/Badge';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { db } from '@/persistence/db';
import { catalogRepo } from '@/repositories/catalogRepo';
import { hevyImportRepo } from '@/repositories/hevyImportRepo';
import { apiClient, ApiClientError } from '@/services/apiClient';
import { storageService } from '@/services/storageService';
import { syncEngine } from '@/services/syncEngine';
import { useAppStore } from '@/state/useAppStore';
import {
  analyzeHevyCsvLocally,
  hevyDates,
  inferDateOrder,
  similarExercises,
  withIsoDates,
  type DateOrder,
  type LocalHevyAnalysis,
} from '@/utils/csv';

type ImportStep = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

const STEP_TITLES: Record<ImportStep, string> = {
  1: 'Seleccionar archivos CSV',
  2: 'Analizando historial',
  3: 'Resumen del análisis',
  4: 'Revisar ejercicios y duplicados',
  5: 'Revisar unidades dudosas',
  6: 'Revisar pesos atípicos',
  7: 'Confirmar importación',
  8: 'Importación completada',
};

type Resolution = ImportIssue['resolution'];
const NEW_EXERCISE = '';

/** Series dudosas agrupadas por ejercicio: se resuelven todas juntas o una a una. */
const IssueGroups: React.FC<{
  issues: ImportIssue[];
  options: Array<{ value: Resolution; label: string }>;
  resolutions: Record<string, Resolution>;
  onResolve: (ids: string[], value: Resolution) => void;
}> = ({ issues, options, resolutions, onResolve }) => {
  const groups = new Map<string, ImportIssue[]>();
  for (const iss of issues) {
    const key = iss.exerciseName ?? 'Otros';
    groups.set(key, [...(groups.get(key) ?? []), iss]);
  }
  const choices = (ids: string[]) => (
    <div className="flex gap-1.5">
      {options.map((o) => {
        const selected = ids.every((id) => resolutions[id] === o.value);
        return (
          <Button
            key={o.value}
            className="flex-1 px-2 text-[12px]"
            aria-pressed={selected}
            variant={selected ? (o.value === 'reject' ? 'danger' : 'primary') : 'secondary'}
            onClick={() => onResolve(ids, o.value)}
          >
            {o.label}
          </Button>
        );
      })}
    </div>
  );
  return (
    <>
      {[...groups].map(([name, list]) => (
        <Card key={name} padding="sm" className="space-y-2">
          <div className="flex items-start gap-2 text-[13px] text-[#F5F7FA]">
            <AlertTriangle className="h-4 w-4 text-[#FFB454] shrink-0 mt-0.5" />
            <span>{list.length === 1 ? list[0].message : `${name}: ${list.length} series por revisar`}</span>
          </div>
          {choices(list.map((i) => i.id))}
          {list.length > 1 && (
            <details>
              <summary className="min-h-11 flex items-center text-[12px] font-bold text-[#C2FF47] cursor-pointer">
                Ver y decidir serie por serie
              </summary>
              <div className="space-y-3 pt-1">
                {list.map((iss) => (
                  <div key={iss.id} className="space-y-1.5">
                    <p className="text-[12px] text-[#98A2B3]">{iss.message}</p>
                    {choices([iss.id])}
                  </div>
                ))}
              </div>
            </details>
          )}
        </Card>
      ))}
    </>
  );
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
  const [resolutions, setResolutions] = useState<Record<string, Resolution>>({});
  const [catalog, setCatalog] = useState<Exercise[]>([]);
  /** Ejercicio de Hevy → id en la app ('' = crear uno nuevo). */
  const [mapping, setMapping] = useState<Record<string, string>>({});
  /** Fecha de ejemplo cuando el archivo no permite saber si es día/mes o mes/día. */
  const [ambiguousDate, setAmbiguousDate] = useState<string | null>(null);
  const [counts, setCounts] = useState({ existing: 0, deleted: 0 });
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [skipped, setSkipped] = useState(0);
  const { ask, dialog } = useConfirm();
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

  const handleAnalyze = async (chosenOrder?: DateOrder) => {
    if (!workoutCsv && !measurementCsv) {
      showToast('Selecciona al menos workout_data.csv o measurement_data.csv.', 'warning');
      return;
    }
    const dates = hevyDates(workoutCsv, measurementCsv);
    const order = chosenOrder ?? inferDateOrder(dates);
    if (order === 'ask') {
      setAmbiguousDate(dates.find((d) => inferDateOrder([d]) === 'ask') ?? dates[0]);
      return;
    }
    setAmbiguousDate(null);
    setStep(2);

    const exercises = await catalogRepo.listExercises();
    setCatalog([...exercises].sort((a, b) => a.name.localeCompare(b.name, 'es')));

    const start = (next: ImportPreview, fromServer: boolean) => {
      setPreview(next);
      setUsedBackend(fromServer);
      setMapping(
        Object.fromEntries(next.exercises.map((e) => [e.hevyName, e.suggestedExerciseId ?? NEW_EXERCISE])),
      );
      setResolutions(Object.fromEntries(next.issues.map((iss) => [iss.id, iss.resolution])));
      setIncludeDeleted(false);
      setStep(3);
    };

    if (workoutCsv && (await storageService.getAuthTokens())) {
      try {
        const res = await apiClient.previewHevyImport({
          workoutCsv: withIsoDates(workoutCsv, order),
          measurementCsv: measurementCsv ? withIsoDates(measurementCsv, order) : undefined,
          fileName: workoutFileName ?? 'hevy_import.csv',
        });
        setLocalAnalysis(null);
        setCounts({ existing: 0, deleted: 0 });
        start(res, true);
        return;
      } catch (err) {
        if (err instanceof ApiClientError && err.code === 'DUPLICATE_IMPORT') {
          showToast('Este archivo ya se importó en tu PC. Sincroniza para ver ese historial aquí.', 'warning');
          setStep(1);
          return;
        }
        // Fallback automático a analizador local offline si el PC no responde
      }
    }

    const analyzed = analyzeHevyCsvLocally(workoutCsv, measurementCsv, exercises, order);
    const { existing, deleted } = await hevyImportRepo.classify(analyzed.sessions);
    setLocalAnalysis(analyzed);
    setCounts({ existing: existing.length, deleted: deleted.length });
    start(analyzed.preview, false);
  };

  const handleCommit = async () => {
    if (!preview) return;
    setCommitting(true);
    try {
      if (usedBackend) {
        const changed = preview.exercises.filter(
          (e) => mapping[e.hevyName] && mapping[e.hevyName] !== e.suggestedExerciseId,
        );
        await apiClient.updateHevyMapping(preview.id, {
          issueResolutions: resolutions,
          exerciseMapping: Object.fromEntries(changed.map((e) => [e.hevyName, mapping[e.hevyName]])),
        });
        const committed = await apiClient.commitHevyImport(preview.id);
        setPreview(committed);
        await syncEngine.syncNow();
        bumpDataVersion();
        setStep(8);
        showToast('Importación confirmada en el servidor.', 'success');
        return;
      }
      if (!localAnalysis) return;

      const result = await hevyImportRepo.commit(localAnalysis, { mapping, resolutions, includeDeleted });
      setImportedIds({ workouts: result.workouts, measurements: result.measurements });
      setSkipped(result.skippedWorkouts + result.skippedMeasurements);
      bumpDataVersion();
      setStep(8);
      showToast('Datos de Hevy importados localmente.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo completar la importación.', 'error');
    } finally {
      setCommitting(false);
    }
  };

  const handleUndoImport = async () => {
    try {
      if (usedBackend && preview) {
        await apiClient.undoHevyImport(preview.id);
        await syncEngine.syncNow();
      } else {
        await hevyImportRepo.undo(importedIds);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo deshacer la importación.', 'error');
      return;
    }
    bumpDataVersion();
    showToast('Importación deshecha correctamente.', 'info');
    setStep(1);
  };

  const resolveIssues = (ids: string[], value: Resolution) =>
    setResolutions((r) => ({ ...r, ...Object.fromEntries(ids.map((id) => [id, value])) }));

  const duplicateIssues = preview?.issues.filter(
    (i) => i.kind === 'duplicate_workout' || i.kind === 'possible_duplicate_exercise',
  ) ?? [];
  const unitIssues = preview?.issues.filter((i) => i.kind === 'possible_unit_error') ?? [];
  const outlierIssues = preview?.issues.filter((i) => i.kind === 'suspect_outlier') ?? [];
  const unreadable = preview?.issues.filter((i) => i.kind === 'parse_error') ?? [];
  const unresolved = [...unitIssues, ...outlierIssues].filter((i) => resolutions[i.id] === 'pending').length;
  const newExercises = preview?.exercises.filter((e) => !mapping[e.hevyName]).length ?? 0;
  const toImport = (preview?.stats.workouts ?? 0) - counts.existing - (includeDeleted ? 0 : counts.deleted);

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

          {ambiguousDate && (
            <Card accent className="space-y-2.5">
              <p className="text-[13px] text-[#F5F7FA]">
                El archivo no deja claro el formato de las fechas. ¿Cómo se lee{' '}
                <strong>{ambiguousDate}</strong>?
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" onClick={() => void handleAnalyze('dmy')}>
                  Día / mes
                </Button>
                <Button variant="secondary" onClick={() => void handleAnalyze('mdy')}>
                  Mes / día
                </Button>
              </div>
            </Card>
          )}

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
          {unreadable.length > 0 && (
            <Card padding="sm" className="space-y-1.5">
              <p className="text-[13px] font-bold text-[#FFB454]">
                {unreadable.length === 1 ? '1 dato no se pudo leer' : `${unreadable.length} datos no se pudieron leer`}
              </p>
              <ul className="max-h-48 overflow-y-auto space-y-1 text-[12px] text-[#98A2B3]">
                {unreadable.map((iss) => (
                  <li key={iss.id}>{iss.message}</li>
                ))}
              </ul>
            </Card>
          )}
          <Button size="lg" fullWidth onClick={() => setStep(4)}>
            Revisar ejercicios
          </Button>
        </div>
      )}

      {step === 4 && preview && (
        <div className="space-y-3">
          <p className="text-[13px] text-[#98A2B3] leading-relaxed">
            Así se guardará cada ejercicio de Hevy. Cambia los que no correspondan: el historial queda en el ejercicio que elijas.
          </p>
          {preview.exercises.map((e) => {
            const suggestions = similarExercises(e.hevyName, catalog);
            return (
              <Card key={e.hevyName} padding="sm" className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-bold text-[#F5F7FA] min-w-0">{e.hevyName}</span>
                  <Badge tone={mapping[e.hevyName] ? 'success' : 'warning'}>
                    {mapping[e.hevyName] ? `Series: ${e.sets}` : 'Nuevo'}
                  </Badge>
                </div>
                <select
                  aria-label={`Ejercicio de la app para ${e.hevyName}`}
                  value={mapping[e.hevyName] ?? NEW_EXERCISE}
                  onChange={(ev) => setMapping((m) => ({ ...m, [e.hevyName]: ev.target.value }))}
                  className="w-full h-11 rounded-[12px] bg-[#1D2126] border border-[#292E35] px-3 text-[13px] text-[#F5F7FA]"
                >
                  {/* El PC siempre usa su propia coincidencia si la encontró */}
                  {!(usedBackend && e.suggestedExerciseId) && (
                    <option value={NEW_EXERCISE}>Crear como ejercicio nuevo</option>
                  )}
                  {suggestions.length > 0 && (
                    <optgroup label="Parecidos">
                      {catalog
                        .filter((c) => suggestions.includes(c.id))
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                    </optgroup>
                  )}
                  <optgroup label="Todos los ejercicios">
                    {catalog
                      .filter((c) => !suggestions.includes(c.id))
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </optgroup>
                </select>
              </Card>
            );
          })}

          {counts.existing > 0 && (
            <Card padding="sm" className="text-[13px] text-[#F5F7FA]">
              {counts.existing} entrenamientos del archivo ya están guardados y se omitirán.
            </Card>
          )}
          {counts.deleted > 0 && (
            <Card padding="sm" className="space-y-2">
              <p className="text-[13px] text-[#F5F7FA]">
                {counts.deleted} entrenamientos del archivo se eliminaron antes en la app (o se deshizo su importación).
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant={includeDeleted ? 'secondary' : 'primary'} onClick={() => setIncludeDeleted(false)}>
                  Omitirlos
                </Button>
                <Button variant={includeDeleted ? 'primary' : 'secondary'} onClick={() => setIncludeDeleted(true)}>
                  Importarlos
                </Button>
              </div>
            </Card>
          )}
          {duplicateIssues.length > 0 && (
            <Card padding="sm" className="space-y-1.5 text-[12px] text-[#98A2B3]">
              {duplicateIssues.map((iss) => (
                <p key={iss.id}>{iss.message}</p>
              ))}
            </Card>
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
            <IssueGroups
              issues={unitIssues}
              options={[
                { value: 'as_lb', label: 'Son lb' },
                { value: 'accept', label: 'Son kg' },
                { value: 'reject', label: 'Omitir' },
              ]}
              resolutions={resolutions}
              onResolve={resolveIssues}
            />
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
            <IssueGroups
              issues={outlierIssues}
              options={[
                { value: 'accept', label: 'Aceptar valor' },
                { value: 'reject', label: 'Rechazar serie' },
              ]}
              resolutions={resolutions}
              onResolve={resolveIssues}
            />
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
              Se importarán <strong>{toImport}</strong> entrenamientos y{' '}
              <strong>{preview.stats.measurements}</strong> mediciones; lo que ya exista se omite. Podrás deshacer esta importación si lo necesitas.
            </p>
            {newExercises > 0 && (
              <p className="text-[12px] text-[#98A2B3]">Ejercicios nuevos que se crearán: {newExercises}.</p>
            )}
            {unresolved > 0 && (
              <p className="text-[12px] text-[#FFB454]">
                {unresolved} series dudosas siguen sin revisar: se guardarán como no verificadas y no contarán para récords ni volumen.
              </p>
            )}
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
            {skipped > 0 && ` Se omitieron ${skipped} registros que ya existían o habías eliminado.`}
          </p>
          <div className="grid grid-cols-2 gap-2.5 pt-2">
            <Button
              variant="secondary"
              onClick={() =>
                ask({
                  title: '¿Deshacer la importación?',
                  description: 'Se eliminarán los entrenamientos y las mediciones que acabas de importar.',
                  confirmLabel: 'Deshacer',
                  onConfirm: handleUndoImport,
                })
              }
            >
              <RotateCcw className="h-4 w-4" />
              <span>Deshacer</span>
            </Button>
            <Button onClick={() => popSubView()}>Volver</Button>
          </div>
        </div>
      )}
      {dialog}
    </div>
  );
};
