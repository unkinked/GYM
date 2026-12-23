import type { AdvisorInput, LoadAdvice } from '@shared/logic/load-advisor';
import { apiClient, type CoachStatus } from './apiClient';

/** Por qué no respondió Groq y qué puede hacer el usuario. */
export const GROQ_PROBLEMS: Record<string, string> = {
  disabled: 'Groq no está activado en el PC. Ejecuta TrueGym-Groq.cmd en ese PC.',
  no_key: 'El PC no tiene clave de Groq. Ejecuta TrueGym-Groq.cmd en ese PC.',
  no_consent: 'Falta tu permiso para usar Groq. Cierra y vuelve a abrir el entrenador.',
  invalid_key: 'Groq rechazó la clave guardada. Crea una nueva y ejecuta TrueGym-Groq.cmd en el PC.',
  model_unavailable: 'Groq ya no ofrece el modelo configurado. Actualiza el servidor del PC.',
  quota: 'Groq alcanzó su límite de uso gratuito. Prueba en unos minutos.',
  rate_limited: 'Llegaste al límite de consultas de la app. Prueba más tarde.',
  timeout: 'Groq tardó demasiado. Vuelve a intentarlo.',
  network: 'El PC no pudo conectarse con Groq. Revisa su conexión a internet.',
  invalid_response: 'Groq respondió algo que la app no pudo validar. Vuelve a intentarlo.',
  provider_error: 'Groq tuvo un error. Vuelve a intentarlo más tarde.',
};

const STATUS_TTL_MS = 5 * 60_000;
let cached: { at: number; status: CoachStatus | null } | null = null;
const answers = new Map<string, LoadAdvice>();

export const coachStatus = {
  /** null = el PC no responde. Se recuerda unos minutos para no preguntar en cada serie. */
  async read(fresh = false): Promise<CoachStatus | null> {
    if (!fresh && cached && Date.now() - cached.at < STATUS_TTL_MS) return cached.status;
    const status = await apiClient.coachStatus().catch(() => null);
    cached = { at: Date.now(), status };
    return status;
  },
  async setConsent(consent: boolean): Promise<CoachStatus> {
    const status = await apiClient.coachStatus(consent);
    cached = { at: Date.now(), status };
    if (!consent) answers.clear();
    return status;
  },
  forget() { cached = null; answers.clear(); },
};

/** Recomendación de Groq, o null si no está disponible: en ese caso vale el cálculo del teléfono. */
export async function groqLoad(exercise: string, input: AdvisorInput): Promise<LoadAdvice | null> {
  const status = await coachStatus.read();
  if (!status?.available || !status.training) return null;
  const key = JSON.stringify([exercise, input]);
  const known = answers.get(key);
  if (known) return known;
  const r = await apiClient.recommendLoad(exercise, input).catch(() => null);
  if (r?.source !== 'ai' || !r.advice) return null;
  answers.set(key, r.advice);
  return r.advice;
}
