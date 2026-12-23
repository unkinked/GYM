import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Clock,
  Dumbbell,
  Plus,
  Search,
  ShieldAlert,
  Star,
  Wind,
} from 'lucide-react';
import type {
  Equipment,
  Exercise,
  ExerciseClassification,
  Muscle,
} from '@/types/api';
import { Badge } from '@/design-system/Badge';
import { BottomSheet } from '@/design-system/BottomSheet';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { ExerciseIllustration } from '@/design-system/ExerciseIllustration';
import { ExerciseMediaPlayer } from '@/components/exercise-media/ExerciseMediaPlayer';
import { findExerciseMedia } from '@/data/mediaManifest';
import { motionForExercise } from '@/motion/motionLookup';
import { Input } from '@/design-system/Input';
import { catalogRepo } from '@/repositories/catalogRepo';
import { workoutRepo } from '@/repositories/workoutRepo';
import { useAppStore } from '@/state/useAppStore';
import { formatShortDateEs } from '@/utils/dates';
import { formatWeightWithUnit } from '@/utils/weights';

interface ExerciseLibraryScreenProps {
  onSelectExercise?: (exercise: Exercise) => void;
  /** Abre directamente la ficha de este ejercicio. */
  initialExerciseId?: string;
  initialMuscleIds?: string[];
}

const CLASS_LABELS: Record<ExerciseClassification, string> = {
  favorite: 'Favorito',
  fixed: 'Fijo',
  rotating: 'Rotativo',
  combinable: 'Combinable',
  occasional: 'Ocasional',
  excluded: 'Excluido',
};

export const ExerciseLibraryScreen: React.FC<ExerciseLibraryScreenProps> = ({
  onSelectExercise,
  initialExerciseId,
  initialMuscleIds = [],
}) => {
  const { popSubView, showToast, bumpDataVersion } = useAppStore();

  const [query, setQuery] = useState('');
  const [muscleIds, setMuscleIds] = useState<string[]>(initialMuscleIds);
  const [equipmentId, setEquipmentId] = useState<string | null>(null);
  const [quickFilter, setQuickFilter] = useState<'all' | 'favorites' | 'recent' | 'custom' | 'excluded'>('all');

  const [muscles, setMuscles] = useState<Muscle[]>([]);
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [prefMap, setPrefMap] = useState<Map<string, ExerciseClassification>>(new Map());

  // Ficha detallada
  const [detailEx, setDetailEx] = useState<Exercise | null>(null);
  const [detailHistory, setDetailHistory] = useState<Awaited<ReturnType<typeof workoutRepo.getExerciseHistory>>>([]);
  const [detailSubs, setDetailSubs] = useState<Exercise[]>([]);
  const [personalNote, setPersonalNote] = useState('');
  const [machineSetup, setMachineSetup] = useState('');

  // Crear ejercicio personalizado
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newMuscleId, setNewMuscleId] = useState<string>('');
  const [newEquipId, setNewEquipId] = useState<string>('');
  const [newLoadType, setNewLoadType] = useState<Exercise['loadType']>('machine_weight');
  const [newNotes, setNewNotes] = useState('');

  const loadBase = async () => {
    const [m, eq, prefs, rec] = await Promise.all([
      catalogRepo.listMuscles(),
      catalogRepo.listEquipment(),
      catalogRepo.listPreferences(),
      catalogRepo.getRecentExerciseIds(12),
    ]);
    setMuscles(m);
    setEquipment(eq);
    setPrefMap(new Map(prefs.map((p) => [p.exerciseId, p.classification])));
    setRecentIds(rec);
    if (!newMuscleId && m[0]) setNewMuscleId(m[0].id);
    if (!newEquipId && eq[0]) setNewEquipId(eq[0].id);
  };

  const loadExercises = async () => {
    const list = await catalogRepo.searchExercises({
      query,
      muscleIds,
      equipmentId,
      onlyFavorites: quickFilter === 'favorites',
      onlyCustom: quickFilter === 'custom',
      onlyExcluded: quickFilter === 'excluded',
    });
    if (quickFilter === 'recent') {
      const recSet = new Set(recentIds);
      setExercises(list.filter((e) => recSet.has(e.id)));
    } else {
      setExercises(list);
    }
  };

  useEffect(() => {
    void loadBase();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void loadExercises();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, muscleIds, equipmentId, quickFilter, recentIds]);

  useEffect(() => {
    if (!initialExerciseId) return;
    void catalogRepo.listExercises().then((all) => {
      const ex = all.find((e) => e.id === initialExerciseId);
      if (ex) void openDetail(ex);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialExerciseId]);

  const toggleMuscle = (id: string) =>
    setMuscleIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  const muscleMap = new Map(muscles.map((m) => [m.id, m]));
  const equipMap = new Map(equipment.map((e) => [e.id, e]));

  const openDetail = async (ex: Exercise) => {
    setDetailEx(ex);
    const [hist, subs, note, allEx] = await Promise.all([
      workoutRepo.getExerciseHistory(ex.id),
      catalogRepo.listSubstitutions(ex.id),
      catalogRepo.getNote(ex.id),
      catalogRepo.listExercises(),
    ]);
    const map = new Map(allEx.map((e) => [e.id, e]));
    setDetailHistory(hist);
    setDetailSubs(subs.map((s) => map.get(s.substituteId)).filter((e): e is Exercise => Boolean(e)));
    setPersonalNote(note?.personalNote ?? '');
    setMachineSetup(note?.machineSetup ?? '');
  };

  const handleSaveNotes = async () => {
    if (!detailEx) return;
    await catalogRepo.saveNote(detailEx.id, personalNote, machineSetup);
    showToast('Notas y configuración de máquina guardadas.', 'success');
  };

  const handleSetClass = async (exId: string, cls: ExerciseClassification) => {
    await catalogRepo.setClassification(exId, cls);
    await loadBase();
    await loadExercises();
    bumpDataVersion();
    showToast(`Clasificado como ${CLASS_LABELS[cls]}.`, 'success');
  };

  const handleCreateCustom = async () => {
    if (!newName.trim()) return;
    await catalogRepo.createCustomExercise({
      name: newName.trim(),
      primaryMuscleId: newMuscleId || null,
      equipmentId: newEquipId || null,
      loadType: newLoadType,
      weightEntryMode: newLoadType === 'dumbbell' ? 'per_hand' : 'total',
      notes: newNotes.trim() || undefined,
    });
    setCreateOpen(false);
    setNewName('');
    setNewNotes('');
    await loadBase();
    await loadExercises();
    showToast('Ejercicio personalizado creado.', 'success');
  };

  return (
    <div className="px-4 pt-safe pb-nav space-y-3.5 animate-tg-fade">
      <header className="flex items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => popSubView()}
            aria-label="Volver"
            className="h-10 w-10 rounded-[12px] bg-[#15181C] border border-[#292E35] flex items-center justify-center text-[#F5F7FA] cursor-pointer"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <h1 className="text-[20px] font-black text-[#F5F7FA]">Biblioteca de ejercicios</h1>
            <p className="text-[11px] text-[#98A2B3]">{exercises.length} ejercicios disponibles sin internet</p>
          </div>
        </div>
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          <span>Crear</span>
        </Button>
      </header>

      {/* Buscador instantáneo */}
      <div className="relative">
        <Search className="h-4 w-4 text-[#98A2B3] absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar por nombre o alias..."
          className="w-full h-11 pl-10 pr-4 rounded-[12px] bg-[#15181C] border border-[#292E35] text-[14px] text-[#F5F7FA] placeholder:text-[#667085] focus:outline-none focus:border-[#C2FF47]"
        />
      </div>

      {/* Filtros rápidos */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {(
          [
            ['all', 'Todos'],
            ['favorites', 'Favoritos'],
            ['recent', 'Recientes'],
            ['custom', 'Personalizados'],
            ['excluded', 'Excluidos'],
          ] as const
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            onClick={() => setQuickFilter(val)}
            className={`px-3 py-1.5 rounded-full text-[12px] font-bold border whitespace-nowrap cursor-pointer ${
              quickFilter === val
                ? 'bg-[#C2FF47] text-[#0B0D0F] border-[#C2FF47]'
                : 'bg-[#15181C] text-[#98A2B3] border-[#292E35]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Filtro por músculo: se pueden combinar varios */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        <button
          type="button"
          aria-pressed={muscleIds.length === 0}
          onClick={() => setMuscleIds([])}
          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border whitespace-nowrap cursor-pointer ${
            muscleIds.length === 0
              ? 'bg-[#1D2126] text-[#C2FF47] border-[#C2FF47]/40'
              : 'bg-[#15181C] text-[#98A2B3] border-[#292E35]'
          }`}
        >
          Todos los músculos
        </button>
        {muscles.map((m) => (
          <button
            key={m.id}
            type="button"
            aria-pressed={muscleIds.includes(m.id)}
            onClick={() => toggleMuscle(m.id)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border whitespace-nowrap cursor-pointer ${
              muscleIds.includes(m.id)
                ? 'bg-[#1D2126] text-[#C2FF47] border-[#C2FF47]/40'
                : 'bg-[#15181C] text-[#98A2B3] border-[#292E35]'
            }`}
          >
            {m.name}
          </button>
        ))}
      </div>

      {/* Filtro por equipamiento */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        <button
          type="button"
          onClick={() => setEquipmentId(null)}
          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border whitespace-nowrap cursor-pointer ${
            equipmentId === null
              ? 'bg-[#1D2126] text-[#F5F7FA] border-[#3A414B]'
              : 'bg-[#15181C] text-[#667085] border-[#292E35]'
          }`}
        >
          Todo el equipo
        </button>
        {equipment.map((eq) => (
          <button
            key={eq.id}
            type="button"
            onClick={() => setEquipmentId(equipmentId === eq.id ? null : eq.id)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border whitespace-nowrap cursor-pointer ${
              equipmentId === eq.id
                ? 'bg-[#1D2126] text-[#F5F7FA] border-[#C2FF47]/40'
                : 'bg-[#15181C] text-[#667085] border-[#292E35]'
            }`}
          >
            {eq.name}
          </button>
        ))}
      </div>

      {/* Listado de ejercicios */}
      <div className="space-y-2">
        {exercises.length === 0 && (
          <p className="py-6 text-center text-[13px] text-[#98A2B3]">Ningún ejercicio coincide con esos filtros.</p>
        )}
        {exercises.map((ex) => {
          const m = ex.primaryMuscleId ? muscleMap.get(ex.primaryMuscleId) : undefined;
          const eq = ex.equipmentId ? equipMap.get(ex.equipmentId) : undefined;
          const cls = prefMap.get(ex.id) ?? 'rotating';

          return (
            <Card
              key={ex.id}
              interactive
              padding="sm"
              onClick={() => {
                if (onSelectExercise) {
                  onSelectExercise(ex);
                } else {
                  void openDetail(ex);
                }
              }}
              className="flex items-center gap-3"
            >
              <ExerciseIllustration
                exerciseId={ex.id}
                muscleSlug={m?.slug}
                equipmentSlug={eq?.slug}
                size="sm"
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[14px] font-bold text-[#F5F7FA] truncate">{ex.name}</span>
                  {cls === 'favorite' && <Star className="h-3.5 w-3.5 text-[#C2FF47] fill-[#C2FF47] shrink-0" />}
                  {cls === 'excluded' && <Ban className="h-3.5 w-3.5 text-[#FF626D] shrink-0" />}
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-[#98A2B3] mt-0.5 flex-wrap">
                  <span>{m?.name ?? 'General'}</span>
                  <span>·</span>
                  <span>{eq?.name ?? 'Equipo'}</span>
                  {(motionForExercise(ex) || findExerciseMedia(ex.id)) && <Badge tone="accent">Demo 3D</Badge>}
                  {ex.isCustom && <Badge tone="info">Propio</Badge>}
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Ficha completa del ejercicio */}
      <BottomSheet
        open={Boolean(detailEx)}
        onClose={() => setDetailEx(null)}
        title={detailEx?.name}
        subtitle={
          detailEx
            ? `${detailEx.primaryMuscleId ? muscleMap.get(detailEx.primaryMuscleId)?.name ?? '' : ''} · ${
                detailEx.equipmentId ? equipMap.get(detailEx.equipmentId)?.name ?? '' : ''
              }`
            : undefined
        }
        tall
      >
        {detailEx && (
          <div className="space-y-4">
            <ExerciseMediaPlayer
              exercise={detailEx}
              primaryMuscleSlug={
                detailEx.primaryMuscleId ? muscleMap.get(detailEx.primaryMuscleId)?.slug ?? null : null
              }
              showPhaseInstructions
            />

            {/* Preferencia / clasificación */}
            <div className="space-y-1.5">
              <span className="text-[12px] font-bold uppercase tracking-wider text-[#98A2B3]">
                Preferencia de rotación
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(['favorite', 'fixed', 'rotating', 'combinable', 'occasional', 'excluded'] as const).map(
                  (cls) => {
                    const active = (prefMap.get(detailEx.id) ?? 'rotating') === cls;
                    return (
                      <button
                        key={cls}
                        type="button"
                        onClick={() => void handleSetClass(detailEx.id, cls)}
                        className={`py-2 px-2 rounded-[10px] text-[12px] font-bold border cursor-pointer ${
                          active
                            ? cls === 'excluded'
                              ? 'bg-[#FF626D]/20 text-[#FF626D] border-[#FF626D]'
                              : 'bg-[#C2FF47] text-[#0B0D0F] border-[#C2FF47]'
                            : 'bg-[#1D2126] text-[#98A2B3] border-[#292E35]'
                        }`}
                      >
                        {CLASS_LABELS[cls]}
                      </button>
                    );
                  },
                )}
              </div>
            </div>

            {/* Guía técnica */}
            <Card elevated className="space-y-3">
              {[
                {
                  title: 'Preparación',
                  icon: <Dumbbell className="h-3.5 w-3.5 text-[#C2FF47]" />,
                  items: detailEx.instructions.preparation,
                },
                {
                  title: 'Ejecución',
                  icon: <CheckCircle2 className="h-3.5 w-3.5 text-[#34D399]" />,
                  items: detailEx.instructions.execution,
                },
                {
                  title: 'Respiración',
                  icon: <Wind className="h-3.5 w-3.5 text-[#60A5FA]" />,
                  items: detailEx.instructions.breathing,
                },
                {
                  title: 'Errores frecuentes',
                  icon: <AlertCircle className="h-3.5 w-3.5 text-[#FFB454]" />,
                  items: detailEx.instructions.commonMistakes,
                },
                {
                  title: 'Seguridad',
                  icon: <ShieldAlert className="h-3.5 w-3.5 text-[#FF626D]" />,
                  items: detailEx.instructions.safety,
                },
              ].map((sec) => (
                <div key={sec.title}>
                  <div className="flex items-center gap-1.5 text-[12px] font-bold text-[#F5F7FA] mb-1">
                    {sec.icon}
                    <span>{sec.title}</span>
                  </div>
                  <ul className="space-y-1 pl-5 list-disc text-[12px] text-[#98A2B3] leading-relaxed">
                    {sec.items.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </Card>

            {/* Alternativas compatibles */}
            {detailSubs.length > 0 && (
              <div className="space-y-2">
                <span className="text-[12px] font-bold uppercase tracking-wider text-[#98A2B3]">
                  Alternativas compatibles
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {detailSubs.map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => void openDetail(sub)}
                      className="px-3 py-1.5 rounded-[10px] bg-[#1D2126] border border-[#292E35] text-[12px] font-semibold text-[#F5F7FA] cursor-pointer"
                    >
                      {sub.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Notas personales y configuración de máquina */}
            <div className="space-y-3">
              <Input
                label="Configuración de máquina / asiento"
                placeholder="Ej. Asiento en 4, respaldo en 2, agarre neutro..."
                value={machineSetup}
                onChange={(e) => setMachineSetup(e.target.value)}
              />
              <Input
                label="Notas personales"
                placeholder="Sensaciones, agarre preferido, recordatorios..."
                value={personalNote}
                onChange={(e) => setPersonalNote(e.target.value)}
              />
              <Button variant="secondary" fullWidth onClick={() => void handleSaveNotes()}>
                Guardar notas y ajuste
              </Button>
            </div>

            {/* Historial del ejercicio */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wider text-[#98A2B3]">
                <Clock className="h-3.5 w-3.5" />
                <span>Historial reciente ({detailHistory.length})</span>
              </div>
              {detailHistory.length === 0 ? (
                <p className="text-[12px] text-[#667085]">
                  Aún no hay sesiones registradas para este ejercicio.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {detailHistory
                    .slice(-5)
                    .reverse()
                    .map((h) => (
                      <div
                        key={h.workoutId}
                        className="flex items-center justify-between rounded-[12px] bg-[#1D2126] px-3 py-2 text-[12px]"
                      >
                        <div>
                          <div className="font-semibold text-[#F5F7FA]">{formatShortDateEs(h.date)}</div>
                          <div className="text-[#98A2B3]">{h.sets.length} series · {h.totalReps} reps</div>
                        </div>
                        <div className="text-right tabular-nums">
                          <div className="font-bold text-[#C2FF47]">
                            Máx {formatWeightWithUnit(h.maxWeightKg, 'kg', 1)}
                          </div>
                          <div className="text-[11px] text-[#98A2B3]">
                            1RM est. {formatWeightWithUnit(h.est1rmKg, 'kg', 1)}
                          </div>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        )}
      </BottomSheet>

      {/* Sheet crear ejercicio personalizado */}
      <BottomSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Nuevo ejercicio personalizado"
        footer={
          <Button fullWidth size="lg" disabled={!newName.trim()} onClick={() => void handleCreateCustom()}>
            Guardar ejercicio
          </Button>
        }
      >
        <div className="space-y-3.5">
          <Input
            label="Nombre del ejercicio"
            placeholder="Ej. Press convergente en máquina"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-[#F5F7FA]">
              Músculo principal
              <select
                value={newMuscleId}
                onChange={(e) => setNewMuscleId(e.target.value)}
                className="h-11 rounded-[12px] bg-[#1D2126] border border-[#292E35] px-3 text-[14px] text-[#F5F7FA]"
              >
                {muscles.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-[#F5F7FA]">
              Equipamiento
              <select
                value={newEquipId}
                onChange={(e) => setNewEquipId(e.target.value)}
                className="h-11 rounded-[12px] bg-[#1D2126] border border-[#292E35] px-3 text-[14px] text-[#F5F7FA]"
              >
                {equipment.map((eq) => (
                  <option key={eq.id} value={eq.id}>
                    {eq.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-[#F5F7FA]">
            Tipo de carga
            <select
              value={newLoadType}
              onChange={(e) => setNewLoadType(e.target.value as Exercise['loadType'])}
              className="h-11 rounded-[12px] bg-[#1D2126] border border-[#292E35] px-3 text-[14px] text-[#F5F7FA]"
            >
              <option value="machine_weight">Máquina con peso</option>
              <option value="machine_level">Máquina por niveles numéricos</option>
              <option value="barbell">Barra + discos</option>
              <option value="dumbbell">Mancuernas (por mano)</option>
              <option value="cable">Polea / cables</option>
              <option value="bodyweight_plus">Peso corporal / lastre</option>
              <option value="assisted">Asistido</option>
              <option value="time_distance">Por tiempo / distancia</option>
            </select>
          </label>
          <Input
            label="Notas técnicas (opcional)"
            placeholder="Ajuste inicial o consejo de ejecución"
            value={newNotes}
            onChange={(e) => setNewNotes(e.target.value)}
          />
        </div>
      </BottomSheet>
    </div>
  );
};
