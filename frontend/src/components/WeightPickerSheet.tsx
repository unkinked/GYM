import React, { useEffect, useState } from 'react';
import { HelpCircle, Minus, Plus, RotateCcw } from 'lucide-react';
import type { Bar, Laterality, LoadType, WeightEntryMode, WeightScale, WeightUnit } from '@/types/api';
import { BottomSheet } from '@/design-system/BottomSheet';
import { Button } from '@/design-system/Button';
import { SegmentedControl } from '@/design-system/SegmentedControl';
import { gymRepo } from '@/repositories/gymRepo';
import { profileRepo } from '@/repositories/profileRepo';
import {
  calculateBarbellLoad,
  formatWeight,
  kgToLb,
  lbToKg,
  toKg,
  type PlateItem,
} from '@/utils/weights';
import { hapticLight } from '@/utils/haptics';
import { parseDecimal } from '@/utils/numbers';

export interface WeightSelectionResult {
  weightValue: number | null;
  weightUnit: WeightUnit;
  weightKg: number | null;
  loadType: LoadType;
  weightEntryMode: WeightEntryMode;
  machineLevel: number | null;
  bodyweightKg: number | null;
  assistKg: number | null;
  addedKg: number | null;
}

interface WeightPickerSheetProps {
  open: boolean;
  onClose: () => void;
  exerciseName: string;
  initialValue: number | null;
  initialUnit: WeightUnit;
  initialLoadType: LoadType;
  initialEntryMode: WeightEntryMode;
  laterality?: Laterality;
  initialMachineLevel?: number | null;
  /** Sirven para abrir la escala correcta: la de la máquina elegida o la última usada en el ejercicio. */
  exerciseId?: string;
  machineId?: string | null;
  onConfirm: (result: WeightSelectionResult) => void;
}

type PickerTab = 'direct' | 'machine' | 'barbell' | 'dumbbell' | 'bodyweight';

const PLATE_SVG_SPEC: Record<number, { color: string; height: number; width: number }> = {
  25: { color: '#FF5C65', height: 74, width: 12 },
  20: { color: '#4C8DFF', height: 68, width: 11 },
  15: { color: '#FFAD42', height: 58, width: 10 },
  10: { color: '#91D632', height: 50, width: 9 },
  5: { color: '#F7F8FA', height: 42, width: 8 },
  2.5: { color: '#9CA6AF', height: 34, width: 7 },
  1.25: { color: '#67727E', height: 28, width: 6 },
  45: { color: '#4C8DFF', height: 70, width: 11 },
  35: { color: '#FFAD42', height: 60, width: 10 },
};

const MAX_WEIGHT_KG = 1000;
const LB_DUMBBELLS = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100];
const KG_DUMBBELLS = [4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 36, 40];
/** El peso del pasador es el mismo dato aunque el ejercicio sea de polea: conservar su tipo mantiene el historial. */
const STACK_LOADS: LoadType[] = ['machine_weight', 'cable', 'smith', 'external'];
const lastScaleKey = (exerciseId: string) => `tg_last_scale_${exerciseId}`;

/** Peso escrito a mano: null = vacío, undefined = imposible. */
function readWeight(text: string, unit: WeightUnit): number | null | undefined {
  if (!text.trim()) return null;
  const n = parseDecimal(text);
  return n === null || n < 0 || toKg(n, unit) > MAX_WEIGHT_KG ? undefined : n;
}

function defaultTabForLoad(loadType: LoadType): PickerTab {
  if (loadType === 'barbell' || loadType === 'smith') return 'barbell';
  if (loadType === 'dumbbell') return 'dumbbell';
  if (loadType === 'machine_weight' || loadType === 'machine_level' || loadType === 'cable') {
    return 'machine';
  }
  if (loadType === 'bodyweight' || loadType === 'bodyweight_plus' || loadType === 'assisted') {
    return 'bodyweight';
  }
  return 'direct';
}

/**
 * Calcula combinación greedy de discos por lado a partir del peso total deseado.
 * Nunca suma la barra dos veces.
 */
function solvePlatesForTarget(
  targetTotal: number,
  barWeight: number,
  availablePlates: number[],
  unit: WeightUnit,
): PlateItem[] {
  const remainingPerSide = (targetTotal - barWeight) / 2;
  if (remainingPerSide <= 0.01) return [];
  const sorted = [...availablePlates].sort((a, b) => b - a);
  const result: PlateItem[] = [];
  let rem = remainingPerSide;

  for (const p of sorted) {
    while (rem + 0.001 >= p && result.length < 8) {
      result.push({ value: p, unit });
      rem -= p;
    }
  }
  return result;
}

export const WeightPickerSheet: React.FC<WeightPickerSheetProps> = ({
  open,
  onClose,
  exerciseName,
  initialValue,
  initialUnit,
  initialLoadType,
  initialEntryMode,
  laterality = 'bilateral',
  initialMachineLevel,
  exerciseId,
  machineId,
  onConfirm,
}) => {
  const [tab, setTab] = useState<PickerTab>(defaultTabForLoad(initialLoadType));
  const [unit, setUnit] = useState<WeightUnit>(initialUnit);
  const [directInput, setDirectInput] = useState(initialValue !== null ? String(initialValue) : '');

  const [scales, setScales] = useState<WeightScale[]>([]);
  const [selectedScaleId, setSelectedScaleId] = useState<string>('');
  const [bars, setBars] = useState<Bar[]>([]);
  const [rack, setRack] = useState<{ unit: WeightUnit; values: number[] }>({ unit: 'kg', values: KG_DUMBBELLS });
  const [bodyweightKg, setBodyweightKg] = useState<number | null>(null);

  // Estado calculadora SVG de barra
  const [selectedBarIndex, setSelectedBarIndex] = useState<number>(0);
  const [useBar, setUseBar] = useState(true);
  const [symmetric, setSymmetric] = useState(true);
  const [activeSide, setActiveSide] = useState<'left' | 'right'>('left');
  const [leftPlates, setLeftPlates] = useState<PlateItem[]>([]);
  const [rightPlates, setRightPlates] = useState<PlateItem[]>([]);
  const [targetTotalInput, setTargetTotalInput] = useState('');
  /** Los discos se calculan solos desde el peso escrito hasta que se tocan a mano. */
  const [platesFromTarget, setPlatesFromTarget] = useState(true);

  // Estado peso corporal / lastre / asistencia
  const [bwMode, setBwMode] = useState<'bodyweight' | 'bodyweight_plus' | 'assisted'>(
    initialLoadType === 'assisted'
      ? 'assisted'
      : initialLoadType === 'bodyweight_plus'
        ? 'bodyweight_plus'
        : 'bodyweight',
  );
  const [bwExtraInput, setBwExtraInput] = useState(
    initialValue !== null ? String(initialValue) : '0',
  );

  useEffect(() => {
    if (!open) return;
    setTab(defaultTabForLoad(initialLoadType));
    setUnit(initialUnit);
    setDirectInput(initialValue !== null ? String(initialValue) : '');
    setTargetTotalInput(initialValue !== null ? String(initialValue) : '');
    setPlatesFromTarget(true);
    setLeftPlates([]);
    setRightPlates([]);

    const loadGym = async () => {
      const [allScales, bs, savedRack, bw, machines] = await Promise.all([
        gymRepo.listWeightScales(),
        gymRepo.listBars(),
        gymRepo.getDumbbellRack(),
        profileRepo.getLatestWeightKg(),
        gymRepo.listMachines(),
      ]);
      // Primero las escalas de las máquinas de este ejercicio y, entre ellas, las de la unidad del usuario
      const own = new Set(machines.filter((m) => exerciseId && m.exerciseId === exerciseId).map((m) => m.weightScaleId));
      const rank = (x: WeightScale) => Number(own.has(x.id)) * 2 + Number(x.unit === initialUnit);
      const sc = [...allScales].sort((a, b) => rank(b) - rank(a));
      setScales(sc);
      const has = (id: string | null | undefined) => (id && sc.some((x) => x.id === id) ? id : undefined);
      setSelectedScaleId(
        has(machines.find((m) => m.id === machineId)?.weightScaleId) ??
          has(exerciseId && localStorage.getItem(lastScaleKey(exerciseId))) ??
          sc.find((x) => initialValue !== null && x.unit === initialUnit && x.values.includes(initialValue))?.id ??
          sc[0]?.id ??
          '',
      );
      setBars(bs);
      if (savedRack?.values.length) setRack({ unit: savedRack.unit, values: savedRack.values });
      setBodyweightKg(bw);
    };
    void loadGym();
  }, [open, initialLoadType, initialUnit, initialValue, exerciseId, machineId]);

  const activeScale = scales.find((s) => s.id === selectedScaleId) ?? scales[0] ?? null;
  const activeBar = useBar && bars[selectedBarIndex] ? bars[selectedBarIndex] : null;
  const barbellCalc = calculateBarbellLoad(
    activeBar ? { value: activeBar.weightValue, unit: activeBar.weightUnit } : null,
    leftPlates,
    symmetric ? undefined : rightPlates,
  );

  const stepAmount = unit === 'kg' ? 2.5 : 5;
  const plateOptions = unit === 'kg' ? [25, 20, 15, 10, 5, 2.5, 1.25] : [45, 35, 25, 10, 5, 2.5];

  const adjustDirect = (delta: number) => {
    void hapticLight();
    const cur = parseDecimal(directInput) ?? 0;
    const next = Math.max(0, Number((cur + delta).toFixed(2)));
    setDirectInput(String(next));
  };

  const target = readWeight(targetTotalInput, unit);

  useEffect(() => {
    if (!platesFromTarget) return;
    if (!target) {
      setLeftPlates([]);
      return;
    }
    const barValInUnit = activeBar
      ? activeBar.weightUnit === unit
        ? activeBar.weightValue
        : unit === 'kg'
          ? lbToKg(activeBar.weightValue)
          : kgToLb(activeBar.weightValue)
      : 0;
    setSymmetric(true);
    setLeftPlates(solvePlatesForTarget(target, barValInUnit, plateOptions, unit));
    setRightPlates([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platesFromTarget, target, unit, activeBar?.id]);

  const barbellTotal = Number((unit === 'kg' ? barbellCalc.totalKg : barbellCalc.totalLb).toFixed(2));
  const barbellMessage = !platesFromTarget || target === null
    ? null
    : target === undefined
      ? `Escribe un peso entre 0 y ${unit === 'kg' ? MAX_WEIGHT_KG : Math.floor(kgToLb(MAX_WEIGHT_KG))} ${unit}.`
      : Math.abs(barbellTotal - target) > 0.05
        ? target < barbellTotal
          ? `La barra sola ya pesa ${formatWeight(barbellTotal)} ${unit}. Elige otra barra o «Sin barra».`
          : `Con estos discos no se llega a ${formatWeight(target)} ${unit}: lo más cercano es ${formatWeight(barbellTotal)} ${unit}.`
        : null;

  const changeUnit = (next: WeightUnit) => {
    if (next === unit) return;
    const convert = (text: string) => {
      const n = readWeight(text, unit);
      return n ? formatWeight(next === 'kg' ? lbToKg(n) : kgToLb(n), 2) : text;
    };
    setDirectInput(convert);
    setTargetTotalInput(convert);
    setBwExtraInput(convert);
    setUnit(next);
  };

  const handleConfirmDirect = () => {
    const valid = readWeight(directInput, unit);
    if (valid === undefined) return;
    onConfirm({
      weightValue: valid,
      weightUnit: unit,
      weightKg: valid !== null ? toKg(valid, unit) : null,
      loadType: initialLoadType === 'unknown' ? 'external' : initialLoadType === 'machine_level' ? 'machine_weight' : initialLoadType,
      weightEntryMode: initialEntryMode,
      machineLevel: null,
      bodyweightKg,
      assistKg: null,
      addedKg: null,
    });
    onClose();
  };

  const handlePickScaleValue = (val: number) => {
    if (!activeScale) return;
    void hapticLight();
    if (exerciseId) localStorage.setItem(lastScaleKey(exerciseId), activeScale.id);
    if (activeScale.unit === 'level') {
      onConfirm({
        weightValue: null,
        weightUnit: unit,
        weightKg: null,
        loadType: 'machine_level',
        weightEntryMode: 'total',
        machineLevel: val,
        bodyweightKg,
        assistKg: null,
        addedKg: null,
      });
    } else {
      onConfirm({
        weightValue: val,
        weightUnit: activeScale.unit,
        weightKg: toKg(val, activeScale.unit),
        loadType: STACK_LOADS.includes(initialLoadType) ? initialLoadType : 'machine_weight',
        weightEntryMode: STACK_LOADS.includes(initialLoadType) ? initialEntryMode : 'total',
        machineLevel: null,
        bodyweightKg,
        assistKg: null,
        addedKg: null,
      });
    }
    onClose();
  };

  const handlePickDumbbell = (val: number) => {
    void hapticLight();
    onConfirm({
      weightValue: val,
      weightUnit: unit,
      weightKg: toKg(val, unit),
      loadType: 'dumbbell',
      weightEntryMode: 'per_hand',
      machineLevel: null,
      bodyweightKg,
      assistKg: null,
      addedKg: null,
    });
    onClose();
  };

  const handleAddPlate = (value: number) => {
    void hapticLight();
    editPlatesByHand();
    const plate: PlateItem = { value, unit };
    if (symmetric || activeSide === 'left') {
      setLeftPlates((prev) => [...prev, plate]);
    } else {
      setRightPlates((prev) => [...prev, plate]);
    }
  };

  const editPlatesByHand = () => {
    setPlatesFromTarget(false);
    setTargetTotalInput('');
  };

  const handleRemoveLastPlate = () => {
    void hapticLight();
    editPlatesByHand();
    if (symmetric || activeSide === 'left') {
      setLeftPlates((prev) => prev.slice(0, -1));
    } else {
      setRightPlates((prev) => prev.slice(0, -1));
    }
  };

  const handleConfirmBarbell = () => {
    onConfirm({
      weightValue: barbellTotal,
      weightUnit: unit,
      weightKg: barbellCalc.totalKg,
      loadType: initialLoadType === 'smith' ? 'smith' : 'barbell',
      weightEntryMode: 'total',
      machineLevel: null,
      bodyweightKg,
      assistKg: null,
      addedKg: null,
    });
    onClose();
  };

  const handleConfirmBodyweight = () => {
    const extra = bwMode === 'bodyweight' ? 0 : readWeight(bwExtraInput, unit) ?? 0;
    const extraKg = toKg(extra, unit);
    onConfirm({
      weightValue: bwMode === 'bodyweight' ? 0 : extra,
      weightUnit: unit,
      weightKg: bwMode === 'bodyweight' ? (bodyweightKg ?? 0) : extraKg,
      loadType: bwMode,
      weightEntryMode: 'total',
      machineLevel: null,
      bodyweightKg,
      assistKg: bwMode === 'assisted' ? extraKg : null,
      addedKg: bwMode === 'bodyweight_plus' ? extraKg : null,
    });
    onClose();
  };

  const handleUnknownWeight = () => {
    onConfirm({
      weightValue: null,
      weightUnit: unit,
      weightKg: null,
      loadType: 'unknown',
      weightEntryMode: 'total',
      machineLevel: initialMachineLevel ?? null,
      bodyweightKg,
      assistKg: null,
      addedKg: null,
    });
    onClose();
  };

  const parsedDirect = readWeight(directInput, unit) ?? 0;
  const directError = readWeight(directInput, unit) === undefined;
  const directValid = directInput.trim() !== '' && !directError;
  const dumbbellValues = rack.unit === unit ? rack.values : unit === 'lb' ? LB_DUMBBELLS : KG_DUMBBELLS;
  const rightSideDisplay = symmetric ? leftPlates : rightPlates;

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Selector interactivo de peso"
      subtitle={exerciseName}
      tall
    >
      <div className="space-y-4">
        {/* Modos de carga */}
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {(
            [
              ['machine', 'Placas máquina'],
              ['barbell', 'Barra SVG'],
              ['dumbbell', 'Mancuernas'],
              ['direct', 'Directo'],
              ['bodyweight', 'Corporal'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3.5 py-1.5 rounded-full text-[12px] font-bold border whitespace-nowrap cursor-pointer transition-colors ${
                tab === id
                  ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)] border-[var(--tg-accent)]'
                  : 'bg-[var(--tg-surface-2)] text-[var(--tg-text-secondary)] border-[var(--tg-border)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* MODO PLACAS DE MÁQUINA (estilo torre real con pin activo) */}
        {tab === 'machine' && (
          <div className="space-y-3">
            {scales.length > 0 && (
              <select
                value={selectedScaleId}
                onChange={(e) => setSelectedScaleId(e.target.value)}
                className="w-full h-11 rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] px-3 text-[13px] font-semibold text-[var(--tg-text)]"
              >
                {scales.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {sc.name}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setTab('direct')}
              className="w-full min-h-11 text-left text-[12px] text-[var(--tg-text-secondary)] cursor-pointer"
            >
              ¿No está tu peso? <span className="font-bold text-[var(--tg-accent)]">Escríbelo aquí</span> o crea la escala
              de tu máquina en Mi gimnasio.
            </button>

            {activeScale && (
              <div className="space-y-1.5 max-h-[48dvh] overflow-y-auto pr-0.5">
                {activeScale.values.map((v) => {
                  const isLevel = activeScale.unit === 'level';
                  const secondary = isLevel
                    ? 'Nivel numérico'
                    : activeScale.unit === 'lb'
                      ? `${formatWeight(lbToKg(v), 2)} KG`
                      : `${formatWeight(kgToLb(v), 1)} LB`;
                  const isSelected =
                    (isLevel && initialMachineLevel === v) ||
                    (!isLevel && initialValue === v && initialUnit === activeScale.unit);

                  return (
                    <button
                      key={v}
                      type="button"
                      onClick={() => handlePickScaleValue(v)}
                      className={`w-full flex items-center justify-between px-4 py-3 rounded-[13px] border transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)] border-[var(--tg-accent)] shadow-[var(--tg-shadow-accent)]'
                          : 'bg-[var(--tg-surface-2)] text-[var(--tg-text)] border-[var(--tg-border)] hover:border-[var(--tg-accent-border)]'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className={`h-3 w-3 rounded-full border-2 ${
                            isSelected
                              ? 'bg-[#080A0C] border-[#080A0C]'
                              : 'bg-[#080A0C] border-[var(--tg-border)]'
                          }`}
                        />
                        <span className="font-display text-[17px] font-bold tabular-nums">
                          {isLevel ? `NIVEL ${v}` : `${v} ${activeScale.unit.toUpperCase()}`}
                        </span>
                      </div>
                      <span
                        className={`text-[13px] font-bold tabular-nums ${
                          isSelected ? 'opacity-85' : 'text-[var(--tg-text-secondary)]'
                        }`}
                      >
                        {secondary}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* MODO CALCULADORA VISUAL SVG DE BARRA Y DISCOS */}
        {tab === 'barbell' && (
          <div className="space-y-3.5">
            {/* Calcular combinación desde peso total deseado */}
            <div className="space-y-1.5">
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label={`Peso total deseado (${unit})`}
                  placeholder={`Peso total deseado (${unit})`}
                  value={targetTotalInput}
                  onChange={(e) => {
                    setTargetTotalInput(e.target.value);
                    setPlatesFromTarget(true);
                  }}
                  className="w-full h-11 rounded-[11px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] px-3 text-[13px] font-bold text-[var(--tg-text)] tabular-nums focus:outline-none focus:border-[var(--tg-accent)]"
                />
              {barbellMessage && <p role="alert" className="text-[12px] text-[#FFAD42]">{barbellMessage}</p>}
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setUseBar((v) => !v)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                    useBar
                      ? 'bg-[var(--tg-accent-soft)] border-[var(--tg-accent-border)] text-[var(--tg-accent)]'
                      : 'bg-[var(--tg-surface-2)] border-[var(--tg-border)] text-[var(--tg-text-secondary)]'
                  }`}
                >
                  {useBar ? 'Con barra' : 'Sin barra'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    editPlatesByHand();
                    setSymmetric((v) => !v);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                    symmetric
                      ? 'bg-[var(--tg-surface-2)] border-[var(--tg-border)] text-[var(--tg-text)]'
                      : 'bg-[#FFAD42]/15 border-[#FFAD42] text-[#FFAD42]'
                  }`}
                >
                  {symmetric ? 'Simétrica' : 'Asimétrica'}
                </button>
              </div>
              <div className="flex gap-1">
                {(['kg', 'lb'] as const).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => changeUnit(u)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                      unit === u
                        ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)]'
                        : 'bg-[var(--tg-surface-2)] text-[var(--tg-text-secondary)]'
                    }`}
                  >
                    {u.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            {useBar && bars.length > 0 && (
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {bars.map((b, i) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setSelectedBarIndex(i)}
                    className={`px-3 py-1.5 rounded-[10px] text-[12px] font-bold border whitespace-nowrap cursor-pointer ${
                      selectedBarIndex === i
                        ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)] border-[var(--tg-accent)]'
                        : 'bg-[var(--tg-surface-2)] text-[var(--tg-text-secondary)] border-[var(--tg-border)]'
                    }`}
                  >
                    {b.name}
                  </button>
                ))}
              </div>
            )}

            {/* SVG Interactivo de la barra con discos a ambos lados */}
            <div className="rounded-[18px] bg-[#080A0C] border border-[var(--tg-border)] p-4">
              <div className="text-center mb-2">
                <div className="font-display text-[34px] font-bold text-[var(--tg-accent)] tabular-nums leading-none">
                  {formatWeight(barbellCalc.totalKg, 2)} kg
                </div>
                <div className="text-[11.5px] font-semibold text-[var(--tg-text-secondary)] tabular-nums mt-1">
                  {formatWeight(barbellCalc.totalLb, 1)} lb · Barra {formatWeight(barbellCalc.barKg, 1)} kg +{' '}
                  {formatWeight(barbellCalc.leftPlatesKg, 2)} kg/lado
                </div>
              </div>

              <svg viewBox="0 0 340 90" className="w-full h-[88px]" fill="none" aria-label="Diagrama visual de barra y discos">
                {/* Eje principal de acero */}
                <rect x="12" y="41" width="316" height="8" rx="4" fill="#67727E" />
                {/* Topes interiores */}
                <rect x="108" y="34" width="6" height="22" rx="2" fill="#9CA6AF" />
                <rect x="226" y="34" width="6" height="22" rx="2" fill="#9CA6AF" />
                {/* Moleteado central */}
                <rect x="130" y="40" width="80" height="10" rx="2" fill="#9CA6AF" fillOpacity="0.45" />

                {/* Discos lado izquierdo */}
                {leftPlates.map((p, i) => {
                  const spec = PLATE_SVG_SPEC[p.value] ?? { color: '#C4FF43', height: 48, width: 9 };
                  const x = 104 - (i + 1) * (spec.width + 2);
                  return (
                    <rect
                      key={`l-${i}`}
                      x={Math.max(14, x)}
                      y={45 - spec.height / 2}
                      width={spec.width}
                      height={spec.height}
                      rx="3"
                      fill={spec.color}
                      stroke="#080A0C"
                      strokeWidth="1.2"
                    />
                  );
                })}

                {/* Discos lado derecho */}
                {rightSideDisplay.map((p, i) => {
                  const spec = PLATE_SVG_SPEC[p.value] ?? { color: '#C4FF43', height: 48, width: 9 };
                  const x = 234 + i * (spec.width + 2);
                  return (
                    <rect
                      key={`r-${i}`}
                      x={Math.min(314, x)}
                      y={45 - spec.height / 2}
                      width={spec.width}
                      height={spec.height}
                      rx="3"
                      fill={spec.color}
                      stroke="#080A0C"
                      strokeWidth="1.2"
                    />
                  );
                })}
              </svg>

              {!symmetric && (
                <div className="mt-2">
                  <SegmentedControl
                    value={activeSide}
                    onChange={setActiveSide}
                    options={[
                      { value: 'left', label: `Izquierda (${leftPlates.length})` },
                      { value: 'right', label: `Derecha (${rightPlates.length})` },
                    ]}
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-4 gap-2">
              {plateOptions.map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => handleAddPlate(val)}
                  className="py-2.5 rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] active:scale-95 text-[13.5px] font-extrabold text-[var(--tg-text)] tabular-nums cursor-pointer"
                >
                  +{val}
                </button>
              ))}
              <button
                type="button"
                onClick={handleRemoveLastPlate}
                className="py-2.5 rounded-[12px] bg-[#FF5C65]/15 border border-[#FF5C65]/35 text-[12px] font-bold text-[#FF5C65] flex items-center justify-center gap-1 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Quitar</span>
              </button>
            </div>

            <Button fullWidth size="lg" disabled={platesFromTarget && target === undefined} onClick={handleConfirmBarbell}>
              Usar {formatWeight(barbellTotal, 2)} {unit}
            </Button>
          </div>
        )}

        {/* MODO MANCUERNAS */}
        {tab === 'dumbbell' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] text-[var(--tg-text-secondary)]">
                Peso por mano {laterality === 'bilateral' ? '(y carga combinada)' : '(unilateral)'}
              </span>
              <div className="flex gap-1">
                {(['kg', 'lb'] as const).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => changeUnit(u)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                      unit === u
                        ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)]'
                        : 'bg-[var(--tg-surface-2)] text-[var(--tg-text-secondary)]'
                    }`}
                  >
                    {u.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 max-h-[45dvh] overflow-y-auto">
              {dumbbellValues.map((v) => {
                const selected = initialValue === v && initialUnit === unit;
                return (
                  <button
                    key={v}
                    type="button"
                    onClick={() => handlePickDumbbell(v)}
                    className={`p-3 rounded-[14px] border text-center cursor-pointer transition-all ${
                      selected
                        ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)] border-[var(--tg-accent)]'
                        : 'bg-[var(--tg-surface-2)] text-[var(--tg-text)] border-[var(--tg-border)]'
                    }`}
                  >
                    <div className="font-display text-[17px] font-bold tabular-nums">
                      {v} {unit}
                    </div>
                    <div
                      className={`text-[10px] font-semibold tabular-nums ${
                        selected ? 'opacity-80' : 'text-[var(--tg-text-secondary)]'
                      }`}
                    >
                      {laterality === 'bilateral' ? `Total ${v * 2} ${unit}` : 'Por mano'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* MODO DIRECTO */}
        {tab === 'direct' && (
          <div className="space-y-4">
            <SegmentedControl
              value={unit}
              onChange={changeUnit}
              options={[
                { value: 'kg', label: 'Kilogramos (kg)' },
                { value: 'lb', label: 'Libras (lb)' },
              ]}
            />

            <div className="rounded-[18px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] p-4 flex flex-col items-center">
              <div className="flex items-center gap-3 w-full">
                <button
                  type="button"
                  onClick={() => adjustDirect(-stepAmount)}
                  className="h-12 w-12 rounded-[14px] bg-[var(--tg-surface)] border border-[var(--tg-border)] flex items-center justify-center text-[var(--tg-text)] active:scale-95 cursor-pointer shrink-0"
                  aria-label="Restar peso"
                >
                  <Minus className="h-5 w-5" />
                </button>
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label={`Peso (${unit})`}
                  value={directInput}
                  onChange={(e) => setDirectInput(e.target.value)}
                  placeholder="0"
                  className="w-full text-center bg-transparent font-display text-[38px] font-bold text-[var(--tg-text)] tabular-nums focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => adjustDirect(stepAmount)}
                  className="h-12 w-12 rounded-[14px] bg-[var(--tg-surface)] border border-[var(--tg-border)] flex items-center justify-center text-[var(--tg-text)] active:scale-95 cursor-pointer shrink-0"
                  aria-label="Sumar peso"
                >
                  <Plus className="h-5 w-5" />
                </button>
              </div>
              <div className="text-[13px] font-bold text-[var(--tg-accent)] tabular-nums mt-1">
                {directValid
                  ? unit === 'kg'
                    ? `${formatWeight(parsedDirect)} kg = ${formatWeight(kgToLb(parsedDirect), 2)} lb`
                    : `${formatWeight(parsedDirect)} lb = ${formatWeight(lbToKg(parsedDirect), 2)} kg`
                  : directError
                    ? 'Ese peso no es posible. Revisa el número.'
                    : 'Introduce un peso o ajusta con +/-'}
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {[-5, -1, 1, 5].map((delta) => (
                <button
                  key={delta}
                  type="button"
                  onClick={() => adjustDirect(delta)}
                  className="py-2.5 rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] text-[13px] font-bold text-[var(--tg-text)] tabular-nums cursor-pointer"
                >
                  {delta > 0 ? `+${delta}` : delta} {unit}
                </button>
              ))}
            </div>

            <div className="flex gap-2">
              <Button variant="ghost" onClick={handleUnknownWeight}>
                <HelpCircle className="h-4 w-4" />
                <span>Desconocido</span>
              </Button>
              <Button fullWidth size="lg" disabled={directError} onClick={handleConfirmDirect}>
                Aplicar peso
              </Button>
            </div>
          </div>
        )}

        {/* MODO CORPORAL / LASTRE / ASISTIDO */}
        {tab === 'bodyweight' && (
          <div className="space-y-4">
            <SegmentedControl
              value={bwMode}
              onChange={setBwMode}
              options={[
                { value: 'bodyweight', label: 'Corporal' },
                { value: 'bodyweight_plus', label: 'Lastre' },
                { value: 'assisted', label: 'Asistido' },
              ]}
            />

            <div className="rounded-[14px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] p-3.5 text-[13px] text-[var(--tg-text-secondary)]">
              Peso corporal registrado:{' '}
              <strong className="text-[var(--tg-text)] tabular-nums">
                {bodyweightKg !== null ? `${formatWeight(bodyweightKg, 1)} kg` : 'Sin registrar aún'}
              </strong>
            </div>

            {bwMode !== 'bodyweight' && (
              <div className="space-y-2">
                <label className="text-[13px] font-semibold text-[var(--tg-text)]">
                  {bwMode === 'bodyweight_plus' ? `Lastre añadido (${unit})` : `Asistencia (${unit})`}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label={bwMode === 'bodyweight_plus' ? 'Lastre' : 'Asistencia'}
                  value={bwExtraInput}
                  onChange={(e) => setBwExtraInput(e.target.value)}
                  className="w-full h-12 rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] px-4 font-display text-[22px] font-bold text-[var(--tg-text)] tabular-nums"
                />
              </div>
            )}

            <Button
              fullWidth
              size="lg"
              disabled={bwMode !== 'bodyweight' && readWeight(bwExtraInput, unit) === undefined}
              onClick={handleConfirmBodyweight}
            >
              Confirmar carga
            </Button>
          </div>
        )}
      </div>
    </BottomSheet>
  );
};
