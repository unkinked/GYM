import React, { useEffect, useState } from 'react';
import {
  Ban,
  BookOpen,
  Check,
  Copy,
  Edit3,
  Layers,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { Exercise, Routine } from '@/types/api';
import { Badge } from '@/design-system/Badge';
import { BottomSheet } from '@/design-system/BottomSheet';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { ConfirmDialog } from '@/design-system/ConfirmDialog';
import { EmptyState } from '@/design-system/EmptyState';
import { Input } from '@/design-system/Input';
import { catalogRepo } from '@/repositories/catalogRepo';
import { routineRepo, type RoutineFull } from '@/repositories/routineRepo';
import { useAppStore } from '@/state/useAppStore';
import { useWorkoutStore } from '@/state/useWorkoutStore';
import { WEEKDAYS_ES } from '@/utils/dates';

export const RoutinesScreen: React.FC = () => {
  const { setTab, pushSubView, showToast, dataVersion, bumpDataVersion } = useAppStore();
  const { activeWorkout, startFromRoutineDay } = useWorkoutStore();

  const [routines, setRoutines] = useState<Routine[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [full, setFull] = useState<RoutineFull | null>(null);
  const [exMap, setExMap] = useState<Map<string, Exercise>>(new Map());
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Routine | null>(null);

  const load = async (preferId?: string) => {
    const [list, exs] = await Promise.all([routineRepo.listRoutines(), catalogRepo.listExercises()]);
    setRoutines(list);
    setExMap(new Map(exs.map((e) => [e.id, e])));
    const activeId = preferId ?? selectedId ?? list[0]?.id ?? null;
    const validId = list.some((r) => r.id === activeId) ? activeId : (list[0]?.id ?? null);
    setSelectedId(validId);
    if (validId) {
      setFull(await routineRepo.getRoutineFull(validId));
    } else {
      setFull(null);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataVersion]);

  const handleSelectRoutine = async (id: string) => {
    setSelectedId(id);
    setFull(await routineRepo.getRoutineFull(id));
  };

  const handleCreate = async () => {
    if (!newName.trim()) return;
    const created = await routineRepo.createRoutine({
      name: newName.trim(),
      description: newDesc.trim() || null,
    });
    setCreateOpen(false);
    setNewName('');
    setNewDesc('');
    bumpDataVersion();
    showToast('Rutina creada.', 'success');
    await load(created.routine.id);
    pushSubView({ type: 'routine-editor', routineId: created.routine.id });
  };

  const handleInstallPersonal = async () => {
    const r = await routineRepo.installPersonalTemplate();
    bumpDataVersion();
    showToast('Rutina semanal TRUE Gym activada.', 'success');
    await load(r.id);
  };

  const handleUse = async (routine: Routine) => {
    await routineRepo.setRoutineInUse(routine.id);
    bumpDataVersion();
    showToast(`"${routine.name}" es ahora tu rutina en uso.`, 'success');
    await load(routine.id);
  };

  const handleDuplicate = async (routine: Routine) => {
    const copy = await routineRepo.duplicateRoutine(routine.id);
    if (copy) {
      bumpDataVersion();
      showToast('Rutina duplicada.', 'success');
      await load(copy.routine.id);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    await routineRepo.deleteRoutine(deleteTarget.id);
    setDeleteTarget(null);
    bumpDataVersion();
    showToast('Rutina eliminada.', 'info');
    await load();
  };

  const handleStartDay = async (day: RoutineFull['days'][number]) => {
    if (activeWorkout) {
      showToast('Ya tienes una sesión activa. Volviendo al entrenamiento...', 'warning');
      setTab('train');
      return;
    }
    const activeExs = day.exercises.filter((e) => e.isActive);
    await startFromRoutineDay(day.name, day.id, activeExs);
    setTab('train');
  };

  const inUseId = routines[0]?.id;

  return (
    <div className="px-4 pt-safe pb-nav space-y-4 animate-tg-fade">
      <header className="flex items-center justify-between gap-2 pt-1">
        <div>
          <h1 className="text-[24px] font-black text-[#F5F7FA]">Rutinas</h1>
          <p className="text-[12px] text-[#98A2B3]">Planificación semanal, biseries y rotaciones</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="icon"
            aria-label="Biblioteca de ejercicios"
            onClick={() => pushSubView({ type: 'exercise-library' })}
          >
            <BookOpen className="h-4 w-4 text-[#C2FF47]" />
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            <span>Nueva</span>
          </Button>
        </div>
      </header>

      {/* Selector de rutinas (ilimitadas) */}
      {routines.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {routines.map((r) => {
            const active = r.id === selectedId;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => void handleSelectRoutine(r.id)}
                className={`px-3.5 py-2 rounded-[12px] text-[13px] font-bold border whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#C2FF47] text-[#0B0D0F] border-[#C2FF47]'
                    : 'bg-[#15181C] text-[#98A2B3] border-[#292E35]'
                }`}
              >
                {r.id === inUseId && routines.length > 1 && <Check className="h-3.5 w-3.5 inline mr-1" />}
                {r.name}
              </button>
            );
          })}
        </div>
      )}

      {!full ? (
        <EmptyState
          icon={<Layers className="h-6 w-6" />}
          title="Sin rutinas configuradas"
          description="Activa tu rutina semanal L–D optimizada o crea una nueva rutina personalizada desde cero."
          actionLabel="Activar rutina semanal L–D"
          onAction={() => void handleInstallPersonal()}
        />
      ) : (
        <>
          {/* Acciones sobre la rutina seleccionada */}
          <Card>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-[17px] font-bold text-[#F5F7FA]">{full.routine.name}</h2>
                {full.routine.description && (
                  <p className="text-[12px] text-[#98A2B3] mt-1 leading-relaxed">
                    {full.routine.description}
                  </p>
                )}
              </div>
              {full.routine.id === inUseId && (
                <span className="shrink-0">
                  <Badge tone="accent">En uso</Badge>
                </span>
              )}
            </div>
            {full.routine.id !== inUseId && (
              <Button fullWidth className="mt-3.5" onClick={() => void handleUse(full.routine)}>
                <Check className="h-4 w-4" />
                <span>Usar esta rutina</span>
              </Button>
            )}
            <div className="grid grid-cols-4 gap-2 mt-3.5">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => pushSubView({ type: 'routine-editor', routineId: full.routine.id })}
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>Editar</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={() => void handleDuplicate(full.routine)}>
                <Copy className="h-3.5 w-3.5" />
                <span>Copiar</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => pushSubView({ type: 'rotation' })}
              >
                <RefreshCw className="h-3.5 w-3.5 text-[#C2FF47]" />
                <span>Rotar</span>
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => setDeleteTarget(full.routine)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Borrar</span>
              </Button>
            </div>
          </Card>

          {/* Días de la rutina */}
          <div className="space-y-3">
            {full.days.map((day) => {
              const activeExs = day.exercises.filter((e) => e.isActive);
              const excludedExs = day.exercises.filter((e) => !e.isActive);
              const weekdayLabel =
                day.weekday && day.weekday >= 1 && day.weekday <= 7
                  ? WEEKDAYS_ES[day.weekday - 1]
                  : `Día ${day.position + 1}`;

              return (
                <Card key={day.id} padding="md">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#C2FF47]">
                          {weekdayLabel}
                        </span>
                        {day.intensity === 'light' && <Badge tone="warning">Ligero</Badge>}
                        {day.intensity === 'optional' && <Badge tone="info">Opcional</Badge>}
                        {day.intensity === 'rest' && <Badge tone="neutral">Descanso</Badge>}
                      </div>
                      <h3 className="text-[16px] font-bold text-[#F5F7FA] mt-0.5">{day.name}</h3>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Editar ${day.name}`}
                        onClick={() =>
                          pushSubView({
                            type: 'routine-editor',
                            routineId: full.routine.id,
                            dayId: day.id,
                          })
                        }
                      >
                        <Edit3 className="h-4 w-4" />
                      </Button>
                      {day.intensity !== 'rest' && (
                        <Button size="sm" onClick={() => void handleStartDay(day)}>
                          <Play className="h-3.5 w-3.5 fill-current" />
                          <span>Iniciar</span>
                        </Button>
                      )}
                    </div>
                  </div>

                  {day.notes && (
                    <p className="text-[12px] text-[#98A2B3] mt-1.5">{day.notes}</p>
                  )}

                  {activeExs.length > 0 && (
                    <div className="mt-3 space-y-1.5">
                      {activeExs.map((re) => {
                        const ex = re.exerciseId ? exMap.get(re.exerciseId) : undefined;
                        const setsText =
                          re.setsMin === re.setsMax
                            ? `${re.setsMin}×`
                            : `${re.setsMin}–${re.setsMax}×`;
                        const repsText =
                          re.repsMin && re.repsMax
                            ? `${re.repsMin}–${re.repsMax}`
                            : re.durationMinSeconds
                              ? `${Math.round(re.durationMinSeconds / 60)}–${Math.round((re.durationMaxSeconds ?? re.durationMinSeconds) / 60)} min`
                              : 'Libre';
                        return (
                          <div
                            key={re.id}
                            className="flex items-center justify-between gap-2 text-[13px] py-1.5 px-2.5 rounded-[10px] bg-[#1D2126]"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {re.supersetGroup && (
                                <span className="px-1.5 py-0.5 rounded bg-[#C2FF47]/15 text-[#C2FF47] text-[10px] font-black shrink-0">
                                  {re.supersetGroup}
                                </span>
                              )}
                              <span className="text-[#F5F7FA] font-medium truncate">
                                {ex?.name ?? 'Ejercicio'}
                              </span>
                            </div>
                            <span className="text-[12px] text-[#98A2B3] tabular-nums shrink-0">
                              {setsText} {repsText}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {excludedExs.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {excludedExs.map((re) => {
                        const ex = re.exerciseId ? exMap.get(re.exerciseId) : undefined;
                        return (
                          <span
                            key={re.id}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FF626D]/10 border border-[#FF626D]/25 text-[11px] text-[#FF626D]"
                          >
                            <Ban className="h-3 w-3" />
                            <span>Excluido: {ex?.name ?? 'Ejercicio'}</span>
                          </span>
                        );
                      })}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>

          {!routines.some((r) => r.templateKey === 'personal_v1') && (
            <Button variant="outline" fullWidth onClick={() => void handleInstallPersonal()}>
              <Sparkles className="h-4 w-4 text-[#C2FF47]" />
              <span>Restaurar plantilla personal semanal L–D</span>
            </Button>
          )}
        </>
      )}

      {/* Modal nueva rutina */}
      <BottomSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Nueva rutina"
        subtitle="Crea una planificación personalizada"
        footer={
          <Button fullWidth size="lg" disabled={!newName.trim()} onClick={() => void handleCreate()}>
            Crear rutina
          </Button>
        }
      >
        <div className="space-y-4">
          <Input
            label="Nombre de la rutina"
            placeholder="Ej. Torso / Pierna 4 días"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            autoFocus
          />
          <Input
            label="Descripción (opcional)"
            placeholder="Objetivo, notas o enfoque del ciclo"
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
          />
        </div>
      </BottomSheet>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Eliminar rutina"
        description={`¿Seguro que deseas eliminar "${deleteTarget?.name}"? Tus entrenamientos previos en el historial se conservarán.`}
        confirmLabel="Sí, eliminar"
        danger
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
