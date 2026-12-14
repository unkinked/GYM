import React, { useEffect, useState } from 'react';
import { Calculator, HelpCircle, Minus, Plus, RotateCcw } from 'lucide-react';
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
  onConfirm,
}) => {
  const [tab, setTab] = useState<PickerTab>(defaultTabForLoad(initialLoadType));
  const [unit, setUnit] = useState<WeightUnit>(initialUnit);
  const [directInput, setDirectInput] = useState(initialValue !== null ? String(initialValue) : '');

  const [scales, setScales] = useState<WeightScale[]>([]);
  const [selectedScaleId, setSelectedScaleId] = useState<string>('');
  const [bars, setBars] = useState<Bar[]>([]);
  const [dumbbellValues, setDumbbellValues] = useState<number[]>([
    4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 36, 40,
  ]);
  const [bodyweightKg, setBodyweightKg] = useState<number | null>(null);

  // Estado calculadora SVG de barra
  const [selectedBarIndex, setSelectedBarIndex] = useState<number>(0);
  const [useBar, setUseBar] = useState(true);
  const [symmetric, setSymmetric] = useState(true);
  const [activeSide, setActiveSide] = useState<'left' | 'right'>('left');
  const [leftPlates, setLeftPlates] = useState<PlateItem[]>([]);
  const [rightPlates, setRightPlates] = useState<PlateItem[]>([]);
  const [targetTotalInput, setTargetTotalInput] = useState('');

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
    setLeftPlates([]);
    setRightPlates([]);

    const loadGym = async () => {
      const [sc, bs, rack, bw] = await Promise.all([
        gymRepo.listWeightScales(),
        gymRepo.listBars(),
        gymRepo.getDumbbellRack(),
        profileRepo.getLatestWeightKg(),
      ]);
      setScales(sc);
      if (sc[0]) setSelectedScaleId((prev) => prev || sc[0].id);
      setBars(bs);
      if (rack?.values.length) setDumbbellValues(rack.values);
      setBodyweightKg(bw);
    };
    void loadGym();
  }, [open, initialLoadType, initialUnit, initialValue]);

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
    const cur = Number(directInput) || 0;
    const next = Math.max(0, Number((cur + delta).toFixed(2)));
    setDirectInput(String(next));
  };

  const handleComputeFromTarget = () => {
    const desired = Number(targetTotalInput);
    if (!Number.isFinite(desired) || desired <= 0) return;
    const barValInUnit = activeBar
      ? activeBar.weightUnit === unit
        ? activeBar.weightValue
        : unit === 'kg'
          ? lbToKg(activeBar.weightValue)
          : kgToLb(activeBar.weightValue)
      : 0;
    const solved = solvePlatesForTarget(desired, barValInUnit, plateOptions, unit);
    setSymmetric(true);
    setLeftPlates(solved);
    setRightPlates([]);
    void hapticLight();
  };

  const handleConfirmDirect = () => {
    const val = directInput.trim() === '' ? null : Number(directInput);
    const valid = val !== null && Number.isFinite(val) ? val : null;
    onConfirm({
      weightValue: valid,
      weightUnit: unit,
      weightKg: valid !== null ? toKg(valid, unit) : null,
      loadType: initialLoadType === 'unknown' ? 'external' : initialLoadType,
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
        loadType: 'machine_weight',
        weightEntryMode: 'total',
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
    const plate: PlateItem = { value, unit };
    if (symmetric || activeSide === 'left') {
      setLeftPlates((prev) => [...prev, plate]);
    } else {
      setRightPlates((prev) => [...prev, plate]);
    }
  };

  const handleRemoveLastPlate = () => {
    void hapticLight();
    if (symmetric || activeSide === 'left') {
      setLeftPlates((prev) => prev.slice(0, -1));
    } else {
      setRightPlates((prev) => prev.slice(0, -1));
    }
  };

  const handleConfirmBarbell = () => {
    const valInUnit = unit === 'kg' ? barbellCalc.totalKg : barbellCalc.totalLb;
    onConfirm({
      weightValue: Number(valInUnit.toFixed(2)),
      weightUnit: unit,
      weightKg: barbellCalc.totalKg,
      loadType: 'barbell',
      weightEntryMode: 'total',
      machineLevel: null,
      bodyweightKg,
      assistKg: null,
      addedKg: null,
    });
    onClose();
  };

  const handleConfirmBodyweight = () => {
    const extra = Number(bwExtraInput) || 0;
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

  const parsedDirect = Number(directInput);
  const directValid = directInput.trim() !== '' && Number.isFinite(parsedDirect);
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
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <input
                  type="number"
                  inputMode="decimal"
                  placeholder={`Peso total deseado (${unit})`}
                  value={targetTotalInput}
                  onChange={(e) => setTargetTotalInput(e.target.value)}
                  className="w-full h-10 rounded-[11px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] px-3 text-[13px] font-bold text-[var(--tg-text)] tabular-nums focus:outline-none focus:border-[var(--tg-accent)]"
                />
              </div>
              <Button variant="secondary" size="sm" onClick={handleComputeFromTarget}>
                <Calculator className="h-3.5 w-3.5 text-[var(--tg-accent)]" />
                <span>Calcular discos</span>
              </Button>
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
                  onClick={() => setSymmetric((v) => !v)}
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
                    onClick={() => setUnit(u)}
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

            <Button fullWidth size="lg" onClick={handleConfirmBarbell}>
              Usar {formatWeight(unit === 'kg' ? barbellCalc.totalKg : barbellCalc.totalLb, 2)} {unit}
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
                    onClick={() => setUnit(u)}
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
              onChange={(nextUnit) => {
                if (directValid && nextUnit !== unit) {
                  const converted = nextUnit === 'kg' ? lbToKg(parsedDirect) : kgToLb(parsedDirect);
                  setDirectInput(formatWeight(converted, 2));
                }
                setUnit(nextUnit);
              }}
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
                  type="number"
                  inputMode="decimal"
                  step="any"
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
              <Button fullWidth size="lg" onClick={handleConfirmDirect}>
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
                  type="number"
                  inputMode="decimal"
                  value={bwExtraInput}
                  onChange={(e) => setBwExtraInput(e.target.value)}
                  className="w-full h-12 rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] px-4 font-display text-[22px] font-bold text-[var(--tg-text)] tabular-nums"
                />
              </div>
            )}

            <Button fullWidth size="lg" onClick={handleConfirmBodyweight}>
              Confirmar carga
            </Button>
          </div>
        )}
      </div>
    </BottomSheet>
  );
};
