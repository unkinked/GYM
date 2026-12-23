import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_PATH: z.string().default('./data/true-gym.db'),
  BACKUP_DIR: z.string().default('./backups'),
  PHOTOS_DIR: z.string().default('./data/photos'),
  JWT_SECRET: z.string().min(32).default('dev-only-secret-change-me-dev-only-secret-change-me'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(60),
  CORS_ORIGINS: z.string().default('http://localhost,https://localhost,capacitor://localhost,http://localhost:5173'),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  RATE_LIMIT_WINDOW: z.string().default('1 minute'),
  DEFAULT_TIMEZONE: z.string().default('America/Bogota'),
  LOG_LEVEL: z.string().default('info'),
  PUBLIC_URL: z.string().default(''),
  NODE_ENV: z.string().default('development'),
  /** Copias automáticas mientras el servidor está en marcha (0 = desactivado). */
  BACKUP_INTERVAL_HOURS: z.coerce.number().min(0).max(24 * 30).default(0),
  BACKUP_KEEP: z.coerce.number().int().min(1).max(365).default(14),
  /** Copia automática antes de aplicar migraciones pendientes sobre una base existente. */
  BACKUP_BEFORE_MIGRATION: z.enum(['true', 'false']).default('true'),
  /** Sólo 'true' si el servidor está detrás de un proxy inverso de confianza (p. ej. túnel HTTPS). */
  TRUST_PROXY: z.enum(['true', 'false']).default('false'),

  // ------------------------------------------------------------------ RC3: servidor real en este PC
  /** Datos del servidor (identidad, clave de administración, TLS, logs). Nunca se sirven tal cual. */
  SERVER_DATA_DIR: z.string().default('./data/server'),
  MEDIA_DIR: z.string().default('./data/media'),
  LOG_DIR: z.string().default('./data/logs'),
  /** Nombre visible del servidor (por defecto «TRUE Gym (<equipo>)»). */
  SERVER_NAME: z.string().max(60).default(''),
  /** Superficie LOCAL: HTTP sólo en 127.0.0.1 (panel + API para este PC). Usa PORT. */
  /** Superficie LAN: HTTPS con certificado propio, limitada a la subred privada. */
  LAN_ENABLED: z.enum(['true', 'false']).default('true'),
  LAN_PORT: z.coerce.number().int().positive().default(3443),
  /** IPv4 LAN fija (vacío = detección automática del adaptador físico con puerta de enlace). */
  LAN_HOST: z.string().default(''),
  /** HTTP sin cifrar en la LAN: sólo para APK antiguas; desactivado por defecto. */
  LAN_HTTP_LEGACY: z.enum(['true', 'false']).default('false'),
  OPENSSL_PATH: z.string().default(''),
  /** Superficie REMOTA (opcional): HTTP en 127.0.0.1 para un túnel ngrok iniciado manualmente. */
  REMOTE_ENABLED: z.enum(['true', 'false']).default('false'),
  REMOTE_PORT: z.coerce.number().int().positive().default(3001),
  /** Descarga de vídeos por el túnel remoto (consume la transferencia del plan gratuito). */
  REMOTE_MEDIA: z.enum(['true', 'false']).default('false'),
  /** Caducidad del código de vinculación QR/manual. */
  PAIRING_TTL_MINUTES: z.coerce.number().int().min(1).max(60).default(5),
  /** Intentos fallidos de vinculación tolerados (en 10 min) antes de invalidar los códigos activos. */
  PAIRING_MAX_FAILURES: z.coerce.number().int().min(3).max(100).default(10),

  // ------------------------------------------------------------------ RC6: TRUE Coach con IA opcional
  /** Explicaciones con IA (Groq). Desactivado por defecto; además exige clave y consentimiento del usuario. */
  COACH_AI_ENABLED: z.enum(['true', 'false']).default('false'),
  /** Clave de Groq: SÓLO en el entorno del servidor (backend/.env), nunca en la app ni en Git. */
  GROQ_API_KEY: z.string().default(''),
  /** Modelo de Groq; verificar disponibilidad en la consola de Groq antes de activarlo. */
  COACH_AI_MODEL: z.string().min(1).max(100).default('openai/gpt-oss-20b'),
  COACH_AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(15000),
  COACH_AI_PER_MINUTE: z.coerce.number().int().min(1).max(60).default(10),
  COACH_AI_PER_DAY: z.coerce.number().int().min(1).max(1000).default(200),
});

export type Config = z.infer<typeof schema> & { corsOrigins: string[] };

export function loadConfig(overrides: Partial<Record<keyof z.infer<typeof schema>, string | number>> = {}): Config {
  const parsed = schema.parse({ ...process.env, ...overrides });
  // La clave de ejemplo de .env.example es pública: con ella cualquiera podría firmarse un acceso
  if (/^(dev-only|cambia-esto)/.test(parsed.JWT_SECRET) && parsed.NODE_ENV !== 'test' && parsed.DATABASE_PATH !== ':memory:') {
    throw new Error('JWT_SECRET no configurado: genera uno en backend/.env (ver docs/backend/README.md)');
  }
  return {
    ...parsed,
    corsOrigins: parsed.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
  };
}
