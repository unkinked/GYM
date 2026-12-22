import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Dumbbell,
  Layers,
  Plus,
  Settings2,
  Trash2,
} from 'lucide-react';
import type { Bar, Exercise, Machine, Plate, WeightScale, WeightUnit } from '@/types/api';
import type { LocalDumbbellRack, LocalGymAccessory, LocalMachinePhoto } from '@/types/app';
import { Badge } from '@/design-system/Badge';
import { useConfirm } from '@/components/useConfirm';
import { BottomSheet } from '@/design-system/BottomSheet';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { Input } from '@/design-system/Input';
import { SegmentedControl } from '@/design-system/SegmentedControl';
import { catalogRepo } from '@/repositories/catalogRepo';
import { gymRepo } from '@/repositories/gymRepo';
import { useAppStore } from '@/state/useAppStore';
import { parseDecimal, parseScaleValues, SCALE_RULE_HINT } from '@/utils/numbers';
import { formatWeight, lbToKg } from '@/utils/weights';

type GymTab = 'machines' | 'scales' | 'freeweights' | 'accessories';

export const MyGymScreen: React.FC = () => {
  const { popSubView, showToast, bumpDataVersion } = useAppStore();
  const [tab, setTab] = useState<GymTab>('machines');
  const { ask, dialog } = useConfirm();

  const [machines, setMachines] = useState<Machine[]>([]);
  const [scales, setScales] = useState<WeightScale[]>([]);
  const [bars, setBars] = useState<Bar[]>([]);
  const [plates, setPlates] = useState<Plate[]>([]);
  const [rack, setRack] = useState<LocalDumbbellRack | null>(null);
  const [accessories, setAccessories] = useState<LocalGymAccessory[]>([]);
  const [photos, setPhotos] = useState<LocalMachinePhoto[]>([]);
  const [exercises, setExercises] = useState<Exercise[]>([]);

  // Modal nueva máquina
  const [machineOpen, setMachineOpen] = useState(false);
  const [mName, setMName] = useState('');
  const [mKind, setMKind] = useState('weight_stack');
  const [mScaleId, setMScaleId] = useState('');
  const [mExerciseId, setMExerciseId] = useState('');
  const [mNotes, setMNotes] = useState('');

  // Modal nueva escala compartida
  const [scaleOpen, setScaleOpen] = useState(false);
  const [scName, setScName] = useState('');
  const [scUnit, setScUnit] = useState<WeightUnit | 'level'>('lb');
  const [scValuesStr, setScValuesStr] = useState('55 70 85 100 115 130 145 160');

  // Modal nueva barra
  const [barOpen, setBarOpen] = useState(false);
  const [bName, setBName] = useState('');
  const [bWeight, setBWeight] = useState('20');
  const [bUnit, setBUnit] = useState<WeightUnit>('kg');

  // Modal nuevo accesorio
  const [accOpen, setAccOpen] = useState(false);
  const [aName, setAName] = useState('');
  const [aCat, setACat] = useState<LocalGymAccessory['category']>('agarre');
  const [aNotes, setANotes] = useState('');

  const load = async () => {
    const [ms, sc, bs, ps, rk, acs, phs, exs] = await Promise.all([
      gymRepo.listMachines(),
      gymRepo.listWeightScales(),
      gymRepo.listBars(),
      gymRepo.listPlates(),
      gymRepo.getDumbbellRack(),
      gymRepo.listAccessories(),
      gymRepo.listMachinePhotos(),
      catalogRepo.listExercises(),
    ]);
    setMachines(ms);
    setScales(sc);
    setBars(bs);
    setPlates(ps);
    setRack(rk);
    setAccessories(acs);
    setPhotos(phs);
    setExercises(exs);
    if (!mScaleId && sc[0]) setMScaleId(sc[0].id);
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scaleMap = new Map(scales.map((s) => [s.id, s]));
  const exMap = new Map(exercises.map((e) => [e.id, e]));

  const handleSaveMachine = async () => {
    if (!mName.trim()) return;
    await gymRepo.saveMachine({
      gymId: null,
      name: mName.trim(),
      exerciseId: mExerciseId || null,
      equipmentId: null,
      kind: mKind,
      weightScaleId: mScaleId || null,
      startingResistanceKg: null,
      resistanceVerified: false,
      notes: mNotes.trim() || null,
    });
    setMachineOpen(false);
    setMName('');
    setMNotes('');
    bumpDataVersion();
    await load();
    showToast('Máquina guardada en Mi gimnasio.', 'success');
  };

  const parsedScale = parseScaleValues(scValuesStr);
  const scaleError =
    parsedScale.values.length === 0
      ? 'Escribe al menos un peso.'
      : parsedScale.unit === 'mixed'
        ? 'El texto mezcla kg y lb: usa una sola unidad por escala.'
        : parsedScale.unit && scUnit !== 'level' && parsedScale.unit !== scUnit
          ? `El texto está en ${parsedScale.unit}, pero la escala está marcada en ${scUnit}.`
          : null;

  const handleSaveScale = async () => {
    if (!scName.trim() || scaleError) return;
    await gymRepo.saveWeightScale({
      name: scName.trim(),
      unit: scUnit,
      values: parsedScale.values,
      secondaryUnit: scUnit === 'lb' ? 'kg' : scUnit === 'kg' ? 'lb' : null,
    });
    setScaleOpen(false);
    setScName('');
    bumpDataVersion();
    await load();
    showToast(
      parsedScale.ignored.length
        ? `Escala guardada con ${parsedScale.values.length} valores. No se entendió: ${parsedScale.ignored.join(', ')}.`
        : `Escala guardada con ${parsedScale.values.length} valores.`,
      parsedScale.ignored.length ? 'warning' : 'success',
    );
  };

  const handleAttachStackPhoto = (machineId: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        await gymRepo.saveMachinePhoto(
          machineId,
          reader.result,
          'Foto de torre almacenada localmente; arquitectura lista para OCR local futuro.',
        );
        await load();
        showToast('Foto de torre de pesos asociada.', 'success');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveBar = async () => {
    const val = parseDecimal(bWeight);
    if (!bName.trim()) return;
    if (val === null || val <= 0) {
      showToast('Escribe el peso de la barra (por ejemplo 20 o 7,5).', 'warning');
      return;
    }
    await gymRepo.saveBar({ name: bName.trim(), weightValue: val, weightUnit: bUnit });
    setBarOpen(false);
    setBName('');
    await load();
    showToast('Barra añadida.', 'success');
  };

  const handleSaveAccessory = async () => {
    if (!aName.trim()) return;
    await gymRepo.saveAccessory({ name: aName.trim(), category: aCat, notes: aNotes.trim() || null });
    setAccOpen(false);
    setAName('');
    setANotes('');
    await load();
    showToast('Accesorio guardado.', 'success');
  };

  return (
    <div className="px-4 pt-safe pb-nav space-y-4 animate-tg-fade">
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
            <h1 className="text-[20px] font-black text-[#F5F7FA]">Mi gimnasio</h1>
            <p className="text-[11px] text-[#98A2B3]">Máquinas, escalas compartidas, barras y ajustes</p>
          </div>
        </div>
      </header>

      <SegmentedControl
        value={tab}
        onChange={setTab}
        options={[
          { value: 'machines', label: 'Máquinas' },
          { value: 'scales', label: 'Escalas' },
          { value: 'freeweights', label: 'Barras/Disc.' },
          { value: 'accessories', label: 'Extras' },
        ]}
      />

      {/* ---------------- MÁQUINAS ---------------- */}
      {tab === 'machines' && (
        <div className="space-y-3">
          <Button fullWidth onClick={() => setMachineOpen(true)}>
            <Plus className="h-4 w-4" />
            <span>Añadir máquina o torre</span>
          </Button>

          {machines.map((m) => {
            const sc = m.weightScaleId ? scaleMap.get(m.weightScaleId) : undefined;
            const mPhotos = photos.filter((p) => p.machineId === m.id);
            return (
              <Card key={m.id} className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-[15px] font-bold text-[#F5F7FA]">{m.name}</h3>
                    <div className="flex items-center gap-1.5 flex-wrap mt-1">
                      <Badge tone="neutral">{m.kind}</Badge>
                      {sc && <Badge tone="accent">{sc.name}</Badge>}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      ask({
                        title: `¿Eliminar "${m.name}"?`,
                        description: 'Se quitará de Mi gimnasio. Las series que registraste con ella se conservan.',
                        onConfirm: async () => {
                          await gymRepo.deleteMachine(m.id);
                          bumpDataVersion();
                          await load();
                        },
                      })
                    }
                    className="h-11 w-11 -mt-2 -mr-2 shrink-0 flex items-center justify-center text-[#667085] hover:text-[#FF626D] cursor-pointer"
                    aria-label="Eliminar máquina"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                {m.exerciseId && (
                  <div className="text-[12px] text-[#98A2B3]">
                    Ejercicio vinculado:{' '}
                    <strong className="text-[#F5F7FA]">{exMap.get(m.exerciseId)?.name}</strong>
                  </div>
                )}

                {m.notes && (
                  <div className="rounded-[10px] bg-[#1D2126] px-3 py-2 text-[12px] text-[#98A2B3]">
                    <Settings2 className="h-3.5 w-3.5 inline mr-1.5 text-[#C2FF47]" />
                    {m.notes}
                  </div>
                )}

                {/* Fotografía de la torre de pesos (referencia visual sin OCR simulado) */}
                <div className="flex items-center justify-between pt-1">
                  <label className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--tg-accent)] cursor-pointer">
                    <Camera className="h-4 w-4" />
                    <span>Asociar foto de referencia</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleAttachStackPhoto(m.id, e)}
                    />
                  </label>
                  <span className="text-[10.5px] text-[var(--tg-text-muted)]">
                    Solo registro manual
                  </span>
                </div>

                {mPhotos.length > 0 && (
                  <div className="flex gap-2 overflow-x-auto pt-1">
                    {mPhotos.map((ph) => (
                      <div key={ph.id} className="relative h-16 w-16 rounded-[10px] overflow-hidden border border-[#292E35] shrink-0">
                        <img src={ph.dataUrl} alt="Torre de pesos" className="w-full h-full object-cover" />
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* ---------------- ESCALAS COMPARTIDAS ---------------- */}
      {tab === 'scales' && (
        <div className="space-y-3">
          <Button fullWidth onClick={() => setScaleOpen(true)}>
            <Layers className="h-4 w-4" />
            <span>Crear escala personalizada</span>
          </Button>
          <p className="text-[12px] text-[#98A2B3]">
            Varias máquinas pueden compartir una misma escala. Los valores en libras se convierten con precisión exacta (1 lb = 0.45359237 kg).
          </p>
          {scales.map((sc) => (
            <Card key={sc.id} className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-bold text-[#F5F7FA]">{sc.name}</h3>
                <Badge tone="accent">{sc.unit === 'level' ? 'Niveles' : sc.unit.toUpperCase()}</Badge>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {sc.values.slice(0, 12).map((v) => (
                  <span
                    key={v}
                    className="px-2 py-1 rounded-lg bg-[#1D2126] border border-[#292E35] text-[11px] font-semibold text-[#F5F7FA] tabular-nums"
                  >
                    {sc.unit === 'level'
                      ? `Niv. ${v}`
                      : sc.unit === 'lb'
                        ? `${v} lb (${formatWeight(lbToKg(v), 2)} kg)`
                        : `${v} kg`}
                  </span>
                ))}
                {sc.values.length > 12 && (
                  <span className="text-[11px] text-[#98A2B3] self-center">
                    +{sc.values.length - 12} más
                  </span>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* ---------------- BARRAS, DISCOS Y MANCUERNAS ---------------- */}
      {tab === 'freeweights' && (
        <div className="space-y-4">
          <Card className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold text-[#F5F7FA]">Barras configuradas</h3>
              <Button size="sm" variant="secondary" onClick={() => setBarOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                <span>Añadir</span>
              </Button>
            </div>
            {bars.map((b) => (
              <div
                key={b.id}
                className="flex items-center justify-between rounded-[10px] bg-[#1D2126] px-3 py-2 text-[13px]"
              >
                <span className="font-semibold text-[#F5F7FA]">{b.name}</span>
                <span className="font-bold text-[#C2FF47] tabular-nums">
                  {b.weightValue} {b.weightUnit}
                </span>
              </div>
            ))}
          </Card>

          <Card className="space-y-2.5">
            <h3 className="text-[15px] font-bold text-[#F5F7FA]">Discos disponibles</h3>
            <div className="flex flex-wrap gap-2">
              {plates.map((p) => (
                <div
                  key={p.id}
                  className="px-3 py-2 rounded-[12px] bg-[#1D2126] border border-[#292E35] text-center tabular-nums"
                >
                  <div className="text-[14px] font-black text-[#F5F7FA]">
                    {p.weightValue} {p.weightUnit}
                  </div>
                  <div className="text-[10px] text-[#98A2B3]">{p.pairs} pares</div>
                </div>
              ))}
            </div>
          </Card>

          {rack && (
            <Card className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-[15px] font-bold text-[#F5F7FA]">Rack de mancuernas</h3>
                <Badge tone="neutral">{rack.unit.toUpperCase()}</Badge>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {rack.values.map((v) => (
                  <span
                    key={v}
                    className="px-2.5 py-1 rounded-lg bg-[#1D2126] text-[12px] font-bold text-[#F5F7FA] tabular-nums"
                  >
                    {v}
                  </span>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      {/* ---------------- ACCESORIOS ---------------- */}
      {tab === 'accessories' && (
        <div className="space-y-3">
          <Button fullWidth onClick={() => setAccOpen(true)}>
            <Dumbbell className="h-4 w-4" />
            <span>Añadir accesorio o agarre</span>
          </Button>
          {accessories.length === 0 ? (
            <Card className="text-center py-8 text-[13px] text-[#98A2B3]">
              Registra tus agarres en V, cuerda, straps, cinturón, banco o bandas elásticas.
            </Card>
          ) : (
            accessories.map((a) => (
              <Card key={a.id} padding="sm" className="flex items-center justify-between">
                <div>
                  <div className="text-[14px] font-bold text-[#F5F7FA]">{a.name}</div>
                  <div className="text-[11px] text-[#98A2B3] capitalize">
                    {a.category} {a.notes ? `· ${a.notes}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Eliminar accesorio"
                  onClick={() =>
                    ask({
                      title: `¿Eliminar "${a.name}"?`,
                      description: 'Se quitará de tus accesorios.',
                      onConfirm: async () => {
                        await gymRepo.deleteAccessory(a.id);
                        await load();
                      },
                    })
                  }
                  className="h-11 w-11 shrink-0 flex items-center justify-center text-[#667085] hover:text-[#FF626D] cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </Card>
            ))
          )}
        </div>
      )}

      {/* Modales */}
      <BottomSheet
        open={machineOpen}
        onClose={() => setMachineOpen(false)}
        title="Nueva máquina / torre"
        footer={
          <Button fullWidth size="lg" disabled={!mName.trim()} onClick={() => void handleSaveMachine()}>
            Guardar máquina
          </Button>
        }
      >
        <div className="space-y-3">
          <Input label="Nombre de la máquina" placeholder="Ej. Jalón dorsal Technogym" value={mName} onChange={(e) => setMName(e.target.value)} />
          <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-[#F5F7FA]">
            Tipo
            <select
              value={mKind}
              onChange={(e) => setMKind(e.target.value)}
              className="h-11 rounded-[12px] bg-[#1D2126] border border-[#292E35] px-3 text-[14px] text-[#F5F7FA]"
            >
              <option value="weight_stack">Torre de placas</option>
              <option value="cable">Polea / cables</option>
              <option value="plate_loaded">Carga por discos</option>
              <option value="numeric_levels">Niveles numéricos</option>
              <option value="smith">Máquina Smith</option>
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-[#F5F7FA]">
            Escala de pesos (compartible)
            <select
              value={mScaleId}
              onChange={(e) => setMScaleId(e.target.value)}
              className="h-11 rounded-[12px] bg-[#1D2126] border border-[#292E35] px-3 text-[14px] text-[#F5F7FA]"
            >
              <option value="">Sin escala fija</option>
              {scales.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {sc.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-[#F5F7FA]">
            Ejercicio principal (opcional)
            <select
              value={mExerciseId}
              onChange={(e) => setMExerciseId(e.target.value)}
              className="h-11 rounded-[12px] bg-[#1D2126] border border-[#292E35] px-3 text-[14px] text-[#F5F7FA]"
            >
              <option value="">Ninguno específico</option>
              {exercises.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </label>
          <Input label="Posición de asiento y notas" placeholder="Ej. Asiento en 4, respaldo en 2..." value={mNotes} onChange={(e) => setMNotes(e.target.value)} />
        </div>
      </BottomSheet>

      <BottomSheet
        open={scaleOpen}
        onClose={() => setScaleOpen(false)}
        title="Nueva escala de pesos"
        footer={
          <Button fullWidth size="lg" disabled={!scName.trim() || Boolean(scaleError)} onClick={() => void handleSaveScale()}>
            Guardar escala
          </Button>
        }
      >
        <div className="space-y-3">
          <Input label="Nombre" placeholder="Ej. Torre en libras sala principal" value={scName} onChange={(e) => setScName(e.target.value)} />
          <SegmentedControl
            value={scUnit}
            onChange={setScUnit}
            options={[
              { value: 'lb', label: 'Libras (lb)' },
              { value: 'kg', label: 'Kilos (kg)' },
              { value: 'level', label: 'Niveles' },
            ]}
          />
          <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-[#F5F7FA]">
            Pesos de la escala
            <textarea
              rows={3}
              value={scValuesStr}
              onChange={(e) => setScValuesStr(e.target.value)}
              className="rounded-[12px] bg-[#1D2126] border border-[#292E35] px-3 py-2.5 text-[14px] text-[#F5F7FA] focus:outline-none focus:border-[#C2FF47]"
            />
          </label>
          <p className="text-[12px] text-[#98A2B3]">{SCALE_RULE_HINT}</p>
          {parsedScale.values.length > 0 && (
            <p className="text-[12px] text-[#F5F7FA] tabular-nums">
              Se guardarán {parsedScale.values.length}: {parsedScale.values.join(' · ')}
            </p>
          )}
          {parsedScale.ignored.length > 0 && (
            <p className="text-[12px] text-[#FFB454]">
              No se entiende y se ignorará: {parsedScale.ignored.join(', ')}
            </p>
          )}
          {scaleError && <p className="text-[12px] text-[#FF626D]">{scaleError}</p>}
        </div>
      </BottomSheet>

      <BottomSheet
        open={barOpen}
        onClose={() => setBarOpen(false)}
        title="Añadir barra"
        footer={
          <Button fullWidth size="lg" disabled={!bName.trim()} onClick={() => void handleSaveBar()}>
            Guardar barra
          </Button>
        }
      >
        <div className="space-y-3">
          <Input label="Nombre" placeholder="Ej. Barra hexagonal 25 kg" value={bName} onChange={(e) => setBName(e.target.value)} />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Peso" inputMode="decimal" value={bWeight} onChange={(e) => setBWeight(e.target.value)} />
            <div className="pt-6">
              <SegmentedControl
                value={bUnit}
                onChange={setBUnit}
                options={[
                  { value: 'kg', label: 'kg' },
                  { value: 'lb', label: 'lb' },
                ]}
              />
            </div>
          </div>
        </div>
      </BottomSheet>

      <BottomSheet
        open={accOpen}
        onClose={() => setAccOpen(false)}
        title="Añadir accesorio"
        footer={
          <Button fullWidth size="lg" disabled={!aName.trim()} onClick={() => void handleSaveAccessory()}>
            Guardar accesorio
          </Button>
        }
      >
        <div className="space-y-3">
          <Input label="Nombre" placeholder="Ej. Agarre triangulo neutro / Straps" value={aName} onChange={(e) => setAName(e.target.value)} />
          <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-[#F5F7FA]">
            Categoría
            <select
              value={aCat}
              onChange={(e) => setACat(e.target.value as LocalGymAccessory['category'])}
              className="h-11 rounded-[12px] bg-[#1D2126] border border-[#292E35] px-3 text-[14px] text-[#F5F7FA]"
            >
              <option value="agarre">Agarre / maneral</option>
              <option value="straps">Straps / muñequeras</option>
              <option value="cinturon">Cinturón</option>
              <option value="banda">Banda elástica</option>
              <option value="banco">Banco / soporte</option>
              <option value="otro">Otro</option>
            </select>
          </label>
          <Input label="Notas" placeholder="Opcional" value={aNotes} onChange={(e) => setANotes(e.target.value)} />
        </div>
      </BottomSheet>
      {dialog}
    </div>
  );
};
