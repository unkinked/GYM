import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Lock,
  RefreshCw,
  ShieldCheck,
  Shuffle,
  Sliders,
  Unlock,
} from 'lucide-react';
import type { Equipment, Exercise, RotationPlan, Routine } from '@/types/api';
import type { SyncConflictItem } from '@/types/app';
import { Badge } from '@/design-system/Badge';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { db } from '@/persistence/db';
import { catalogRepo } from '@/repositories/catalogRepo';
import { profileRepo } from '@/repositories/profileRepo';
import { rotationRepo } from '@/repositories/rotationRepo';
import { loadRotation, pauseRotation, rotationState } from '@/repositories/rotationPlanState';
import { routineRepo, type RoutineFull } from '@/repositories/routineRepo';
import { useAppStore } from '@/state/useAppStore';
import { toIsoDate } from '@/utils/dates';

export const RotationScreen: React.FC = () => {
  const { popSubView, showToast, bumpDataVersion } = useAppStore();

  const [routines, setRoutines] = useState<Routine[]>([]);
  const [selectedRoutineId, setSelectedRoutineId] = useState<string>('');
  const [routineFull, setRoutineFull] = useState<RoutineFull | null>(null);
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const [selectedEquipIds, setSelectedEquipIds] = useState<string[]>([]);
  const [exMap, setExMap] = useState<Map<string, Exercise>>(new Map());

  /** Plan confirmado (vigente, en pausa o vencido); `plan` puede ser una propuesta nueva. */
  const [confirmed, setConfirmed] = useState<RotationPlan | null>(null);
  const [today, setToday] = useState(toIsoDate());
  const [weeks, setWeeks] = useState(4);
  const [stablePercent, setStablePercent] = useState(70);
  const [keepMain, setKeepMain] = useState(true);
  const [allowCombined, setAllowCombined] = useState(true);
  const [variant, setVariant] = useState(0);

  const [plan, setPlan] = useState<RotationPlan | null>(null);
  const [previewWeek, setPreviewWeek] = useState(1);
  const [generating, setGenerating] = useState(false);
  const [rotationConflict, setRotationConflict] = useState<SyncConflictItem | null>(null);

  const loadRotationConflicts = async () => {
    const conflicts = await db.syncConflicts.toArray();
    setRotationConflict(conflicts.find((c) => c.entity === 'rotation-plans') ?? null);
  };

  const showRotation = async (routineId: string) => {
    const current = await loadRotation(routineId);
    setConfirmed(current.plan);
    setToday(current.today);
    setPlan(current.plan);
    // Regenerar sigue desde la última variante: volver a la 1 repetiría la misma propuesta
    setVariant(current.plan?.variant ?? 0);
    setPreviewWeek(current.currentWeek ?? 1);
  };

  useEffect(() => {
    const load = async () => {
      const [rList, eqList, exList, prefs] = await Promise.all([
        routineRepo.listRoutines(),
        catalogRepo.listEquipment(),
        catalogRepo.listExercises(),
        profileRepo.getPreferences(),
      ]);
      setRoutines(rList);
      setEquipment(eqList);
      setSelectedEquipIds(eqList.map((e) => e.id));
      setExMap(new Map(exList.map((e) => [e.id, e])));
      setStablePercent(prefs.rotation.stablePercent ?? 70);
      setWeeks(prefs.rotation.cycleWeeks ?? 4);

      if (rList[0]) {
        setSelectedRoutineId(rList[0].id);
        const full = await routineRepo.getRoutineFull(rList[0].id);
        setRoutineFull(full);
        await showRotation(rList[0].id);
      }
      await loadRotationConflicts();
    };
    void load();
  }, []);

  const handleRoutineChange = async (id: string) => {
    setSelectedRoutineId(id);
    setRoutineFull(await routineRepo.getRoutineFull(id));
    await showRotation(id);
  };

  const handleGenerate = async (nextVariant: number) => {
    if (!selectedRoutineId) return;
    setGenerating(true);
    try {
      await profileRepo.updatePreferences({
        rotation: { stablePercent, cycleWeeks: weeks },
      });
      const generated = await rotationRepo.generatePlan({
        routineId: selectedRoutineId,
        weeks,
        stablePercent,
        varietyPercent: 100 - stablePercent,
        variant: nextVariant,
        availableEquipmentIds: selectedEquipIds,
        keepMainExercises: keepMain,
        allowCombined,
      });
      const unchanged =
        plan && generated && JSON.stringify(plan.plan.weeks) === JSON.stringify(generated.plan.weeks);
      setVariant(nextVariant);
      setPlan(generated);
      setPreviewWeek(1);
      showToast(
        unchanged
          ? 'La propuesta es igual a la anterior: con estas reglas no hay más combinaciones. Añade alternativas a tus ejercicios para variar.'
          : 'Propuesta mensual de rotación generada.',
        unchanged ? 'warning' : 'success',
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleApply = async () => {
    if (!plan) return;
    const applied = await rotationRepo.applyPlan(plan.id);
    setPlan(applied);
    setConfirmed(applied);
    bumpDataVersion();
    showToast('Ciclo de rotación confirmado y activado.', 'success');
  };

  const handleTogglePause = async () => {
    if (!confirmed) return;
    const wasPaused = state === 'paused';
    const next = wasPaused ? await rotationRepo.applyPlan(confirmed.id) : await pauseRotation(confirmed);
    if (!next) return;
    setConfirmed(next);
    if (plan?.id === confirmed.id) setPlan(next);
    bumpDataVersion();
    showToast(
      wasPaused ? 'Rotación reanudada.' : 'Rotación en pausa: tus sesiones usan la rutina original.',
      'success',
    );
  };

  const handleToggleWeekLock = async (weekNum: number) => {
    if (!plan) return;
    const isLocked = (plan.lockedWeeks ?? []).includes(weekNum);
    const updated = await rotationRepo.toggleWeekLock(plan.id, weekNum, !isLocked);
    if (updated) {
      setPlan(updated);
      showToast(
        isLocked ? `Semana ${weekNum} desbloqueada.` : `Semana ${weekNum} bloqueada.`,
        'info',
      );
    }
  };

  const handleRegenerateWeek = async (weekNum: number) => {
    if (!plan) return;
    try {
      const updated = await rotationRepo.regenerateWeek(plan.id, weekNum);
      if (updated) {
        setPlan(updated);
        showToast(`Semana ${weekNum} regenerada sin alterar las demás.`, 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo regenerar esa semana.', 'warning');
    }
  };

  const handleResolveRotationConflict = async (keep: 'server' | 'client') => {
    if (!rotationConflict) return;
    if (keep === 'server') {
      const serverPlan = rotationConflict.serverData as unknown as RotationPlan;
      if (serverPlan?.id) {
        await db.rotationPlans.put(serverPlan);
        await db.rotationPlans.update(rotationConflict.entityId, { status: 'discarded' });
        setPlan(serverPlan);
        setConfirmed(serverPlan);
      }
    } else {
      const clientPlan = rotationConflict.clientData as unknown as RotationPlan;
      if (clientPlan?.id) {
        await rotationRepo.applyPlan(clientPlan.id);
        const kept = (await db.rotationPlans.get(clientPlan.id)) ?? clientPlan;
        setPlan(kept);
        setConfirmed(kept);
      }
    }
    await db.syncConflicts.delete(rotationConflict.id);
    setRotationConflict(null);
    bumpDataVersion();
    showToast(
      keep === 'server' ? 'Se conservó el plan aplicado del PC.' : 'Se mantuvo tu plan local.',
      'success',
    );
  };

  const dayNameMap = new Map(routineFull?.days.map((d) => [d.id, d.name]) ?? []);
  const state = confirmed ? rotationState(confirmed, today) : null;
  const shownState = plan ? rotationState(plan, today) : null;
  const currentWeekData = plan?.plan.weeks.find((w) => w.week === previewWeek);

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
          <h1 className="text-[20px] font-black text-[#F5F7FA]">Rotación inteligente</h1>
          <p className="text-[11px] text-[#98A2B3]">Ciclos de 4 semanas · 70% estable / 30% variable</p>
        </div>
      </header>

      {/* Activar rotación y rutina objetivo */}
      <Card className="space-y-3.5">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[14px] font-bold text-[#F5F7FA]">Rotaciones automáticas</div>
            <div className="text-[12px] text-[#98A2B3]">
              {state === 'active'
                ? 'En marcha: tus sesiones siguen este ciclo.'
                : state === 'paused'
                  ? 'En pausa: tus sesiones usan la rutina original.'
                  : state === 'expired'
                    ? 'El ciclo terminó: tus sesiones usan la rutina original. Genera uno nuevo.'
                    : 'Genera una propuesta y confírmala para activarla.'}
            </div>
          </div>
          {(state === 'active' || state === 'paused') && (
            <Button
              variant={state === 'active' ? 'secondary' : 'primary'}
              className="shrink-0"
              onClick={() => void handleTogglePause()}
            >
              {state === 'active' ? 'Pausar' : 'Reanudar'}
            </Button>
          )}
        </div>

        {routines.length > 0 && (
          <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#98A2B3]">
            Rutina base
            <select
              value={selectedRoutineId}
              onChange={(e) => void handleRoutineChange(e.target.value)}
              className="h-11 rounded-[12px] bg-[#1D2126] border border-[#292E35] px-3 text-[14px] text-[#F5F7FA]"
            >
              {routines.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
        )}

        {/* Balance estable / variable */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[13px]">
            <span className="font-semibold text-[#F5F7FA]">Estabilidad vs Variedad</span>
            <span className="font-bold text-[#C2FF47] tabular-nums">
              {stablePercent}% estable · {100 - stablePercent}% variable
            </span>
          </div>
          <input
            type="range"
            min={40}
            max={90}
            step={5}
            value={stablePercent}
            onChange={(e) => setStablePercent(Number(e.target.value))}
            className="w-full accent-[#C2FF47]"
          />
        </div>

        {/* Duración del ciclo */}
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-semibold text-[#F5F7FA]">Duración del ciclo</span>
          <div className="flex gap-1.5">
            {[2, 4, 6].map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setWeeks(w)}
                className={`px-3 py-1 rounded-lg text-[12px] font-bold cursor-pointer ${
                  weeks === w ? 'bg-[#C2FF47] text-[#0B0D0F]' : 'bg-[#1D2126] text-[#98A2B3]'
                }`}
              >
                {w} sem
              </button>
            ))}
          </div>
        </div>

        {/* Reglas */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setKeepMain((v) => !v)}
            className={`p-3 rounded-[12px] border text-left cursor-pointer ${
              keepMain
                ? 'bg-[#C2FF47]/10 border-[#C2FF47]/40 text-[#F5F7FA]'
                : 'bg-[#1D2126] border-[#292E35] text-[#98A2B3]'
            }`}
          >
            <div className="text-[12px] font-bold">Mantener principales</div>
            <div className="text-[11px] opacity-80">Fijos y favoritos intactos</div>
          </button>
          <button
            type="button"
            onClick={() => setAllowCombined((v) => !v)}
            className={`p-3 rounded-[12px] border text-left cursor-pointer ${
              allowCombined
                ? 'bg-[#C2FF47]/10 border-[#C2FF47]/40 text-[#F5F7FA]'
                : 'bg-[#1D2126] border-[#292E35] text-[#98A2B3]'
            }`}
          >
            <div className="text-[12px] font-bold">Ejercicios combinables</div>
            <div className="text-[11px] opacity-80">Permitir variaciones útiles</div>
          </button>
        </div>

        {/* Equipamiento disponible */}
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#98A2B3]">
            <Sliders className="h-3.5 w-3.5" />
            <span>Equipamiento disponible</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {equipment.map((eq) => {
              const active = selectedEquipIds.includes(eq.id);
              return (
                <button
                  key={eq.id}
                  type="button"
                  onClick={() =>
                    setSelectedEquipIds((prev) =>
                      active ? prev.filter((id) => id !== eq.id) : [...prev, eq.id],
                    )
                  }
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                    active
                      ? 'bg-[#1D2126] text-[#C2FF47] border-[#C2FF47]/40'
                      : 'bg-[#0B0D0F] text-[#667085] border-[#292E35]'
                  }`}
                >
                  {eq.name}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex gap-2 pt-1">
          <Button
            fullWidth
            loading={generating}
            disabled={!selectedRoutineId}
            onClick={() => void handleGenerate(variant + 1)}
          >
            <Shuffle className="h-4 w-4" />
            <span>
              {shownState === 'expired'
                ? 'Generar ciclo nuevo'
                : plan
                  ? 'Regenerar propuesta'
                  : 'Previsualizar mes'}
            </span>
          </Button>
        </div>
      </Card>

      {rotationConflict && (
        <Card className="border-[#FFB454]/45 bg-[#FFB454]/10 space-y-2.5">
          <div className="flex items-center gap-2 text-[#FFB454] font-bold text-[13.5px]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Conflicto de plan de rotación en este ciclo</span>
          </div>
          <p className="text-[12px] text-[#F5F7FA] leading-relaxed">
            Existe un plan aplicado en el PC y otro aplicado sin conexión para la misma semana de inicio. Elige cuál deseas conservar.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleResolveRotationConflict('server')}
            >
              Usar plan del PC
            </Button>
            <Button size="sm" onClick={() => void handleResolveRotationConflict('client')}>
              Mantener local
            </Button>
          </div>
        </Card>
      )}

      {/* Previsualización mensual */}
      {plan && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="text-[16px] font-bold text-[#F5F7FA]">Previsualización del ciclo</h2>
              <Badge tone={shownState === 'active' ? 'success' : 'warning'}>
                {shownState === 'active'
                  ? 'Aplicado'
                  : shownState === 'paused'
                    ? 'En pausa'
                    : shownState === 'expired'
                      ? 'Vencido'
                      : 'Propuesta'}
              </Badge>
            </div>
            {shownState === 'proposed' && (
              <Button size="sm" onClick={() => void handleApply()}>
                <Check className="h-4 w-4" />
                <span>Confirmar</span>
              </Button>
            )}
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {plan.plan.weeks.map((w) => {
              const wkLocked = (plan.lockedWeeks ?? []).includes(w.week);
              return (
                <button
                  key={w.week}
                  type="button"
                  onClick={() => setPreviewWeek(w.week)}
                  className={`py-2 rounded-[10px] text-[12px] font-bold border cursor-pointer flex items-center justify-center gap-1 ${
                    previewWeek === w.week
                      ? 'bg-[#C2FF47] text-[#0B0D0F] border-[#C2FF47]'
                      : 'bg-[#15181C] text-[#98A2B3] border-[#292E35]'
                  }`}
                >
                  {wkLocked && <Lock className="h-3 w-3 shrink-0" />}
                  <span>Sem {w.week}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleToggleWeekLock(previewWeek)}
            >
              {(plan.lockedWeeks ?? []).includes(previewWeek) ? (
                <>
                  <Unlock className="h-3.5 w-3.5" />
                  <span>Desbloquear sem {previewWeek}</span>
                </>
              ) : (
                <>
                  <Lock className="h-3.5 w-3.5" />
                  <span>Bloquear sem {previewWeek}</span>
                </>
              )}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={(plan.lockedWeeks ?? []).includes(previewWeek)}
              onClick={() => void handleRegenerateWeek(previewWeek)}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Regenerar sem {previewWeek}</span>
            </Button>
          </div>

          {currentWeekData && (
            <div className="space-y-2.5">
              {currentWeekData.days
                .filter((d) => d.slots.length > 0)
                .map((d) => (
                  <Card key={d.routineDayId} padding="sm" className="space-y-1.5">
                    <div className="text-[13px] font-bold text-[#F5F7FA] px-1">
                      {dayNameMap.get(d.routineDayId) ?? 'Día'}
                    </div>
                    {d.slots.map((slot) => {
                      const origName = slot.originalExerciseId
                        ? (exMap.get(slot.originalExerciseId)?.name ?? '')
                        : '';
                      const exName = slot.exerciseId
                        ? (exMap.get(slot.exerciseId)?.name ?? 'Ejercicio')
                        : origName || 'Excluido';
                      const combinedName = slot.combinedWith?.exerciseId
                        ? (exMap.get(slot.combinedWith.exerciseId)?.name ?? 'Alternativa')
                        : '';
                      const displayTitle =
                        slot.kind === 'combined' && slot.combinedWith
                          ? `${exName} (${slot.sets ?? 0}) + ${combinedName} (${slot.combinedWith.sets})`
                          : exName;
                      const changed =
                        slot.kind === 'rotated' || slot.kind === 'combined';
                      return (
                        <div
                          key={slot.routineExerciseId}
                          className="flex items-center justify-between gap-2 rounded-[10px] bg-[var(--tg-surface-2)] px-3 py-2 text-[12px]"
                        >
                          <div className="min-w-0">
                            <div
                              className={`font-semibold truncate ${
                                slot.kind === 'excluded'
                                  ? 'line-through text-[var(--tg-text-muted)]'
                                  : 'text-[var(--tg-text)]'
                              }`}
                            >
                              {displayTitle}
                            </div>
                            {changed && origName && origName !== exName && (
                              <div className="text-[10.5px] text-[var(--tg-accent)] truncate">
                                Original: {origName} → Propuesta
                              </div>
                            )}
                            <div className="text-[10px] text-[var(--tg-text-secondary)] truncate">
                              {slot.reason}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {slot.originalExerciseId && slot.kind !== 'excluded' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await catalogRepo.setClassification(
                                    slot.originalExerciseId!,
                                    slot.kind === 'stable' ? 'rotating' : 'fixed',
                                  );
                                  showToast(
                                    slot.kind === 'stable'
                                      ? 'Ejercicio desbloqueado como rotativo.'
                                      : 'Ejercicio bloqueado como fijo.',
                                    'info',
                                  );
                                  await handleGenerate(variant + 1);
                                }}
                                className="px-2 py-0.5 rounded bg-[var(--tg-surface)] border border-[var(--tg-border)] text-[10px] font-bold text-[var(--tg-text-secondary)] cursor-pointer"
                              >
                                {slot.kind === 'stable' ? 'Rotar' : 'Fijar'}
                              </button>
                            )}
                            <Badge
                              tone={
                                slot.kind === 'rotated'
                                  ? 'accent'
                                  : slot.kind === 'combined'
                                    ? 'info'
                                    : slot.kind === 'excluded'
                                      ? 'danger'
                                      : 'neutral'
                              }
                            >
                              {slot.kind === 'rotated' ? (
                                <RefreshCw className="h-2.5 w-2.5" />
                              ) : slot.kind === 'stable' ? (
                                <ShieldCheck className="h-2.5 w-2.5" />
                              ) : null}
                              {slot.kind === 'rotated'
                                ? 'Alternativo'
                                : slot.kind === 'combined'
                                  ? 'Combinado'
                                  : slot.kind === 'excluded'
                                    ? 'Excluido'
                                    : 'Fijo'}
                            </Badge>
                          </div>
                        </div>
                      );
                    })}
                  </Card>
                ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
