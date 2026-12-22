import { toIsoDate } from './dates';

/** Próxima etapa de definición sugerida: empieza el día 1 del mes siguiente a hoy. */
export function nextCutPhase(today: Date = new Date()): {
  name: string;
  monthLabel: string;
  startDate: string;
  /** Último día de la etapa actual (víspera del inicio). */
  previousEndDate: string;
} {
  const start = new Date(today.getFullYear(), today.getMonth() + 1, 1, 12);
  const eve = new Date(today.getFullYear(), today.getMonth() + 1, 0, 12);
  const month = new Intl.DateTimeFormat('es-CO', { month: 'long' }).format(start);
  const monthLabel = `${month.charAt(0).toUpperCase()}${month.slice(1)} ${start.getFullYear()}`;
  return {
    name: `Definición ${monthLabel}`,
    monthLabel,
    startDate: toIsoDate(start),
    previousEndDate: toIsoDate(eve),
  };
}
