import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  GripVertical,
  Link2,
  Plus,
  Search,
  Settings2,
  Trash2,
} from 'lucide-react';
import type {
  DayIntensity,
  Exercise,
  ExerciseClassification,
  RoutineExercise,
} from '@/types/api';
import { Badge } from '@/design-system/Badge';
import { useConfirm } from '@/components/useConfirm';
import { BottomSheet } from '@/design-system/BottomSheet';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { Input } from '@/design-system/Input';
import { SegmentedControl } from '@/design-system/SegmentedControl';
import { catalogRepo } from '@/repositories/catalogRepo';
import { routineRepo, type RoutineFull } from '@/repositories/routineRepo';
import { useAppStore } from '@/state/useAppStore';
import { normalizeText, WEEKDAYS_ES } from '@/utils/dates';
import { hapticLight } from '@/utils/haptics';
import { routineTargetsError } from '@/utils/routineTargets';

interface RoutineEditorScreenProps {
  routineId: string;
  initialDayId?: string;
}

export const RoutineEditorScreen: React.FC<RoutineEditorScreenProps> = ({
  routineId,
  initialDayId,
}) => {
  const { popSubView, showToast, bumpDataVersion } = useAppStore();
  const [full, setFull] = useState<RoutineFull | null>(null);
  const [selectedDayId, setSelectedDayId] = useState<string | null>(initialDayId ?? null);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [prefMap, setPrefMap] = useState<Map<string, ExerciseClassification>>(new Map());
  const [routineName, setRoutineName] = useState('');

  // Modal añadir ejercicio
  const [addExOpen, setAddExOpen] = useState(false);
  const [exSearch, setExSearch] = useState('');

  // Modal editar ejercicio de rutina
  const [editingRe, setEditingRe] = useState<RoutineExercise | null>(null);
  const [altSearch, setAltSearch] = useState('');
  const targetsError = editingRe ? routineTargetsError(editingRe) : null;
  const { ask, dialog } = useConfirm();

  // Modal nuevo/editar día
  const [dayModalOpen, setDayModalOpen] = useState(false);
  const [dayName, setDayName] = useState('');
  const [dayWeekday, setDayWeekday] = useState<number>(1);
  const [dayIntensity, setDayIntensity] = useState<DayIntensity>('normal');

  // Drag & drop state
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const load = async () => {
    const [rFull, exList, prefs] = await Promise.all([
      routineRepo.getRoutineFull(routineId),
      catalogRepo.listExercises(),
      catalogRepo.listPreferences(),
    ]);
    setFull(rFull);
    setExercises(exList);
    setPrefMap(new Map(prefs.map((p) => [p.exerciseId, p.classification])));
    if (rFull) {
      setRoutineName(rFull.routine.name);
      const validDay =
        rFull.days.find((d) => d.id === selectedDayId)?.id ?? rFull.days[0]?.id ?? null;
      setSelectedDayId(validDay);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routineId]);

  const exMap = new Map(exercises.map((e) => [e.id, e]));
  const currentDay = full?.days.find((d) => d.id === selectedDayId) ?? null;

  const handleSaveName = async () => {
    if (!routineName.trim()) return;
    await routineRepo.updateRoutine(routineId, { name: routineName.trim() });
    bumpDataVersion();
    showToast('Nombre actualizado.', 'success');
  };

  const handleAddDay = async () => {
    if (!full || !dayName.trim()) return;
    const created = await routineRepo.saveDay(full.routine.id, {
      name: dayName.trim(),
      weekday: dayWeekday,
      intensity: dayIntensity,
      position: full.days.length,
    });
    setDayModalOpen(false);
    setDayName('');
    setSelectedDayId(created.id);
    bumpDataVersion();
    await load();
  };

  const handleAddExercise = async (exerciseId: string) => {
    if (!currentDay) return;
    await routineRepo.addExerciseToDay(currentDay.id, exerciseId, currentDay.exercises.length);
    setAddExOpen(false);
    setExSearch('');
    bumpDataVersion();
    await load();
    showToast('Ejercicio añadido al día.', 'success');
  };

  const moveExercise = async (fromIdx: number, toIdx: number) => {
    if (!currentDay) return;
    if (toIdx < 0 || toIdx >= currentDay.exercises.length || fromIdx === toIdx) return;
    const ids = currentDay.exercises.map((e) => e.id);
    const [moved] = ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, moved);
    await routineRepo.reorderDayExercises(ids);
    await hapticLight();
    bumpDataVersion();
    await load();
  };

  const handleSaveRe = async () => {
    if (!editingRe || targetsError) return;
    await routineRepo.updateRoutineExercise(editingRe.id, {
      setsMin: editingRe.setsMin,
      setsMax: editingRe.setsMax,
      repsMin: editingRe.repsMin,
      repsMax: editingRe.repsMax,
      restSeconds: editingRe.restSeconds,
      rirTarget: editingRe.rirTarget,
      supersetGroup: editingRe.supersetGroup,
      alternatives: editingRe.alternatives,
      isActive: editingRe.isActive,
      notes: editingRe.notes,
    });
    setEditingRe(null);
    bumpDataVersion();
    await load();
    showToast('Ejercicio actualizado.', 'success');
  };

  const handleToggleClassification = async (exerciseId: string, cls: ExerciseClassification) => {
    await catalogRepo.setClassification(exerciseId, cls);
    bumpDataVersion();
    await load();
  };

  const filteredAddExercises = exercises.filter((e) => {
    if (!exSearch.trim()) return true;
    const q = normalizeText(exSearch);
    return normalizeText(e.name).includes(q) || e.aliases.some((a) => normalizeText(a).includes(q));
  });

  if (!full) return null;

  return (
    <div className="px-4 pt-safe pb-nav space-y-4 animate-tg-fade">
      {/* Cabecera */}
      <header className="flex items-center gap-3 pt-1">
        <button
          type="button"
          onClick={() => popSubView()}
          aria-label="Volver"
          className="h-10 w-10 rounded-[12px] bg-[#15181C] border border-[#292E35] flex items-center justify-center text-[#F5F7FA] cursor-pointer shrink-0"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="flex-1 min-w-0">
          <input
            value={routineName}
            onChange={(e) => setRoutineName(e.target.value)}
            onBlur={() => void handleSaveName()}
            className="w-full bg-transparent text-[20px] font-black text-[#F5F7FA] focus:outline-none border-b border-transparent focus:border-[#C2FF47]"
            aria-label="Nombre de la rutina"
          />
          <p className="text-[11px] text-[#98A2B3]">Arrastra o usa las flechas para reordenar ejercicios</p>
        </div>
      </header>

      {/* Pestañas de días */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {full.days.map((d) => {
          const active = d.id === selectedDayId;
          const label = d.weekday ? WEEKDAYS_ES[d.weekday - 1].slice(0, 3) : `D${d.position + 1}`;
          return (
            <button
              key={d.id}
              type="button"
              onClick={() => setSelectedDayId(d.id)}
              className={`px-3 py-2 rounded-[12px] text-[12px] font-bold border whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-[#C2FF47] text-[#0B0D0F] border-[#C2FF47]'
                  : 'bg-[#15181C] text-[#98A2B3] border-[#292E35]'
              }`}
            >
              {label} · {d.name.slice(0, 14)}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setDayModalOpen(true)}
          className="px-3 py-2 rounded-[12px] text-[12px] font-bold border border-dashed border-[#292E35] text-[#C2FF47] whitespace-nowrap flex items-center gap-1 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Día</span>
        </button>
      </div>

      {/* Lista de ejercicios del día seleccionado */}
      {currentDay && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[16px] font-bold text-[#F5F7FA]">{currentDay.name}</h2>
              <p className="text-[12px] text-[#98A2B3]">
                {currentDay.exercises.filter((e) => e.isActive).length} ejercicios activos
              </p>
            </div>
            <Button size="sm" onClick={() => setAddExOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>Añadir ejercicio</span>
            </Button>
          </div>

          <div className="space-y-2.5">
            {currentDay.exercises.map((re, idx) => {
              const ex = re.exerciseId ? exMap.get(re.exerciseId) : undefined;
              const cls = re.exerciseId ? (prefMap.get(re.exerciseId) ?? 'rotating') : 'rotating';
              return (
                <div
                  key={re.id}
                  draggable
                  onDragStart={() => setDragIndex(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragIndex !== null) {
                      void moveExercise(dragIndex, idx);
                    }
                    setDragIndex(null);
                  }}
                  className={`rounded-[15px] bg-[#15181C] border p-3.5 transition-colors ${
                    re.isActive ? 'border-[#292E35]' : 'border-[#FF626D]/30 opacity-70'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <div className="flex flex-col items-center gap-1 pt-0.5 text-[#667085]">
                      <GripVertical className="h-4 w-4 cursor-grab" />
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => void moveExercise(idx, idx - 1)}
                        className="p-0.5 text-[#98A2B3] disabled:opacity-30 cursor-pointer"
                        aria-label="Subir ejercicio"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === currentDay.exercises.length - 1}
                        onClick={() => void moveExercise(idx, idx + 1)}
                        className="p-0.5 text-[#98A2B3] disabled:opacity-30 cursor-pointer"
                        aria-label="Bajar ejercicio"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {re.supersetGroup && (
                          <Badge tone="accent">Biserie {re.supersetGroup}</Badge>
                        )}
                        <Badge tone={cls === 'fixed' ? 'info' : cls === 'excluded' ? 'danger' : 'neutral'}>
                          {cls === 'fixed'
                            ? 'Fijo'
                            : cls === 'favorite'
                              ? 'Favorito'
                              : cls === 'excluded'
                                ? 'Excluido'
                                : 'Rotativo'}
                        </Badge>
                        {!re.isActive && <Badge tone="danger">Inactivo</Badge>}
                      </div>

                      <h3 className="text-[15px] font-bold text-[#F5F7FA] mt-1">
                        {ex?.name ?? 'Ejercicio'}
                      </h3>

                      <div className="flex items-center gap-3 text-[12px] text-[#98A2B3] tabular-nums mt-1 flex-wrap">
                        <span>
                          {re.setsMin ?? 3}–{re.setsMax ?? 4} series
                        </span>
                        {re.repsMin && (
                          <span>
                            {re.repsMin}–{re.repsMax ?? re.repsMin} reps
                          </span>
                        )}
                        {re.rirTarget !== null && <span>RIR {re.rirTarget}</span>}
                        {re.restSeconds !== null && <span>Desc. {re.restSeconds}s</span>}
                      </div>

                      {re.alternatives.length > 0 && (
                        <p className="text-[11px] text-[#98A2B3] mt-1">
                          Alternativas:{' '}
                          {re.alternatives.map((id) => exMap.get(id)?.name ?? '').filter(Boolean).join(', ')}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-col gap-1.5 shrink-0">
                      <Button
                        variant="secondary"
                        size="icon"
                        aria-label="Configurar ejercicio"
                        onClick={() => setEditingRe({ ...re })}
                      >
                        <Settings2 className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-11 w-11"
                        aria-label="Quitar ejercicio"
                        onClick={() =>
                          ask({
                            title: `¿Quitar "${ex?.name ?? 'este ejercicio'}"?`,
                            description: `Se quitará de ${currentDay.name}. Tu historial del ejercicio no cambia.`,
                            confirmLabel: 'Quitar',
                            onConfirm: async () => {
                              await routineRepo.removeRoutineExercise(re.id);
                              bumpDataVersion();
                              await load();
                            },
                          })
                        }
                      >
                        <Trash2 className="h-4 w-4 text-[#FF626D]" />
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Sheet configurar ejercicio */}
      <BottomSheet
        open={Boolean(editingRe)}
        onClose={() => setEditingRe(null)}
        title={editingRe?.exerciseId ? exMap.get(editingRe.exerciseId)?.name : 'Configurar ejercicio'}
        subtitle="Series, repeticiones, RIR, descanso, biserie y alternativas"
        tall
        footer={
          <div className="space-y-2">
            {targetsError && (
              <p role="alert" className="text-[12px] text-[#FF626D]">
                {targetsError}
              </p>
            )}
            <Button fullWidth size="lg" disabled={Boolean(targetsError)} onClick={() => void handleSaveRe()}>
              Guardar cambios
            </Button>
          </div>
        }
      >
        {editingRe && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Series mínimas"
                type="number"
                inputMode="numeric"
                value={editingRe.setsMin ?? ''}
                onChange={(e) =>
                  setEditingRe({ ...editingRe, setsMin: e.target.value ? Number(e.target.value) : null })
                }
              />
              <Input
                label="Series máximas"
                type="number"
                inputMode="numeric"
                value={editingRe.setsMax ?? ''}
                onChange={(e) =>
                  setEditingRe({ ...editingRe, setsMax: e.target.value ? Number(e.target.value) : null })
                }
              />
              <Input
                label="Reps mínimas"
                type="number"
                inputMode="numeric"
                value={editingRe.repsMin ?? ''}
                onChange={(e) =>
                  setEditingRe({ ...editingRe, repsMin: e.target.value ? Number(e.target.value) : null })
                }
              />
              <Input
                label="Reps máximas"
                type="number"
                inputMode="numeric"
                value={editingRe.repsMax ?? ''}
                onChange={(e) =>
                  setEditingRe({ ...editingRe, repsMax: e.target.value ? Number(e.target.value) : null })
                }
              />
              <Input
                label="RIR objetivo"
                type="number"
                inputMode="numeric"
                value={editingRe.rirTarget ?? ''}
                onChange={(e) =>
                  setEditingRe({ ...editingRe, rirTarget: e.target.value ? Number(e.target.value) : null })
                }
              />
              <Input
                label="Descanso (seg)"
                type="number"
                inputMode="numeric"
                value={editingRe.restSeconds ?? ''}
                onChange={(e) =>
                  setEditingRe({
                    ...editingRe,
                    restSeconds: e.target.value ? Number(e.target.value) : null,
                  })
                }
              />
            </div>

            {/* Biserie */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[#F5F7FA]">
                <Link2 className="h-4 w-4 text-[#C2FF47]" />
                <span>Agrupar en biserie</span>
              </div>
              <div className="flex gap-2">
                {[null, 'B1', 'B2', 'B3'].map((grp) => (
                  <button
                    key={grp ?? 'none'}
                    type="button"
                    onClick={() => setEditingRe({ ...editingRe, supersetGroup: grp })}
                    className={`flex-1 py-2 rounded-[10px] text-[12px] font-bold border cursor-pointer ${
                      editingRe.supersetGroup === grp
                        ? 'bg-[#C2FF47] text-[#0B0D0F] border-[#C2FF47]'
                        : 'bg-[#1D2126] text-[#98A2B3] border-[#292E35]'
                    }`}
                  >
                    {grp ?? 'Sin biserie'}
                  </button>
                ))}
              </div>
            </div>

            {/* Fijo o rotativo */}
            {editingRe.exerciseId && (
              <div className="space-y-2">
                <span className="text-[13px] font-semibold text-[#F5F7FA]">
                  Rol en rotación inteligente
                </span>
                <SegmentedControl
                  value={
                    (prefMap.get(editingRe.exerciseId) === 'fixed'
                      ? 'fixed'
                      : prefMap.get(editingRe.exerciseId) === 'favorite'
                        ? 'favorite'
                        : 'rotating') as 'fixed' | 'rotating' | 'favorite'
                  }
                  onChange={(val) => void handleToggleClassification(editingRe.exerciseId!, val)}
                  options={[
                    { value: 'fixed', label: 'Fijo' },
                    { value: 'rotating', label: 'Rotativo' },
                    { value: 'favorite', label: 'Favorito' },
                  ]}
                />
              </div>
            )}

            {/* Estado activo/excluido */}
            <Card className="flex items-center justify-between">
              <div>
                <div className="text-[13px] font-bold text-[#F5F7FA]">Activo en la rutina</div>
                <div className="text-[11px] text-[#98A2B3]">
                  Desactívalo para mantenerlo excluido sin perder la referencia.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingRe({ ...editingRe, isActive: !editingRe.isActive })}
                className={`px-3 py-1.5 rounded-full text-[12px] font-bold cursor-pointer ${
                  editingRe.isActive
                    ? 'bg-[#C2FF47] text-[#0B0D0F]'
                    : 'bg-[#FF626D]/20 text-[#FF626D]'
                }`}
              >
                {editingRe.isActive ? 'Activo' : 'Excluido'}
              </button>
            </Card>

            {/* Ejercicios alternativos */}
            <div className="space-y-2">
              <span className="text-[13px] font-semibold text-[#F5F7FA]">
                Ejercicios alternativos ({editingRe.alternatives.length})
              </span>
              <Input
                placeholder="Buscar alternativa para añadir..."
                value={altSearch}
                onChange={(e) => setAltSearch(e.target.value)}
              />
              <div className="max-h-36 overflow-y-auto space-y-1.5">
                {exercises
                  .filter((e) => {
                    if (e.id === editingRe.exerciseId) return false;
                    if (!altSearch.trim()) return editingRe.alternatives.includes(e.id);
                    return normalizeText(e.name).includes(normalizeText(altSearch));
                  })
                  .slice(0, 8)
                  .map((cand) => {
                    const selected = editingRe.alternatives.includes(cand.id);
                    return (
                      <button
                        key={cand.id}
                        type="button"
                        onClick={() => {
                          const nextAlts = selected
                            ? editingRe.alternatives.filter((id) => id !== cand.id)
                            : [...editingRe.alternatives, cand.id];
                          setEditingRe({ ...editingRe, alternatives: nextAlts });
                        }}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-[10px] border text-[13px] cursor-pointer ${
                          selected
                            ? 'bg-[#C2FF47]/15 border-[#C2FF47] text-[#F5F7FA]'
                            : 'bg-[#1D2126] border-[#292E35] text-[#98A2B3]'
                        }`}
                      >
                        <span className="truncate">{cand.name}</span>
                        <span className="text-[11px] font-bold">
                          {selected ? 'Quitar' : 'Añadir'}
                        </span>
                      </button>
                    );
                  })}
              </div>
            </div>

            <Input
              label="Notas técnicas"
              placeholder="Ej. Pausa 1 segundo abajo, carga liviana..."
              value={editingRe.notes ?? ''}
              onChange={(e) => setEditingRe({ ...editingRe, notes: e.target.value || null })}
            />
          </div>
        )}
      </BottomSheet>

      {/* Sheet añadir ejercicio */}
      <BottomSheet
        open={addExOpen}
        onClose={() => setAddExOpen(false)}
        title="Añadir ejercicio"
        subtitle={currentDay?.name}
        tall
      >
        <div className="space-y-3">
          <div className="relative">
            <Search className="h-4 w-4 text-[#98A2B3] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={exSearch}
              onChange={(e) => setExSearch(e.target.value)}
              placeholder="Buscar ejercicio..."
              className="w-full h-11 pl-10 pr-4 rounded-[12px] bg-[#1D2126] border border-[#292E35] text-[14px] text-[#F5F7FA] focus:outline-none focus:border-[#C2FF47]"
            />
          </div>
          <div className="space-y-1.5">
            {filteredAddExercises.map((ex) => (
              <button
                key={ex.id}
                type="button"
                onClick={() => void handleAddExercise(ex.id)}
                className="w-full flex items-center justify-between px-3.5 py-3 rounded-[12px] bg-[#1D2126] border border-[#292E35] hover:border-[#C2FF47]/40 text-left cursor-pointer"
              >
                <span className="text-[14px] font-semibold text-[#F5F7FA]">{ex.name}</span>
                <Plus className="h-4 w-4 text-[#C2FF47] shrink-0" />
              </button>
            ))}
          </div>
        </div>
      </BottomSheet>

      {/* Sheet añadir día */}
      <BottomSheet
        open={dayModalOpen}
        onClose={() => setDayModalOpen(false)}
        title="Nuevo día de rutina"
        footer={
          <Button fullWidth size="lg" disabled={!dayName.trim()} onClick={() => void handleAddDay()}>
            Añadir día
          </Button>
        }
      >
        <div className="space-y-4">
          <Input
            label="Nombre del día"
            placeholder="Ej. Empuje, Tirón, Pierna..."
            value={dayName}
            onChange={(e) => setDayName(e.target.value)}
          />
          <div className="space-y-2">
            <span className="text-[13px] font-semibold text-[#F5F7FA]">Día de la semana</span>
            <div className="grid grid-cols-7 gap-1.5">
              {WEEKDAYS_ES.map((w, i) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setDayWeekday(i + 1)}
                  className={`py-2 rounded-[10px] text-[12px] font-bold border cursor-pointer ${
                    dayWeekday === i + 1
                      ? 'bg-[#C2FF47] text-[#0B0D0F] border-[#C2FF47]'
                      : 'bg-[#1D2126] text-[#98A2B3] border-[#292E35]'
                  }`}
                >
                  {w.slice(0, 2)}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <span className="text-[13px] font-semibold text-[#F5F7FA]">Intensidad</span>
            <SegmentedControl
              value={dayIntensity}
              onChange={setDayIntensity}
              options={[
                { value: 'normal', label: 'Normal' },
                { value: 'light', label: 'Ligero' },
                { value: 'optional', label: 'Opcional' },
                { value: 'rest', label: 'Descanso' },
              ]}
            />
          </div>
        </div>
      </BottomSheet>
      {dialog}
    </div>
  );
};
