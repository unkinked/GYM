import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { DB } from '../db/database.js';
import { all, get, run, transaction } from '../db/database.js';
import type { Config } from '../config.js';
import { AppError, notFound, unauthorized } from '../lib/errors.js';
import { nowIso, sha256, uuid } from '../lib/util.js';
import { ok, parse } from '../lib/http.js';
import { ownerId } from './people.js';

// ------------------------------------------------------------------ JWT HS256 mínimo
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
export function signJwt(payload: Record<string, unknown>, secret: string, ttlSeconds: number): { token: string; exp: number } {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ ...payload, iat: Math.floor(Date.now() / 1000), exp })}`;
  const sig = createHmac('sha256', secret).update(body).digest('base64url');
  return { token: `${body}.${sig}`, exp };
}
export function verifyJwt(token: string, secret: string): Record<string, unknown> | null {
  const [h, p, s] = token.split('.');
  if (!h || !p || !s) return null;
  const expected = createHmac('sha256', secret).update(`${h}.${p}`).digest();
  const given = Buffer.from(s, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const header = JSON.parse(Buffer.from(h, 'base64url').toString());
    if (header.alg !== 'HS256') return null;
    const payload = JSON.parse(Buffer.from(p, 'base64url').toString()) as Record<string, unknown>;
    if (typeof payload.exp !== 'number' || payload.exp < Date.now() / 1000) return null;
    return payload;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ Contraseñas (scrypt)
export function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt.toString('base64')}$${hash.toString('base64')}`;
}
export function verifyPassword(pw: string, stored: string): boolean {
  const [alg, N, r, p, salt, hash] = stored.split('$');
  if (alg !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const got = scryptSync(pw, Buffer.from(salt, 'base64'), expected.length, { N: Number(N), r: Number(r), p: Number(p) });
  return timingSafeEqual(got, expected);
}

// ------------------------------------------------------------------ Emparejamiento
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const normalizeCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');
export function createPairingCode(db: DB, ttlMinutes = 10, method: 'qr' | 'manual' | 'cli' = 'cli'): { id: string; code: string; expiresAt: string } {
  // 8 símbolos de un alfabeto de 31 (sin 0/O/1/I/L) ≈ 39,6 bits; sesgo de módulo despreciable para un código de minutos
  const bytes = randomBytes(8);
  const raw = [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
  const code = `${raw.slice(0, 4)}-${raw.slice(4)}`;
  const expiresAt = new Date(Date.now() + ttlMinutes * 60000).toISOString();
  const id = uuid();
  // Los códigos usados se conservan 1 día (estado en el panel); los caducados sin usar se eliminan
  run(db, 'DELETE FROM pairing_codes WHERE (used_at IS NULL AND expires_at < ?) OR (used_at IS NOT NULL AND used_at < ?)', nowIso(), new Date(Date.now() - 86400000).toISOString());
  run(db, 'INSERT INTO pairing_codes (code_hash, expires_at, created_at, id, method) VALUES (?,?,?,?,?)', sha256(normalizeCode(code)), expiresAt, nowIso(), id, method);
  return { id, code, expiresAt };
}

/** Estado de un código para el panel: pendiente, usado (con el dispositivo) o caducado. Nunca devuelve el código. */
export function pairingStatus(db: DB, id: string) {
  const r = get(db, 'SELECT p.id, p.method, p.expires_at, p.used_at, p.used_by_device_id, d.name AS device_name, d.platform FROM pairing_codes p LEFT JOIN devices d ON d.id = p.used_by_device_id WHERE p.id = ?', id);
  if (!r) return null;
  const status = r.used_at ? 'paired' : String(r.expires_at) <= nowIso() ? 'expired' : 'pending';
  return { id: String(r.id), method: r.method, status, expiresAt: r.expires_at, pairedAt: r.used_at ?? null, device: r.used_by_device_id ? { id: r.used_by_device_id, name: r.device_name, platform: r.platform } : null };
}

/** Invalida todos los códigos activos (p. ej. tras demasiados intentos fallidos o desde el panel). */
export function invalidatePairingCodes(db: DB): number {
  // Caducidad en el pasado: un intento en el mismo milisegundo ya no la cumple
  const past = new Date(Date.now() - 1000).toISOString();
  return Number(run(db, 'UPDATE pairing_codes SET expires_at = ? WHERE used_at IS NULL AND expires_at > ?', past, nowIso()).changes);
}

/** Margen para repetir una renovación cuya respuesta se perdió (corte de red). */
export const REFRESH_GRACE_MS = 5 * 60_000;
/** Sucesor determinista de un refresh token: repetir la renovación devuelve el mismo, sin guardarlo en claro ni crear sesiones paralelas. */
const nextRefreshToken = (current: string, secret: string) => createHmac('sha256', secret).update(`refresh:${current}`).digest('base64url');

function issueTokens(db: DB, cfg: Config, userId: string, deviceId: string, refreshToken = randomBytes(32).toString('base64url')) {
  const access = signJwt({ sub: userId, did: deviceId, typ: 'access' }, cfg.JWT_SECRET, cfg.ACCESS_TOKEN_TTL_SECONDS);
  const refreshExp = new Date(Date.now() + cfg.REFRESH_TOKEN_TTL_DAYS * 86400000).toISOString();
  const id = uuid();
  run(db, 'INSERT INTO refresh_tokens (id, token_hash, user_id, device_id, expires_at, created_at) VALUES (?,?,?,?,?,?)', id, sha256(refreshToken), userId, deviceId, refreshExp, nowIso());
  return {
    tokenId: id,
    data: {
      accessToken: access.token,
      accessTokenExpiresAt: new Date(access.exp * 1000).toISOString(),
      refreshToken,
      refreshTokenExpiresAt: refreshExp,
      userId,
      deviceId,
    },
  };
}

export interface AuthInfo {
  userId: string;
  deviceId: string;
}
declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthInfo;
  }
}

export function authenticate(db: DB, cfg: Config, req: FastifyRequest): AuthInfo {
  const h = req.headers.authorization;
  if (!h?.startsWith('Bearer ')) throw unauthorized();
  const p = verifyJwt(h.slice(7), cfg.JWT_SECRET);
  if (!p || p.typ !== 'access') throw unauthorized('Token inválido o expirado');
  const dev = get(db, 'SELECT revoked_at FROM devices WHERE id = ? AND user_id = ?', p.did, p.sub);
  if (!dev || dev.revoked_at) throw unauthorized('Dispositivo revocado');
  return { userId: String(p.sub), deviceId: String(p.did) };
}

function registerDevice(db: DB, userId: string, d: { deviceId: string; deviceName: string; platform: string }, via: string): void {
  const existing = get(db, 'SELECT user_id FROM devices WHERE id = ?', d.deviceId);
  if (existing && existing.user_id !== userId) throw new AppError(409, 'CONFLICT', 'Este teléfono ya tiene los datos de otra persona. Reinstala la app para cambiar de cuenta.');
  if (existing) {
    // El mismo teléfono entra de nuevo: se revocan sus refresh tokens anteriores (rotación de credenciales)
    run(db, 'UPDATE refresh_tokens SET revoked_at = ? WHERE device_id = ? AND revoked_at IS NULL', nowIso(), d.deviceId);
    run(db, 'UPDATE devices SET name = ?, platform = ?, revoked_at = NULL, last_seen_at = ?, paired_via = ? WHERE id = ?', d.deviceName, d.platform, nowIso(), via, d.deviceId);
  } else run(db, 'INSERT INTO devices (id, user_id, name, platform, created_at, last_seen_at, paired_via) VALUES (?,?,?,?,?,?,?)', d.deviceId, userId, d.deviceName, d.platform, nowIso(), nowIso(), via);
}

// ------------------------------------------------------------------ Usuario y contraseña
export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_LOCK_MINUTES = 15;
export const normalizeUsername = (u: string): string => u.trim().toLowerCase();
export const usernameSchema = z.string().transform(normalizeUsername).pipe(z.string().regex(/^[a-z0-9._-]{3,30}$/, 'El usuario debe tener de 3 a 30 letras sin tilde, números, puntos o guiones'));
export const passwordSchema = z.string().min(8, 'La contraseña debe tener al menos 8 caracteres').max(200);

/** Pone o cambia el acceso de una persona. Cambiarlo cierra la sesión de los teléfonos que entraron con contraseña. */
export function setAccess(db: DB, userId: string, username: string, password: string): void {
  const passwordHash = hashPassword(password);
  transaction(db, () => {
    if (get(db, 'SELECT 1 AS x FROM users WHERE username = ? AND id <> ?', username, userId)) throw new AppError(409, 'CONFLICT', 'Ese usuario ya existe. Elige otro.');
    run(db, 'UPDATE users SET username = ?, password_hash = ?, updated_at = ? WHERE id = ?', username, passwordHash, nowIso(), userId);
    run(db, 'DELETE FROM login_failures WHERE username = ?', username);
    run(db, "UPDATE refresh_tokens SET revoked_at = ? WHERE revoked_at IS NULL AND device_id IN (SELECT id FROM devices WHERE user_id = ? AND paired_via = 'password')", nowIso(), userId);
    run(db, "UPDATE devices SET revoked_at = ? WHERE user_id = ? AND paired_via = 'password' AND revoked_at IS NULL", nowIso(), userId);
  });
}

let decoyHash: string | null = null;
/** Comprueba usuario y contraseña. No revela si falló el usuario o la contraseña, ni por el mensaje ni por el tiempo. */
function checkCredentials(db: DB, username: string, password: string): string {
  const since = new Date(Date.now() - LOGIN_LOCK_MINUTES * 60_000).toISOString();
  run(db, 'DELETE FROM login_failures WHERE at < ?', since);
  if (Number(get(db, 'SELECT COUNT(*) AS n FROM login_failures WHERE username = ?', username)?.n ?? 0) >= LOGIN_MAX_FAILURES) {
    throw new AppError(429, 'RATE_LIMITED', `Demasiados intentos fallidos. Espera ${LOGIN_LOCK_MINUTES} minutos.`);
  }
  const u = get(db, 'SELECT id, password_hash FROM users WHERE username = ?', username);
  decoyHash ??= hashPassword(randomBytes(16).toString('hex'));
  const valid = verifyPassword(password, String(u?.password_hash ?? decoyHash));
  if (!u?.password_hash || !valid) {
    run(db, 'INSERT INTO login_failures (username, at) VALUES (?,?)', username, nowIso());
    throw unauthorized('Usuario o contraseña incorrectos');
  }
  run(db, 'DELETE FROM login_failures WHERE username = ?', username);
  return String(u.id);
}

const remoteInvite = new WeakMap<DB, {hash:string; until:number}>();

export function authorizeRemoteQr(db: DB, code: string) {
  remoteInvite.set(db, { hash: sha256(normalizeCode(code)), until: Date.now() + 120000 });
}

export function hasRemoteInvite(db: DB) {
  return (remoteInvite.get(db)?.until ?? 0) > Date.now();
}

export function authRoutes(app: FastifyInstance, db: DB, cfg: Config, remote = false): void {
  const pairSchema = z.object({ pairingCode: z.string().min(4).max(20), deviceId: z.string().uuid(), deviceName: z.string().min(1).max(100), platform: z.string().max(30).default('android') });
  app.post('/auth/pair', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const body = parse(pairSchema, req.body);
    if (remote && (!hasRemoteInvite(db) || remoteInvite.get(db)?.hash !== sha256(normalizeCode(body.pairingCode)))) {
      throw new AppError(403, 'FORBIDDEN', 'Genera un QR remoto desde el panel del PC.');
    }
    const result = transaction(db, () => {
      const code = get(db, 'SELECT * FROM pairing_codes WHERE code_hash = ?', sha256(normalizeCode(body.pairingCode)));
      if (!code || code.used_at || String(code.expires_at) <= nowIso()) return { failed: true as const };
      run(db, 'UPDATE pairing_codes SET used_at = ?, used_by_device_id = ? WHERE code_hash = ?', nowIso(), body.deviceId, code.code_hash);
      if (remote) remoteInvite.delete(db);
      const via = code.method ? String(code.method) : 'cli';
      // Los códigos sólo vinculan teléfonos del dueño; las demás personas entran con usuario y contraseña
      let userId = ownerId(db);
      if (!userId) {
        userId = uuid();
        run(db, 'INSERT INTO users (id, created_at, updated_at) VALUES (?,?,?)', userId, nowIso(), nowIso());
      }
      registerDevice(db, userId, body, via);
      return issueTokens(db, cfg, userId, body.deviceId).data;
    });
    if ('failed' in result) {
      // Intento fallido: se cuenta; superado el umbral en 10 min se invalidan todos los códigos activos
      const since = new Date(Date.now() - 10 * 60000).toISOString();
      run(db, 'DELETE FROM pairing_failures WHERE at < ?', since);
      run(db, 'INSERT INTO pairing_failures (at) VALUES (?)', nowIso());
      const n = Number(get(db, 'SELECT COUNT(*) AS n FROM pairing_failures WHERE at >= ?', since)?.n ?? 0);
      if (n >= cfg.PAIRING_MAX_FAILURES) invalidatePairingCodes(db);
      throw unauthorized('Código de emparejamiento inválido o expirado');
    }
    reply.code(201);
    return ok(result);
  });

  const signInSchema = z.object({ username: z.string().min(1).max(60).transform(normalizeUsername), password: z.string().min(1).max(200), deviceId: z.string().uuid(), deviceName: z.string().min(1).max(100), platform: z.string().max(30).default('android') });
  app.post('/auth/sign-in', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const body = parse(signInSchema, req.body);
    const userId = checkCredentials(db, body.username, body.password);
    return ok(transaction(db, () => {
      registerDevice(db, userId, body, 'password');
      return issueTokens(db, cfg, userId, body.deviceId).data;
    }));
  });

  app.post('/auth/login', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const body = parse(z.object({ deviceId: z.string().uuid(), password: z.string().min(1).max(200) }), req.body);
    const dev = get(db, 'SELECT d.user_id, d.revoked_at, u.password_hash FROM devices d JOIN users u ON u.id = d.user_id WHERE d.id = ?', body.deviceId);
    if (!dev || !dev.password_hash || !verifyPassword(body.password, String(dev.password_hash))) throw unauthorized('Credenciales inválidas');
    if (dev.revoked_at) throw unauthorized('Dispositivo revocado');
    return ok(issueTokens(db, cfg, String(dev.user_id), body.deviceId).data);
  });

  app.post('/auth/refresh', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const body = parse(z.object({ refreshToken: z.string().min(10) }), req.body);
    const result = transaction(db, () => {
      const t = get(db, 'SELECT * FROM refresh_tokens WHERE token_hash = ?', sha256(body.refreshToken));
      if (!t) throw unauthorized('Refresh token inválido');
      const nextToken = nextRefreshToken(body.refreshToken, cfg.JWT_SECRET);
      if (t.revoked_at) {
        // Respuesta perdida: el token inmediatamente anterior, dentro del margen, recibe otra vez el mismo sucesor
        const next = get(db, 'SELECT expires_at FROM refresh_tokens WHERE id = ? AND token_hash = ? AND revoked_at IS NULL', t.replaced_by, sha256(nextToken));
        if (next && Date.now() - Date.parse(String(t.revoked_at)) <= REFRESH_GRACE_MS) {
          const access = signJwt({ sub: t.user_id, did: t.device_id, typ: 'access' }, cfg.JWT_SECRET, cfg.ACCESS_TOKEN_TTL_SECONDS);
          return { accessToken: access.token, accessTokenExpiresAt: new Date(access.exp * 1000).toISOString(), refreshToken: nextToken, refreshTokenExpiresAt: String(next.expires_at), userId: String(t.user_id), deviceId: String(t.device_id) };
        }
        // Reutilización de un token rotado ⇒ posible robo: revocar toda la cadena del dispositivo.
        // El error se lanza fuera de la transacción: dentro, el ROLLBACK desharía la revocación.
        run(db, 'UPDATE refresh_tokens SET revoked_at = ? WHERE device_id = ? AND revoked_at IS NULL', nowIso(), t.device_id);
        return { reused: true as const };
      }
      if (String(t.expires_at) < nowIso()) throw unauthorized('Refresh token expirado');
      const dev = get(db, 'SELECT revoked_at FROM devices WHERE id = ?', t.device_id);
      if (!dev || dev.revoked_at) throw unauthorized('Dispositivo revocado');
      const next = issueTokens(db, cfg, String(t.user_id), String(t.device_id), nextToken);
      run(db, 'UPDATE refresh_tokens SET revoked_at = ?, replaced_by = ? WHERE id = ?', nowIso(), next.tokenId, t.id);
      return next.data;
    });
    if ('reused' in result) throw unauthorized('Refresh token reutilizado; inicia la vinculación de nuevo');
    return ok(result);
  });

  app.post('/auth/logout', async (req) => {
    const a = req.auth!;
    run(db, 'UPDATE refresh_tokens SET revoked_at = ? WHERE device_id = ? AND revoked_at IS NULL', nowIso(), a.deviceId);
    return ok({ loggedOut: true });
  });

  app.put('/auth/password', async (req) => {
    const a = req.auth!;
    const body = parse(z.object({ currentPassword: z.string().optional(), newPassword: z.string().min(8).max(200) }), req.body);
    const u = get(db, 'SELECT password_hash FROM users WHERE id = ?', a.userId);
    if (u?.password_hash && (!body.currentPassword || !verifyPassword(body.currentPassword, String(u.password_hash)))) throw unauthorized('Contraseña actual incorrecta');
    run(db, 'UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', hashPassword(body.newPassword), nowIso(), a.userId);
    return ok({ passwordSet: true });
  });

  app.get('/auth/devices', async (req) => {
    const rows = all(db, 'SELECT id, name, platform, created_at, last_seen_at, last_push_at, last_pull_seq, revoked_at FROM devices WHERE user_id = ? ORDER BY created_at', req.auth!.userId);
    const data = rows.map((r) => ({ id: r.id, name: r.name, platform: r.platform, createdAt: r.created_at, lastSeenAt: r.last_seen_at, lastPushAt: r.last_push_at, lastPullSeq: Number(r.last_pull_seq), revokedAt: r.revoked_at, current: r.id === req.auth!.deviceId }));
    return ok(data, { count: data.length, nextCursor: null });
  });

  app.delete<{ Params: { id: string } }>('/auth/devices/:id', async (req) => {
    const r = run(db, 'UPDATE devices SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL', nowIso(), req.params.id, req.auth!.userId);
    if (!r.changes) throw notFound('Dispositivo');
    run(db, 'UPDATE refresh_tokens SET revoked_at = ? WHERE device_id = ? AND revoked_at IS NULL', nowIso(), req.params.id);
    return ok({ revoked: true });
  });

}
