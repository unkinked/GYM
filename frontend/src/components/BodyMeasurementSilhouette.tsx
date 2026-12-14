import React, { useMemo, useState } from 'react';
import { Check, Info, RotateCcw, Ruler, TrendingDown, TrendingUp } from 'lucide-react';
import type { BodyMeasurement } from '@/types/api';
import { ANATOMY_IMAGES, BodyOrientationSelector, type BodyOrientation } from './anatomy';
import { formatWeight } from '@/utils/weights';

export type MeasurementZoneKey =
  | 'neckCm'
  | 'shouldersCm'
  | 'chestCm'
  | 'armLeftCm'
  | 'armRightCm'
  | 'forearmLeftCm'
  | 'forearmRightCm'
  | 'waistCm'
  | 'abdomenCm'
  | 'hipsCm'
  | 'thighLeftCm'
  | 'thighRightCm'
  | 'calfLeftCm'
  | 'calfRightCm';

export interface BodyZoneDef {
  key: MeasurementZoneKey;
  label: string;
  shortLabel: string;
  /** Orientación preferida al seleccionar esta zona. */
  preferredView: 'front' | 'back';
  /** Coordenadas de la cinta métrica curva en el espacio 0..360 x 0..640. */
  tape: Partial<
    Record<
      'front' | 'back',
      {
        x1: number;
        x2: number;
        y: number;
        /** Profundidad de curvatura hacia abajo en la cara frontal (perspectiva 3D). */
        curveDepth: number;
        /** Punto del marcador interactivo. */
        pinX: number;
        pinY: number;
      }
    >
  >;
  /** Instrucción práctica de medición (referencia antropométrica ISAK / ACSM general). */
  instruction: string;
  referenceNote: string;
}

export const BODY_ZONES: BodyZoneDef[] = [
  {
    key: 'neckCm',
    label: 'Cuello',
    shortLabel: 'Cuello',
    preferredView: 'front',
    tape: {
      front: { x1: 159, x2: 201, y: 123, curveDepth: 7, pinX: 180, pinY: 125 },
      back: { x1: 159, x2: 201, y: 118, curveDepth: 6, pinX: 180, pinY: 120 },
    },
    instruction: 'Rodea el cuello justo debajo de la nuez, horizontal y sin tensar la cinta.',
    referenceNote: 'Mirada al frente, hombros relajados.',
  },
  {
    key: 'shouldersCm',
    label: 'Hombros',
    shortLabel: 'Hombros',
    preferredView: 'front',
    tape: {
      front: { x1: 100, x2: 260, y: 162, curveDepth: 15, pinX: 180, pinY: 166 },
      back: { x1: 100, x2: 260, y: 160, curveDepth: 14, pinX: 180, pinY: 164 },
    },
    instruction: 'Rodea la parte más ancha de ambos deltoides con los brazos relajados a los lados.',
    referenceNote: 'Mantén una respiración normal al cerrar la cinta.',
  },
  {
    key: 'chestCm',
    label: 'Pecho',
    shortLabel: 'Pecho',
    preferredView: 'front',
    tape: {
      front: { x1: 126, x2: 234, y: 188, curveDepth: 13, pinX: 180, pinY: 193 },
      back: { x1: 124, x2: 236, y: 188, curveDepth: 12, pinX: 180, pinY: 192 },
    },
    instruction: 'Coloca la cinta horizontal a la altura de la línea media del pecho, pasando bajo las axilas.',
    referenceNote: 'Mide al final de una espiración normal, sin sacar pecho.',
  },
  {
    key: 'armRightCm',
    label: 'Brazo derecho',
    shortLabel: 'Brazo D',
    preferredView: 'front',
    tape: {
      front: { x1: 87, x2: 118, y: 212, curveDepth: 6, pinX: 102, pinY: 214 },
      back: { x1: 242, x2: 273, y: 212, curveDepth: 6, pinX: 258, pinY: 214 },
    },
    instruction: 'Rodea el punto de mayor perímetro del bíceps (usa siempre el mismo estado: relajado o contraído).',
    referenceNote: 'Anota en observaciones si la medida fue en reposo o contraído.',
  },
  {
    key: 'armLeftCm',
    label: 'Brazo izquierdo',
    shortLabel: 'Brazo I',
    preferredView: 'front',
    tape: {
      front: { x1: 242, x2: 273, y: 212, curveDepth: 6, pinX: 258, pinY: 214 },
      back: { x1: 87, x2: 118, y: 212, curveDepth: 6, pinX: 102, pinY: 214 },
    },
    instruction: 'Rodea el punto de mayor perímetro del bíceps izquierdo con la misma referencia que el derecho.',
    referenceNote: 'Permite detectar asimetrías reales a lo largo de la etapa.',
  },
  {
    key: 'forearmRightCm',
    label: 'Antebrazo derecho',
    shortLabel: 'Anteb. D',
    preferredView: 'front',
    tape: {
      front: { x1: 72, x2: 96, y: 262, curveDepth: 5, pinX: 84, pinY: 264 },
      back: { x1: 264, x2: 288, y: 262, curveDepth: 5, pinX: 276, pinY: 264 },
    },
    instruction: 'Mide en la zona más ancha del antebrazo, aproximadamente 2–3 cm por debajo del pliegue del codo.',
    referenceNote: 'Brazo extendido y mano neutra.',
  },
  {
    key: 'forearmLeftCm',
    label: 'Antebrazo izquierdo',
    shortLabel: 'Anteb. I',
    preferredView: 'front',
    tape: {
      front: { x1: 264, x2: 288, y: 262, curveDepth: 5, pinX: 276, pinY: 264 },
      back: { x1: 72, x2: 96, y: 262, curveDepth: 5, pinX: 84, pinY: 264 },
    },
    instruction: 'Mide en la zona más ancha del antebrazo izquierdo, 2–3 cm por debajo del codo.',
    referenceNote: 'Brazo extendido y mano neutra.',
  },
  {
    key: 'waistCm',
    label: 'Cintura',
    shortLabel: 'Cintura',
    preferredView: 'front',
    tape: {
      front: { x1: 135, x2: 225, y: 247, curveDepth: 12, pinX: 180, pinY: 252 },
      back: { x1: 135, x2: 225, y: 247, curveDepth: 11, pinX: 180, pinY: 251 },
    },
    instruction: 'Rodea la zona más estrecha del torso, entre la última costilla y la cresta ilíaca.',
    referenceNote: 'Mide en ayunas por la mañana, abdomen relajado sin meter barriga.',
  },
  {
    key: 'abdomenCm',
    label: 'Abdomen',
    shortLabel: 'Abdomen',
    preferredView: 'front',
    tape: {
      front: { x1: 132, x2: 228, y: 268, curveDepth: 12, pinX: 180, pinY: 273 },
    },
    instruction: 'Coloca la cinta horizontal exactamente sobre la línea del ombligo.',
    referenceNote: 'Mantén una respiración relajada y la misma hora del día.',
  },
  {
    key: 'hipsCm',
    label: 'Cadera',
    shortLabel: 'Cadera',
    preferredView: 'back',
    tape: {
      front: { x1: 121, x2: 239, y: 326, curveDepth: 15, pinX: 180, pinY: 332 },
      back: { x1: 120, x2: 240, y: 330, curveDepth: 16, pinX: 180, pinY: 336 },
    },
    instruction: 'Rodea la parte más prominente de los glúteos manteniendo la cinta totalmente horizontal.',
    referenceNote: 'Pies juntos y peso repartido de forma uniforme.',
  },
  {
    key: 'thighRightCm',
    label: 'Muslo derecho',
    shortLabel: 'Muslo D',
    preferredView: 'front',
    tape: {
      front: { x1: 121, x2: 167, y: 392, curveDepth: 8, pinX: 144, pinY: 395 },
      back: { x1: 193, x2: 239, y: 394, curveDepth: 8, pinX: 216, pinY: 397 },
    },
    instruction: 'Rodea el muslo en su punto medio (o 1 cm bajo el pliegue glúteo) manteniendo siempre la misma altura.',
    referenceNote: 'De pie con el peso repartido en ambas piernas.',
  },
  {
    key: 'thighLeftCm',
    label: 'Muslo izquierdo',
    shortLabel: 'Muslo I',
    preferredView: 'front',
    tape: {
      front: { x1: 193, x2: 239, y: 392, curveDepth: 8, pinX: 216, pinY: 395 },
      back: { x1: 121, x2: 167, y: 394, curveDepth: 8, pinX: 144, pinY: 397 },
    },
    instruction: 'Rodea el muslo izquierdo exactamente a la misma altura que el derecho.',
    referenceNote: 'De pie con el peso repartido en ambas piernas.',
  },
  {
    key: 'calfRightCm',
    label: 'Pantorrilla derecha',
    shortLabel: 'Pant. D',
    preferredView: 'back',
    tape: {
      front: { x1: 118, x2: 155, y: 496, curveDepth: 7, pinX: 136, pinY: 499 },
      back: { x1: 205, x2: 242, y: 496, curveDepth: 7, pinX: 224, pinY: 499 },
    },
    instruction: 'Mide el mayor perímetro de la pantorrilla de pie con el talón apoyado en el suelo.',
    referenceNote: 'Mantén la cinta perpendicular al eje de la pierna.',
  },
  {
    key: 'calfLeftCm',
    label: 'Pantorrilla izquierda',
    shortLabel: 'Pant. I',
    preferredView: 'back',
    tape: {
      front: { x1: 205, x2: 242, y: 496, curveDepth: 7, pinX: 224, pinY: 499 },
      back: { x1: 118, x2: 155, y: 496, curveDepth: 7, pinX: 136, pinY: 499 },
    },
    instruction: 'Mide el mayor perímetro de la pantorrilla izquierda con el talón apoyado.',
    referenceNote: 'Mantén la cinta perpendicular al eje de la pierna.',
  },
];

interface BodyMeasurementSilhouetteProps {
  latest: BodyMeasurement | null;
  history?: BodyMeasurement[];
  selectedZone: MeasurementZoneKey | null;
  onSelectZone: (zone: MeasurementZoneKey) => void;
  /** Guardado rápido opcional de la zona seleccionada sin salir de la silueta. */
  onQuickSaveZone?: (zone: MeasurementZoneKey, valueCm: number) => Promise<void> | void;
}

/**
 * Componente anatómico 3D profesional para mediciones corporales.
 * Reemplaza por completo la silueta plana anterior con:
 * - Cuerpo humano atlético 3D (vista frontal y posterior).
 * - Cinta métrica virtual curva que envuelve la curvatura real de cada región.
 * - Zoom automático a la región seleccionada, instrucciones de medición, variación histórica y registro rápido.
 */
export const BodyMeasurementSilhouette: React.FC<BodyMeasurementSilhouetteProps> = ({
  latest,
  history = [],
  selectedZone,
  onSelectZone,
  onQuickSaveZone,
}) => {
  const [view, setView] = useState<'front' | 'back'>('front');
  const [zoomed, setZoomed] = useState(false);
  const [quickValue, setQuickValue] = useState('');
  const [saving, setSaving] = useState(false);

  const activeDef = useMemo(
    () => BODY_ZONES.find((z) => z.key === selectedZone) ?? null,
    [selectedZone],
  );

  const handleSelectZone = (zone: BodyZoneDef) => {
    onSelectZone(zone.key);
    if (!zone.tape[view]) {
      setView(zone.preferredView);
    }
    setZoomed(true);
    const val = latest?.[zone.key];
    setQuickValue(val !== null && val !== undefined ? String(val) : '');
  };

  // Última medición y variación respecto a la anterior medición con dato en esa zona
  const zoneStats = useMemo(() => {
    if (!selectedZone) return { latestVal: null as number | null, delta: null as number | null };
    const latestVal = latest?.[selectedZone] ?? null;
    const withVal = history.filter(
      (m) => m[selectedZone] !== null && m[selectedZone] !== undefined,
    );
    if (withVal.length >= 2) {
      const curr = withVal[0][selectedZone]!;
      const prev = withVal[1][selectedZone]!;
      return { latestVal: curr, delta: Number((curr - prev).toFixed(1)) };
    }
    return { latestVal, delta: null };
  }, [selectedZone, latest, history]);

  const activeTape = activeDef?.tape[view] ?? null;

  const transformOrigin = useMemo(() => {
    if (!zoomed || !activeTape) return '50% 45%';
    const cx = (activeTape.x1 + activeTape.x2) / 2;
    return `${((cx / 360) * 100).toFixed(1)}% ${((activeTape.y / 640) * 100).toFixed(1)}%`;
  }, [zoomed, activeTape]);

  const handleSave = async () => {
    if (!selectedZone || !onQuickSaveZone) return;
    const parsed = Number(quickValue.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 250) return;
    setSaving(true);
    try {
      await onQuickSaveZone(selectedZone, parsed);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-full space-y-3">
      {/* Selector Frontal / Posterior + Reset zoom */}
      <div className="flex items-center justify-between gap-2">
        <BodyOrientationSelector
          value={view}
          onChange={(o: BodyOrientation) => {
            if (o === 'front' || o === 'back') setView(o);
          }}
          showSide={false}
          compact
        />
        <div className="flex items-center gap-1.5">
          {zoomed && (
            <button
              type="button"
              onClick={() => setZoomed(false)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--tg-surface-2)] border border-[var(--tg-border)] text-[11px] font-bold text-[var(--tg-accent)] cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Vista completa</span>
            </button>
          )}
        </div>
      </div>

      {/* Visor anatómico 3D con cinta métrica curva */}
      <div className="relative w-full h-[360px] rounded-[18px] bg-[#0B0D10] border border-[var(--tg-border)] overflow-hidden flex items-center justify-center">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 56% 62% at 50% 44%, rgba(76,141,255,0.06) 0%, rgba(196,255,67,0.04) 48%, transparent 78%)',
          }}
        />

        <div
          className="relative h-full aspect-[9/16] transition-transform duration-300 ease-out will-change-transform"
          style={{
            transform: zoomed && activeTape ? 'scale(1.62)' : 'scale(1.0)',
            transformOrigin,
          }}
        >
          <img
            src={ANATOMY_IMAGES[view]}
            alt={`Anatomía de mediciones vista ${view === 'front' ? 'frontal' : 'posterior'}`}
            draggable={false}
            className="h-full w-full object-contain select-none pointer-events-none"
          />

          {/* Capa SVG de cintas métricas curvas 3D y puntos interactivos */}
          <svg viewBox="0 0 360 640" className="absolute inset-0 h-full w-full">
            {BODY_ZONES.map((zone) => {
              const t = zone.tape[view];
              if (!t) return null;
              const isSelected = selectedZone === zone.key;
              const val = latest?.[zone.key] ?? null;
              const hasValue = val !== null && val > 0;
              const midX = (t.x1 + t.x2) / 2;
              const frontCurve = `M ${t.x1} ${t.y} Q ${midX} ${t.y + t.curveDepth} ${t.x2} ${t.y}`;
              const backCurve = `M ${t.x1} ${t.y} Q ${midX} ${t.y - t.curveDepth * 0.72} ${t.x2} ${t.y}`;

              // Pequeñas marcas graduadas sobre la cinta seleccionada
              const ticks = isSelected
                ? [0.18, 0.34, 0.5, 0.66, 0.82].map((u) => {
                    const tx = t.x1 + (t.x2 - t.x1) * u;
                    // Curva cuadrática en u: y(u) = y + 2*u*(1-u)*curveDepth
                    const ty = t.y + 2 * u * (1 - u) * t.curveDepth;
                    return { tx, ty };
                  })
                : [];

              return (
                <g
                  key={zone.key}
                  role="button"
                  tabIndex={0}
                  aria-label={`Medir ${zone.label}`}
                  onClick={() => handleSelectZone(zone)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectZone(zone);
                    }
                  }}
                  className="cursor-pointer focus:outline-none"
                >
                  {/* Arco posterior (envuelve detrás del cuerpo) */}
                  <path
                    d={backCurve}
                    fill="none"
                    stroke={isSelected ? '#C4FF43' : hasValue ? '#4C8DFF' : '#68737F'}
                    strokeWidth={isSelected ? 1.8 : 0.9}
                    strokeOpacity={isSelected ? 0.45 : 0.16}
                    strokeDasharray="3 3"
                  />

                  {/* Cinta métrica frontal curva */}
                  {isSelected && (
                    <path
                      d={frontCurve}
                      fill="none"
                      stroke="#C4FF43"
                      strokeWidth="7"
                      strokeOpacity="0.22"
                      strokeLinecap="round"
                    />
                  )}
                  <path
                    d={frontCurve}
                    fill="none"
                    stroke={isSelected ? '#C4FF43' : hasValue ? '#4C8DFF' : '#8E99A6'}
                    strokeWidth={isSelected ? 2.6 : 1.15}
                    strokeOpacity={isSelected ? 0.98 : hasValue ? 0.55 : 0.28}
                    strokeLinecap="round"
                  />

                  {/* Marcas de milímetros de la cinta virtual activa */}
                  {ticks.map((tk, i) => (
                    <line
                      key={i}
                      x1={tk.tx}
                      y1={tk.ty - 2.6}
                      x2={tk.tx}
                      y2={tk.ty + 2.6}
                      stroke="#080A0C"
                      strokeWidth="1"
                      strokeOpacity="0.85"
                    />
                  ))}

                  {/* Área táctil invisible generosa */}
                  <ellipse
                    cx={midX}
                    cy={t.y + t.curveDepth * 0.35}
                    rx={Math.max(18, (t.x2 - t.x1) / 2 + 8)}
                    ry={14}
                    fill="transparent"
                  />

                  {/* Punto interactivo discreto */}
                  <circle
                    cx={t.pinX}
                    cy={t.pinY}
                    r={isSelected ? 5.2 : 3.2}
                    fill={isSelected ? '#C4FF43' : hasValue ? '#4C8DFF' : '#2D343D'}
                    stroke="#080A0C"
                    strokeWidth="1.4"
                  />
                </g>
              );
            })}
          </svg>
        </div>

        {/* Etiqueta flotante limpia en esquina (nunca superpuesta sobre el cuerpo) */}
        {activeDef && (
          <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between pointer-events-none">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#080A0C]/85 border border-[var(--tg-accent-border)] px-2.5 py-1 text-[11px] font-bold text-[var(--tg-accent)] backdrop-blur-sm">
              <Ruler className="h-3 w-3" />
              <span>{activeDef.label}</span>
            </span>
            <span className="rounded-full bg-[#080A0C]/85 border border-[var(--tg-border)] px-2.5 py-1 text-[11px] font-bold text-[var(--tg-text)] tabular-nums backdrop-blur-sm">
              {zoneStats.latestVal !== null ? `${formatWeight(zoneStats.latestVal, 1)} cm` : 'Sin registro'}
            </span>
          </div>
        )}
      </div>

      {/* Selector táctil limpio de las 14 medidas (sin textos superpuestos ni cortados) */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {BODY_ZONES.map((z) => {
          const isSel = selectedZone === z.key;
          const val = latest?.[z.key] ?? null;
          return (
            <button
              key={z.key}
              type="button"
              onClick={() => handleSelectZone(z)}
              className={`shrink-0 px-2.5 py-1.5 rounded-[11px] border text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                isSel
                  ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)] border-[var(--tg-accent)]'
                  : 'bg-[var(--tg-surface-2)] text-[var(--tg-text-secondary)] border-[var(--tg-border)] hover:text-[var(--tg-text)]'
              }`}
            >
              <span>{z.shortLabel}</span>
              {val !== null && val > 0 && (
                <span
                  className={`tabular-nums text-[10px] ${
                    isSel ? 'text-[#080A0C]/80' : 'text-[var(--tg-accent)]'
                  }`}
                >
                  {formatWeight(val, 1)}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tarjeta contextual de la zona seleccionada: instrucciones + variación + registro rápido */}
      {activeDef && (
        <div className="rounded-[15px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] p-3.5 space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h4 className="text-[14px] font-bold text-[var(--tg-text)]">{activeDef.label}</h4>
              <p className="text-[11.5px] text-[var(--tg-text-secondary)] mt-0.5 leading-snug">
                {activeDef.instruction}
              </p>
            </div>
            {zoneStats.delta !== null && (
              <span
                className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                  zoneStats.delta > 0
                    ? 'bg-[var(--tg-accent-soft)] text-[var(--tg-accent)]'
                    : zoneStats.delta < 0
                      ? 'bg-[#4C8DFF]/15 text-[#4C8DFF]'
                      : 'bg-[var(--tg-surface-3)] text-[var(--tg-text-secondary)]'
                }`}
              >
                {zoneStats.delta > 0 ? (
                  <TrendingUp className="h-3 w-3" />
                ) : zoneStats.delta < 0 ? (
                  <TrendingDown className="h-3 w-3" />
                ) : null}
                {zoneStats.delta > 0 ? '+' : ''}
                {zoneStats.delta} cm
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 text-[11px] text-[var(--tg-text-muted)]">
            <Info className="h-3.5 w-3.5 shrink-0 text-[#4C8DFF]" />
            <span>{activeDef.referenceNote}</span>
          </div>

          {onQuickSaveZone && (
            <div className="flex items-center gap-2 pt-1">
              <div className="relative flex-1">
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  placeholder="Nueva medida"
                  aria-label={`Nueva medida para ${activeDef.label} en cm`}
                  value={quickValue}
                  onChange={(e) => setQuickValue(e.target.value)}
                  className="w-full h-10 rounded-[11px] bg-[var(--tg-bg)] border border-[var(--tg-border)] pl-3 pr-10 text-[14px] font-bold text-[var(--tg-text)] tabular-nums focus:outline-none focus:border-[var(--tg-accent)]"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-[var(--tg-text-secondary)]">
                  cm
                </span>
              </div>
              <button
                type="button"
                disabled={saving || !quickValue.trim()}
                onClick={() => void handleSave()}
                className="h-10 px-3.5 rounded-[11px] bg-[var(--tg-accent)] text-[var(--tg-accent-ink)] text-[12.5px] font-extrabold inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
              >
                <Check className="h-4 w-4" />
                <span>Guardar</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
