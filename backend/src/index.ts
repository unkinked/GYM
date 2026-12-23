/**
 * Arranque del servidor real de TRUE Gym en este PC (RC3).
 *
 *  local  : http://127.0.0.1:PORT        API + panel /server (sólo este equipo)
 *  lan    : https://<IP-LAN>:LAN_PORT    API para el teléfono en la red privada (TLS con CA local)
 *  remote : http://127.0.0.1:REMOTE_PORT API restringida para un túnel ngrok iniciado A MANO (apagado por defecto)
 *
 * No abre puertos del router, no crea túneles, no modifica el firewall y no impide la suspensión del equipo.
 */
import type { FastifyInstance } from 'fastify';
import { writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildApp, type ServerContext } from './app.js';
import { loadConfig } from './config.js';
import { initEvents, recordEvent } from './modules/events.js';
import { adminKey, detectLan, ensureTls, type LanAddress } from './modules/server-host.js';
import type { SurfaceState } from './routes/panel.js';

const config = loadConfig();
initEvents(config.LOG_DIR);
// Clave del panel creada al arrancar (los scripts de server-tools la necesitan para el estado y la parada ordenada)
adminKey(config);
const surfaces: SurfaceState[] = [];
const ctx: ServerContext = { startedAt: new Date().toISOString(), lan: () => detectLan(config), surfaces: () => surfaces };
const apps: FastifyInstance[] = [];
let closing = false;

// Superficie local (dueña de la base: hace la copia previa a migraciones y las copias automáticas)
const local = await buildApp({ config, surface: 'local', server: ctx });
apps.push(local.app);
const db = local.db;
// Escucha sólo en loopback salvo que HOST se haya fijado explícitamente a otra cosa en .env
const localHost = config.HOST === '0.0.0.0' ? '127.0.0.1' : config.HOST;
await local.app.listen({ host: localHost, port: config.PORT });
surfaces.push({ surface: 'local', url: `http://localhost:${config.PORT}`, listening: true, tls: false });

// Superficie LAN (HTTPS)
async function startLan(lan: LanAddress) {
  try {
    const tls = ensureTls(config, lan.address);
    const lanApp = await buildApp({ config, db, surface: 'lan', https: { key: tls.key, cert: tls.cert }, startBackgroundJobs: false, server: ctx, logger: true });
    apps.push(lanApp.app);
    await lanApp.app.listen({ host: lan.address, port: config.LAN_PORT });
    surfaces.push({ surface: 'lan', url: `https://${lan.address}:${config.LAN_PORT}`, listening: true, tls: true, note: `Subred ${lan.address}/${lan.prefixLength} (${lan.interfaceName})` });
    if (config.LAN_HTTP_LEGACY === 'true') {
      const legacy = await buildApp({ config, db, surface: 'lan', startBackgroundJobs: false, server: ctx, logger: true });
      apps.push(legacy.app);
      await legacy.app.listen({ host: lan.address, port: config.PORT });
      surfaces.push({ surface: 'lan', url: `http://${lan.address}:${config.PORT}`, listening: true, tls: false, note: 'HTTP sin cifrar sólo para APK antiguas (LAN_HTTP_LEGACY)' });
    }
  } catch (e) {
    surfaces.push({ surface: 'lan', url: `https://${lan.address}:${config.LAN_PORT}`, listening: false, tls: true, note: (e as Error).message.slice(0, 200) });
    recordEvent({ level: 'error', surface: 'lan', message: `No se pudo iniciar la superficie LAN: ${(e as Error).message}` });
  }
}
if (config.LAN_ENABLED === 'true') {
  const lan = detectLan(config, true);
  if (lan) await startLan(lan);
  else {
    surfaces.push({ surface: 'lan', url: '', listening: false, tls: true, note: 'No se detectó un adaptador LAN físico conectado con IPv4 privada' });
    recordEvent({ level: 'warn', surface: 'lan', message: 'Sin adaptador LAN: se reintentará cada 30 s hasta que el PC esté en la red de casa' });
    const retry = setInterval(() => {
      const found = detectLan(config);
      if (!found || closing) return;
      clearInterval(retry);
      surfaces.splice(surfaces.findIndex((s) => s.surface === 'lan'), 1);
      void startLan(found).then(writeState);
    }, 30_000);
    retry.unref();
  }
}

// Superficie remota (sólo si el usuario la activa; el túnel lo arranca él)
if (config.REMOTE_ENABLED === 'true') {
  const remote = await buildApp({ config, db, surface: 'remote', startBackgroundJobs: false, server: ctx, logger: true });
  apps.push(remote.app);
  await remote.app.listen({ host: '127.0.0.1', port: config.REMOTE_PORT });
  surfaces.push({ surface: 'remote', url: config.PUBLIC_URL || `http://127.0.0.1:${config.REMOTE_PORT}`, listening: true, tls: Boolean(config.PUBLIC_URL), note: `el túnel (Tailscale Funnel o ngrok) debe apuntar a 127.0.0.1:${config.REMOTE_PORT}` });
}

// Archivo de estado para los scripts de /server-tools (sin secretos)
const runDir = resolve(config.SERVER_DATA_DIR);
mkdirSync(runDir, { recursive: true });
const stateFile = join(runDir, 'running.json');
function writeState() { writeFileSync(stateFile, JSON.stringify({ pid: process.pid, startedAt: ctx.startedAt, surfaces }, null, 2)); }
writeState();

local.app.log.info(`TRUE Gym en marcha. Panel: http://localhost:${config.PORT}/server`);
for (const s of surfaces) local.app.log.info(`  ${s.surface}: ${s.listening ? s.url : `NO ACTIVA (${s.note ?? ''})`}`);

async function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  for (const a of apps.slice(1).reverse()) await a.close().catch(() => {});
  await local.app.close().catch(() => {}); // cierra la base
  rmSync(stateFile, { force: true });
  process.exit(code);
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK'] as const) process.on(sig, () => void shutdown(0));
// Parada ordenada desde Stop-TrueGym.ps1 (Windows no entrega SIGTERM a procesos de consola ocultos)
process.on('message', (m) => { if (m === 'shutdown') void shutdown(0); });
